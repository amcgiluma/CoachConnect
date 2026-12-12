import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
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

it('shows Invita y gana, hides coach cross-link for regular clients, and allows customization and manual code entry', async () => {
  mockApi
    .mockResolvedValueOnce({
      code: 'CLI-ELENA-4K8P',
      is_custom: false,
      attribution: null,
      can_apply_manual_code: true,
      summary: { total_invited: 2, qualified_count: 1, pending_count: 1, blocked_or_revoked_count: 0 },
    })
    .mockResolvedValueOnce({ code: 'CLI-ELENA-FIT', is_custom: true, program: 'client' })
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
        landing_path: '/cuenta/invitaciones',
        landing_kind: 'generic',
        status: 'attributed',
        created_at: new Date().toISOString(),
      },
    })

  render(<ReferralCodeCard userId="u1" />)

  expect(await screen.findByRole('heading', { name: 'Invita y gana' })).toBeInTheDocument()
  expect(screen.getByText('CLI-ELENA-4K8P')).toBeInTheDocument()
  expect(screen.getByRole('button', { name: /compartir invitación/i })).toBeInTheDocument()
  expect(screen.queryByText(/invitaciones profesionales/i)).not.toBeInTheDocument()

  const summary = screen.getByLabelText('Resumen de tus invitaciones')
  expect(within(summary).getByText('Completadas')).toBeInTheDocument()
  expect(within(summary).getByText('Pendientes')).toBeInTheDocument()

  fireEvent.click(screen.getByRole('button', { name: /personalizar código/i }))
  fireEvent.change(screen.getByLabelText('Nuevo código de invitación'), { target: { value: 'elena-fit' } })
  fireEvent.click(screen.getByRole('button', { name: 'Guardar' }))

  await waitFor(() => expect(screen.getByText('CLI-ELENA-FIT')).toBeInTheDocument())

  fireEvent.click(screen.getByRole('button', { name: '¿Te invitó alguien? Añadir código' }))
  fireEvent.change(screen.getByLabelText('Código de quien te invitó'), { target: { value: 'ana-2026' } })
  fireEvent.click(screen.getByRole('button', { name: 'Aplicar' }))

  await waitFor(() => expect(screen.getByText(/ANA-2026/)).toBeInTheDocument())
})

