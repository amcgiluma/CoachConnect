import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { CoachRecognitionPanel, type CoachRecognitionDashboard } from './CoachRecognitionPanel'
import type { ProTabsStore } from './useProTabsStore'

afterEach(() => cleanup())

function makeStore(data: CoachRecognitionDashboard): ProTabsStore {
  return {
    requests: [],
    setRequests: vi.fn(),
    requestsReady: true,
    requestsError: '',
    loadRequests: vi.fn().mockResolvedValue(undefined),
    reviewsData: { summary: null, items: [] },
    pendingCoachFeedback: [],
    reviewsReady: true,
    loadReviews: vi.fn().mockResolvedValue(undefined),
    recognitionData: data,
    recognitionReady: true,
    recognitionError: '',
    loadRecognition: vi.fn().mockResolvedValue(undefined),
    catalogGroups: [],
    catalogReady: true,
    catalogError: '',
    loadCatalog: vi.fn().mockResolvedValue(undefined),
    availability: { rules: [], exceptions: [] },
    setAvailability: vi.fn(),
    availabilityReady: true,
    loadAvailability: vi.fn().mockResolvedValue(undefined),
    calendarCache: {},
    loadCalendarRange: vi.fn().mockResolvedValue(undefined),
    patchCalendarExceptions: vi.fn(),
    credentials: null,
    credentialsReady: true,
    credentialsError: '',
    loadCredentials: vi.fn().mockResolvedValue(undefined),
    integrations: { stripe: false, providers: [] },
    setIntegrations: vi.fn(),
    integrationsReady: true,
    loadIntegrations: vi.fn().mockResolvedValue(undefined),
    prefetchTab: vi.fn(),
    warmAllTabs: vi.fn(),
  }
}

describe('CoachRecognitionPanel', () => {
  it('navigates horizontal sub-tabs and inspects career timeline nodes on hover/click', () => {
    const sample: CoachRecognitionDashboard = {
      tier: 'destacado_ss',
      tier_label: 'Destacado SS',
      is_featured: true,
      consecutive_months: 4,
      effective_fee_bps: 1200,
      effective_fee_percent: 12,
      base_fee_bps: 1500,
      base_fee_percent: 15,
      min_fee_floor_bps: 800,
      min_fee_floor_percent: 8,
      lifetime_fee_savings_cents: 12450,
      evaluation_window_days: 90,
      grace_period_days: 30,
      last_evaluated_at: '2026-12-09T10:00:00Z',
      next_review_at: '2027-01-08T10:00:00Z',
      next_tier: {
        target_tier: 'destacado_sss',
        target_label: 'Destacado SSS',
        target_fee_bps: 1000,
        months_completed: 4,
        months_required: 6,
        months_remaining: 2,
        progress_percent: 67,
        summary: '4 de 6 meses consecutivos manteniendo los requisitos.',
      },
      metrics_90d: {
        sessions_90d: 14,
        rating_90d: 4.92,
        unique_reviewers_90d: 6,
        reliability_90d: 92.5,
        median_response_minutes_90d: 25,
        repeat_clients_90d: 5,
        unique_clients_90d: 8,
        repeat_rate_90d: 62.5,
      },
      requirements: [
        { metric: 'sessions_90d', label: 'Sesiones completadas (90 días)', current: 14, required: 8, unit: 'sesiones', met: true, tip: '' },
        { metric: 'reliability_90d', label: 'Fiabilidad (90 días)', current: 92.5, required: 95, unit: '%', met: false, tip: 'Evita cancelaciones tardías.' },
      ],
      grace: {
        active: true,
        started_at: '2026-12-01T10:00:00Z',
        ends_at: '2026-12-31T10:00:00Z',
        days_remaining: 22,
        reasons: [
          { metric: 'reliability_90d', label: 'Fiabilidad (90 días)', current: 92.5, required: 95, unit: '%', met: false, tip: 'Evita cancelaciones tardías.' },
        ],
      },
      rising_star: {
        active: false,
        icon_key: 'sprout',
        good_sessions: 30,
        min_good_sessions: 2,
        window_days: 60,
        max_sessions: 10,
      },
      public_badge: {
        featured: true,
        featured_icon: 'award',
        note: 'Insignia unificada de Destacado.',
      },
      milestones: [
        { id: 'm1', code: 'pionero', label: 'Pionero', description: 'Primeros entrenadores en la plataforma.', icon_key: 'compass', kind: 'manual' },
        { id: 'sessions-25', code: 'sessions-25', label: '25 sesiones', description: 'Hito permanente por impartir 25 sesiones completadas.', icon_key: 'medal', kind: 'sessions' },
      ],
      tier_ladder: [
        { tier: 'verified', label: 'Verificado', fee_bps: 1500, fee_percent: 15, months_required: 0, icon_key: 'rank-verified', requirement: 'Comisión estándar.' },
        { tier: 'destacado_s', label: 'Destacado S', fee_bps: 1300, fee_percent: 13, months_required: 1, icon_key: 'rank-s', requirement: 'Requisitos de 90 días.' },
        { tier: 'destacado_ss', label: 'Destacado SS', fee_bps: 1200, fee_percent: 12, months_required: 3, icon_key: 'rank-ss', requirement: '3 meses consecutivos.' },
        { tier: 'destacado_sss', label: 'Destacado SSS', fee_bps: 1000, fee_percent: 10, months_required: 6, icon_key: 'rank-sss', requirement: '6 meses consecutivos.' },
      ],
      recent_events: [],
    }

    render(<CoachRecognitionPanel store={makeStore(sample)} />)

    // Career tab (default)
    expect(screen.getAllByText('Destacado SS').length).toBeGreaterThanOrEqual(1)
    expect(screen.getAllByText('12 %').length).toBeGreaterThanOrEqual(1)
    expect(screen.getByText(/124,5\s*€/)).toBeInTheDocument()
    expect(screen.getByText(/Periodo de gracia activo: 22 días restantes/i)).toBeInTheDocument()
    expect(screen.getByText('Destacado')).toBeInTheDocument()
    expect(screen.getByRole('progressbar')).toHaveAttribute('aria-valuenow', '67')

    // Hovering SSS node updates the timeline inspector with its details
    fireEvent.mouseEnter(screen.getByRole('button', { name: /SSS/i }))
    expect(screen.getByText('Destacado SSS')).toBeInTheDocument()
    expect(screen.getByText('6 meses consecutivos.')).toBeInTheDocument()
    expect(screen.getByText('Faltan 2 meses')).toBeInTheDocument()

    // Switch to Requisitos tab
    fireEvent.click(screen.getByRole('tab', { name: /Requisitos/i }))
    expect(screen.getByText('Tasa de repetición')).toBeInTheDocument()
    expect(screen.getByText('62.5 %')).toBeInTheDocument()

    // Switch to Hitos tab
    fireEvent.click(screen.getByRole('tab', { name: /Hitos/i }))
    expect(screen.getByText('Pionero')).toBeInTheDocument()
    expect(screen.getByText('25 sesiones')).toBeInTheDocument()
  })
})
