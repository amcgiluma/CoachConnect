import { createContext, useContext, useEffect, useRef, useState, type FormEvent, type ReactNode } from 'react'
import type { Factor } from '@supabase/supabase-js'
import {
  AlertTriangle, Check, Copy, Download, KeyRound, LoaderCircle, Pencil, Plus,
  RefreshCw, ShieldAlert, ShieldCheck, Smartphone, Sparkles, Trash2,
} from 'lucide-react'
import { useTranslation } from 'react-i18next'
import { useAuth } from '../auth'
import { api } from '../lib/api'
import { hasSupabase, supabase } from '../lib/supabase'
import { Button } from './ui/button'
import './AccountMfa.css'

const MAX_TOTP_FACTORS = 2
const MFA_STATUS_RETRY_DELAYS_MS = [0, 250, 750]

type MfaStatus = { state: 'ready' | 'enroll' | 'verify'; required: boolean }
type TotpFactor = Factor<'totp', 'verified'>
type TotpEnrollment = { id: string; totp: { qr_code: string; secret: string } }
type RecoveryStatus = { total: number; remaining: number; used: number; created_at: string | null }
type RegenerateRecoveryResponse = RecoveryStatus & { codes: string[] }

type MfaSessionContextValue = {
  required: boolean
  cachedFactors: TotpFactor[] | null
  setCachedFactors: (factors: TotpFactor[] | null) => void
  cachedNicknames: Record<string, string>
  setCachedNicknames: (nicknames: Record<string, string>) => void
  cachedRecoveryStatus: RecoveryStatus | null
  setCachedRecoveryStatus: (status: RecoveryStatus | null) => void
}

const MfaSessionContext = createContext<MfaSessionContextValue>({
  required: false,
  cachedFactors: null,
  setCachedFactors: () => undefined,
  cachedNicknames: {},
  setCachedNicknames: () => undefined,
  cachedRecoveryStatus: null,
  setCachedRecoveryStatus: () => undefined,
})

function useTotpFactors(
  enabled = true,
  initialFactors: TotpFactor[] | null = null,
  initialNicknames: Record<string, string> = {},
  onLoaded?: (factors: TotpFactor[], nicknames: Record<string, string>) => void,
) {
  const hasInitial = initialFactors !== null
  const [factors, setFactors] = useState<TotpFactor[]>(() => initialFactors ?? [])
  const [nicknames, setNicknames] = useState<Record<string, string>>(() => initialNicknames)
  const [state, setState] = useState<'loading' | 'ready' | 'error'>(enabled && !hasInitial ? 'loading' : 'ready')
  const [revision, setRevision] = useState(0)
  const onLoadedRef = useRef(onLoaded)
  onLoadedRef.current = onLoaded

  useEffect(() => {
    if (initialFactors !== null && state === 'loading') {
      setFactors(initialFactors)
      setNicknames(initialNicknames)
      setState('ready')
    }
  }, [initialFactors, initialNicknames, state])

  useEffect(() => {
    if (!enabled) return
    let active = true
    async function load() {
      try {
        const [factorResult, nicknamesResponse] = await Promise.all([
          supabase.auth.mfa.listFactors(),
          api<{ nicknames?: Record<string, string> }>('/api/v1/me/mfa/nicknames').catch(() => ({ nicknames: {} })),
        ])
        const data = factorResult?.data
        const error = factorResult?.error
        if (error || !data) throw error ?? new Error('mfa_list_failed')
        if (active) {
          const nextNicknames = nicknamesResponse?.nicknames ?? {}
          setFactors(data.totp)
          setNicknames(nextNicknames)
          setState('ready')
          onLoadedRef.current?.(data.totp, nextNicknames)
        }
      } catch {
        if (active && !hasInitial) setState('error')
      }
    }
    void load()
    return () => { active = false }
  }, [enabled, revision, hasInitial])

  function setNicknameLocal(factorId: string, nickname: string | null) {
    const next = { ...nicknames }
    if (nickname) next[factorId] = nickname
    else delete next[factorId]
    setNicknames(next)
    onLoadedRef.current?.(factors, next)
  }

  return {
    factors,
    nicknames,
    setNicknameLocal,
    state,
    reload: () => {
      if (!factors.length) setState('loading')
      setRevision((value) => value + 1)
    },
  }
}

