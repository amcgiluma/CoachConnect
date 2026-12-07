import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import '../i18n'

const { authState, supabaseMock } = vi.hoisted(() => {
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
  return { authState, supabaseMock }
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

import { MfaSessionGate, MfaSettings } from './AccountMfa'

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

  it('requires mandatory TOTP enrollment for admin accounts without a verified factor', async () => {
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

    render(<MfaSessionGate><div>Panel admin</div></MfaSessionGate>)

    expect(await screen.findByRole('heading', { name: 'Activa la verificación en dos pasos' })).toBeInTheDocument()
    expect(screen.queryByText('Panel admin')).not.toBeInTheDocument()

    fireEvent.change(screen.getByLabelText('Nombre del autenticador (opcional)'), { target: { value: 'Móvil admin' } })
    fireEvent.click(screen.getByRole('button', { name: 'Mostrar código QR' }))

    expect(await screen.findByAltText('Código QR para configurar la verificación en dos pasos')).toBeInTheDocument()
    expect(supabaseMock.auth.mfa.unenroll).toHaveBeenCalledWith({ factorId: 'stale-1' })
    expect(screen.getByText('JBSWY3DPEHPK3PXP')).toBeInTheDocument()

    fireEvent.change(screen.getByLabelText('Código de 6 dígitos'), { target: { value: '654321' } })
    fireEvent.click(screen.getByRole('button', { name: 'Activar autenticador' }))

    expect(await screen.findByText('Panel admin')).toBeInTheDocument()
  })

  it('shows retry and local sign out when MFA status check fails', async () => {
    supabaseMock.rpc
      .mockResolvedValueOnce({ data: null, error: new Error('network') })
      .mockResolvedValueOnce({ data: { state: 'ready', required: false }, error: null })
    supabaseMock.auth.signOut.mockResolvedValue({ error: null })

    render(<MfaSessionGate><div>Espacio listo</div></MfaSessionGate>)

    expect(await screen.findByRole('alert')).toHaveTextContent('No se pudo comprobar el estado de la verificación en dos pasos.')
    fireEvent.click(screen.getByRole('button', { name: 'Cerrar sesión' }))
    await waitFor(() => expect(supabaseMock.auth.signOut).toHaveBeenCalledWith({ scope: 'local' }))

    fireEvent.click(screen.getByRole('button', { name: 'Reintentar' }))
    expect(await screen.findByText('Espacio listo')).toBeInTheDocument()
  })
})

describe('MfaSettings', () => {
  it('lets a standard user cancel a pending QR setup and removes the unverified factor', async () => {
    supabaseMock.rpc.mockResolvedValue({ data: { state: 'ready', required: false }, error: null })
    supabaseMock.auth.mfa.listFactors.mockResolvedValue({ data: { totp: [], all: [] }, error: null })
    supabaseMock.auth.mfa.enroll.mockResolvedValue({
      data: { id: 'pending-1', totp: { qr_code: 'data:image/svg+xml;utf-8,<svg></svg>', secret: 'SECRET123' } },
      error: null,
    })
    supabaseMock.auth.mfa.unenroll.mockResolvedValue({ data: { id: 'pending-1' }, error: null })

    render(<MfaSessionGate><MfaSettings /></MfaSessionGate>)

    fireEvent.click(await screen.findByRole('button', { name: 'Activar verificación en dos pasos' }))
    fireEvent.click(screen.getByRole('button', { name: 'Mostrar código QR' }))
    expect(await screen.findByAltText('Código QR para configurar la verificación en dos pasos')).toBeInTheDocument()

    fireEvent.click(screen.getByRole('button', { name: 'Cancelar' }))
    await waitFor(() => expect(supabaseMock.auth.mfa.unenroll).toHaveBeenCalledWith({ factorId: 'pending-1' }))
    expect(screen.getByRole('button', { name: 'Activar verificación en dos pasos' })).toBeInTheDocument()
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
    expect(screen.getByRole('button', { name: 'Añadir autenticador de respaldo' })).toBeInTheDocument()
  })

  it('removes a verified factor after inline confirmation for a standard user', async () => {
    supabaseMock.rpc.mockResolvedValue({ data: { state: 'ready', required: false }, error: null })
    supabaseMock.auth.mfa.listFactors
      .mockResolvedValueOnce({
        data: {
          totp: [{ id: 'factor-1', factor_type: 'totp', status: 'verified', friendly_name: 'Mi móvil' }],
          all: [],
        },
        error: null,
      })
      .mockResolvedValueOnce({ data: { totp: [], all: [] }, error: null })
    supabaseMock.auth.mfa.unenroll.mockResolvedValue({ data: { id: 'factor-1' }, error: null })

    render(<MfaSessionGate><MfaSettings /></MfaSessionGate>)

    expect(await screen.findByText('Mi móvil')).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: 'Quitar' }))
    expect(screen.getByText(/desactivarás la verificación en dos pasos/i)).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: 'Quitar autenticador' }))

    await waitFor(() => expect(supabaseMock.auth.mfa.unenroll).toHaveBeenCalledWith({ factorId: 'factor-1' }))
    expect(await screen.findByText('Autenticador eliminado.')).toBeInTheDocument()
  })
})
