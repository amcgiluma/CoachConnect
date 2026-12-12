import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { api } from '../lib/api'
import { clearReferralCache } from '../lib/referrals'
import { CoachReferralsPanel } from './CoachReferralsPanel'

vi.mock('../lib/api', () => ({ api: vi.fn() }))
const mockApi = vi.mocked(api)

const mockCoachReferralState = {
  code: 'CLI-MARCOS',
  is_custom: true,
  attribution: null,
  can_apply_manual_code: false,
  summary: { total_invited: 3, qualified_count: 2, pending_count: 1, blocked_or_revoked_count: 0 },
  config: {
    client_to_client_referrer_cents: 500,
    client_to_client_invited_cents: 500,
    client_to_coach_referrer_cents: 1000,
    client_to_coach_invited_cents: 1000,
    coach_to_client_referrer_cents: 500,
    coach_to_client_invited_cents: 500,
    coach_to_coach_referrer_cents: 1000,
    coach_to_coach_invited_cents: 1000,
    coach_qualifying_min_sessions: 1,
    coach_qualifying_min_clients: 1,
  },
  coach_program: {
    code: 'COA-MARCOS',
    is_custom: true,
    total_invited: 3,
    clients_invited: 1,
    coaches_invited: 1,
    total_qualified: 2,
    pending_count: 1,
    blocked_or_revoked_count: 0,
    commission_credit_balance_cents: 1200,
    commission_credit_earned_cents: 1500,
    commission_credit_used_cents: 300,
    apply_commission_credit: true,
    advanced_promo_kit_unlocked: false,
    current_level: { threshold: 1, code: 'coach-conector-profesional', label: 'Conector profesional', icon_key: 'handshake' },
    milestones: [
      { threshold: 1, code: 'coach-conector-profesional', label: 'Conector profesional', icon_key: 'handshake', reached: true, credit_cents: 0, configured_credit_cents: 0, benefit: 'Crédito ordinario en comisiones' },
      { threshold: 3, code: 'coach-promotor-profesional', label: 'Promotor profesional', icon_key: 'sparkles', reached: false, credit_cents: 0, configured_credit_cents: 0, benefit: 'Kit de promoción avanzado' },
      { threshold: 5, code: 'coach-impulsor-profesional', label: 'Impulsor profesional', icon_key: 'gift', reached: false, credit_cents: 1500, configured_credit_cents: 1500, benefit: null },
      { threshold: 10, code: 'coach-catalizador', label: 'Catalizador', icon_key: 'award', reached: false, credit_cents: 2500, configured_credit_cents: 2500, benefit: null },
      { threshold: 25, code: 'coach-constructor-comunidad', label: 'Constructor de comunidad', icon_key: 'medal', reached: false, credit_cents: 5000, configured_credit_cents: 5000, benefit: null },
      { threshold: 50, code: 'coach-referente-crecimiento', label: 'Referente de crecimiento', icon_key: 'crown', reached: false, credit_cents: 10000, configured_credit_cents: 10000, benefit: 'Reconocimiento permanente', permanent: true },
    ],
    invitations: [
      {
        id: 'inv-1',
        label: 'Laura G.',
        invited_role: 'coach' as const,
        status: 'attributed' as const,
        reward_cents: 0,
        expected_reward_cents: 1000,
        created_at: '2026-12-10T10:00:00Z',
        coach_progress: { verified: true, valid_sessions: 0, min_sessions: 1, distinct_clients: 0, min_clients: 1 },
      },
    ],
    recent_credit_uses: [
      {
        payment_id: 'pay-9',
        booking_id: 'book-9',
        package_id: null,
        credit_cents: 300,
        status: 'paid',
        created_at: '2026-12-11T09:00:00Z',
      },
    ],
  },
}

