import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { afterEach, expect, it, vi } from 'vitest'
import { AuthApiError } from '@supabase/supabase-js'
import { AuthModal } from './AuthModal'
import { supabase } from '../lib/supabase'
import { api } from '../lib/api'
import { captureReferralFromLocation, clearAllPendingReferrals } from '../lib/referrals'
import i18n from '../i18n'

vi.mock('../lib/api', () => ({
  api: vi.fn(),
  ApiError: class ApiError extends Error {
    status: number
    constructor(message: string, status: number) {
      super(message)
      this.status = status
    }
  },
}))

vi.mock('../lib/supabase', () => ({
  hasSupabase: true,
  supabase: {
    auth: {
      signInWithPassword: vi.fn(),
      signUp: vi.fn(),
      signInWithOAuth: vi.fn(),
      resetPasswordForEmail: vi.fn(),
      resend: vi.fn(),
      updateUser: vi.fn(),
    },
  },
}))
afterEach(async () => {
  cleanup()
  clearAllPendingReferrals()
  vi.clearAllMocks()
  await i18n.changeLanguage('es')
})

it('shows a support action when password login returns user_banned', async () => {
  vi.mocked(supabase.auth.signInWithPassword).mockResolvedValue({
    data: { user: null, session: null },
    error: new AuthApiError('User is banned', 403, 'user_banned'),
  })
  const onClose = vi.fn()
  const onHelp = vi.fn()

  render(<AuthModal onClose={onClose} onHelp={onHelp} />)
  fireEvent.change(screen.getByLabelText('Email'), { target: { value: 'training@example.org' } })
  fireEvent.change(screen.getByLabelText('Contraseña'), { target: { value: 'local-password' } })
  fireEvent.click(screen.getByRole('button', { name: 'Entrar' }))

  const heading = await screen.findByRole('heading', { name: 'Tu cuenta está suspendida' })
  expect(heading).toHaveFocus()
  expect(onClose).not.toHaveBeenCalled()
  fireEvent.click(screen.getByRole('button', { name: 'Contactar con soporte' }))
  expect(onHelp).toHaveBeenCalledOnce()
})

it('lets users request a password recovery link from email sign-in keeping the typed email', async () => {
  vi.mocked(supabase.auth.resetPasswordForEmail).mockResolvedValue({ data: {}, error: null })
  const onClose = vi.fn()

  render(<AuthModal onClose={onClose} onHelp={vi.fn()} />)
  fireEvent.change(screen.getByLabelText('Email'), { target: { value: 'athlete@example.org' } })
  fireEvent.click(screen.getByRole('button', { name: '¿Has olvidado tu contraseña?' }))

  const heading = await screen.findByRole('heading', { name: 'Recupera tu contraseña.' })
  expect(heading).toHaveFocus()
  expect(screen.getByLabelText('Email')).toHaveValue('athlete@example.org')

  fireEvent.click(screen.getByRole('button', { name: 'Enviar enlace de recuperación' }))

  await waitFor(() => expect(supabase.auth.resetPasswordForEmail).toHaveBeenCalledWith(
    'athlete@example.org',
    { redirectTo: `${window.location.origin}/?recovery-language=es` },
  ))
  expect(await screen.findByRole('heading', { name: 'Revisa tu correo.' })).toHaveFocus()
  expect(screen.getByText(/athlete@example\.org/i)).toBeInTheDocument()
  expect(onClose).not.toHaveBeenCalled()

  fireEvent.click(screen.getByRole('button', { name: 'Volver a iniciar sesión' }))
  expect(screen.getByRole('heading', { name: 'Inicia sesión.' })).toBeInTheDocument()
  expect(screen.getByLabelText('Email')).toHaveValue('athlete@example.org')
})

it('requests the recovery email in the language selected on the page', async () => {
  await i18n.changeLanguage('en')
  vi.mocked(supabase.auth.resetPasswordForEmail).mockResolvedValue({ data: {}, error: null })

  render(<AuthModal onClose={vi.fn()} onHelp={vi.fn()} initialMode="forgot" />)
  fireEvent.change(screen.getByLabelText('Email'), { target: { value: 'athlete@example.org' } })
  fireEvent.click(screen.getByRole('button', { name: 'Send recovery link' }))

  await waitFor(() => expect(supabase.auth.resetPasswordForEmail).toHaveBeenCalledWith(
    'athlete@example.org',
    { redirectTo: `${window.location.origin}/?recovery-language=en` },
  ))
})

it('hides the forgot password link in sign-up mode', () => {
  render(<AuthModal onClose={vi.fn()} onHelp={vi.fn()} />)
  expect(screen.getByRole('button', { name: '¿Has olvidado tu contraseña?' })).toBeInTheDocument()

  fireEvent.click(screen.getByRole('button', { name: 'Crear una cuenta nueva' }))
  expect(screen.queryByRole('button', { name: '¿Has olvidado tu contraseña?' })).not.toBeInTheDocument()
})

