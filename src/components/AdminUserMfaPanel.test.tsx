import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

const { apiMock } = vi.hoisted(() => ({ apiMock: vi.fn() }))

vi.mock('../lib/api', () => ({
  api: apiMock,
}))

vi.mock('sonner', () => ({
  toast: { success: vi.fn(), error: vi.fn() },
}))

import { AdminUserMfaPanel } from './AdminUserMfaPanel'

const targetUser = {
  id: 'user-target-1',
  display_name: 'Lucía Cliente',
  email: 'lucia@example.com',
}

beforeEach(() => {
  apiMock.mockReset()
})

afterEach(() => {
  cleanup()
})

describe('AdminUserMfaPanel', () => {
  it('shows active authenticators and lets an admin reset a factor or security codes', async () => {
    apiMock
      .mockResolvedValueOnce({
        user_id: targetUser.id,
        mfa_required: false,
        can_manage: true,
        max_factors: 2,
        factors: [
          {
            id: 'factor-1',
            nickname: 'iPhone de Lucía',
            friendly_name: 'iPhone de Lucía',
            factor_type: 'totp',
            status: 'verified',
            created_at: '2026-12-07T15:00:00Z',
          },
        ],
        recovery_codes: { total: 8, remaining: 5, used: 3, created_at: '2026-12-07T15:00:00Z' },
      })
      .mockResolvedValueOnce({
        user_id: targetUser.id,
        mfa_required: false,
        can_manage: true,
        max_factors: 2,
        factors: [],
        recovery_codes: { total: 8, remaining: 5, used: 3, created_at: '2026-12-07T15:00:00Z' },
      })
      .mockResolvedValueOnce({
        user_id: targetUser.id,
        mfa_required: false,
        can_manage: true,
        max_factors: 2,
        factors: [],
        recovery_codes: { total: 0, remaining: 0, used: 0, created_at: null },
      })

    render(<AdminUserMfaPanel user={targetUser} onClose={vi.fn()} />)

    expect(await screen.findByText('iPhone de Lucía')).toBeInTheDocument()
    expect(screen.getByText('Apodo del usuario')).toBeInTheDocument()
    expect(screen.getByText('5 / 8')).toBeInTheDocument()

    fireEvent.click(screen.getByRole('button', { name: 'Quitar MFA' }))
    fireEvent.click(screen.getByRole('button', { name: 'Confirmar y quitar MFA' }))

    await waitFor(() => expect(apiMock).toHaveBeenCalledWith(
      '/api/v1/admin/users/user-target-1/mfa/factors/factor-1',
      { method: 'DELETE' },
    ))
    expect(await screen.findByText('Esta cuenta no tiene ningún autenticador MFA registrado.')).toBeInTheDocument()

    fireEvent.click(screen.getByRole('button', { name: 'Resetear códigos' }))
    fireEvent.click(screen.getByRole('button', { name: 'Confirmar reseteo de códigos' }))

    await waitFor(() => expect(apiMock).toHaveBeenCalledWith(
      '/api/v1/admin/users/user-target-1/mfa/recovery-codes',
      { method: 'DELETE' },
    ))
    expect(await screen.findByText('No hay códigos de seguridad activos para esta cuenta.')).toBeInTheDocument()
  })

  it('renders a read-only notice when the admin cannot manage the target account MFA', async () => {
    apiMock.mockResolvedValueOnce({
      user_id: targetUser.id,
      mfa_required: true,
      can_manage: false,
      manage_reason: 'Solo la cuenta propietaria puede gestionar el MFA de esta cuenta',
      max_factors: 2,
      factors: [
        { id: 'factor-owner', friendly_name: 'Llave principal', factor_type: 'totp', status: 'verified' },
      ],
      recovery_codes: { total: 8, remaining: 8, used: 0, created_at: '2026-12-07T15:00:00Z' },
    })

    render(<AdminUserMfaPanel user={targetUser} onClose={vi.fn()} />)

    expect(await screen.findByText('Solo la cuenta propietaria puede gestionar el MFA de esta cuenta')).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Quitar MFA' })).not.toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Resetear códigos' })).not.toBeInTheDocument()
  })
})