function MfaRecoveryCodesView({
  codes,
  headingLevel = 3,
  continueLabel,
  onConfirmed,
}: {
  codes: string[]
  headingLevel?: 2 | 3
  continueLabel: string
  onConfirmed: () => void
}) {
  const { t } = useTranslation()
  const [savedConfirmed, setSavedConfirmed] = useState(false)
  const [copiedAll, setCopiedAll] = useState(false)

  async function copyAll() {
    try {
      await navigator.clipboard?.writeText(codes.join('\n'))
      setCopiedAll(true)
    } catch {
      setCopiedAll(false)
    }
  }

  function downloadFile() {
    const content = [
      'CoachConnect — Códigos de seguridad de un solo uso',
      `Generados el ${new Date().toLocaleString('es-ES')}`,
      '',
      ...codes.map((code, idx) => `${idx + 1}. ${code}`),
      '',
      'Guarda este archivo en un lugar seguro. Cada código sirve una sola vez.',
    ].join('\n')
    const blob = new Blob([content], { type: 'text/plain;charset=utf-8' })
    const url = URL.createObjectURL(blob)
    const link = document.createElement('a')
    link.href = url
    link.download = 'coachconnect-codigos-seguridad.txt'
    document.body.appendChild(link)
    link.click()
    link.remove()
    URL.revokeObjectURL(url)
  }

  const Heading = headingLevel === 2 ? 'h2' : 'h3'

  return (
    <div className="mfa-vault" role="region" aria-label={t('mfa.recoveryVaultTitle')}>
      <div className="mfa-vault-head">
        <span className="mfa-vault-alert">
          <AlertTriangle aria-hidden="true" />
          {t('mfa.recoveryOnceBadge')}
        </span>
        <Heading>{t('mfa.recoveryVaultTitle')}</Heading>
        <p>{t('mfa.recoveryVaultCopy')}</p>
      </div>
      <ol className="mfa-vault-grid">
        {codes.map((code, index) => (
          <li key={code}>
            <span className="mfa-vault-index">{String(index + 1).padStart(2, '0')}</span>
            <code translate="no">{code}</code>
          </li>
        ))}
      </ol>
      <div className="mfa-vault-tools">
        <button className="login-button" type="button" onClick={() => void copyAll()}>
          {copiedAll ? <Check aria-hidden="true" /> : <Copy aria-hidden="true" />}
          {t(copiedAll ? 'mfa.recoveryCopied' : 'mfa.recoveryCopyAll')}
        </button>
        <button className="login-button" type="button" onClick={downloadFile}>
          <Download aria-hidden="true" />
          {t('mfa.recoveryDownload')}
        </button>
      </div>
      <label className="mfa-vault-confirm">
        <input
          type="checkbox"
          checked={savedConfirmed}
          onChange={(event) => setSavedConfirmed(event.target.checked)}
        />
        <span>{t('mfa.recoveryConfirmTick')}</span>
      </label>
      <div className="mfa-actions">
        <Button type="button" disabled={!savedConfirmed} onClick={onConfirmed}>
          {continueLabel}
        </Button>
      </div>
    </div>
  )
}

function MfaCodeForm({ factorId, submitLabel, onVerified, children }: {
  factorId: string; submitLabel: string; onVerified: () => void | Promise<void>; children?: ReactNode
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
      await onVerified()
    } catch {
      setError(t('mfa.verifyError'))
    } finally {
      setBusy(false)
    }
  }

  return (
    <form className="mfa-form" onSubmit={submit}>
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
        <Button type="submit" disabled={busy}>
          {busy && <LoaderCircle aria-hidden="true" className="spin" />}
          {submitLabel}
        </Button>
        {children}
      </div>
    </form>
  )
}

function MfaRecoveryVerifyForm({ onVerified }: { onVerified: () => void }) {
  const { t } = useTranslation()
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const inputRef = useRef<HTMLInputElement>(null)

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const raw = String(new FormData(event.currentTarget).get('recovery_code') || '').trim()
    if (raw.replace(/[^a-zA-Z0-9]/g, '').length < 6) {
      setError(t('mfa.recoveryFormatError'))
      inputRef.current?.focus()
      return
    }
    setBusy(true)
    setError('')
    try {
      await api('/api/v1/me/mfa/recovery-codes/verify', {
        method: 'POST',
        body: JSON.stringify({ code: raw }),
      })
      onVerified()
    } catch (err) {
      setError(err instanceof Error ? err.message : t('mfa.recoveryVerifyError'))
      inputRef.current?.select()
    } finally {
      setBusy(false)
    }
  }

  return (
    <form className="mfa-form" onSubmit={submit}>
      <label className="email-field mfa-code-label">
        {t('mfa.recoveryCodeLabel')}
        <input
          ref={inputRef}
          className="mfa-recovery-input"
          name="recovery_code"
          type="text"
          autoComplete="off"
          placeholder="ABCD-EFGH"
          maxLength={24}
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
        <Button type="submit" disabled={busy}>
          {busy && <LoaderCircle aria-hidden="true" className="spin" />}
          {t('mfa.recoveryVerifyAction')}
        </Button>
      </div>
    </form>
  )
}

const pendingEnrollments = new Map<string, Promise<TotpEnrollment>>()

