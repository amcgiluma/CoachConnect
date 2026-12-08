import { useEffect, useRef, useState, type FormEvent } from 'react'
import { Apple, Chrome, LoaderCircle, MailCheck, ShieldAlert, X } from 'lucide-react'
import { useTranslation } from 'react-i18next'
import { toast } from 'sonner'
import { hasSupabase, supabase } from '../lib/supabase'
import { Button } from './ui/button'

export type AuthModalMode = 'sign-in' | 'sign-up' | 'forgot' | 'reset' | 'suspended'

export function AuthModal({
  onClose,
  onHelp,
  initiallySuspended = false,
  initialMode,
  initialNotice = '',
  recoveryEmail = '',
  onRecoveryComplete,
}: {
  onClose: () => void
  onHelp: () => void
  initiallySuspended?: boolean
  initialMode?: AuthModalMode
  initialNotice?: string
  recoveryEmail?: string
  onRecoveryComplete?: () => void
}) {
  const { t, i18n } = useTranslation()
  const resolvedInitialMode: AuthModalMode = initialMode ?? (initiallySuspended ? 'suspended' : 'sign-in')
  const [mode, setMode] = useState<AuthModalMode>(resolvedInitialMode)
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [newPassword, setNewPassword] = useState('')
  const [confirmPassword, setConfirmPassword] = useState('')
  const [name, setName] = useState('')
  const [busy, setBusy] = useState(false)
  const [resetSent, setResetSent] = useState(false)
  const [formError, setFormError] = useState(initialNotice)
  const [feedbackTone, setFeedbackTone] = useState<'error' | 'warning'>('error')
  const [showSupportHint, setShowSupportHint] = useState(false)
  const focusHeading = useRef<HTMLHeadingElement>(null)

  useEffect(() => {
    if (mode === 'suspended' || mode === 'forgot' || mode === 'reset' || resetSent) {
      focusHeading.current?.focus()
    }
  }, [mode, resetSent])

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') onClose()
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [onClose])

  const switchMode = (next: AuthModalMode) => {
    setMode(next)
    setResetSent(false)
    setFormError('')
    setFeedbackTone('error')
    setShowSupportHint(false)
  }

  const submitAuth = async (event: FormEvent) => {
    event.preventDefault()
    if (!hasSupabase) return toast.error(t('auth.missingSupabase'))
    setFormError('')
    setBusy(true)
    const creating = mode === 'sign-up'
    const result = creating
      ? await supabase.auth.signUp({
        email: email.trim(),
        password,
        options: {
          emailRedirectTo: window.location.origin,
          data: { full_name: name, locale: 'es' },
        },
      })
      : await supabase.auth.signInWithPassword({ email: email.trim(), password })
    setBusy(false)
    if (result.error?.code === 'user_banned') {
      switchMode('suspended')
      return
    }
    if (result.error) {
      setFormError(result.error.message)
      return toast.error(result.error.message)
    }
    if (creating && !result.data.session) toast.success(t('auth.confirmAccountToast'))
    else toast.success(t('auth.signedInToast'))
    onClose()
  }

  const submitForgot = async (event: FormEvent) => {
    event.preventDefault()
    if (!hasSupabase) {
      setFeedbackTone('error')
      setShowSupportHint(false)
      setFormError(t('auth.missingSupabase'))
      return
    }
    const targetEmail = email.trim()
    setFormError('')
    setFeedbackTone('error')
    setShowSupportHint(false)
    setBusy(true)
    const language = i18n.resolvedLanguage === 'en' ? 'en' : 'es'
    const redirectTo = new URL('/', window.location.origin)
    redirectTo.searchParams.set('recovery-language', language)
    const { error } = await supabase.auth.resetPasswordForEmail(targetEmail, {
      redirectTo: redirectTo.href,
    })
    setBusy(false)
    if (error?.code === 'user_banned') {
      switchMode('suspended')
      return
    }
    if (error) {
      const isCooldown = /\b\d+\s*seconds?\b/i.test(error.message)
      const isEmailQuota = error.code === 'over_email_send_rate_limit' || (error.status === 429 && !isCooldown)
      if (isCooldown) {
        setFeedbackTone('warning')
        setShowSupportHint(false)
        setFormError(t('auth.recoveryCooldown'))
      } else if (isEmailQuota) {
        setFeedbackTone('warning')
        setShowSupportHint(true)
        setFormError(t('auth.recoveryServiceLimit'))
      } else {
        setFeedbackTone('error')
        setShowSupportHint(false)
        setFormError(error.message)
      }
      return
    }
    setEmail(targetEmail)
    setResetSent(true)
  }

  const submitResetPassword = async (event: FormEvent) => {
    event.preventDefault()
    if (!hasSupabase) {
      setFeedbackTone('error')
      setFormError(t('auth.missingSupabase'))
      return
    }
    if (newPassword.length < 8) {
      setFeedbackTone('error')
      setFormError(t('auth.passwordTooShort'))
      return
    }
    if (newPassword !== confirmPassword) {
      setFeedbackTone('error')
      setFormError(t('auth.passwordsMismatch'))
      return
    }
    setFormError('')
    setFeedbackTone('error')
    setBusy(true)
    const { error } = await supabase.auth.updateUser({ password: newPassword })
    setBusy(false)
    if (error) {
      const message = error.code === 'same_password'
        ? t('auth.samePasswordError')
        : error.message || t('auth.updatePasswordError')
      setFormError(message)
      return
    }
    toast.success(t('auth.passwordUpdated'))
    onRecoveryComplete?.()
    onClose()
  }

  const oauth = async (provider: 'google' | 'apple') => {
    if (!hasSupabase) return toast.error(t('auth.missingSupabase'))
    const { error } = await supabase.auth.signInWithOAuth({ provider, options: { redirectTo: window.location.origin } })
    if (error?.code === 'user_banned') switchMode('suspended')
    else if (error) toast.error(error.message)
  }

  const panelKey = mode === 'forgot' && resetSent ? 'forgot-sent' : mode

  return <div className="modal-backdrop" role="presentation" onMouseDown={(event) => event.target === event.currentTarget && onClose()}>
    <section className="login-modal" role="dialog" aria-modal="true" aria-labelledby="auth-title">
      <button type="button" className="modal-close" onClick={onClose} aria-label={t('auth.close')}><X /></button>
      {mode === 'suspended' ? <div key={panelKey} className="auth-panel auth-suspension">
        <ShieldAlert className="auth-suspension-icon" aria-hidden="true" />
        <div className="auth-panel-header">
          <h2 id="auth-title" ref={focusHeading} tabIndex={-1}>{t('auth.suspendedTitle')}</h2>
          <p className="auth-helper">{t('auth.suspendedHelp')}</p>
        </div>
        <Button type="button" className="full-button" onClick={onHelp}>{t('auth.contactSupport')}</Button>
      </div> : mode === 'forgot' && resetSent ? <div key={panelKey} className="auth-panel auth-recovery-sent">
        <MailCheck className="auth-recovery-icon" aria-hidden="true" />
        <div className="auth-panel-header">
          <h2 id="auth-title" ref={focusHeading} tabIndex={-1}>{t('auth.recoverySentTitle')}</h2>
          <p className="auth-helper">{t('auth.recoverySentHelp', { email })}</p>
        </div>
        <div className="auth-panel-actions">
          <Button type="button" className="full-button" onClick={() => switchMode('sign-in')}>{t('auth.backToLogin')}</Button>
          <button type="button" className="auth-switch" onClick={() => { setResetSent(false); setFormError('') }}>{t('auth.sendAnotherLink')}</button>
        </div>
      </div> : mode === 'forgot' ? <div key={panelKey} className="auth-panel">
        <div className="auth-panel-header">
          <p className="eyebrow">{t('auth.space')}</p>
          <h2 id="auth-title" ref={focusHeading} tabIndex={-1}>{t('auth.forgotTitle')}</h2>
          <p className="auth-helper">{t('auth.forgotHelp')}</p>
        </div>
        {formError && <div className={`auth-feedback auth-feedback-${feedbackTone}`} role="alert">
          <p>{formError}</p>
          {showSupportHint && <button type="button" className="auth-feedback-action" onClick={onHelp}>{t('auth.contactSupport')}</button>}
        </div>}
        <form className="auth-form" onSubmit={submitForgot}>
          <label className="email-field">Email<input required type="email" autoComplete="email" value={email} onChange={(event) => setEmail(event.target.value)} /></label>
          <Button className="full-button" type="submit" disabled={busy}>{busy && <LoaderCircle className="spin" />} {t('auth.sendRecovery')}</Button>
        </form>
        <button type="button" className="auth-switch" onClick={() => switchMode('sign-in')}>{t('auth.backToLogin')}</button>
      </div> : mode === 'reset' ? <div key={panelKey} className="auth-panel">
        <div className="auth-panel-header">
          <p className="eyebrow">{t('auth.space')}</p>
          <h2 id="auth-title" ref={focusHeading} tabIndex={-1}>{t('auth.resetTitle')}</h2>
          <p className="auth-helper">{recoveryEmail ? t('auth.resetHelpForEmail', { email: recoveryEmail }) : t('auth.resetHelp')}</p>
        </div>
        {formError && <div className={`auth-feedback auth-feedback-${feedbackTone}`} role="alert">
          <p>{formError}</p>
          {showSupportHint && <button type="button" className="auth-feedback-action" onClick={onHelp}>{t('auth.contactSupport')}</button>}
        </div>}
        <form className="auth-form" onSubmit={submitResetPassword}>
          <div className="auth-field-group">
            <label className="email-field">{t('auth.newPassword')}<input required minLength={8} type="password" autoComplete="new-password" value={newPassword} onChange={(event) => setNewPassword(event.target.value)} /></label>
            <p className="auth-field-hint">{t('auth.passwordHint')}</p>
          </div>
          <label className="email-field">{t('auth.confirmPassword')}<input required minLength={8} type="password" autoComplete="new-password" value={confirmPassword} onChange={(event) => setConfirmPassword(event.target.value)} /></label>
          <Button className="full-button" type="submit" disabled={busy}>{busy && <LoaderCircle className="spin" />} {t('auth.updatePassword')}</Button>
        </form>
      </div> : <div key={panelKey} className="auth-panel">
        <div className="auth-panel-header">
          <p className="eyebrow">{t('auth.space')}</p>
          <h2 id="auth-title">{mode === 'sign-up' ? t('auth.createTitle') : t('auth.loginTitle')}</h2>
        </div>
        <div className="auth-oauth-group">
          <button type="button" className="oauth-button" onClick={() => oauth('google')}><Chrome /> {t('auth.google')}</button>
          <button type="button" className="oauth-button" onClick={() => oauth('apple')}><Apple /> {t('auth.apple')}</button>
        </div>
        <div className="or-divider">{t('auth.orEmail')}</div>
        {formError && <div className={`auth-feedback auth-feedback-${feedbackTone}`} role="alert">
          <p>{formError}</p>
          {showSupportHint && <button type="button" className="auth-feedback-action" onClick={onHelp}>{t('auth.contactSupport')}</button>}
        </div>}
        <form className="auth-form" onSubmit={submitAuth}>
          {mode === 'sign-up' && <label className="email-field">{t('auth.name')}<input required autoComplete="name" value={name} onChange={(event) => setName(event.target.value)} /></label>}
          <label className="email-field">Email<input required type="email" autoComplete="email" value={email} onChange={(event) => setEmail(event.target.value)} /></label>
          <div className="auth-field-group">
            <label className="email-field">{t('auth.password')}<input required minLength={8} type="password" autoComplete={mode === 'sign-up' ? 'new-password' : 'current-password'} value={password} onChange={(event) => setPassword(event.target.value)} /></label>
            {mode === 'sign-in' && <button type="button" className="auth-forgot-link" onClick={() => switchMode('forgot')}>{t('auth.forgotPassword')}</button>}
          </div>
          <Button className="full-button" type="submit" disabled={busy}>{busy && <LoaderCircle className="spin" />} {mode === 'sign-up' ? t('auth.create') : t('auth.login')}</Button>
        </form>
        <button type="button" className="auth-switch" onClick={() => switchMode(mode === 'sign-up' ? 'sign-in' : 'sign-up')}>{mode === 'sign-up' ? t('auth.haveAccount') : t('auth.createAccountSwitch')}</button>
        <p className="modal-legal">{t('auth.legal')}</p>
      </div>}
    </section>
  </div>
}
