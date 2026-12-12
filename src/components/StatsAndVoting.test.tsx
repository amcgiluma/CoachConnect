import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { api } from '../lib/api'
import { ClientStatsPanel, clearClientStatsCache } from './ClientStatsPanel'
import { CoachStatsPanel } from './CoachStatsPanel'
import { CommunityVotingPanel, clearCommunityVotingCache } from './CommunityVotingPanel'
import { AdminVoting } from './AdminVoting'

vi.mock('../lib/api', () => ({ api: vi.fn() }))
const mockApi = vi.mocked(api)

// Recharts ResponsiveContainer needs ResizeObserver in jsdom
class ResizeObserverStub {
  observe() {}
  unobserve() {}
  disconnect() {}
}

describe('ClientStatsPanel, CoachStatsPanel, CommunityVotingPanel, AdminVoting', () => {
  beforeEach(() => {
    vi.stubGlobal('ResizeObserver', ResizeObserverStub)
    mockApi.mockReset()
    clearClientStatsCache()
    clearCommunityVotingCache()
  })
  afterEach(cleanup)

  it('renders ClientStatsPanel visual Wrapped, jargon-free comparisons, and filterable paginated history', async () => {
    const historyItems = Array.from({ length: 18 }, (_, i) => ({
      id: `b${i + 1}`,
      starts_at: `2026-12-${String(Math.max(1, 18 - i)).padStart(2, '0')}T10:00:00Z`,
      service_name: i % 2 === 0 ? 'Fuerza funcional' : 'Yoga vinyasa',
      coach_name: i % 2 === 0 ? 'Sofía' : 'Carlos',
      category_name: i % 2 === 0 ? 'Fuerza' : 'Yoga',
      category_icon: 'dumbbell',
      mode: 'online',
      duration_minutes: 60,
    }))
    mockApi.mockResolvedValueOnce({
      access: {
        level: 2,
        tier: 'gold',
        attended_sessions: 18,
        qualifying_review_count: 15,
        review_milestone: 15,
        next_unlock_at: null,
        remaining_reviews_for_next: 0,
        tiers: [
          { level: 0, threshold: 0, label: 'Base', rank_label: 'Inicio', unlocked: true, features: ['Historial'] },
          { level: 1, threshold: 1, label: 'Estadísticas avanzadas', rank_label: 'Primera aportación', unlocked: true, features: ['Horas totales'] },
          { level: 2, threshold: 15, label: 'Wrapped e informes', rank_label: 'Colaborador destacado', unlocked: true, features: ['Wrapped'] },
        ],
      },
      summary: {
        completed_sessions: 18,
        unique_coaches: 2,
        unique_disciplines: 2,
        first_session_at: '2026-01-10T10:00:00Z',
        last_session_at: '2026-12-08T10:00:00Z',
      },
      disciplines: [
        { name: 'Fuerza', icon_key: 'dumbbell', sessions: 12, hours: 12.0, share_percent: 67 },
        { name: 'Yoga', icon_key: 'lotus', sessions: 6, hours: 6.5, share_percent: 33 },
      ],
      history: historyItems,
      advanced: {
        total_hours: 18.5,
        avg_session_minutes: 62,
        monthly_series: [{ month_key: '2026-12', label: 'Dic', year: 2026, sessions: 4, hours: 4.0 }],
        weekday_distribution: [{ day: 'Lun', sessions: 6, share_percent: 100 }],
        weekday_distribution_90d: [{ day: 'Lun', sessions: 3, share_percent: 100 }],
        records: { longest_session_minutes: 90, best_month_label: 'Dic 2026', best_month_sessions: 4, best_month_hours: 4.0, top_discipline: 'Fuerza', top_coach_name: 'Sofía', top_coach_sessions: 10 },
        streaks: { current_weeks: 4, best_weeks: 6, active_months_streak: 3, weekly_activity: [{ week_start: '2026-12-07', week_label: '7 Dic', sessions: 2, active: true }] },
      },
      elite: {
        comparisons: { sample_size: 20, avg_sessions: 9.5, avg_hours: 9.0, avg_categories: 1.5, sessions_percentile: 85, hours_percentile: 88, user_sessions: 18, user_hours: 18.5, user_categories: 2 },
        wrapped: {
          year: 2026,
          archetype: 'Atleta constante',
          headline: 'Gran constancia todo el año.',
          total_sessions: 18,
          total_hours: 18.5,
          favorite_discipline: 'Fuerza',
          favorite_coach: 'Sofía',
          best_month: 'Dic 2026',
          best_streak_weeks: 6,
          sessions_percentile: 85,
          disciplines: [{ name: 'Fuerza', sessions: 12, share_percent: 67 }],
          slides: [],
        },
        quarterly_reports: [{ period_key: '2026-Q4', label: 'Oct–Dic 2026', short_label: 'Oct–Dic', year: 2026, quarter: 4, sessions: 8, hours: 8.5, top_discipline: 'Fuerza', active_weeks: 6, delta_sessions_pct: 33 }],
        annual_reports: [{ year: 2026, sessions: 18, hours: 18.5, unique_coaches: 2, top_discipline: 'Fuerza', best_month: 'Dic 2026', avg_monthly_sessions: 3.0 }],
      },
    })

    render(
      <MemoryRouter>
        <ClientStatsPanel userId="client-1" />
      </MemoryRouter>,
    )

    expect(await screen.findByRole('heading', { name: 'Mis estadísticas' })).toBeInTheDocument()
    expect(screen.queryByText('Camino de estadísticas')).not.toBeInTheDocument()
    expect(screen.getByText('18.5 h')).toBeInTheDocument()
    expect(screen.getByText('Días que más entrenas')).toBeInTheDocument()

    fireEvent.click(screen.getByRole('tab', { name: /wrapped e informes/i }))
    expect(screen.getByText('Resumen 2026')).toBeInTheDocument()
    expect(screen.getByText('Tú frente a la comunidad')).toBeInTheDocument()
    expect(screen.queryByText(/percentil/i)).not.toBeInTheDocument()
    expect(screen.getByText('Oct–Dic 2026')).toBeInTheDocument()

    fireEvent.click(screen.getByRole('tab', { name: /historial/i }))
    expect(screen.getByText('Mostrando 15 de 18')).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: /mostrar 3 más/i }))
    expect(screen.getByText('Mostrando 18 de 18')).toBeInTheDocument()

    fireEvent.change(screen.getByLabelText('Disciplina'), { target: { value: 'Yoga' } })
    expect(screen.getByText('9 de 18')).toBeInTheDocument()
  })

  it('renders CoachStatsPanel with clean metrics, top services, loyalty donut, and no response/ticket jargon', async () => {
    mockApi.mockResolvedValueOnce({
      informative_only: true,
      note: 'Estas métricas son orientativas y no bloquean Reconocimiento.',
      summary: {
        total_sessions: 24,
        sessions_90d: 14,
        total_hours: 24.0,
        hours_90d: 14.0,
        unique_clients: 8,
        unique_clients_90d: 6,
        repeat_clients_90d: 4,
        repeat_rate_90d: 66.7,
        repeat_rate_all_time: 62.5,
        gross_revenue_cents_90d: 70000,
        net_revenue_cents_90d: 59500,
        total_gross_revenue_cents: 120000,
        total_net_revenue_cents: 102000,
        avg_ticket_cents: 5000,
        median_response_minutes_90d: 25,
        avg_rating_90d: 4.9,
        reviews_count_90d: 6,
      },
      progression: {
        current_sessions: 24,
        steps: [
          { threshold: 5, label: 'Primeros clientes', detail: '5 sesiones', reached: true },
          { threshold: 20, label: 'Ritmo estable', detail: '20 sesiones', reached: true },
          { threshold: 50, label: 'Cartera consolidada', detail: '50 sesiones', reached: false },
          { threshold: 100, label: 'Referente', detail: '100 sesiones', reached: false },
        ],
      },
      monthly_series: [{ month_key: '2026-12', label: 'Dic', year: 2026, sessions: 5, hours: 5, gross_cents: 25000, net_cents: 21250, unique_clients: 3, repeat_clients: 2, median_response_minutes: 20 }],
      service_breakdown: [{ name: 'Fuerza 1:1', category_name: 'Fuerza', icon_key: 'dumbbell', sessions: 14, hours: 14, net_cents: 59500, share_percent: 58 }],
      weekday_distribution: [{ day: 'Mar', sessions: 8, share_percent: 100 }],
      weekday_distribution_90d: [{ day: 'Mar', sessions: 5, share_percent: 100 }],
      retention_buckets: [
        { label: '1 sola sesión', clients: 3 },
        { label: '2–3 sesiones', clients: 3 },
        { label: '4 o más sesiones', clients: 2 },
      ],
    })

    render(
      <MemoryRouter>
        <CoachStatsPanel userId="coach-1" />
      </MemoryRouter>,
    )

    expect(await screen.findByRole('heading', { name: 'Estadísticas' })).toBeInTheDocument()
    expect(screen.queryByText(/no bloquean Reconocimiento/i)).not.toBeInTheDocument()
    expect(screen.getByText('Clientes que vuelven')).toBeInTheDocument()
    expect(screen.getByText('67 %')).toBeInTheDocument()
    expect(screen.getByText('Entrenamientos que mejor funcionan')).toBeInTheDocument()
    expect(screen.getByText('Fidelización de clientes')).toBeInTheDocument()
    expect(screen.queryByText(/respuesta mediana/i)).not.toBeInTheDocument()
    expect(screen.queryByText(/ticket medio/i)).not.toBeInTheDocument()
  })

  it('lets eligible users vote and shows locked proposal preview under 75 reviews', async () => {
    const poll = {
      id: 'p1',
      title: '¿Añadimos avisos por WhatsApp?',
      description: 'Recordatorios 2h antes.',
      poll_type: 'yes_no' as const,
      status: 'open' as const,
      category_tag: 'Notificaciones',
      total_weighted_votes: 0,
      total_voters: 0,
      my_vote_option_id: null,
      my_vote_weight: null,
      options: [
        { id: 'o1', label: 'Sí, quiero implementarla', description: '', sort_order: 1, weighted_votes: 0, raw_votes: 0, share_percent: 0, is_user_choice: false },
        { id: 'o2', label: 'No es prioritaria ahora', description: '', sort_order: 2, weighted_votes: 0, raw_votes: 0, share_percent: 0, is_user_choice: false },
      ],
    }

    mockApi
      .mockResolvedValueOnce({
        eligibility: {
          qualifying_review_count: 15,
          review_milestone: 15,
          can_vote: true,
          vote_weight: 1.5,
          can_propose: false,
          rank_label: 'Colaborador destacado',
          next_threshold: 25,
          remaining_reviews: 10,
          ladder: [
            { threshold: 5, rank: 'Colaborador', benefit: 'Voto ×1', reached: true },
            { threshold: 15, rank: 'Colaborador destacado', benefit: 'Voto ×1,5', reached: true },
            { threshold: 25, rank: 'Embajador', benefit: 'Voto ×2', reached: false },
            { threshold: 75, rank: 'Embajador de élite', benefit: 'Enviar propuestas', reached: false },
          ],
        },
        polls: [poll],
        proposals: [],
      })
      .mockResolvedValueOnce({
        eligibility: {
          qualifying_review_count: 15,
          review_milestone: 15,
          can_vote: true,
          vote_weight: 1.5,
          can_propose: false,
          rank_label: 'Colaborador destacado',
          next_threshold: 25,
          remaining_reviews: 10,
          ladder: [
            { threshold: 5, rank: 'Colaborador', benefit: 'Voto ×1', reached: true },
            { threshold: 15, rank: 'Colaborador destacado', benefit: 'Voto ×1,5', reached: true },
            { threshold: 25, rank: 'Embajador', benefit: 'Voto ×2', reached: false },
            { threshold: 75, rank: 'Embajador de élite', benefit: 'Enviar propuestas', reached: false },
          ],
        },
        poll: {
          ...poll,
          total_weighted_votes: 1.5,
          total_voters: 1,
          my_vote_option_id: 'o1',
          my_vote_weight: 1.5,
          options: [
            { ...poll.options[0], weighted_votes: 1.5, raw_votes: 1, share_percent: 100, is_user_choice: true },
            poll.options[1],
          ],
        },
      })

    render(
      <MemoryRouter>
        <CommunityVotingPanel userId="client-15" />
      </MemoryRouter>,
    )

    expect(await screen.findByText(/Colaborador destacado · Voto ×1,5/)).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: /sí, quiero implementarla/i }))
    expect(screen.getByText('Tu voto')).toBeInTheDocument()

    // Switch vote instantly to the other option
    mockApi.mockResolvedValueOnce({
      eligibility: {
        qualifying_review_count: 15,
        review_milestone: 15,
        can_vote: true,
        vote_weight: 1.5,
        can_propose: false,
        rank_label: 'Colaborador destacado',
        next_threshold: 25,
        remaining_reviews: 10,
        ladder: [],
      },
      poll: {
        ...poll,
        total_weighted_votes: 1.5,
        total_voters: 1,
        my_vote_option_id: 'o2',
        my_vote_weight: 1.5,
        options: [
          poll.options[0],
          { ...poll.options[1], weighted_votes: 1.5, raw_votes: 1, share_percent: 100, is_user_choice: true },
        ],
      },
    })
    fireEvent.click(screen.getByRole('button', { name: /no es prioritaria ahora/i }))
    expect(screen.getByRole('button', { name: /no es prioritaria ahora/i })).toHaveAttribute('aria-pressed', 'true')
    expect(screen.getByRole('button', { name: /sí, quiero implementarla/i })).toHaveAttribute('aria-pressed', 'false')

    fireEvent.click(screen.getByRole('tab', { name: /propuestas/i }))
    expect(screen.getByText(/Embajador de élite · 75 reseñas verificadas/i)).toBeInTheDocument()
  })

  it('shows polls in read-only mode with a clear locked voting card under 5 reviews and no progression rail', async () => {
    mockApi.mockResolvedValueOnce({
      eligibility: {
        qualifying_review_count: 0,
        review_milestone: 0,
        can_vote: false,
        vote_weight: 0,
        can_propose: false,
        rank_label: 'Sin rango',
        next_threshold: 5,
        remaining_reviews: 5,
        ladder: [],
      },
      polls: [
        {
          id: 'p-locked',
          title: '¿Añadimos avisos por WhatsApp?',
          description: 'Recordatorios 2h antes.',
          poll_type: 'yes_no',
          status: 'open',
          category_tag: 'Notificaciones',
          total_weighted_votes: 10,
          total_voters: 6,
          my_vote_option_id: null,
          my_vote_weight: null,
          options: [
            { id: 'o1', label: 'Sí, quiero implementarla', description: '', sort_order: 1, weighted_votes: 8, raw_votes: 5, share_percent: 80, is_user_choice: false },
            { id: 'o2', label: 'No es prioritaria ahora', description: '', sort_order: 2, weighted_votes: 2, raw_votes: 1, share_percent: 20, is_user_choice: false },
          ],
        },
      ],
      proposals: [],
    })

    render(
      <MemoryRouter>
        <CommunityVotingPanel userId="client-0" />
      </MemoryRouter>,
    )

    expect(await screen.findByRole('heading', { name: 'Votaciones de la comunidad' })).toBeInTheDocument()
    expect(screen.getAllByText('¿Añadimos avisos por WhatsApp?').length).toBeGreaterThan(0)
    expect(screen.getByText('Votación bloqueada')).toBeInTheDocument()
    expect(screen.getByText('5 reseñas verificadas')).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: /sí, quiero implementarla/i })).not.toBeInTheDocument()
    expect(screen.queryByText('Tu peso en la comunidad')).not.toBeInTheDocument()
    expect(screen.queryByText(/modo lectura/i)).not.toBeInTheDocument()
  })

  it('renders AdminVoting composer and lets admins switch between multi-choice and yes/no', async () => {
    mockApi.mockResolvedValueOnce({
      polls: [],
      proposals: [],
      feedback_suggestions: [],
    })
    render(
      <MemoryRouter>
        <AdminVoting />
      </MemoryRouter>,
    )

    expect(await screen.findByText('Votaciones y propuestas comunitarias')).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: /sí \/ no sobre una feature/i }))
    expect(screen.getByText(/se crearán automáticamente las opciones/i)).toBeInTheDocument()
  })
})
