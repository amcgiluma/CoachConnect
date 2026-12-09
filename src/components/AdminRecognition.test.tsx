import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { toast } from 'sonner'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { api } from '../lib/api'
import { AdminRecognition, type AdminRecognitionOverview } from './AdminRecognition'

vi.mock('../lib/api', () => ({ api: vi.fn(), ApiError: class ApiError extends Error {} }))
vi.mock('sonner', () => ({ toast: { success: vi.fn(), error: vi.fn() } }))
afterEach(() => {
  cleanup()
  vi.resetAllMocks()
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
    max_median_response_minutes: 720,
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
    distinction_types_count: 2,
  },
  distinction_types: [
    {
      code: 'pionero',
      label: 'Pionero',
      description: 'Primeros entrenadores invitados a lanzar CoachConnect.',
      icon_key: 'compass',
      custom_fees_enabled: true,
      base_fee_bps: 1200,
      destacado_s_fee_bps: 1100,
      destacado_ss_fee_bps: 1000,
      destacado_sss_fee_bps: 900,
      custom_progression_enabled: true,
      ss_consecutive_months: 2,
      sss_consecutive_months: 4,
      active: true,
      sort_order: 10,
      holders_count: 0,
    },
    {
      code: 'embajador',
      label: 'Embajador',
      description: 'Referente activo de la comunidad.',
      icon_key: 'handshake',
      custom_fees_enabled: false,
      base_fee_bps: null,
      destacado_s_fee_bps: null,
      destacado_ss_fee_bps: null,
      destacado_sss_fee_bps: null,
      custom_progression_enabled: false,
      ss_consecutive_months: null,
      sss_consecutive_months: null,
      active: true,
      sort_order: 20,
      holders_count: 0,
    },
  ],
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
      active_program_label: null,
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
  it('updates the row before the server replies and restores it if the change fails', async () => {
    let rejectChange!: (error: Error) => void
    const pending = new Promise((_, reject) => { rejectChange = reject })
    vi.mocked(api).mockResolvedValueOnce(overviewFixture).mockReturnValueOnce(pending)
    render(<AdminRecognition />)

    const select = await screen.findByLabelText('Asignar distinción a Inés Martín')
    fireEvent.change(select, { target: { value: 'pionero' } })
    expect(screen.getByText('Pionero')).toBeInTheDocument()
    expect(screen.getByText('13 %')).toBeInTheDocument()
    expect(select).toBeDisabled()

    await act(() => rejectChange(new Error('No se pudo asignar la distinción.')))
    expect(screen.queryByText('Pionero')).not.toBeInTheDocument()
    expect(select).toBeEnabled()
    expect(screen.getByRole('option', { name: /Pionero/ })).toBeInTheDocument()
    expect(toast.error).toHaveBeenCalledWith('No se pudo asignar la distinción.', expect.anything())
  })

  it('keeps unsaved edits when the list refreshes after archiving a distinction', async () => {
    const [pionero, embajador] = overviewFixture.distinction_types!
    const archived = { ...embajador, active: false }
    vi.mocked(api)
      .mockResolvedValueOnce(overviewFixture)
      .mockResolvedValueOnce(archived)
      .mockResolvedValueOnce({ ...overviewFixture, distinction_types: [pionero, archived] })
    render(<AdminRecognition />)

    await screen.findByText('Inés Martín')
    fireEvent.click(screen.getByRole('tab', { name: /Distinciones/i }))
    const name = screen.getByLabelText('Nombre')
    fireEvent.change(name, { target: { value: 'Entrenadores pioneros' } })
    fireEvent.click(screen.getByRole('button', { name: 'Archivar Embajador' }))

    await waitFor(() => expect(name).toBeEnabled())
    expect(name).toHaveValue('Entrenadores pioneros')
    expect(screen.getByRole('button', { name: 'Reactivar Embajador' })).toBeEnabled()
    expect(api).toHaveBeenCalledTimes(3)
  })

  it('assigns and revokes distinctions inline, creates custom distinction programs, and saves global rules', async () => {
    vi.mocked(api)
      .mockResolvedValueOnce(overviewFixture)
      .mockResolvedValueOnce({
        id: 'dist-1',
        coach_id: 'coach-1',
        code: 'pionero',
        label: 'Pionero',
        description: 'Primeros entrenadores invitados a lanzar CoachConnect.',
        icon_key: 'compass',
        granted_at: '2026-12-09T12:00:00Z',
        coach_effective_fee_bps: 1100,
        coach_tier: 'destacado_s',
      })
      .mockResolvedValueOnce({
        id: 'dist-1',
        revoked_at: '2026-12-09T12:05:00Z',
        coach_effective_fee_bps: 1300,
        coach_tier: 'destacado_s',
      })
      .mockResolvedValueOnce({
        code: 'fundador',
        label: 'Fundador',
        description: 'Grupo de lanzamiento.',
        icon_key: 'award',
        custom_fees_enabled: true,
        base_fee_bps: 1200,
        destacado_s_fee_bps: 1100,
        destacado_ss_fee_bps: 1000,
        destacado_sss_fee_bps: 900,
        custom_progression_enabled: true,
        ss_consecutive_months: 2,
        sss_consecutive_months: 4,
        active: true,
        sort_order: 100,
        holders_count: 0,
      })
      .mockResolvedValueOnce({ ...overviewFixture.settings, destacado_sss_fee_bps: 950 })

    render(<AdminRecognition />)

    expect(await screen.findByText('Inés Martín')).toBeInTheDocument()

    // Inline 1-click assignment of Pionero from Entrenadores tab
    fireEvent.change(screen.getByLabelText('Asignar distinción a Inés Martín'), { target: { value: 'pionero' } })
    expect(await screen.findByText(/«Pionero» asignada/i)).toBeInTheDocument()
    expect(screen.getByText('11 %')).toBeInTheDocument()

    // Revoke Pionero inline
    fireEvent.click(screen.getByRole('button', { name: /Retirar Pionero a Inés Martín/i }))
    expect(screen.queryByRole('button', { name: /Retirar Pionero a Inés Martín/i })).not.toBeInTheDocument()
    expect(await screen.findByText(/«Pionero» retirada/i)).toBeInTheDocument()
    expect(screen.getByText('13 %')).toBeInTheDocument()

    // Switch to Distinciones tab and create a new distinction with custom fees & progression
    fireEvent.click(screen.getByRole('tab', { name: /Distinciones/i }))
    fireEvent.click(screen.getByRole('button', { name: /Nueva/i }))
    fireEvent.change(screen.getByLabelText('Nombre'), { target: { value: 'Fundador' } })
    const baseFee = screen.getByLabelText('Verificado (%)')
    const ssMonths = screen.getByLabelText('Meses para SS')
    const feesToggle = screen.getByLabelText(/Aplicar comisiones propias/i)
    const monthsToggle = screen.getByLabelText(/Acelerar meses necesarios/i)
    expect(baseFee).toBeDisabled()
    expect(ssMonths).toBeDisabled()
    fireEvent.click(feesToggle)
    expect(baseFee).toBeEnabled()
    fireEvent.change(baseFee, { target: { value: '12' } })
    fireEvent.click(feesToggle)
    expect(baseFee).toBeDisabled()
    fireEvent.click(feesToggle)
    expect(baseFee).toHaveValue(12)
    fireEvent.change(screen.getByLabelText('Destacado S (%)'), { target: { value: '11' } })
    fireEvent.change(screen.getByLabelText('Destacado SS (%)'), { target: { value: '10' } })
    fireEvent.change(screen.getByLabelText('Destacado SSS (%)'), { target: { value: '9' } })
    fireEvent.click(monthsToggle)
    expect(ssMonths).toBeEnabled()
    fireEvent.click(screen.getByRole('button', { name: 'Crear distinción' }))

    expect(await screen.findByRole('heading', { name: 'Editar «Fundador»' })).toBeInTheDocument()
    expect(toast.success).toHaveBeenCalledWith('«Fundador» creada.', expect.anything())
    expect(screen.queryByText('«Fundador» creada.')).not.toBeInTheDocument()
    expect(api).toHaveBeenCalledTimes(4)
    expect(api).toHaveBeenCalledWith(
      '/api/v1/admin/recognition/distinction-types',
      expect.objectContaining({ method: 'POST' }),
    )

    // Switch to Reglas generales tab and save global settings
    fireEvent.click(screen.getByRole('tab', { name: /Reglas generales/i }))
    fireEvent.change(screen.getByLabelText('Destacado SSS (%)'), { target: { value: '9.5' } })
    fireEvent.click(screen.getByRole('button', { name: 'Guardar configuración' }))

    await waitFor(() => expect(toast.success).toHaveBeenCalledWith('Reglas generales guardadas.', expect.anything()))
    expect(api).toHaveBeenCalledWith(
      '/api/v1/admin/recognition/settings',
      expect.objectContaining({ method: 'PUT' }),
    )
  })
})
