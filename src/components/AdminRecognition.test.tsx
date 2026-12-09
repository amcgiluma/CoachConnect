import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { api } from '../lib/api'
import { AdminRecognition, type AdminRecognitionOverview } from './AdminRecognition'

vi.mock('../lib/api', () => ({ api: vi.fn(), ApiError: class ApiError extends Error {} }))
afterEach(() => {
  cleanup()
  vi.clearAllMocks()
})

const overviewFixture: AdminRecognitionOverview = {
  settings: {
    base_fee_bps: 1500,
    destacado_s_fee_bps: 1300,
    destacado_ss_fee_bps: 1200,
    destacado_sss_fee_bps: 1000,
    min_fee_floor_bps: 800,
    evaluation_window_days: 90,
    grace_period_days: 30,
    ss_consecutive_months: 3,
    sss_consecutive_months: 6,
    min_sessions_90d: 8,
    min_rating_90d: 4.7,
    min_unique_reviewers_90d: 3,
    min_reliability_percent: 95,
    max_median_response_minutes: 240,
    rising_star_window_days: 60,
    rising_star_max_sessions: 10,
    rising_star_min_good_sessions: 2,
    rising_star_min_rating: 4.5,
    featured_badge_icon: 'award',
    rising_star_icon: 'sprout',
    pioneer_icon: 'compass',
    rank_s_icon: 'rank-s',
    rank_ss_icon: 'rank-ss',
    rank_sss_icon: 'rank-sss',
  },
  summary: {
    total_coaches: 1,
    tier_counts: { verified: 0, destacado_s: 1, destacado_ss: 0, destacado_sss: 0 },
    in_grace_count: 0,
    rising_star_count: 0,
    active_distinctions_count: 0,
  },
  coaches: [
    {
      coach_id: 'coach-1',
      display_name: 'Inés Martín',
      city: 'Madrid',
      headline: 'Fuerza y movilidad',
      verification_status: 'verified',
      tier: 'destacado_s',
      tier_label: 'Destacado S',
      consecutive_months: 2,
      effective_fee_bps: 1300,
      in_grace: false,
      rising_star_active: false,
      sessions_90d: 11,
      rating_90d: 4.9,
      unique_reviewers_90d: 5,
      reliability_90d: 98,
      repeat_rate_90d: 60,
      completed_sessions_total: 20,
      lifetime_fee_savings_cents: 4200,
      distinctions: [],
    },
  ],
}

describe('AdminRecognition', () => {
  it('switches sub-tabs to save rules and grant/revoke Pionero distinction', async () => {
    vi.mocked(api)
      .mockResolvedValueOnce(overviewFixture)
      .mockResolvedValueOnce({ ...overviewFixture.settings, destacado_sss_fee_bps: 950 })
      .mockResolvedValueOnce({
        id: 'dist-1',
        coach_id: 'coach-1',
        code: 'pionero',
        label: 'Pionero',
        description: 'Uno de los primeros entrenadores en CoachConnect.',
        icon_key: 'compass',
        granted_at: '2026-12-09T12:00:00Z',
      })
      .mockResolvedValueOnce({ id: 'dist-1', revoked_at: '2026-12-09T12:05:00Z' })

    render(<AdminRecognition />)

    expect(await screen.findByText('Inés Martín')).toBeInTheDocument()

    // Switch to Reglas e iconos tab
    fireEvent.click(screen.getByRole('tab', { name: /Reglas e iconos/i }))
    fireEvent.change(screen.getByLabelText('Destacado SSS (%)'), { target: { value: '9.5' } })
    fireEvent.click(screen.getByRole('button', { name: 'Guardar configuración' }))

    expect(await screen.findByText(/Configuración guardada/i)).toBeInTheDocument()
    expect(api).toHaveBeenCalledWith(
      '/api/v1/admin/recognition/settings',
      expect.objectContaining({ method: 'PUT' }),
    )

    // Switch to Distinciones tab and grant Pionero
    fireEvent.click(screen.getByRole('tab', { name: /Distinciones/i }))
    fireEvent.click(screen.getByRole('button', { name: 'Otorgar distinción' }))
    expect(await screen.findByText(/«Pionero» otorgada/i)).toBeInTheDocument()

    // Switch back to Entrenadores tab and revoke it
    fireEvent.click(screen.getByRole('tab', { name: /Entrenadores/i }))
    fireEvent.click(screen.getByRole('button', { name: /Retirar Pionero a Inés Martín/i }))
    expect(await screen.findByText(/Distinción retirada/i)).toBeInTheDocument()
  })
})