describe('CoachReferralsPanel', () => {
  beforeEach(() => {
    mockApi.mockReset()
    clearReferralCache()
  })

  afterEach(() => {
    cleanup()
    clearReferralCache()
  })

  it('shows commission credit balance, toggles automatic use, displays big figures, collapsible coach ladder and invited coach progress', async () => {
    mockApi
      .mockResolvedValueOnce(mockCoachReferralState)
      .mockResolvedValueOnce({ apply_commission_credit: false })

    render(<CoachReferralsPanel userId="coach-1" />)

    expect(await screen.findByText(/^12\s*€$/)).toBeInTheDocument()
    expect(screen.getByText('COA-MARCOS')).toBeInTheDocument()
    expect(screen.getByText('Por cada cliente')).toBeInTheDocument()
    expect(screen.getByText('Por cada entrenador')).toBeInTheDocument()
    expect(screen.getByText(/Cuando verifique su perfil y complete su primera sesión pagada\./)).toBeInTheDocument()
    expect(screen.getByText(/Perfil verificado · 0 de 1 sesión/)).toBeInTheDocument()
    expect(screen.getByText(/-3\s*€ comisión/)).toBeInTheDocument()
    expect(screen.getByRole('link', { name: 'Invitaciones de cliente' })).toHaveAttribute('href', '/cuenta/invitaciones')

    const toggle = screen.getByRole('switch', { name: 'Usar en próximas reservas' })
    expect(toggle).toHaveAttribute('aria-checked', 'true')
    fireEvent.click(toggle)

    await waitFor(() => expect(toggle).toHaveAttribute('aria-checked', 'false'))
    expect(mockApi).toHaveBeenCalledWith(
      '/api/v1/referrals/coach-credit-toggle',
      expect.objectContaining({ method: 'PATCH' }),
    )

    expect(screen.getByText('Próximo hito')).toBeInTheDocument()
    expect(screen.getByText('Promotor profesional')).toBeInTheDocument()
    expect(screen.queryByRole('region', { name: 'Niveles por invitaciones' })).not.toBeInTheDocument()

    fireEvent.click(screen.getByRole('button', { name: /ver los 6 niveles/i }))
    const rail = within(screen.getByRole('region', { name: 'Niveles por invitaciones' }))
    fireEvent.click(rail.getByRole('button', { name: /impulsor profesional/i }))
    expect(rail.getByText(/\+15\s*€ en comisiones/)).toBeInTheDocument()
  })

  it('collapses coach invitations and credit uses to the latest 3 items by default', async () => {
    const invitations = Array.from({ length: 5 }, (_, index) => ({
      id: `inv-${index + 1}`,
      label: `Invitado ${index + 1}`,
      invited_role: 'client' as const,
      status: 'qualified' as const,
      reward_cents: 500,
      expected_reward_cents: 500,
      created_at: `2026-12-0${index + 1}T10:00:00Z`,
    }))
    const recent_credit_uses = Array.from({ length: 4 }, (_, index) => ({
      payment_id: `pay-${index + 1}`,
      booking_id: `book-${index + 1}`,
      package_id: null,
      credit_cents: (index + 1) * 100,
      status: 'paid',
      created_at: `2026-12-0${index + 1}T09:00:00Z`,
    }))

    mockApi.mockResolvedValueOnce({
      ...mockCoachReferralState,
      coach_program: {
        ...mockCoachReferralState.coach_program,
        invitations,
        recent_credit_uses,
      },
    })

    render(<CoachReferralsPanel userId="coach-compact" />)

    expect(await screen.findByText('Invitado 1')).toBeInTheDocument()
    expect(screen.getByText('Invitado 3')).toBeInTheDocument()
    expect(screen.queryByText('Invitado 4')).not.toBeInTheDocument()
    expect(screen.queryByText(/-4\s*€ comisión/)).not.toBeInTheDocument()

    fireEvent.click(screen.getByRole('button', { name: /ver historial completo \(5\)/i }))
    expect(screen.getByText('Invitado 5')).toBeInTheDocument()

    fireEvent.click(screen.getByRole('button', { name: /ver historial completo \(4\)/i }))
    expect(screen.getByText(/-4\s*€ comisión/)).toBeInTheDocument()
  })
})
