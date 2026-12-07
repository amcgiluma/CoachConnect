import { createContext, useContext, useEffect, useRef, useState, type FormEvent, type ReactNode } from 'react'
import type { Factor } from '@supabase/supabase-js'
import { Check, Copy, LoaderCircle, ShieldCheck } from 'lucide-react'
import { useTranslation } from 'react-i18next'
import { useAuth } from '../auth'
import { hasSupabase, supabase } from '../lib/supabase'
import { Button } from './ui/button'
import './AccountMfa.css'

type MfaStatus = { state: 'ready' | 'enroll' | 'verify'; required: boolean }
type TotpFactor = Factor<'totp', 'verified'>
type TotpEnrollment = { id: string; totp: { qr_code: string; secret: string } }

const MfaRequiredContext = createContext(false)

function useTotpFactors(enabled = true) {
  const [factors, setFactors] = useState<TotpFactor[]>([])
  const [state, setState] = useState<'loading' | 'ready' | 'error'>(enabled ? 'loading' : 'ready')
  const [revision, setRevision] = useState(0)
  useEffect(() => {
    if (!enabled) return
    let active = true
    async function load() {
      try {
        const { data, error } = await supabase.auth.mfa.listFactors()
        if (error) throw error
        if (active) {
          setFactors(data.totp)
          setState('ready')
        }
      } catch {
        if (active) setState('error')
      }
    }
    void load()
    return () => { active = false }
  }, [enabled, revision])

  return { factors, state, reload: () => { setState('loading'); setRevision((value) => value + 1) } }
}

function MfaCodeForm({ factorId, submitLabel, onVerified, children }: {
  factorId: string; submitLabel: string; onVerified: () => void; children?: ReactNode
}) {
  const { t } = useTranslation()
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const codeInput = useRef<HTMLInputElement>(null)

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const code = String(new FormData(event.currentTarget).get('code') || '').replace(/\s/g, '')
    if (!/^\d{6}$/.test(code)) {
      setError(t('mfa.codeFormat'))
      codeInput.current?.focus()
      return
    }

    setBusy(true)
    setError('')
    try {
      const { error: verificationError } = await supabase.auth.mfa.challengeAndVerify({ factorId, code })
      if (verificationError) {
        setError(t(verificationError.code === 'mfa_verification_failed' ? 'mfa.invalidCode' : 'mfa.verifyError'))
        codeInput.current?.select()
        return
      }
      onVerified()
    } catch {
      setError(t('mfa.verifyError'))
    } finally {
      setBusy(false)
    }
  }

  return <form className="mfa-form" onSubmit={submit}>
    <label className="email-field mfa-code-label">
      {t('mfa.code')}
      <input
        ref={codeInput}
        className="mfa-code-input"
        name="code"
        type="text"
        inputMode="numeric"
        autoComplete="one-time-code"
        placeholder="000000"
        maxLength={12}
        spellCheck={false}
        autoFocus
        required
        disabled={busy}
        aria-invalid={Boolean(error)}
        onChange={() => { if (error) setError('') }}
      />
    </label>
    {error && <p className="mfa-error" role="alert">{error}</p>}
    <div className="mfa-actions">
      <Button type="submit" disabled={busy}>{busy && <LoaderCircle aria-hidden="true" className="spin" />}{submitLabel}</Button>
      {children}
    </div>
  </form>
}