it('distinguishes email provider quota limits from per-user cooldowns', async () => {
  const onHelp = vi.fn()
  vi.mocked(supabase.auth.resetPasswordForEmail).mockResolvedValueOnce({
    data: null,
    error: new AuthApiError('email rate limit exceeded', 429, 'over_email_send_rate_limit'),
  }).mockResolvedValueOnce({
    data: null,
    error: new AuthApiError('For security purposes, you can only request this after 60 seconds.', 429, 'over_request_rate_limit'),
  })

  render(<AuthModal onClose={vi.fn()} onHelp={onHelp} initialMode="forgot" />)
  fireEvent.change(screen.getByLabelText('Email'), { target: { value: 'athlete@example.org' } })
  fireEvent.click(screen.getByRole('button', { name: 'Enviar enlace de recuperación' }))

  const quotaAlert = await screen.findByRole('alert')
  expect(quotaAlert).toHaveTextContent(/límite temporal/i)
  fireEvent.click(screen.getByRole('button', { name: 'Contactar con soporte' }))
  expect(onHelp).toHaveBeenCalledOnce()

  fireEvent.click(screen.getByRole('button', { name: 'Enviar enlace de recuperación' }))
  expect(await screen.findByRole('alert')).toHaveTextContent(/espera un minuto/i)
})

it('validates and updates the password in recovery reset mode', async () => {
  vi.mocked(supabase.auth.updateUser).mockResolvedValue({
    data: { user: { id: 'user-1', email: 'athlete@example.org' } as never },
    error: null,
  })
  const onClose = vi.fn()
  const onRecoveryComplete = vi.fn()

  render(
    <AuthModal
      onClose={onClose}
      onHelp={vi.fn()}
      initialMode="reset"
      recoveryEmail="athlete@example.org"
      onRecoveryComplete={onRecoveryComplete}
    />,
  )

  expect(screen.getByRole('heading', { name: 'Crea una nueva contraseña.' })).toHaveFocus()
  expect(screen.getByText(/athlete@example\.org/i)).toBeInTheDocument()

  fireEvent.change(screen.getByLabelText('Nueva contraseña'), { target: { value: 'nuevaClave123' } })
  fireEvent.change(screen.getByLabelText('Repite la nueva contraseña'), { target: { value: 'otraClave123' } })
  fireEvent.click(screen.getByRole('button', { name: 'Guardar nueva contraseña' }))

  expect(await screen.findByRole('alert')).toHaveTextContent('Las contraseñas no coinciden.')
  expect(supabase.auth.updateUser).not.toHaveBeenCalled()

  fireEvent.change(screen.getByLabelText('Repite la nueva contraseña'), { target: { value: 'nuevaClave123' } })
  fireEvent.click(screen.getByRole('button', { name: 'Guardar nueva contraseña' }))

  await waitFor(() => expect(supabase.auth.updateUser).toHaveBeenCalledWith({ password: 'nuevaClave123' }))
  expect(onRecoveryComplete).toHaveBeenCalledOnce()
  expect(onClose).toHaveBeenCalledOnce()
})

it('shows a clear message when the new password matches the current one', async () => {
  vi.mocked(supabase.auth.updateUser).mockResolvedValue({
    data: { user: null },
    error: new AuthApiError('New password should be different from the old password.', 422, 'same_password'),
  })

  render(<AuthModal onClose={vi.fn()} onHelp={vi.fn()} initialMode="reset" />)
  fireEvent.change(screen.getByLabelText('Nueva contraseña'), { target: { value: 'mismaClave123' } })
  fireEvent.change(screen.getByLabelText('Repite la nueva contraseña'), { target: { value: 'mismaClave123' } })
  fireEvent.click(screen.getByRole('button', { name: 'Guardar nueva contraseña' }))

  expect(await screen.findByRole('alert')).toHaveTextContent('La nueva contraseña debe ser distinta de la actual.')
})

it('does not render Apple sign-in in sign-in or sign-up mode while keeping Google OAuth working', async () => {
  vi.mocked(supabase.auth.signInWithOAuth).mockResolvedValue({
    data: { provider: 'google', url: 'https://accounts.google.com' },
    error: null,
  })
  const onOAuthStart = vi.fn()

  render(<AuthModal onClose={vi.fn()} onHelp={vi.fn()} onOAuthStart={onOAuthStart} />)
  expect(screen.queryByRole('button', { name: /apple/i })).not.toBeInTheDocument()
  const googleBtn = screen.getByRole('button', { name: 'Continuar con Google' })
  expect(googleBtn).toBeInTheDocument()

  fireEvent.click(screen.getByRole('button', { name: 'Crear una cuenta nueva' }))
  expect(screen.queryByRole('button', { name: /apple/i })).not.toBeInTheDocument()

  fireEvent.click(screen.getByRole('button', { name: 'Continuar con Google' }))
  await waitFor(() => expect(supabase.auth.signInWithOAuth).toHaveBeenCalledWith({
    provider: 'google',
    options: { redirectTo: window.location.origin },
  }))
  expect(onOAuthStart).toHaveBeenCalledOnce()
})

