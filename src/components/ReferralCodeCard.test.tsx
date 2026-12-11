import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { api } from '../lib/api'
import { clearReferralCache, prefetchMyReferralState } from '../lib/referrals'
import { ReferralCodeCard } from './ReferralCodeCard'

vi.mock('../lib/api', () => ({ api: vi.fn() }))
const mockApi = vi.mocked(api)

beforeEach(() => {
  mockApi.mockReset()
  clearReferralCache()
})

afterEach(() => {
  cleanup()
  clearReferralCache()
})

it('shows referral code, allows customization and applying a manual code within 24h', async () => {
  mockApi
    .mockResolvedValueOnce({
      code: 'ELENA-4K8P',
      is_custom: false,
      attribution: null,
      can_apply_manual_code: true,
      summary: { total_invited: 2, qualified_count: 1, pending_count: 1, blocked_or_revoked_count: 0 },
    })
    .mockResolvedValueOnce({ code: 'ELENA-FIT', is_custom: true })
    .mockResolvedValueOnce({
      claimed: true,
      already_attributed: false,
      attribution: {
        id: 'attr-1',
        referrer_user_id: 'u2',
        invited_user_id: 'u1',
        referral_code_used: 'ANA-2026',
        attribution_source: 'manual',
        referrer_program: 'client',
        invited_role: 'client',
        landing_path: '/cuenta/recompensas',
        landing_kind: 'generic',
        status: 'attributed',
        created_at: new Date().toISOString(),
      },
    })

  render(<ReferralCodeCard userId="u1" />)

  expect(await screen.findByText('ELENA-4K8P')).toBeInTheDocument()
  expect(screen.getByText('1 invitación completada')).toBeInTheDocument()

  fireEvent.click(screen.getByRole('button', { name: 'Personalizar código' }))
  fireEvent.change(screen.getByLabelText('Nuevo código de invitación'), { target: { value: 'elena-fit' } })
  fireEvent.click(screen.getByRole('button', { name: 'Guardar' }))

  await waitFor(() => expect(screen.getByText('ELENA-FIT')).toBeInTheDocument())

  fireEvent.click(screen.getByRole('button', { name: '¿Te invitó alguien? Añadir código' }))
  fireEvent.change(screen.getByLabelText('Código de quien te invitó'), { target: { value: 'ana-2026' } })
  fireEvent.click(screen.getByRole('button', { name: 'Aplicar' }))

  await waitFor(() => expect(screen.getByText(/ANA-2026/)).toBeInTheDocument())
})

it('displays explicit notice when referral reward is blocked due to shared payment card', async () => {
  mockApi.mockResolvedValueOnce({
    code: 'ELENA-4K8P',
    is_custom: false,
    attribution: {
      id: 'attr-1',
      referrer_user_id: 'u2',
      invited_user_id: 'u1',
      referral_code_used: 'ANA-2026',
      attribution_source: 'link',
      referrer_program: 'client',
      invited_role: 'client',
      landing_path: '/buscar',
      landing_kind: 'search',
      status: 'reward_blocked',
      blocked_reason: 'shared_payment_card',
      blocked_notice: 'No se ha concedido la recompensa por invitación porque esta tarjeta de pago ya se utilizó en otra cuenta vinculada.',
      created_at: new Date().toISOString(),
    },
    can_apply_manual_code: false,
    summary: { total_invited: 0, qualified_count: 0, pending_count: 0, blocked_or_revoked_count: 0 },
  })

  render(<ReferralCodeCard userId="u1" />)
  expect(await screen.findByRole('status')).toHaveTextContent(/misma tarjeta|esta tarjeta de pago/i)
})

it('renders immediately from prefetched cache without delay or loading flicker', async () => {
  mockApi.mockResolvedValueOnce({
    code: 'PREFETCH-9',
    is_custom: false,
    attribution: null,
    can_apply_manual_code: false,
    summary: { total_invited: 0, qualified_count: 0, pending_count: 0, blocked_or_revoked_count: 0 },
  })

  await prefetchMyReferralState('u-fast')
  render(<ReferralCodeCard userId="u-fast" />)

  expect(screen.getByText('PREFETCH-9')).toBeInTheDocument()
  expect(screen.queryByLabelText('Cargando tu código de invitación')).not.toBeInTheDocument()
})
