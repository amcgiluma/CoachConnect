import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import '../i18n'

const { authState, supabaseMock, apiMock } = vi.hoisted(() => {
  const authState = {
    session: {
      access_token: 'token-aal1',
      user: { id: 'user-1', email: 'ana@example.com' },
    } as { access_token: string; user: { id: string; email: string } } | null,
  }
  const supabaseMock = {
    rpc: vi.fn(),
    auth: {
      signOut: vi.fn(),
      mfa: {
        listFactors: vi.fn(),
        enroll: vi.fn(),
        unenroll: vi.fn(),
        challengeAndVerify: vi.fn(),
      },
    },
  }
  const apiMock = vi.fn()
  return { authState, supabaseMock, apiMock }
})

vi.mock('../auth', () => ({
  useAuth: () => ({
    user: authState.session?.user ?? null,
    session: authState.session,
    loading: false,
    signOut: vi.fn(),
  }),
}))

vi.mock('../lib/supabase', () => ({
  hasSupabase: true,
  supabase: supabaseMock,
}))

vi.mock('../lib/api', () => ({
  api: apiMock,
}))

import { MfaSessionGate, MfaSettings } from './AccountMfa'

const sampleCodes = [
  'ABCD-EFGH', 'JKLM-NPQR', 'STUV-WXYZ', '2345-6789',
  'BCDE-FGHJ', 'KLMN-PQRS', 'TUVW-XYZ2', '3456-789A',
]

beforeEach(() => {
  authState.session = {
    access_token: 'token-aal1',
    user: { id: 'user-1', email: 'ana@example.com' },
  }
  supabaseMock.rpc.mockReset()
  supabaseMock.auth.signOut.mockReset()
  supabaseMock.auth.mfa.listFactors.mockReset()
  supabaseMock.auth.mfa.enroll.mockReset()
  supabaseMock.auth.mfa.unenroll.mockReset()
  supabaseMock.auth.mfa.challengeAndVerify.mockReset()
  apiMock.mockReset()
  apiMock.mockImplementation(async (path: string) => {
    if (path === '/api/v1/me/mfa/nicknames') return { nicknames: {} }
    return { total: 8, remaining: 8, used: 0, created_at: '2026-12-07T16:00:00Z' }
  })
})

afterEach(() => {
  cleanup()
})

