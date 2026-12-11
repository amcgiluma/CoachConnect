import { useEffect, useRef, useState, type FormEvent } from 'react'
import { Chrome, LoaderCircle, X } from 'lucide-react'
import { IconGift } from '@tabler/icons-react'
import { useTranslation } from 'react-i18next'
import { toast } from 'sonner'
import { hasSupabase, supabase } from '../lib/supabase'
import { clearAuthReturn } from '../lib/authReturn'
import {
  clearAllPendingReferrals,
  clearManualReferralCode,
  normalizeReferralCodeInput,
  readStoredLinkReferral,
  readStoredManualReferral,
  saveManualReferralCode,
  validateReferralCode,
} from '../lib/referrals'
import { Button } from './ui/button'

export type AuthModalMode = 'sign-in' | 'sign-up' | 'forgot' | 'reset' | 'suspended'
export type AuthNoticeKind = 'confirmation-expired' | 'link-expired' | 'recovery-expired' | null

export function AuthModal({
  onClose,
  onHelp,
  initiallySuspended = false,
  initialMode,
  initialNotice = '',
  initialNoticeKind = null,
  recoveryEmail = '',
  onRecoveryComplete,
  onOAuthStart,
}: {
  onClose: () => void
  onHelp: () => void
  initiallySuspended?: boolean
  initialMode?: AuthModalMode
  initialNotice?: string
  initialNoticeKind?: AuthNoticeKind
  recoveryEmail?: string
  onRecoveryComplete?: () => void
  onOAuthStart?: () => void
}) {
  const { t, i18n } = useTranslation()
  const resolvedInitialMode: AuthModalMode = initialMode ?? (initiallySuspended ? 'suspended' : 'sign-in')
  const [mode, setMode] = useState<AuthModalMode>(resolvedInitialMode)
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [newPassword, setNewPassword] = useState('')
  const [confirmPassword, setConfirmPassword] = useState('')
  const [name, setName] = useState('')
  const [detectedLinkReferral, setDetectedLinkReferral] = useState(() => readStoredLinkReferral())
  const [manualReferralInput, setManualReferralInput] = useState(() => readStoredManualReferral()?.code ?? '')
  const [referralEditorOpen, setReferralEditorOpen] = useState(() => Boolean(readStoredManualReferral()?.code))
  const [busy, setBusy] = useState(false)
  const [resendingConfirmation, setResendingConfirmation] = useState(false)
  const [resetSent, setResetSent] = useState(false)
  const [formError, setFormError] = useState(initialNotice)
  const [feedbackTone, setFeedbackTone] = useState<'error' | 'warning'>(
    initialNoticeKind === 'confirmation-expired' || initialNoticeKind === 'link-expired' ? 'warning' : 'error',
  )
  const [showResendConfirmation, setShowResendConfirmation] = useState(
    initialNoticeKind === 'confirmation-expired' || initialNoticeKind === 'link-expired',
  )
  const [showSupportHint, setShowSupportHint] = useState(false)
  const focusHeading = useRef<HTMLHeadingElement>(null)
  const emailInputRef = useRef<HTMLInputElement>(null)

  useEffect(() => {
    if (mode === 'suspended' || mode === 'forgot' || mode === 'reset' || resetSent || Boolean(initialNotice)) {
      focusHeading.current?.focus()
    }
  }, [mode, resetSent, initialNotice])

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
    setShowResendConfirmation(false)
    setShowSupportHint(false)
  }

  const buildSignupRedirect = () => {
    const language = i18n.resolvedLanguage === 'en' ? 'en' : 'es'
    const redirectTo = new URL('/', window.location.origin)
    redirectTo.searchParams.set('auth-flow', 'signup')
    redirectTo.searchParams.set('signup-language', language)
    return { language, href: redirectTo.href }
  }

  const resendConfirmationEmail = async () => {
    if (!hasSupabase) {
      setFeedbackTone('error')
      setFormError(t('auth.missingSupabase'))
      return
    }
    const targetEmail = email.trim()
    if (!targetEmail) {
      setFeedbackTone('warning')
      setFormError(t('auth.resendConfirmationNeedEmail'))
      emailInputRef.current?.focus()
      return
    }
    setResendingConfirmation(true)
    const { href } = buildSignupRedirect()
    const { error } = await supabase.auth.resend({
      type: 'signup',
      email: targetEmail,
      options: { emailRedirectTo: href },
    })
    setResendingConfirmation(false)
    if (error) {
      const isCooldown = /\b\d+\s*seconds?\b/i.test(error.message)
      const isEmailQuota = error.code === 'over_email_send_rate_limit' || (error.status === 429 && !isCooldown)
      setFeedbackTone(isCooldown || isEmailQuota ? 'warning' : 'error')
      setShowSupportHint(isEmailQuota)
      setFormError(
        isCooldown
          ? t('auth.recoveryCooldown')
          : isEmailQuota
            ? t('auth.recoveryServiceLimit')
            : error.message || t('auth.resendConfirmationError'),
      )
      return
    }
    setFormError('')
    setShowResendConfirmation(false)
    toast.success(t('auth.resendConfirmationSent'))
  }

  const resolveAndValidateReferralForAuth = async (
    validateLinkReferral: boolean,
  ): Promise<
    | { ok: true; referral: { code: string; source: 'manual' | 'link'; landingPath: string; landingKind: string; referrerProgram?: 'client' | 'coach' } | null }
    | { ok: false; message: string }
  > => {
    const trimmed = manualReferralInput.trim()
    if (trimmed) {
      const normalized = normalizeReferralCodeInput(trimmed)
      if (!normalized) {
        clearManualReferralCode()
        return { ok: false, message: t('auth.referralInvalid') }
      }
      try {
        const check = await validateReferralCode(normalized)
        if (!check.valid || !check.code) {
          clearManualReferralCode()
          return { ok: false, message: t('auth.referralInvalid') }
        }
        const saved = saveManualReferralCode(check.code, `${window.location.pathname}${window.location.search}`)
        if (!saved) return { ok: false, message: t('auth.referralInvalid') }
        return {
          ok: true,
          referral: { code: saved.code, source: 'manual', landingPath: saved.landingPath, landingKind: saved.landingKind },
        }
      } catch {
        return { ok: false, message: t('auth.referralCheckError') }
      }
    }

    clearManualReferralCode()
    if (!referralEditorOpen && detectedLinkReferral) {
      if (validateLinkReferral) {
        try {
          const check = await validateReferralCode(detectedLinkReferral.code)
          if (!check.valid || !check.code) {
            clearAllPendingReferrals()
            setDetectedLinkReferral(null)
            setManualReferralInput(detectedLinkReferral.code)
            setReferralEditorOpen(true)
            return { ok: false, message: t('auth.referralInvalid') }
          }
        } catch {
          return { ok: false, message: t('auth.referralCheckError') }
        }
      }
      return {
        ok: true,
        referral: {
          code: detectedLinkReferral.code,
          source: 'link',
          landingPath: detectedLinkReferral.landingPath,
          landingKind: detectedLinkReferral.landingKind,
          ...(detectedLinkReferral.referrerProgram ? { referrerProgram: detectedLinkReferral.referrerProgram } : {}),
        },
      }
    }
    return { ok: true, referral: null }
  }

  const submitAuth = async (event: FormEvent) => {
    event.preventDefault()
    if (!hasSupabase) return toast.error(t('auth.missingSupabase'))
    setFormError('')
    const creating = mode === 'sign-up'
    setBusy(true)
    const referralResult = await resolveAndValidateReferralForAuth(creating)
    if (!referralResult.ok) {
      setBusy(false)
      setFeedbackTone('error')
      setFormError(referralResult.message)
      return
    }
    const referral = referralResult.referral
    const { language: signupLanguage, href: signupRedirectHref } = buildSignupRedirect()
    const signUpMetadata: Record<string, string> = {
      full_name: name,
      locale: signupLanguage,
      ...(referral ? {
        referral_code: referral.code,
        referral_source: referral.source,
        referral_landing_path: referral.landingPath,
        referral_landing_kind: referral.landingKind,
        ...(referral.referrerProgram ? { referral_referrer_program: referral.referrerProgram } : {}),
      } : {}),
    }
    const result = creating
      ? await supabase.auth.signUp({
        email: email.trim(),
        password,
        options: {
          emailRedirectTo: signupRedirectHref,
          data: signUpMetadata,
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
    if (creating && !result.data.session) {
      toast.success(
        referral
          ? t('auth.confirmAccountWithCodeToast', { code: referral.code })
          : t('auth.confirmAccountToast'),
      )
    } else {
      toast.success(t('auth.signedInToast'))
    }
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

  const oauth = async (provider: 'google') => {
    if (!hasSupabase) return toast.error(t('auth.missingSupabase'))
    setFormError('')
    setBusy(true)
    const referralResult = await resolveAndValidateReferralForAuth(true)
    if (!referralResult.ok) {
      setBusy(false)
      setFeedbackTone('error')
      setFormError(referralResult.message)
      return
    }
    onOAuthStart?.()
    const { error } = await supabase.auth.signInWithOAuth({ provider, options: { redirectTo: window.location.origin } })
    setBusy(false)
    if (error) clearAuthReturn()
    if (error?.code === 'user_banned') switchMode('suspended')
    else if (error) toast.error(error.message)
  }

  const panelKey = mode === 'forgot' && resetSent ? 'forgot-sent' : mode

  return <div className="modal-backdrop" role="presentation" onMouseDown={(event) => event.target === event.currentTarget && onClose()}>
    <section className="login-modal" role="dialog" aria-modal="true" aria-labelledby="auth-title">
      <button type="button" className="modal-close" onClick={onClose} aria-label={t('auth.close')}><X /></button>
      {mode === 'suspended' ? <div key={panelKey} className="auth-panel auth-suspension">
        <div className="auth-panel-header">
          <h2 id="auth-title" ref={focusHeading} tabIndex={-1}>{t('auth.suspendedTitle')}</h2>
          <p className="auth-helper">{t('auth.suspendedHelp')}</p>
        </div>
        <Button type="button" className="full-button" onClick={onHelp}>{t('auth.contactSupport')}</Button>
      </div> : mode === 'forgot' && resetSent ? <div key={panelKey} className="auth-panel auth-recovery-sent">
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
          <h2 id="auth-title" ref={focusHeading} tabIndex={-1}>{t('auth.forgotTitle')}</h2>
        </div>
        {formError && <div className={`auth-feedback auth-feedback-${feedbackTone}`} role="alert">
          <p>{formError}</p>
          {showSupportHint && <button type="button" className="auth-feedback-action" onClick={onHelp}>{t('auth.contactSupport')}</button>}
        </div>}
        <form className="auth-form" onSubmit={submitForgot}>
          <label className="email-field">Email<input required type="email" autoComplete="email" value={email} onChange={(event) => setEmail(event.target.value)} /></label>
          <Button className="full-button" type="submit" disabled={busy}>{busy && <LoaderCircle className="spin" aria-hidden="true" />} {t('auth.sendRecovery')}</Button>
        </form>
        <button type="button" className="auth-switch" onClick={() => switchMode('sign-in')}>{t('auth.backToLogin')}</button>
      </div> : mode === 'reset' ? <div key={panelKey} className="auth-panel">
        <div className="auth-panel-header">
          <h2 id="auth-title" ref={focusHeading} tabIndex={-1}>{t('auth.resetTitle')}</h2>
          {recoveryEmail && <p className="auth-helper">{t('auth.resetHelpForEmail', { email: recoveryEmail })}</p>}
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
          <Button className="full-button" type="submit" disabled={busy}>{busy && <LoaderCircle className="spin" aria-hidden="true" />} {t('auth.updatePassword')}</Button>
        </form>
      </div> : <div key={panelKey} className="auth-panel">
        <div className="auth-panel-header">
          <h2 id="auth-title" ref={focusHeading} tabIndex={-1}>{mode === 'sign-up' ? t('auth.createTitle') : t('auth.loginTitle')}</h2>
        </div>
        <div className="auth-referral-box">
          {referralEditorOpen ? (
            <label className="email-field auth-referral-field">
              <span>{t('auth.referralLabel')}</span>
              <input
                type="text"
                autoCapitalize="characters"
                autoCorrect="off"
                spellCheck={false}
                maxLength={24}
                placeholder={t('auth.referralPlaceholder')}
                value={manualReferralInput}
                onChange={(event) => {
                  setManualReferralInput(event.target.value.toUpperCase())
                  if (formError) setFormError('')
                }}
              />
            </label>
          ) : detectedLinkReferral ? (
            <div className="auth-referral-pill">
              <IconGift size={15} stroke={1.9} aria-hidden="true" />
              <span>{t('auth.referralApplied', { code: detectedLinkReferral.code })}</span>
              <button
                type="button"
                className="auth-referral-change"
                onClick={() => setReferralEditorOpen(true)}
              >
                {t('auth.referralChange')}
              </button>
            </div>
          ) : (
            <button
              type="button"
              className="auth-referral-toggle"
              onClick={() => setReferralEditorOpen(true)}
            >
              <IconGift size={15} stroke={1.9} aria-hidden="true" />
              <span>{t('auth.referralToggle')}</span>
            </button>
          )}
        </div>
        <div className="auth-oauth-group">
          <button type="button" className="oauth-button" disabled={busy} onClick={() => void oauth('google')}><Chrome aria-hidden="true" /> {t('auth.google')}</button>
        </div>
        <div className="or-divider">{t('auth.orEmail')}</div>
        {formError && <div className={`auth-feedback auth-feedback-${feedbackTone}`} role="alert">
          <p>{formError}</p>
          {showResendConfirmation && mode === 'sign-in' && (
            <button
              type="button"
              className="auth-feedback-action"
              disabled={resendingConfirmation}
              onClick={() => void resendConfirmationEmail()}
            >
              {resendingConfirmation ? <LoaderCircle className="spin" aria-hidden="true" /> : null}
              {t('auth.resendConfirmation')}
            </button>
          )}
          {showSupportHint && <button type="button" className="auth-feedback-action" onClick={onHelp}>{t('auth.contactSupport')}</button>}
        </div>}
        <form className="auth-form" onSubmit={submitAuth}>
          {mode === 'sign-up' && <label className="email-field">{t('auth.name')}<input required autoComplete="name" value={name} onChange={(event) => setName(event.target.value)} /></label>}
          <label className="email-field">Email<input ref={emailInputRef} required type="email" autoComplete="email" value={email} onChange={(event) => setEmail(event.target.value)} /></label>
          <div className="auth-field-group">
            <label className="email-field">{t('auth.password')}<input required minLength={8} type="password" autoComplete={mode === 'sign-up' ? 'new-password' : 'current-password'} value={password} onChange={(event) => setPassword(event.target.value)} /></label>
            {mode === 'sign-in' && <button type="button" className="auth-forgot-link" onClick={() => switchMode('forgot')}>{t('auth.forgotPassword')}</button>}
          </div>
          <Button className="full-button" type="submit" disabled={busy}>{busy && <LoaderCircle className="spin" aria-hidden="true" />} {mode === 'sign-up' ? t('auth.create') : t('auth.login')}</Button>
        </form>
        <button type="button" className="auth-switch" onClick={() => switchMode(mode === 'sign-up' ? 'sign-in' : 'sign-up')}>{mode === 'sign-up' ? t('auth.haveAccount') : t('auth.createAccountSwitch')}</button>
        <p className="modal-legal">{t('auth.legal')}</p>
      </div>}
    </section>
  </div>
}