function MfaEnrollment({ onVerified, onCancel }: { onVerified: () => void; onCancel?: () => void }) {
  const { t } = useTranslation()
  const [enrollment, setEnrollment] = useState<TotpEnrollment | null>(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [copied, setCopied] = useState(false)

  async function start(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const name = String(new FormData(event.currentTarget).get('name') || '').trim()
    setBusy(true)
    setError('')
    setCopied(false)
    try {
      // Remove any abandoned unverified TOTP factor with the same name so users can retry after a reload.
      try {
        const { data: existing } = await supabase.auth.mfa.listFactors()
        const stale = (existing?.all ?? []).filter((item) =>
          item.factor_type === 'totp' &&
          item.status === 'unverified' &&
          (item.friendly_name || '') === name,
        )
        await Promise.all(stale.map((item) => supabase.auth.mfa.unenroll({ factorId: item.id })))
      } catch {
        // Proceed to enroll even if cleanup failed; enroll will report any real conflict.
      }
      const { data, error: enrollError } = await supabase.auth.mfa.enroll({ factorType: 'totp', issuer: 'CoachConnect', friendlyName: name || undefined })
      if (enrollError) {
        setError(t(enrollError.code === 'mfa_factor_name_conflict' ? 'mfa.nameConflict' : 'mfa.enrollError'))
        return
      }
      setEnrollment(data)
    } catch {
      setError(t('mfa.enrollError'))
    } finally {
      setBusy(false)
    }
  }

  async function copySecret(secret: string) {
    try {
      await navigator.clipboard?.writeText(secret)
      setCopied(true)
    } catch {
      setCopied(false)
    }
  }

  async function cancel() {
    if (!enrollment) {
      onCancel?.()
      return
    }

    setBusy(true)
    setError('')
    try {
      const { error: cancelError } = await supabase.auth.mfa.unenroll({ factorId: enrollment.id })
      if (cancelError && cancelError.code !== 'mfa_factor_not_found') throw cancelError
      onCancel?.()
    } catch {
      setError(t('mfa.cancelError'))
    } finally {
      setBusy(false)
    }
  }

  return <div className="mfa-enrollment">
    {error && <p className="mfa-error" role="alert">{error}</p>}
    {enrollment ? <>
      <p>{t('mfa.scan')}</p>
      <img className="mfa-qr" src={enrollment.totp.qr_code} width={176} height={176} alt={t('mfa.qrAlt')} />
      <details className="mfa-manual">
        <summary>{t('mfa.manual')}</summary>
        <div className="mfa-secret-row">
          <code translate="no">{enrollment.totp.secret}</code>
          <button className="login-button" type="button" onClick={() => void copySecret(enrollment.totp.secret)}>
            {copied ? <Check aria-hidden="true" /> : <Copy aria-hidden="true" />}
            {t(copied ? 'mfa.secretCopied' : 'mfa.copySecret')}
          </button>
        </div>
      </details>
      <fieldset className="mfa-fieldset" disabled={busy}>
        <MfaCodeForm factorId={enrollment.id} submitLabel={t('mfa.activate')} onVerified={onVerified} />
      </fieldset>
      {onCancel && <button className="auth-switch" type="button" disabled={busy} onClick={() => void cancel()}>{t('mfa.cancel')}</button>}
    </> : <form className="mfa-form" onSubmit={start}>
      <label className="email-field mfa-code-label">
        {t('mfa.name')}
        <input name="name" maxLength={60} autoComplete="off" placeholder={t('mfa.namePlaceholder')} />
      </label>
      <div className="mfa-actions">
        <Button type="submit" disabled={busy}>{busy && <LoaderCircle aria-hidden="true" className="spin" />}{t('mfa.showQr')}</Button>
        {onCancel && <button className="login-button" type="button" disabled={busy} onClick={onCancel}>{t('mfa.cancel')}</button>}
      </div>
    </form>}
  </div>
}

function MfaChallenge({ onVerified }: { onVerified: () => void }) {
  const { t } = useTranslation()
  const { factors, state, reload } = useTotpFactors()
  const [selectedId, setSelectedId] = useState('')
  const factor = factors.find(({ id }) => id === selectedId) ?? factors[0]

  if (state === 'loading') return <p role="status">{t('mfa.loading')}</p>
  if (state === 'error' || !factor) return <>
    <p className="mfa-error" role="alert">{t('mfa.loadFactorsError')}</p>
    <Button type="button" onClick={reload}>{t('mfa.retry')}</Button>
  </>

  return <div className="mfa-challenge">
    {factors.length > 1 && <label className="email-field mfa-code-label">
      {t('mfa.authenticator')}
      <select value={factor.id} onChange={(event) => setSelectedId(event.target.value)}>
        {factors.map((item, index) => <option key={item.id} value={item.id}>{item.friendly_name || t('mfa.factorName', { count: index + 1 })}</option>)}
      </select>
    </label>}
    <MfaCodeForm key={factor.id} factorId={factor.id} submitLabel={t('mfa.verify')} onVerified={onVerified} />
  </div>
}

export function MfaSessionGate({ children }: { children: ReactNode }) {
  const { t } = useTranslation()
  const { session } = useAuth()
  const accountId = session?.user.id
  const token = session?.access_token
  const [result, setResult] = useState<{ accountId: string; status: MfaStatus | 'error' } | null>(null)
  const [revision, setRevision] = useState(0)
  const [signOutError, setSignOutError] = useState(false)
  const status = result?.accountId === accountId ? result?.status : undefined
  const reload = () => {
    if (status === 'error') setResult(null)
    setRevision((value) => value + 1)
  }

  useEffect(() => {
    if (!hasSupabase || !accountId || !token) {
      setResult(null)
      setSignOutError(false)
      return
    }
    let active = true
    async function check() {
      try {
        const { data, error } = await supabase.rpc('account_mfa_status')
        if (error || !data || typeof data !== 'object' || Array.isArray(data)) throw error ?? new Error('Invalid MFA status')
        const { state, required } = data
        if ((state !== 'ready' && state !== 'verify' && state !== 'enroll') || typeof required !== 'boolean') throw new Error('Invalid MFA status')
        if (active && accountId) setResult({ accountId, status: { state, required } })
      } catch {
        if (active && accountId) setResult({ accountId, status: 'error' })
      }
    }
    void check()
    return () => { active = false }
  }, [accountId, token, revision])

  async function leave() {
    try {
      const { error } = await supabase.auth.signOut({ scope: 'local' })
      setSignOutError(Boolean(error))
    } catch {
      setSignOutError(true)
    }
  }

  if (!hasSupabase || !session || (status && status !== 'error' && status.state === 'ready')) {
    return <MfaRequiredContext.Provider value={status && status !== 'error' ? status.required : false}>{children}</MfaRequiredContext.Provider>
  }

  const enrollmentRequired = status && status !== 'error' && status.state === 'enroll'
  return <main className="mfa-screen">
    <section className="login-modal mfa-card" aria-labelledby="mfa-title">
      <ShieldCheck aria-hidden="true" />
      <h1 id="mfa-title">{t(enrollmentRequired ? 'mfa.adminTitle' : 'mfa.title')}</h1>
      {status === 'error' ? <>
        <p className="mfa-error" role="alert">{t('mfa.statusError')}</p>
        <Button type="button" onClick={reload}>{t('mfa.retry')}</Button>
      </> : !status ? <p className="mfa-loading" role="status">{t('mfa.loading')}</p> : enrollmentRequired ? <>
        <p>{t('mfa.adminIntro')}</p>
        <MfaEnrollment onVerified={reload} />
      </> : <>
        <p>{t('mfa.challengeIntro')}</p>
        <MfaChallenge onVerified={reload} />
      </>}
      {signOutError && <p className="mfa-error" role="alert">{t('mfa.signOutError')}</p>}
      <button className="auth-switch" type="button" onClick={() => void leave()}>{t('mfa.signOut')}</button>
    </section>
  </main>
}

export function MfaSettings() {
  const { t } = useTranslation()
  const { session } = useAuth()
  const enabled = hasSupabase && Boolean(session)
  const required = useContext(MfaRequiredContext)
  const { factors, state, reload } = useTotpFactors(enabled)
  const [adding, setAdding] = useState(false)
  const [removingId, setRemovingId] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const [message, setMessage] = useState('')
  const [error, setError] = useState('')

  if (!enabled) return null

  async function remove(factorId: string) {
    setBusy(true)
    setError('')
    setMessage('')
    try {
      const { error: removalError } = await supabase.auth.mfa.unenroll({ factorId })
      if (removalError && removalError.code !== 'mfa_factor_not_found') throw removalError
      setRemovingId(null)
      setMessage(t('mfa.removed'))
      reload()
    } catch {
      setError(t('mfa.removeError'))
    } finally {
      setBusy(false)
    }
  }

  return <section className="account-identity mfa-settings" aria-labelledby="account-mfa-title">
    <div className="mfa-settings-head">
      <div>
        <h2 id="account-mfa-title">{t('mfa.title')}</h2>
        <p>{t(required ? 'mfa.adminSettings' : 'mfa.settingsIntro')}</p>
      </div>
      {state === 'ready' && !adding && !removingId && <button className="login-button" type="button" onClick={() => { setMessage(''); setAdding(true) }}>
        {t(factors.length ? 'mfa.addBackup' : 'mfa.add')}
      </button>}
    </div>
    {state === 'loading' && <p className="mfa-loading" role="status">{t('mfa.loading')}</p>}
    {state === 'error' && <div className="mfa-actions">
      <p className="mfa-error" role="alert">{t('mfa.loadFactorsError')}</p>
      <Button type="button" onClick={reload}>{t('mfa.retry')}</Button>
    </div>}
    {message && <p className="mfa-status" role="status">{message}</p>}
    {state === 'ready' && factors.length > 0 && <ul className="mfa-factors">
      {factors.map((factor, index) => <li key={factor.id}>
        <div className="mfa-factor-row">
          <div className="mfa-factor-meta">
            <strong>{factor.friendly_name || t('mfa.factorName', { count: index + 1 })}</strong>
            <small>{required && factors.length === 1 ? t('mfa.adminLastFactorNote') : t('mfa.factorKind')}</small>
          </div>
          {!adding && !removingId && (!required || factors.length > 1) && <button className="login-button" type="button" onClick={() => { setError(''); setRemovingId(factor.id) }}>{t('mfa.remove')}</button>}
        </div>
        {removingId === factor.id && <div className="mfa-remove">
          <p>{t(factors.length === 1 ? 'mfa.removeLastConfirm' : 'mfa.removeConfirm')}</p>
          {error && <p className="mfa-error" role="alert">{error}</p>}
          <div className="mfa-actions">
            <Button type="button" disabled={busy} onClick={() => void remove(factor.id)}>{busy && <LoaderCircle aria-hidden="true" className="spin" />}{t('mfa.confirmRemove')}</Button>
            <button type="button" className="login-button" disabled={busy} onClick={() => { setError(''); setRemovingId(null) }}>{t('mfa.cancel')}</button>
          </div>
        </div>}
      </li>)}
    </ul>}
    {adding && <MfaEnrollment onCancel={() => setAdding(false)} onVerified={() => {
      setAdding(false)
      setMessage(t(factors.length ? 'mfa.backupAdded' : 'mfa.added'))
      reload()
    }} />}
  </section>
}