describe('MfaSessionGate', () => {
  it('renders children directly when there is no session', () => {
    authState.session = null
    render(<MfaSessionGate><div>Contenido público</div></MfaSessionGate>)

    expect(screen.getByText('Contenido público')).toBeInTheDocument()
    expect(supabaseMock.rpc).not.toHaveBeenCalled()
  })

  it('retries a rejected session token before showing the MFA screen', async () => {
    supabaseMock.rpc
      .mockResolvedValueOnce({ data: null, error: { code: 'PGRST303' } })
      .mockResolvedValueOnce({ data: { state: 'ready', required: false }, error: null })

    render(<MfaSessionGate><div>App protegida</div></MfaSessionGate>)

    expect(screen.getByRole('status')).toHaveTextContent('Comprobando la sesión…')
    expect(screen.queryByRole('heading', { name: 'Verificación en dos pasos' })).not.toBeInTheDocument()
    expect(screen.queryByRole('alert')).not.toBeInTheDocument()
    expect(screen.queryByText('App protegida')).not.toBeInTheDocument()

    expect(await screen.findByText('App protegida')).toBeInTheDocument()
    expect(supabaseMock.rpc).toHaveBeenCalledTimes(2)
  })

  it('blocks access until a verified TOTP factor completes the challenge', async () => {
    supabaseMock.rpc
      .mockResolvedValueOnce({ data: { state: 'verify', required: false }, error: null })
      .mockResolvedValueOnce({ data: { state: 'ready', required: false }, error: null })
    supabaseMock.auth.mfa.listFactors.mockResolvedValue({
      data: {
        totp: [
          { id: 'factor-1', factor_type: 'totp', status: 'verified', friendly_name: 'Google Authenticator' },
          { id: 'factor-2', factor_type: 'totp', status: 'verified', friendly_name: 'Respaldo tablet' },
        ],
        all: [],
      },
      error: null,
    })
    supabaseMock.auth.mfa.challengeAndVerify
      .mockResolvedValueOnce({ data: null, error: { code: 'mfa_verification_failed' } })
      .mockResolvedValueOnce({ data: { access_token: 'token-aal2' }, error: null })

    render(<MfaSessionGate><div>App protegida</div></MfaSessionGate>)

    expect(await screen.findByRole('heading', { name: 'Verificación en dos pasos' })).toBeInTheDocument()
    expect(screen.queryByText('App protegida')).not.toBeInTheDocument()

    const selector = await screen.findByLabelText('Autenticador')
    fireEvent.change(selector, { target: { value: 'factor-2' } })

    const codeInput = screen.getByLabelText('Código de 6 dígitos')
    fireEvent.change(codeInput, { target: { value: '123' } })
    fireEvent.click(screen.getByRole('button', { name: 'Verificar y continuar' }))
    expect(screen.getByRole('alert')).toHaveTextContent('Introduce un código numérico de 6 dígitos.')

    fireEvent.change(codeInput, { target: { value: '111111' } })
    fireEvent.click(screen.getByRole('button', { name: 'Verificar y continuar' }))
    expect(await screen.findByRole('alert')).toHaveTextContent('El código no es válido o ha caducado.')

    fireEvent.change(codeInput, { target: { value: '123 456' } })
    fireEvent.click(screen.getByRole('button', { name: 'Verificar y continuar' }))

    await waitFor(() => expect(supabaseMock.auth.mfa.challengeAndVerify).toHaveBeenLastCalledWith({
      factorId: 'factor-2',
      code: '123456',
    }))
    expect(await screen.findByText('App protegida')).toBeInTheDocument()
  })

  it('allows unlocking the session using a one-time recovery code', async () => {
    supabaseMock.rpc
      .mockResolvedValueOnce({ data: { state: 'verify', required: false }, error: null })
      .mockResolvedValueOnce({ data: { state: 'ready', required: false }, error: null })
    supabaseMock.auth.mfa.listFactors.mockResolvedValue({
      data: {
        totp: [{ id: 'factor-1', factor_type: 'totp', status: 'verified', friendly_name: 'Móvil' }],
        all: [],
      },
      error: null,
    })
    apiMock.mockImplementation(async (path: string) => {
      if (path === '/api/v1/me/mfa/nicknames') return { nicknames: {} }
      if (path === '/api/v1/me/mfa/recovery-codes/verify') return { verified: true, remaining: 7 }
      return {}
    })

    render(<MfaSessionGate><div>App desbloqueada</div></MfaSessionGate>)

    fireEvent.click(await screen.findByRole('button', { name: /usar un código de seguridad/i }))
    fireEvent.change(screen.getByLabelText('Código de seguridad'), { target: { value: 'ABCD-EFGH' } })
    fireEvent.click(screen.getByRole('button', { name: 'Entrar con código de seguridad' }))

    await waitFor(() => expect(apiMock).toHaveBeenCalledWith('/api/v1/me/mfa/recovery-codes/verify', {
      method: 'POST',
      body: JSON.stringify({ code: 'ABCD-EFGH' }),
    }))
    expect(await screen.findByText('App desbloqueada')).toBeInTheDocument()
  })

  it('requires mandatory TOTP enrollment and recovery-code confirmation tick for admin accounts', async () => {
    supabaseMock.rpc
      .mockResolvedValueOnce({ data: { state: 'enroll', required: true }, error: null })
      .mockResolvedValueOnce({ data: { state: 'ready', required: true }, error: null })
    supabaseMock.auth.mfa.listFactors.mockResolvedValue({
      data: {
        totp: [],
        all: [{ id: 'stale-1', factor_type: 'totp', status: 'unverified', friendly_name: 'Móvil admin' }],
      },
      error: null,
    })
    supabaseMock.auth.mfa.unenroll.mockResolvedValue({ data: { id: 'stale-1' }, error: null })
    supabaseMock.auth.mfa.enroll.mockResolvedValue({
      data: {
        id: 'factor-admin-1',
        totp: {
          qr_code: 'data:image/svg+xml;utf-8,<svg></svg>',
          secret: 'JBSWY3DPEHPK3PXP',
        },
      },
      error: null,
    })
    supabaseMock.auth.mfa.challengeAndVerify.mockResolvedValue({ data: {}, error: null })
    apiMock.mockImplementation(async (path: string) => {
      if (path === '/api/v1/me/mfa/nicknames') return { nicknames: {} }
      if (path === '/api/v1/me/mfa/factors/factor-admin-1/nickname') return { factor_id: 'factor-admin-1', nickname: 'iPhone de trabajo' }
      if (path === '/api/v1/me/mfa/recovery-codes/regenerate') {
        return { codes: sampleCodes, total: 8, remaining: 8, used: 0, created_at: '2026-12-07T16:00:00Z' }
      }
      return {}
    })

    render(<MfaSessionGate><div>Panel admin</div></MfaSessionGate>)

    expect(await screen.findByRole('heading', { name: 'Activa la verificación en dos pasos' })).toBeInTheDocument()
    expect(await screen.findByAltText('Código QR para configurar la verificación en dos pasos')).toBeInTheDocument()
    expect(supabaseMock.auth.mfa.unenroll).toHaveBeenCalledWith({ factorId: 'stale-1' })

    fireEvent.change(screen.getByLabelText('Apodo del autenticador (opcional)'), { target: { value: 'iPhone de trabajo' } })
    fireEvent.change(screen.getByLabelText('Código de 6 dígitos'), { target: { value: '654321' } })
    fireEvent.click(screen.getByRole('button', { name: 'Activar autenticador' }))

    // Recovery codes vault shown once with mandatory tick before continuing
    expect(await screen.findByRole('heading', { name: 'Guarda tus códigos de seguridad' })).toBeInTheDocument()
    expect(apiMock).toHaveBeenCalledWith('/api/v1/me/mfa/factors/factor-admin-1/nickname', {
      method: 'PUT',
      body: JSON.stringify({ nickname: 'iPhone de trabajo' }),
    })
    expect(screen.getByText('ABCD-EFGH')).toBeInTheDocument()
    const continueBtn = screen.getByRole('button', { name: 'Continuar a CoachConnect' })
    expect(continueBtn).toBeDisabled()

    fireEvent.click(screen.getByRole('checkbox', { name: /he guardado estos códigos/i }))
    expect(continueBtn).toBeEnabled()
    fireEvent.click(continueBtn)

    expect(await screen.findByText('Panel admin')).toBeInTheDocument()
  })

  it('shows retry and local sign out when the token is still rejected after retrying', async () => {
    const rejected = { data: null, error: { code: 'PGRST303' } }
    supabaseMock.rpc
      .mockResolvedValueOnce(rejected)
      .mockResolvedValueOnce(rejected)
      .mockResolvedValueOnce(rejected)
      .mockResolvedValueOnce({ data: { state: 'ready', required: false }, error: null })
    supabaseMock.auth.signOut.mockResolvedValue({ error: null })

    render(<MfaSessionGate><div>Espacio listo</div></MfaSessionGate>)

    expect(await screen.findByRole('alert', {}, { timeout: 2000 })).toHaveTextContent('No se pudo comprobar el estado de la verificación en dos pasos.')
    expect(screen.queryByText('Espacio listo')).not.toBeInTheDocument()
    expect(supabaseMock.rpc).toHaveBeenCalledTimes(3)
    fireEvent.click(screen.getByRole('button', { name: 'Cerrar sesión' }))
    await waitFor(() => expect(supabaseMock.auth.signOut).toHaveBeenCalledWith({ scope: 'local' }))

    fireEvent.click(screen.getByRole('button', { name: 'Reintentar' }))
    expect(await screen.findByText('Espacio listo')).toBeInTheDocument()
  })
})