it('shows the professional invitations link only when the user has a coach profile', async () => {
  mockApi.mockResolvedValueOnce({
    code: 'CLI-COACH-1',
    is_custom: false,
    attribution: null,
    can_apply_manual_code: false,
    summary: { total_invited: 0, qualified_count: 0, pending_count: 0, blocked_or_revoked_count: 0 },
  })

  render(<ReferralCodeCard userId="u-coach" hasCoachProfile />)

  expect(await screen.findByText(/si eres entrenador, tienes otro código en/i)).toBeInTheDocument()
  expect(screen.getByRole('link', { name: 'Invitaciones profesionales' })).toHaveAttribute('href', '/profesional?tab=referrals')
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

it('shows big bonus figures, next milestone with collapsible 6-level rail, and invitations list', async () => {
  mockApi.mockResolvedValueOnce({
    code: 'ANA-2026',
    is_custom: true,
    attribution: null,
    can_apply_manual_code: false,
    summary: { total_invited: 2, qualified_count: 1, pending_count: 1, blocked_or_revoked_count: 0 },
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
    client_program: {
      code: 'CLI-ANA-2026',
      is_custom: true,
      total_invited: 2,
      clients_invited: 1,
      coaches_invited: 0,
      total_qualified: 1,
      pending_count: 1,
      blocked_or_revoked_count: 0,
      earned_cents: 500,
      current_level: { threshold: 1, code: 'client-conector', label: 'Conector', icon_key: 'handshake' },
      entitlements: { shared_stats: true, private_challenges: false, together_wrapped: false, permanent_referente: false },
      milestones: [
        { threshold: 1, code: 'client-conector', label: 'Conector', icon_key: 'handshake', reached: true, credit_cents: 0, configured_credit_cents: 0, benefit: 'Estadísticas compartidas con amigos' },
        { threshold: 3, code: 'client-companero', label: 'Compañero', icon_key: 'group', reached: false, credit_cents: 0, configured_credit_cents: 0, benefit: 'Objetivos y retos privados entre amigos' },
        { threshold: 5, code: 'client-promotor', label: 'Promotor', icon_key: 'gift', reached: false, credit_cents: 1000, configured_credit_cents: 1000, benefit: null },
        { threshold: 10, code: 'client-impulsor', label: 'Impulsor', icon_key: 'sparkles', reached: false, credit_cents: 0, configured_credit_cents: 0, benefit: 'CoachConnect Together Wrapped' },
        { threshold: 25, code: 'client-conector-elite', label: 'Conector de élite', icon_key: 'gem', reached: false, credit_cents: 2500, configured_credit_cents: 2500, benefit: null },
        { threshold: 50, code: 'client-referente', label: 'Referente', icon_key: 'crown', reached: false, credit_cents: 5000, configured_credit_cents: 5000, benefit: 'Reconocimiento permanente', permanent: true },
      ],
      invitations: [
        { id: 'i1', label: 'Marta R.', invited_role: 'client', status: 'qualified', reward_cents: 500, expected_reward_cents: 500, created_at: '2026-12-10T10:00:00Z' },
        { id: 'i2', label: 'Pedro L.', invited_role: 'coach', status: 'attributed', reward_cents: 0, expected_reward_cents: 1000, created_at: '2026-12-11T10:00:00Z' },
      ],
    },
  })

  render(<ReferralCodeCard userId="u-client-milestones" />)

  expect(await screen.findByText('Por cada amigo')).toBeInTheDocument()
  expect(screen.getByText('Por cada entrenador')).toBeInTheDocument()
  expect(screen.getByText('Próximo hito')).toBeInTheDocument()
  expect(screen.getByText('Compañero')).toBeInTheDocument()
  expect(screen.queryByRole('region', { name: 'Niveles por invitaciones' })).not.toBeInTheDocument()
  expect(screen.getByText('Marta R.')).toBeInTheDocument()
  expect(screen.getByText('Pedro L.')).toBeInTheDocument()

  fireEvent.click(screen.getByRole('button', { name: /ver los 6 niveles/i }))
  const rail = within(screen.getByRole('region', { name: 'Niveles por invitaciones' }))
  fireEvent.click(rail.getByRole('button', { name: /promotor, 5 invitaciones/i }))
  expect(rail.getByText(/\+10\s*€ de saldo/)).toBeInTheDocument()
})

it('shows only the latest 3 invitations by default and expands to the paginated full history', async () => {
  const invitations = Array.from({ length: 7 }, (_, i) => ({
    id: `inv-${i + 1}`,
    label: `Persona ${i + 1}`,
    invited_role: 'client' as const,
    status: 'qualified' as const,
    reward_cents: 500,
    expected_reward_cents: 500,
    created_at: `2026-12-0${i + 1}T10:00:00Z`,
  }))

  mockApi.mockResolvedValueOnce({
    code: 'CLI-PAGE',
    is_custom: true,
    attribution: null,
    can_apply_manual_code: false,
    summary: { total_invited: 7, qualified_count: 7, pending_count: 0, blocked_or_revoked_count: 0 },
    client_program: {
      code: 'CLI-PAGE',
      is_custom: true,
      total_invited: 7,
      clients_invited: 7,
      coaches_invited: 0,
      total_qualified: 7,
      pending_count: 0,
      blocked_or_revoked_count: 0,
      earned_cents: 3500,
      current_level: { threshold: 5, code: 'client-promotor', label: 'Promotor', icon_key: 'gift' },
      entitlements: { shared_stats: true, private_challenges: true, together_wrapped: false, permanent_referente: false },
      milestones: [],
      invitations,
    },
  })

  render(<ReferralCodeCard userId="u-paged" />)

  expect(await screen.findByText('Persona 1')).toBeInTheDocument()
  expect(screen.getByText('Persona 3')).toBeInTheDocument()
  expect(screen.queryByText('Persona 4')).not.toBeInTheDocument()

  fireEvent.click(screen.getByRole('button', { name: /ver historial completo \(7\)/i }))
  expect(screen.getByText('Persona 5')).toBeInTheDocument()
  expect(screen.queryByText('Persona 6')).not.toBeInTheDocument()

  fireEvent.click(screen.getByRole('tab', { name: '2' }))
  expect(screen.getByText('Persona 6')).toBeInTheDocument()
  expect(screen.getByText('Persona 7')).toBeInTheDocument()
  expect(screen.queryByText('Persona 1')).not.toBeInTheDocument()
})