it('includes an optional manual invite code in email sign-up metadata and overrides visited links', async () => {
  captureReferralFromLocation('/buscar', '?category=fitness&ref=LINK-123')
  vi.mocked(api).mockResolvedValueOnce({ valid: true, code: 'MANUEL-77' })
  vi.mocked(supabase.auth.signUp).mockResolvedValue({
    data: { user: { id: 'u1' } as never, session: null },
    error: null,
  })
  const onClose = vi.fn()

  render(<AuthModal onClose={onClose} onHelp={vi.fn()} initialMode="sign-up" />)
  expect(screen.getByText(/Invitado con LINK-123/i)).toBeInTheDocument()

  fireEvent.click(screen.getByRole('button', { name: 'Cambiar' }))
  fireEvent.change(screen.getByLabelText('Código de invitación (opcional)'), { target: { value: 'manuel-77' } })
  fireEvent.change(screen.getByLabelText('Nombre'), { target: { value: 'Elena' } })
  fireEvent.change(screen.getByLabelText('Email'), { target: { value: 'elena@example.org' } })
  fireEvent.change(screen.getByLabelText('Contraseña'), { target: { value: 'claveSegura123' } })
  fireEvent.click(screen.getByRole('button', { name: 'Crear cuenta' }))

  await waitFor(() => expect(api).toHaveBeenCalledWith('/api/v1/referrals/validate?code=MANUEL-77', { cache: 'no-store' }))
  await waitFor(() => expect(supabase.auth.signUp).toHaveBeenCalledWith({
    email: 'elena@example.org',
    password: 'claveSegura123',
    options: {
      emailRedirectTo: `${window.location.origin}/?auth-flow=signup&signup-language=es`,
      data: expect.objectContaining({
        full_name: 'Elena',
        locale: 'es',
        referral_code: 'MANUEL-77',
        referral_source: 'manual',
      }),
    },
  }))
  expect(onClose).toHaveBeenCalledOnce()
})

it('blocks account creation and shows an error when the promo code does not exist', async () => {
  vi.mocked(api).mockResolvedValueOnce({ valid: false, code: 'NOEXISTE99' })
  const onClose = vi.fn()

  render(<AuthModal onClose={onClose} onHelp={vi.fn()} initialMode="sign-up" />)
  fireEvent.click(screen.getByRole('button', { name: '¿Tienes un código de invitación?' }))
  fireEvent.change(screen.getByLabelText('Código de invitación (opcional)'), { target: { value: 'noexiste99' } })
  fireEvent.change(screen.getByLabelText('Nombre'), { target: { value: 'Elena' } })
  fireEvent.change(screen.getByLabelText('Email'), { target: { value: 'elena@example.org' } })
  fireEvent.change(screen.getByLabelText('Contraseña'), { target: { value: 'claveSegura123' } })
  fireEvent.click(screen.getByRole('button', { name: 'Crear cuenta' }))

  expect(await screen.findByRole('alert')).toHaveTextContent('Código promocional no válido.')
  expect(supabase.auth.signUp).not.toHaveBeenCalled()
  expect(onClose).not.toHaveBeenCalled()
})

it('blocks Google OAuth when an entered promo code does not exist', async () => {
  vi.mocked(api).mockResolvedValueOnce({ valid: false, code: 'FALSO-123' })
  const onOAuthStart = vi.fn()

  render(<AuthModal onClose={vi.fn()} onHelp={vi.fn()} onOAuthStart={onOAuthStart} initialMode="sign-up" />)
  fireEvent.click(screen.getByRole('button', { name: '¿Tienes un código de invitación?' }))
  fireEvent.change(screen.getByLabelText('Código de invitación (opcional)'), { target: { value: 'falso-123' } })
  fireEvent.click(screen.getByRole('button', { name: 'Continuar con Google' }))

  expect(await screen.findByRole('alert')).toHaveTextContent('Código promocional no válido.')
  expect(supabase.auth.signInWithOAuth).not.toHaveBeenCalled()
  expect(onOAuthStart).not.toHaveBeenCalled()
})

it('lets the user resend the confirmation email from sign-in when a confirmation link expired', async () => {
  vi.mocked(supabase.auth.resend).mockResolvedValue({
    data: { user: null, session: null },
    error: null,
  })

  render(
    <AuthModal
      onClose={vi.fn()}
      onHelp={vi.fn()}
      initialMode="sign-in"
      initialNotice="Este enlace de confirmación ha caducado o ya se ha usado. Prueba a iniciar sesión o solicita otro correo."
      initialNoticeKind="confirmation-expired"
    />,
  )

  fireEvent.change(screen.getByLabelText('Email'), { target: { value: 'nueva@example.org' } })
  fireEvent.click(screen.getByRole('button', { name: 'Reenviar correo de confirmación' }))

  await waitFor(() => expect(supabase.auth.resend).toHaveBeenCalledWith({
    type: 'signup',
    email: 'nueva@example.org',
    options: {
      emailRedirectTo: `${window.location.origin}/?auth-flow=signup&signup-language=es`,
    },
  }))
})