function MfaEnrollment({ onVerified, onCancel }: { onVerified: () => void | Promise<void>; onCancel?: () => void }) {
  const { t } = useTranslation()
  const { session } = useAuth()
  const cacheKey = session?.user.id || 'default'
  const [enrollment, setEnrollment] = useState<TotpEnrollment | null>(null)
  const [nickname, setNickname] = useState('')
  const [loading, setLoading] = useState(true)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [copied, setCopied] = useState(false)
  const [attempt, setAttempt] = useState(0)

  useEffect(() => {
    let active = true
    setLoading(true)
    setError('')
    setCopied(false)

    async function createEnrollment(): Promise<TotpEnrollment> {
      let takenNames = new Set<string>()
      try {
        const { data: existing } = await supabase.auth.mfa.listFactors()
        const allFactors = existing?.all ?? []
        takenNames = new Set(
          allFactors
            .filter((item) => item.status === 'verified' && item.friendly_name)
            .map((item) => item.friendly_name as string),
        )
        const stale = allFactors.filter((item) => item.factor_type === 'totp' && item.status === 'unverified')
        await Promise.all(stale.map((item) => supabase.auth.mfa.unenroll({ factorId: item.id })))
      } catch {
        // Proceed to enroll even if stale cleanup fails.
      }

      let defaultName = t('mfa.factorName', { count: 1 })
      for (let index = 1; index <= MAX_TOTP_FACTORS + 3; index += 1) {
        const candidate = t('mfa.factorName', { count: index })
        if (!takenNames.has(candidate)) {
          defaultName = candidate
          break
        }
      }

      const { data, error: enrollError } = await supabase.auth.mfa.enroll({
        factorType: 'totp',
        issuer: 'CoachConnect',
        friendlyName: defaultName,
      })
      if (enrollError || !data) {
        throw enrollError ?? new Error('enroll_failed')
      }
      return data
    }

    const request = pendingEnrollments.get(cacheKey) ?? createEnrollment()
    pendingEnrollments.set(cacheKey, request)

    request
      .then((data) => {
        if (!active) return
        setEnrollment(data)
        setLoading(false)
      })
      .catch((enrollError: { code?: string } | Error) => {
        pendingEnrollments.delete(cacheKey)
        if (!active) return
        const code = 'code' in enrollError ? enrollError.code : undefined
        setError(t(code === 'mfa_factor_name_conflict' ? 'mfa.nameConflict' : 'mfa.enrollError'))
        setLoading(false)
      })

    return () => { active = false }
  }, [cacheKey, attempt, t])

  async function copySecret(secret: string) {
    try {
      await navigator.clipboard?.writeText(secret)
      setCopied(true)
    } catch {
      setCopied(false)
    }
  }

  async function handleVerified() {
    pendingEnrollments.delete(cacheKey)
    const trimmedNickname = nickname.trim()
    if (enrollment && trimmedNickname) {
      try {
        await api(`/api/v1/me/mfa/factors/${enrollment.id}/nickname`, {
          method: 'PUT',
          body: JSON.stringify({ nickname: trimmedNickname }),
        })
      } catch {
        // Keep verification flowing even if the optional nickname could not be saved immediately.
      }
    }
    await onVerified()
  }

  async function cancel() {
    pendingEnrollments.delete(cacheKey)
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

  function retry() {
    pendingEnrollments.delete(cacheKey)
    setEnrollment(null)
    setAttempt((value) => value + 1)
  }

  return (
    <div className="mfa-enrollment">
      {error && (
        <>
          <p className="mfa-error" role="alert">{error}</p>
          <div className="mfa-actions">
            <Button type="button" onClick={retry}>{t('mfa.retry')}</Button>
            {onCancel && (
              <button className="login-button" type="button" onClick={() => void cancel()}>
                {t('mfa.cancel')}
              </button>
            )}
          </div>
        </>
      )}
      {loading && !error && (
        <p className="mfa-loading" role="status">
          <LoaderCircle aria-hidden="true" className="spin" />
          {t('mfa.generatingQr')}
        </p>
      )}
      {enrollment && !loading && (
        <>
          <p className="mfa-step-kicker">{t('mfa.stepScan')}</p>
          <div className="mfa-qr-stage">
            <img className="mfa-qr" src={enrollment.totp.qr_code} width={188} height={188} alt={t('mfa.qrAlt')} />
            <div className="mfa-qr-guide">
              <p>{t('mfa.scan')}</p>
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
            </div>
          </div>
          <fieldset className="mfa-fieldset" disabled={busy}>
            <label className="email-field mfa-code-label mfa-nickname-field">
              {t('mfa.nicknameLabel')}
              <input
                name="nickname"
                type="text"
                maxLength={60}
                autoComplete="off"
                placeholder={t('mfa.nicknamePlaceholder')}
                value={nickname}
                onChange={(event) => setNickname(event.target.value)}
              />
            </label>
            <MfaCodeForm factorId={enrollment.id} submitLabel={t('mfa.activate')} onVerified={handleVerified} />
          </fieldset>
          {onCancel && (
            <button className="auth-switch" type="button" disabled={busy} onClick={() => void cancel()}>
              {t('mfa.cancel')}
            </button>
          )}
        </>
      )}
    </div>
  )
}

function MfaChallenge({ onVerified }: { onVerified: () => void }) {
  const { t } = useTranslation()
  const { factors, nicknames, state, reload } = useTotpFactors()
  const [selectedId, setSelectedId] = useState('')
  const [useRecoveryCode, setUseRecoveryCode] = useState(false)
  const factor = factors.find(({ id }) => id === selectedId) ?? factors[0]

  if (useRecoveryCode) {
    return (
      <div className="mfa-challenge">
        <p>{t('mfa.recoveryChallengeIntro')}</p>
        <MfaRecoveryVerifyForm onVerified={onVerified} />
        <button className="mfa-mode-toggle" type="button" onClick={() => setUseRecoveryCode(false)}>
          {t('mfa.backToTotp')}
        </button>
      </div>
    )
  }

  if (state === 'loading') {
    return (
      <p className="mfa-loading" role="status">
        <LoaderCircle aria-hidden="true" className="spin" />
        {t('mfa.loading')}
      </p>
    )
  }

  if (state === 'error' || !factor) {
    return (
      <>
        <p className="mfa-error" role="alert">{t('mfa.loadFactorsError')}</p>
        <Button type="button" onClick={reload}>{t('mfa.retry')}</Button>
      </>
    )
  }

  return (
    <div className="mfa-challenge">
      {factors.length > 1 && (
        <label className="email-field mfa-code-label">
          {t('mfa.authenticator')}
          <select value={factor.id} onChange={(event) => setSelectedId(event.target.value)}>
            {factors.map((item, index) => (
              <option key={item.id} value={item.id}>
                {nicknames[item.id] || item.friendly_name || t('mfa.factorName', { count: index + 1 })}
              </option>
            ))}
          </select>
        </label>
      )}
      <MfaCodeForm key={factor.id} factorId={factor.id} submitLabel={t('mfa.verify')} onVerified={onVerified} />
      <button className="mfa-mode-toggle" type="button" onClick={() => setUseRecoveryCode(true)}>
        {t('mfa.useRecoveryCode')}
      </button>
    </div>
  )
}

export function MfaSessionGate({ children }: { children: ReactNode }) {
  const { t } = useTranslation()
  const { session } = useAuth()
  const accountId = session?.user.id
  const token = session?.access_token
  const [result, setResult] = useState<{ accountId: string; status: MfaStatus | 'error' } | null>(null)
  const [revision, setRevision] = useState(0)
  const [signOutError, setSignOutError] = useState(false)
  const [pendingRecoveryCodes, setPendingRecoveryCodes] = useState<string[] | null>(null)
  const [cachedFactorsState, setCachedFactorsState] = useState<{ accountId: string; factors: TotpFactor[] } | null>(null)
  const [cachedNicknamesState, setCachedNicknamesState] = useState<{ accountId: string; nicknames: Record<string, string> } | null>(null)
  const [cachedRecoveryState, setCachedRecoveryState] = useState<{ accountId: string; status: RecoveryStatus | null } | null>(null)
  const status = accountId && result?.accountId === accountId ? result?.status : undefined
  const cachedFactors = accountId && cachedFactorsState?.accountId === accountId ? cachedFactorsState.factors : null
  const cachedNicknames = accountId && cachedNicknamesState?.accountId === accountId ? cachedNicknamesState.nicknames : {}
  const cachedRecoveryStatus = accountId && cachedRecoveryState?.accountId === accountId ? cachedRecoveryState.status : null
  const reload = () => {
    if (status === 'error') setResult(null)
    setRevision((value) => value + 1)
  }

  useEffect(() => {
    if (!hasSupabase || !accountId || !token) {
      setResult(null)
      setSignOutError(false)
      setPendingRecoveryCodes(null)
      setCachedFactorsState(null)
      setCachedNicknamesState(null)
      setCachedRecoveryState(null)
      return
    }
    let active = true
    async function check() {
      try {
        for (const delay of MFA_STATUS_RETRY_DELAYS_MS) {
          if (delay) await new Promise<void>((resolve) => setTimeout(resolve, delay))
          if (!active) return

          const { data, error } = await supabase.rpc('account_mfa_status')
          // PostgREST can briefly reject a newly issued session token.
          if (error?.code === 'PGRST303') continue
          if (error || !data || typeof data !== 'object' || Array.isArray(data)) throw error ?? new Error('Invalid MFA status')
          const { state, required } = data
          if ((state !== 'ready' && state !== 'verify' && state !== 'enroll') || typeof required !== 'boolean') {
            throw new Error('Invalid MFA status')
          }
          if (active && accountId) setResult({ accountId, status: { state, required } })
          return
        }
      } catch {
        // A failed check must leave the session gated.
      }
      if (active && accountId) setResult({ accountId, status: 'error' })
    }
    void check()
    return () => { active = false }
  }, [accountId, token, revision])

  useEffect(() => {
    if (!hasSupabase || !accountId || !status || status === 'error' || status.state !== 'ready') return
    if (cachedFactorsState?.accountId === accountId) return
    let active = true
    void Promise.resolve(supabase.auth.mfa.listFactors())
      .then((res) => {
        if (active && res?.data && !res.error) {
          setCachedFactorsState({ accountId, factors: res.data.totp })
        }
      })
      .catch(() => undefined)
    return () => { active = false }
  }, [accountId, status, cachedFactorsState?.accountId])

  async function handleMandatoryEnrollmentVerified() {
    try {
      const generated = await api<RegenerateRecoveryResponse>('/api/v1/me/mfa/recovery-codes/regenerate', {
        method: 'POST',
      })
      if (generated?.codes?.length) {
        setPendingRecoveryCodes(generated.codes)
        return
      }
    } catch {
      // If recovery code generation is unavailable, still allow entering the account after TOTP verification.
    }
    reload()
  }

  async function leave() {
    if (accountId) pendingEnrollments.delete(accountId)
    try {
      const { error } = await supabase.auth.signOut({ scope: 'local' })
      setSignOutError(Boolean(error))
    } catch {
      setSignOutError(true)
    }
  }

  if (hasSupabase && session && pendingRecoveryCodes) {
    return (
      <main className="mfa-screen">
        <section className="login-modal mfa-card mfa-card-wide" aria-labelledby="mfa-recovery-title">
          <span className="mfa-card-badge">
            <ShieldCheck aria-hidden="true" />
            {t('mfa.title')}
          </span>
          <MfaRecoveryCodesView
            codes={pendingRecoveryCodes}
            headingLevel={2}
            continueLabel={t('mfa.recoveryContinue')}
            onConfirmed={() => {
              setPendingRecoveryCodes(null)
              reload()
            }}
          />
        </section>
      </main>
    )
  }

  if (!hasSupabase || !session || (status && status !== 'error' && status.state === 'ready')) {
    return (
      <MfaSessionContext.Provider
        value={{
          required: status && status !== 'error' ? status.required : false,
          cachedFactors,
          setCachedFactors: (factors) => {
            if (!accountId) return
            if (factors === null) setCachedFactorsState(null)
            else setCachedFactorsState({ accountId, factors })
          },
          cachedNicknames,
          setCachedNicknames: (nextNicknames) => {
            if (!accountId) return
            setCachedNicknamesState({ accountId, nicknames: nextNicknames })
          },
          cachedRecoveryStatus,
          setCachedRecoveryStatus: (nextStatus) => {
            if (!accountId) return
            setCachedRecoveryState({ accountId, status: nextStatus })
          },
        }}
      >
        {children}
      </MfaSessionContext.Provider>
    )
  }

  if (!status) {
    return (
      <main className="mfa-screen">
        <p className="mfa-loading mfa-session-loading" role="status">
          <LoaderCircle aria-hidden="true" className="spin" />
          {t('mfa.sessionLoading')}
        </p>
      </main>
    )
  }

  const enrollmentRequired = status !== 'error' && status.state === 'enroll'
  return (
    <main className="mfa-screen">
      <section className={`login-modal mfa-card ${enrollmentRequired ? 'mfa-card-wide' : ''}`} aria-labelledby="mfa-title">
        <span className="mfa-card-badge">
          <ShieldCheck aria-hidden="true" />
          {t(enrollmentRequired ? 'mfa.adminRequiredBadge' : 'mfa.title')}
        </span>
        <h1 id="mfa-title">{t(enrollmentRequired ? 'mfa.adminTitle' : 'mfa.title')}</h1>
        {status === 'error' ? (
          <>
            <p className="mfa-error" role="alert">{t('mfa.statusError')}</p>
            <Button type="button" onClick={reload}>{t('mfa.retry')}</Button>
          </>
        ) : enrollmentRequired ? (
          <>
            <p>{t('mfa.adminIntro')}</p>
            <MfaEnrollment onVerified={handleMandatoryEnrollmentVerified} />
          </>
        ) : (
          <>
            <p>{t('mfa.challengeIntro')}</p>
            <MfaChallenge onVerified={reload} />
          </>
        )}
        {signOutError && <p className="mfa-error" role="alert">{t('mfa.signOutError')}</p>}
        <button className="auth-switch" type="button" onClick={() => void leave()}>{t('mfa.signOut')}</button>
      </section>
    </main>
  )
}

export function MfaSettings() {
  const { t } = useTranslation()
  const { session } = useAuth()
  const enabled = hasSupabase && Boolean(session)
  const {
    required,
    cachedFactors,
    setCachedFactors,
    cachedNicknames,
    setCachedNicknames,
    cachedRecoveryStatus,
    setCachedRecoveryStatus,
  } = useContext(MfaSessionContext)
  const { factors, nicknames, setNicknameLocal, state, reload } = useTotpFactors(
    enabled,
    cachedFactors,
    cachedNicknames,
    (nextFactors, nextNicknames) => {
      setCachedFactors(nextFactors)
      setCachedNicknames(nextNicknames)
    },
  )
  const [adding, setAdding] = useState(false)
  const [removingId, setRemovingId] = useState<string | null>(null)
  const [renamingId, setRenamingId] = useState<string | null>(null)
  const [renameDraft, setRenameDraft] = useState('')
  const [renameBusy, setRenameBusy] = useState(false)
  const [renameError, setRenameError] = useState('')
  const [busy, setBusy] = useState(false)
  const [message, setMessage] = useState('')
  const [error, setError] = useState('')

  const [recoveryStatus, setRecoveryStatus] = useState<RecoveryStatus | null>(() => cachedRecoveryStatus)
  const [confirmRegenerate, setConfirmRegenerate] = useState(false)
  const [regenerating, setRegenerating] = useState(false)
  const [recoveryError, setRecoveryError] = useState('')
  const [freshCodes, setFreshCodes] = useState<string[] | null>(null)

  const canAddMore = factors.length < MAX_TOTP_FACTORS

  useEffect(() => {
    if (!enabled || state !== 'ready' || factors.length === 0) {
      if (state === 'ready' && factors.length === 0) {
        setRecoveryStatus(null)
        setCachedRecoveryStatus(null)
      }
      return
    }
    let active = true
    void api<RecoveryStatus>('/api/v1/me/mfa/recovery-codes')
      .then((data) => {
        if (active) {
          setRecoveryStatus(data)
          setCachedRecoveryStatus(data)
        }
      })
      .catch(() => { if (active && !cachedRecoveryStatus) setRecoveryStatus(null) })
    return () => { active = false }
  }, [enabled, state, factors.length])

  if (!enabled) return null

  async function regenerateCodes() {
    setRegenerating(true)
    setRecoveryError('')
    setMessage('')
    try {
      const response = await api<RegenerateRecoveryResponse>('/api/v1/me/mfa/recovery-codes/regenerate', {
        method: 'POST',
      })
      setConfirmRegenerate(false)
      const nextRecovery = {
        total: response.total,
        remaining: response.remaining,
        used: response.used,
        created_at: response.created_at,
      }
      setRecoveryStatus(nextRecovery)
      setCachedRecoveryStatus(nextRecovery)
      setFreshCodes(response.codes)
    } catch (err) {
      setRecoveryError(err instanceof Error ? err.message : t('mfa.recoveryGenerateError'))
    } finally {
      setRegenerating(false)
    }
  }

  async function handleEnrollmentVerified() {
    const isFirstFactor = factors.length === 0
    setAdding(false)
    reload()
    if (isFirstFactor) {
      try {
        const response = await api<RegenerateRecoveryResponse>('/api/v1/me/mfa/recovery-codes/regenerate', {
          method: 'POST',
        })
        const nextRecovery = {
          total: response.total,
          remaining: response.remaining,
          used: response.used,
          created_at: response.created_at,
        }
        setRecoveryStatus(nextRecovery)
        setCachedRecoveryStatus(nextRecovery)
        setFreshCodes(response.codes)
        return
      } catch {
        // Fallback to normal success message if recovery codes could not be generated automatically.
      }
    }
    setMessage(t(isFirstFactor ? 'mfa.added' : 'mfa.backupAdded'))
  }

  async function saveNickname(event: FormEvent<HTMLFormElement>, factorId: string) {
    event.preventDefault()
    setRenameBusy(true)
    setRenameError('')
    setMessage('')
    try {
      const response = await api<{ factor_id: string; nickname: string | null }>(
        `/api/v1/me/mfa/factors/${factorId}/nickname`,
        { method: 'PUT', body: JSON.stringify({ nickname: renameDraft.trim() }) },
      )
      setNicknameLocal(factorId, response.nickname)
      setRenamingId(null)
      setMessage(t('mfa.nicknameSaved'))
    } catch (err) {
      setRenameError(err instanceof Error ? err.message : t('mfa.nicknameError'))
    } finally {
      setRenameBusy(false)
    }
  }

  async function remove(factorId: string) {
    setBusy(true)
    setError('')
    setMessage('')
    try {
      const { error: removalError } = await supabase.auth.mfa.unenroll({ factorId })
      if (removalError && removalError.code !== 'mfa_factor_not_found') throw removalError
      void api(`/api/v1/me/mfa/factors/${factorId}/nickname`, { method: 'DELETE' }).catch(() => undefined)
      setNicknameLocal(factorId, null)
      setRemovingId(null)
      setMessage(t('mfa.removed'))
      reload()
    } catch {
      setError(t('mfa.removeError'))
    } finally {
      setBusy(false)
    }
  }

  const showPromoHero = state === 'ready' && factors.length === 0 && !adding && !freshCodes

  return (
    <section className="account-identity mfa-settings" aria-labelledby="account-mfa-title">
      {showPromoHero ? (
        <div className="mfa-promo">
          <div className="mfa-promo-top">
            <div className="mfa-promo-title-wrap">
              <span className="mfa-recommended-pill">
                <Sparkles aria-hidden="true" />
                {t('mfa.recommendedBadge')}
              </span>
              <h2 id="account-mfa-title">{t('mfa.promoTitle')}</h2>
              <p>{t('mfa.settingsIntro')}</p>
            </div>
            <button
              className="mfa-promo-cta"
              type="button"
              onClick={() => { setMessage(''); setAdding(true) }}
            >
              <ShieldCheck aria-hidden="true" />
              {t('mfa.add')}
            </button>
          </div>
          <ul className="mfa-promo-highlights">
            <li>
              <Smartphone aria-hidden="true" />
              <span>{t('mfa.highlightApps')}</span>
            </li>
            <li>
              <ShieldCheck aria-hidden="true" />
              <span>{t('mfa.highlightDual')}</span>
            </li>
            <li>
              <KeyRound aria-hidden="true" />
              <span>{t('mfa.highlightRecovery')}</span>
            </li>
          </ul>
          {message && <p className="mfa-status" role="status">{message}</p>}
        </div>
      ) : (
        <div className="mfa-settings-body">
          <div className="mfa-settings-head">
            <div>
              {state === 'ready' && (
                <div className="mfa-settings-badges">
                  {factors.length > 0 ? (
                    <span className="mfa-pill mfa-pill-active">
                      <ShieldCheck aria-hidden="true" />
                      {t('mfa.activeBadge')}
                    </span>
                  ) : (
                    <span className="mfa-pill mfa-pill-warn">
                      <ShieldAlert aria-hidden="true" />
                      {t('mfa.recommendedBadge')}
                    </span>
                  )}
                  <span className="mfa-pill">
                    {t('mfa.slotCount', { count: factors.length, max: MAX_TOTP_FACTORS })}
                  </span>
                </div>
              )}
              <h2 id="account-mfa-title">{t('mfa.title')}</h2>
              <p>{t(required ? 'mfa.adminSettings' : 'mfa.settingsIntro')}</p>
            </div>
            {state === 'ready' && !adding && !removingId && !freshCodes && canAddMore && (
              <button
                className="login-button"
                type="button"
                onClick={() => { setMessage(''); setConfirmRegenerate(false); setAdding(true) }}
              >
                <Plus aria-hidden="true" />
                {t(factors.length ? 'mfa.addBackup' : 'mfa.add')}
              </button>
            )}
          </div>

          {state === 'loading' && (
            <p className="mfa-loading" role="status">
              <LoaderCircle aria-hidden="true" className="spin" />
              {t('mfa.loading')}
            </p>
          )}
          {state === 'error' && (
            <div className="mfa-actions">
              <p className="mfa-error" role="alert">{t('mfa.loadFactorsError')}</p>
              <Button type="button" onClick={reload}>{t('mfa.retry')}</Button>
            </div>
          )}
          {message && <p className="mfa-status" role="status">{message}</p>}

          {freshCodes && (
            <MfaRecoveryCodesView
              codes={freshCodes}
              continueLabel={t('mfa.recoveryDone')}
              onConfirmed={() => {
                setFreshCodes(null)
                setMessage(t('mfa.recoverySavedStatus'))
              }}
            />
          )}

          {state === 'ready' && factors.length > 0 && (
            <ul className="mfa-factors">
              {factors.map((factor, index) => {
                const displayName = nicknames[factor.id] || factor.friendly_name || t('mfa.factorName', { count: index + 1 })
                return (
                  <li key={factor.id}>
                    <div className="mfa-factor-row">
                      <div className="mfa-factor-left">
                        <span className="mfa-factor-icon" aria-hidden="true">
                          <Smartphone />
                        </span>
                        <div className="mfa-factor-meta">
                          <strong>{displayName}</strong>
                          <small>{required && factors.length === 1 ? t('mfa.adminLastFactorNote') : t('mfa.factorKind')}</small>
                        </div>
                      </div>
                      {!adding && !removingId && !renamingId && !freshCodes && (
                        <div className="mfa-factor-actions">
                          <button
                            className="login-button"
                            type="button"
                            onClick={() => {
                              setRenameError('')
                              setConfirmRegenerate(false)
                              setRenameDraft(nicknames[factor.id] || factor.friendly_name || '')
                              setRenamingId(factor.id)
                            }}
                          >
                            <Pencil aria-hidden="true" />
                            {t('mfa.rename')}
                          </button>
                          {(!required || factors.length > 1) && (
                            <button
                              className="login-button"
                              type="button"
                              onClick={() => { setError(''); setConfirmRegenerate(false); setRemovingId(factor.id) }}
                            >
                              <Trash2 aria-hidden="true" />
                              {t('mfa.remove')}
                            </button>
                          )}
                        </div>
                      )}
                    </div>
                    {renamingId === factor.id && (
                      <form className="mfa-rename-form" onSubmit={(event) => void saveNickname(event, factor.id)}>
                        <label className="email-field mfa-code-label">
                          {t('mfa.nicknameLabel')}
                          <input
                            type="text"
                            maxLength={60}
                            autoComplete="off"
                            autoFocus
                            placeholder={t('mfa.nicknamePlaceholder')}
                            value={renameDraft}
                            disabled={renameBusy}
                            onChange={(event) => setRenameDraft(event.target.value)}
                          />
                        </label>
                        {renameError && <p className="mfa-error" role="alert">{renameError}</p>}
                        <div className="mfa-actions">
                          <Button type="submit" disabled={renameBusy}>
                            {renameBusy && <LoaderCircle aria-hidden="true" className="spin" />}
                            {t('mfa.saveNickname')}
                          </Button>
                          <button
                            type="button"
                            className="login-button"
                            disabled={renameBusy}
                            onClick={() => { setRenameError(''); setRenamingId(null) }}
                          >
                            {t('mfa.cancel')}
                          </button>
                        </div>
                      </form>
                    )}
                    {removingId === factor.id && (
                      <div className="mfa-remove">
                        <p>{t(factors.length === 1 ? 'mfa.removeLastConfirm' : 'mfa.removeConfirm')}</p>
                        {error && <p className="mfa-error" role="alert">{error}</p>}
                        <div className="mfa-actions">
                          <Button type="button" disabled={busy} onClick={() => void remove(factor.id)}>
                            {busy && <LoaderCircle aria-hidden="true" className="spin" />}
                            {t('mfa.confirmRemove')}
                          </Button>
                          <button
                            type="button"
                            className="login-button"
                            disabled={busy}
                            onClick={() => { setError(''); setRemovingId(null) }}
                          >
                            {t('mfa.cancel')}
                          </button>
                        </div>
                      </div>
                    )}
                  </li>
                )
              })}
            </ul>
          )}

          {state === 'ready' && factors.length === 1 && !adding && !removingId && !freshCodes && (
            <div className="mfa-backup-tip">
              <div>
                <strong>{t('mfa.secondMfaTitle')}</strong>
                <p>{t('mfa.secondMfaCopy')}</p>
              </div>
              <button
                className="login-button"
                type="button"
                onClick={() => { setMessage(''); setConfirmRegenerate(false); setAdding(true) }}
              >
                <Plus aria-hidden="true" />
                {t('mfa.addBackup')}
              </button>
            </div>
          )}

          {adding && (
            <div className="mfa-enrollment-box">
              <MfaEnrollment
                onCancel={() => setAdding(false)}
                onVerified={handleEnrollmentVerified}
              />
            </div>
          )}

          {state === 'ready' && factors.length > 0 && !freshCodes && (
            <div className="mfa-recovery-panel">
              <div className="mfa-recovery-panel-head">
                <div>
                  <h3>
                    <KeyRound aria-hidden="true" />
                    {t('mfa.recoveryTitle')}
                  </h3>
                  <p>{t('mfa.recoveryCopy')}</p>
                </div>
                <div className="mfa-actions">
                  {recoveryStatus && (
                    <span className={`mfa-pill ${
                      recoveryStatus.remaining >= 4 ? 'mfa-pill-active'
                        : recoveryStatus.remaining > 0 ? 'mfa-pill-warn'
                        : 'mfa-pill-danger'
                    }`}>
                      {recoveryStatus.total > 0
                        ? t('mfa.recoveryRemaining', { remaining: recoveryStatus.remaining, total: recoveryStatus.total })
                        : t('mfa.recoveryNone')}
                    </span>
                  )}
                  {!confirmRegenerate && !adding && (
                    <button
                      className="login-button"
                      type="button"
                      disabled={regenerating}
                      onClick={() => { setRecoveryError(''); setConfirmRegenerate(true) }}
                    >
                      <RefreshCw aria-hidden="true" />
                      {t(recoveryStatus?.total ? 'mfa.recoveryRegenerate' : 'mfa.recoveryGenerate')}
                    </button>
                  )}
                </div>
              </div>
              {recoveryError && <p className="mfa-error" role="alert">{recoveryError}</p>}
              {confirmRegenerate && (
                <div className="mfa-remove">
                  <p>{t(recoveryStatus?.total ? 'mfa.recoveryRegenerateConfirm' : 'mfa.recoveryGenerateConfirm')}</p>
                  <div className="mfa-actions">
                    <Button type="button" disabled={regenerating} onClick={() => void regenerateCodes()}>
                      {regenerating && <LoaderCircle aria-hidden="true" className="spin" />}
                      {t(recoveryStatus?.total ? 'mfa.recoveryConfirmRegenerate' : 'mfa.recoveryGenerate')}
                    </Button>
                    <button
                      type="button"
                      className="login-button"
                      disabled={regenerating}
                      onClick={() => { setRecoveryError(''); setConfirmRegenerate(false) }}
                    >
                      {t('mfa.cancel')}
                    </button>
                  </div>
                </div>
              )}
            </div>
          )}
        </div>
      )}
    </section>
  )
}