describe('MfaSettings', () => {
  it('shows the recommended hero banner when no authenticators are active and cleans up on cancel', async () => {
    supabaseMock.rpc.mockResolvedValue({ data: { state: 'ready', required: false }, error: null })
    supabaseMock.auth.mfa.listFactors.mockResolvedValue({ data: { totp: [], all: [] }, error: null })
    supabaseMock.auth.mfa.enroll.mockResolvedValue({
      data: { id: 'pending-1', totp: { qr_code: 'data:image/svg+xml;utf-8,<svg></svg>', secret: 'SECRET123' } },
      error: null,
    })
    supabaseMock.auth.mfa.unenroll.mockResolvedValue({ data: { id: 'pending-1' }, error: null })

    render(<MfaSessionGate><MfaSettings /></MfaSessionGate>)

    expect(await screen.findByRole('heading', { name: 'Blinda tu cuenta en menos de un minuto.' })).toBeInTheDocument()
    expect(screen.getByText('Muy recomendable')).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: 'Activar verificación en dos pasos' }))
    expect(await screen.findByAltText('Código QR para configurar la verificación en dos pasos')).toBeInTheDocument()

    fireEvent.click(screen.getByRole('button', { name: 'Cancelar' }))
    await waitFor(() => expect(supabaseMock.auth.mfa.unenroll).toHaveBeenCalledWith({ factorId: 'pending-1' }))
    expect(screen.getByRole('button', { name: 'Activar verificación en dos pasos' })).toBeInTheDocument()
  })

  it('supports up to two active authenticators and lets users regenerate recovery codes with confirmation tick', async () => {
    supabaseMock.rpc.mockResolvedValue({ data: { state: 'ready', required: false }, error: null })
    supabaseMock.auth.mfa.listFactors.mockResolvedValue({
      data: {
        totp: [
          { id: 'factor-1', factor_type: 'totp', status: 'verified', friendly_name: 'Teléfono 1' },
          { id: 'factor-2', factor_type: 'totp', status: 'verified', friendly_name: 'Tablet respaldo' },
        ],
        all: [],
      },
      error: null,
    })
    apiMock.mockImplementation(async (path: string) => {
      if (path === '/api/v1/me/mfa/nicknames') return { nicknames: { 'factor-1': 'Mi iPhone' } }
      if (path === '/api/v1/me/mfa/recovery-codes') return { total: 8, remaining: 6, used: 2, created_at: '2026-12-07T15:00:00Z' }
      if (path === '/api/v1/me/mfa/factors/factor-1/nickname') return { factor_id: 'factor-1', nickname: 'Pixel personal' }
      if (path === '/api/v1/me/mfa/recovery-codes/regenerate') {
        return { codes: sampleCodes, total: 8, remaining: 8, used: 0, created_at: '2026-12-07T16:30:00Z' }
      }
      return {}
    })

    render(<MfaSessionGate><MfaSettings /></MfaSessionGate>)

    expect(await screen.findByText('2 de 2 autenticadores')).toBeInTheDocument()
    expect(screen.getByText('Mi iPhone')).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: /añadir 2º autenticador/i })).not.toBeInTheDocument()
    expect(await screen.findByText('6 de 8 disponibles')).toBeInTheDocument()

    // Rename an active authenticator inline
    fireEvent.click(screen.getAllByRole('button', { name: 'Renombrar' })[0])
    fireEvent.change(screen.getByLabelText('Apodo del autenticador (opcional)'), { target: { value: 'Pixel personal' } })
    fireEvent.click(screen.getByRole('button', { name: 'Guardar apodo' }))
    expect(await screen.findByText('Pixel personal')).toBeInTheDocument()
    expect(screen.getByText('Apodo del autenticador actualizado.')).toBeInTheDocument()

    fireEvent.click(screen.getByRole('button', { name: 'Solicitar nuevos códigos' }))
    expect(screen.getByText(/todos los códigos anteriores quedarán borrados/i)).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: 'Generar nuevos y borrar anteriores' }))

    expect(await screen.findByRole('heading', { name: 'Guarda tus códigos de seguridad' })).toBeInTheDocument()
    const doneBtn = screen.getByRole('button', { name: 'Hecho, ya los he guardado' })
    expect(doneBtn).toBeDisabled()
    fireEvent.click(screen.getByRole('checkbox', { name: /he guardado estos códigos/i }))
    fireEvent.click(doneBtn)

    expect(await screen.findByText('Códigos de seguridad guardados y activos.')).toBeInTheDocument()
  })

  it('prevents an admin from removing their last authenticator until a backup is added', async () => {
    supabaseMock.rpc.mockResolvedValue({ data: { state: 'ready', required: true }, error: null })
    supabaseMock.auth.mfa.listFactors.mockResolvedValue({
      data: {
        totp: [{ id: 'admin-factor-1', factor_type: 'totp', status: 'verified', friendly_name: 'Teléfono principal' }],
        all: [],
      },
      error: null,
    })

    render(<MfaSessionGate><MfaSettings /></MfaSessionGate>)

    expect(await screen.findByText('Teléfono principal')).toBeInTheDocument()
    expect(screen.getByText('Añade un segundo autenticador antes de quitar este.')).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Quitar' })).not.toBeInTheDocument()
    expect(screen.getAllByRole('button', { name: 'Añadir 2º autenticador' }).length).toBeGreaterThan(0)
  })

  it('does not flash the unconfigured warning while loading and keeps cached MFA state across tab remounts', async () => {
    let resolveFactors!: (value: unknown) => void
    const pendingFactors = new Promise((resolve) => { resolveFactors = resolve })
    supabaseMock.rpc.mockResolvedValue({ data: { state: 'ready', required: false }, error: null })
    supabaseMock.auth.mfa.listFactors.mockImplementation(() => pendingFactors)
    apiMock.mockResolvedValue({ total: 8, remaining: 7, used: 1, created_at: '2026-12-07T15:00:00Z' })

    const { rerender } = render(<MfaSessionGate><MfaSettings key="first" /></MfaSessionGate>)

    expect(await screen.findByRole('heading', { level: 2, name: 'Verificación en dos pasos' })).toBeInTheDocument()
    expect(screen.getByText('Comprobando tu verificación en dos pasos…')).toBeInTheDocument()
    expect(screen.queryByText('Muy recomendable')).not.toBeInTheDocument()

    resolveFactors({
      data: {
        totp: [{ id: 'factor-1', factor_type: 'totp', status: 'verified', friendly_name: 'Móvil personal' }],
        all: [],
      },
      error: null,
    })

    expect(await screen.findByText('Móvil personal')).toBeInTheDocument()
    expect(await screen.findByText('7 de 8 disponibles')).toBeInTheDocument()

    // Remounting MfaSettings (e.g. navigating back to "Mi perfil") shows real state immediately
    supabaseMock.auth.mfa.listFactors.mockImplementation(() => new Promise(() => undefined))
    rerender(<MfaSessionGate><MfaSettings key="second" /></MfaSessionGate>)

    expect(screen.getByText('Móvil personal')).toBeInTheDocument()
    expect(screen.getByText('7 de 8 disponibles')).toBeInTheDocument()
    expect(screen.queryByText('Muy recomendable')).not.toBeInTheDocument()
    expect(screen.queryByText('Comprobando tu verificación en dos pasos…')).not.toBeInTheDocument()
  })
})
