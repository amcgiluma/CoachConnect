import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import {
  AccountProfileVisibilityCard,
  ClientOperationalProfileModal,
} from './ClientProfileViews'
import { ClientTogetherPanel } from './ClientTogetherPanel'
import { clearTogetherCache } from '../lib/together'

const mockApi = vi.fn()

vi.mock('../lib/api', () => ({
  api: (...args: unknown[]) => mockApi(...args),
}))

vi.mock('sonner', () => ({
  toast: {
    success: vi.fn(),
    error: vi.fn(),
  },
}))

const sampleOperationalNoHistory = {
  client_id: 'client-new',
  display_name: 'Lucía Nueva',
  avatar_url: null,
  member_since: '2026-11-01T10:00:00Z',
  history_state: 'no_history',
  completed_sessions: 0,
  reliability_percent: null,
  late_cancellations: 0,
  no_shows: 0,
  rating_visible: false,
  star_rating: null,
  unique_reviewers: 0,
  review_count: 0,
  conduct_dimensions: null,
  access_policy: { reason: 'pending_request', post_completion_days: 30 },
}

const sampleOperationalWithIncidents = {
  client_id: 'client-inc',
  display_name: 'Carlos Ruiz',
  avatar_url: null,
  member_since: '2026-04-01T10:00:00Z',
  history_state: 'has_incidents',
  completed_sessions: 9,
  reliability_percent: 80,
  late_cancellations: 1,
  no_shows: 1,
  rating_visible: true,
  star_rating: 4.3,
  unique_reviewers: 3,
  review_count: 4,
  conduct_dimensions: {
    punctuality: 4.0,
    communication: 4.5,
    respect: 4.8,
    commitment: 4.2,
  },
  access_policy: { reason: 'pending_request', post_completion_days: 30 },
}

const sampleSelfSocial = (shareHours: boolean) => ({
  user_id: 'user-me',
  display_name: 'Ana López',
  avatar_url: null,
  connected_at: null,
  is_self_preview: true,
  stats_locked: false,
  required_invites: null,
  shared_metrics: {
    share_sessions: true,
    share_hours: shareHours,
    share_disciplines: true,
    share_consistency: true,
    share_achievements: true,
  },
  hidden_metrics: shareHours ? [] : ['hours'],
  sessions: { total: 14, last_30_days: 4 },
  hours: shareHours ? { total: 16.5, avg_session_minutes: 70 } : null,
  disciplines: [{ name: 'Fuerza', icon_key: 'dumbbell', share_percent: 100, sessions: 14, hours: shareHours ? 16.5 : null }],
  consistency: {
    current_weeks: 3,
    best_weeks: 5,
    active_months_streak: 2,
    weekly_activity: [
      { week_start: '2026-12-07', week_label: '7 Dic', active: true, sessions: 2 },
    ],
  },
  achievements: [{ kind: 'loyalty', code: 'tier-bronze', label: 'Nivel Bronce', category: 'Fidelización' }],
  activity_series: [{ month_key: '2026-12', label: 'Dic', year: 2026, sessions: 4, ...(shareHours ? { hours: 4.5 } : {}) }],
  shared_groups: [],
})

describe('COA-59 & COA-51 UI components', () => {
  beforeEach(() => {
    mockApi.mockReset()
    clearTogetherCache()
  })

  afterEach(() => {
    cleanup()
  })

  it('distinguishes no-history from incidents in ClientOperationalProfileModal and exposes accessible close button', async () => {
    mockApi.mockResolvedValueOnce(sampleOperationalNoHistory)
    const onClose = vi.fn()
    const { rerender } = render(
      <MemoryRouter>
        <ClientOperationalProfileModal
          clientId="client-new"
          clientName="Lucía Nueva"
          requestSummary="Fuerza 1 a 1"
          canDecide
          onAccept={vi.fn()}
          onReject={vi.fn()}
          onClose={onClose}
        />
      </MemoryRouter>,
    )

    expect(await screen.findByText('Lucía Nueva')).toBeInTheDocument()
    expect(screen.getAllByText('Sin historial').length).toBeGreaterThanOrEqual(1)
    expect(screen.getByRole('button', { name: 'Cerrar perfil operativo de Lucía Nueva' })).toBeInTheDocument()

    mockApi.mockResolvedValueOnce(sampleOperationalWithIncidents)
    rerender(
      <MemoryRouter>
        <ClientOperationalProfileModal
          clientId="client-inc"
          clientName="Carlos Ruiz"
          requestSummary="Fuerza 1 a 1"
          canDecide
          onAccept={vi.fn()}
          onReject={vi.fn()}
          onClose={onClose}
        />
      </MemoryRouter>,
    )

    expect(await screen.findByText('Carlos Ruiz')).toBeInTheDocument()
    expect(screen.getByText('Con incidencias')).toBeInTheDocument()
    expect(screen.getByText(/Registradas 1 cancelación tardía y 1 ausencia/)).toBeInTheDocument()
    expect(screen.getByText('4,3 / 5')).toBeInTheDocument()
  })

  it('switches operational profile between Últimos 90 días and Histórico', async () => {
    const windowedOperational = {
      ...sampleOperationalWithIncidents,
      client_id: 'client-improved',
      display_name: 'Sergio Mejora',
      window_days: 90,
      windows: {
        last_90_days: {
          history_state: 'clean',
          completed_sessions: 6,
          reliability_percent: 100,
          late_cancellations: 0,
          no_shows: 0,
          rating_visible: true,
          star_rating: 4.9,
          unique_reviewers: 3,
          review_count: 3,
          conduct_dimensions: { punctuality: 5, communication: 4.8, respect: 5, commitment: 4.9 },
        },
        all_time: {
          history_state: 'has_incidents',
          completed_sessions: 8,
          reliability_percent: 80,
          late_cancellations: 1,
          no_shows: 1,
          rating_visible: true,
          star_rating: 4.3,
          unique_reviewers: 3,
          review_count: 4,
          conduct_dimensions: { punctuality: 4.0, communication: 4.5, respect: 4.8, commitment: 4.2 },
        },
      },
    }
    mockApi.mockResolvedValueOnce(windowedOperational)

    render(
      <MemoryRouter>
        <ClientOperationalProfileModal
          clientId="client-improved"
          clientName="Sergio Mejora"
          onClose={vi.fn()}
        />
      </MemoryRouter>,
    )

    // Defaults to Últimos 90 días -> clean
    expect(await screen.findByText('Sergio Mejora')).toBeInTheDocument()
    expect(screen.getByText('Sin incidencias')).toBeInTheDocument()
    expect(screen.getByText('100 %')).toBeInTheDocument()

    // Switch to Histórico -> has_incidents
    fireEvent.click(screen.getByRole('tab', { name: 'Histórico' }))
    expect(screen.getByText('Con incidencias')).toBeInTheDocument()
    expect(screen.getByText('80 %')).toBeInTheDocument()
    expect(screen.getByText(/En el histórico: 1 cancelación tardía y 1 ausencia/)).toBeInTheDocument()
  })

  it('lets the client switch between Friends and Coaches previews in /cuenta and updates privacy live', async () => {
    let shareHours = true
    mockApi.mockImplementation(async (path: string, init?: RequestInit) => {
      if (path === '/api/v1/together/me/social-preview') return sampleSelfSocial(shareHours)
      if (path === '/api/v1/me/operational-profile-preview') return sampleOperationalWithIncidents
      if (path === '/api/v1/together/privacy' && init?.method === 'PUT') {
        const body = JSON.parse(String(init.body))
        if (typeof body.share_hours === 'boolean') shareHours = body.share_hours
        return {
          share_sessions: true,
          share_hours: shareHours,
          share_disciplines: true,
          share_consistency: true,
          share_achievements: true,
        }
      }
      return {}
    })

    render(
      <MemoryRouter>
        <AccountProfileVisibilityCard userId="user-me" />
      </MemoryRouter>,
    )

    expect((await screen.findAllByText('16,5 h')).length).toBeGreaterThanOrEqual(1)

    const hoursSwitch = screen.getByRole('switch', { name: /Horas entrenadas/i })
    fireEvent.click(hoursSwitch)

    await waitFor(() => {
      expect(screen.queryAllByText('16,5 h')).toHaveLength(0)
    })
    expect(screen.getByText(/Oculto por privacidad: horas/i)).toBeInTheDocument()

    fireEvent.click(screen.getByRole('tab', { name: /Entrenadores/i }))
    expect(await screen.findByText(/Visible solo para entrenadores/i)).toBeInTheDocument()
    expect(screen.getByText('Con incidencias')).toBeInTheDocument()
  })

  it('supports Together friends, locked/unlocked groups, challenges, Collective Wrapped, and privacy', async () => {
    const overviewData = {
      friend_code: 'AMIGO-ANA99',
      unlocks: {
        qualified_invites: 10,
        can_compare_friends: true,
        can_create_groups: true,
        can_create_challenges: true,
        can_generate_wrapped: true,
        thresholds: { conector: 1, companero: 3, impulsor: 10 },
      },
      privacy: {
        share_sessions: true,
        share_hours: true,
        share_disciplines: true,
        share_consistency: true,
        share_achievements: true,
      },
      friends: [
        {
          friendship_id: 'fr-1',
          user_id: 'user-friend',
          display_name: 'Marcos Gil',
          avatar_url: null,
          connected_at: '2026-10-01T10:00:00Z',
          preview: {
            locked: false,
            sessions: 8,
            hours: null,
            current_streak_weeks: 3,
            top_discipline: 'Boxeo',
            shared_count: 4,
          },
        },
      ],
      incoming_requests: [],
      outgoing_requests: [],
      invited_suggestions: [{ user_id: 'user-inv', display_name: 'Sara Invitada', avatar_url: null }],
      friend_comparison: {
        total_members: 2,
        sessions: {
          sharing_count: 2,
          total: 22,
          average: 11,
          rows: [
            { user_id: 'user-me', display_name: 'Ana López', avatar_url: null, shared: true, value: 14 },
            { user_id: 'user-friend', display_name: 'Marcos Gil', avatar_url: null, shared: true, value: 8 },
          ],
        },
        hours: {
          sharing_count: 1,
          total: 16.5,
          average: 16.5,
          rows: [
            { user_id: 'user-me', display_name: 'Ana López', avatar_url: null, shared: true, value: 16.5 },
            { user_id: 'user-friend', display_name: 'Marcos Gil', avatar_url: null, shared: false, value: null },
          ],
        },
        disciplines: { sharing_count: 2, items: [{ name: 'Fuerza', icon_key: 'dumbbell', members_count: 1, share_percent: 50 }] },
        consistency: { sharing_count: 2, best_current_weeks: 3, rows: [] },
      },
      groups: [
        {
          id: 'grp-1',
          name: 'Club Mañanas',
          description: 'Fuerza y movilidad',
          role: 'owner',
          member_count: 2,
          active_challenges_count: 1,
          wrapped_count: 1,
          created_at: '2026-10-01T10:00:00Z',
        },
      ],
      group_invitations: [],
    }

    const groupDetailData = {
      group: {
        id: 'grp-1',
        name: 'Club Mañanas',
        description: 'Fuerza y movilidad',
        created_by: 'user-me',
        created_at: '2026-10-01T10:00:00Z',
        my_role: 'owner',
      },
      unlocks: overviewData.unlocks,
      members: [
        { user_id: 'user-me', display_name: 'Ana López', avatar_url: null, role: 'owner', status: 'active', joined_at: null, left_at: null, is_me: true, is_friend: false, shared_metrics: overviewData.privacy },
        { user_id: 'user-friend', display_name: 'Marcos Gil', avatar_url: null, role: 'member', status: 'active', joined_at: null, left_at: null, is_me: false, is_friend: true, shared_metrics: { ...overviewData.privacy, share_hours: false } },
      ],
      invited_members: [
        { user_id: 'user-invited', display_name: 'Elena Pendiente', avatar_url: null, status: 'invited' },
      ],
      invitable_friends: [],
      comparison: overviewData.friend_comparison,
      challenges: [
        {
          id: 'ch-1',
          group_id: 'grp-1',
          title: 'Reto noviembre',
          mode: 'team',
          metric: 'sessions',
          target_value: 20,
          start_date: '2026-11-01',
          end_date: '2026-11-30',
          timeline_state: 'active',
          created_by: 'user-me',
          eligible_members_count: 2,
          sharing_members_count: 2,
          team_current: 12,
          team_progress_percent: 60,
          participants: [
            { user_id: 'user-me', display_name: 'Ana López', avatar_url: null, member_status: 'active', frozen_at: null, shared: true, value: 8, progress_percent: 40, completed: false },
            { user_id: 'user-friend', display_name: 'Marcos Gil', avatar_url: null, member_status: 'active', frozen_at: null, shared: true, value: 4, progress_percent: 20, completed: false },
          ],
        },
      ],
      wrapped_editions: [
        {
          id: 'wr-1',
          group_id: 'grp-1',
          group_name: 'Club Mañanas',
          period_label: 'Año 2026',
          period_start: '2026-01-01',
          period_end: '2026-12-12',
          created_at: '2026-12-12T10:00:00Z',
          generated_by: 'user-me',
          generated_by_name: 'Ana López',
          total_members: 2,
          archetype: 'Ritmo sólido',
          headline: '22 sesiones compartidas en este periodo.',
          sessions_block: { sharing_count: 2, total: 22, average: 11, monthly_series: [{ month_key: '2026-11', label: 'Nov', sessions: 12 }] },
          hours_block: { sharing_count: 1, total: 16.5, average: 16.5 },
          disciplines_block: { sharing_count: 2, top_discipline: 'Fuerza', items: [{ name: 'Fuerza', icon_key: 'dumbbell', members_count: 2, share_percent: 100 }] },
          consistency_block: { sharing_count: 2, best_streak_weeks: 5, active_streaks_count: 2 },
          members: [
            { user_id: 'user-me', display_name: 'Ana López', avatar_url: null, sessions: 14, hours: 16.5, disciplines_count: 1, best_streak_weeks: 5 },
            { user_id: 'user-friend', display_name: 'Marcos Gil', avatar_url: null, sessions: 8, hours: null, disciplines_count: 1, best_streak_weeks: 3 },
          ],
        },
      ],
    }

    mockApi.mockImplementation(async (path: string) => {
      if (path === '/api/v1/together/overview') return overviewData
      if (path === '/api/v1/together/groups/grp-1') return groupDetailData
      if (path === '/api/v1/together/friends/user-friend/profile') return { ...sampleSelfSocial(false), user_id: 'user-friend', display_name: 'Marcos Gil', is_self_preview: false }
      return {}
    })

    render(
      <MemoryRouter initialEntries={['/cuenta/together']}>
        <ClientTogetherPanel userId="user-me" />
      </MemoryRouter>,
    )

    expect(await screen.findByText('AMIGO-ANA99')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Copiar código de amistad' })).toBeInTheDocument()
    expect(screen.getByText('Sara Invitada')).toBeInTheDocument()

    // Open friend's social profile modal
    fireEvent.click(screen.getAllByRole('button', { name: /Marcos Gil/i })[0])
    const dialog = await screen.findByRole('dialog')
    expect(within(dialog).getByText('Perfil en Together')).toBeInTheDocument()
    expect(within(dialog).getByText(/Oculto por privacidad: horas/i)).toBeInTheDocument()
    fireEvent.click(within(dialog).getByRole('button', { name: /Cerrar perfil de Marcos Gil/i }))

    // Switch to Groups & Challenges -> Wrapped colectivo (already prefetched!)
    fireEvent.click(screen.getByRole('tab', { name: /Grupos y retos/i }))
    expect((await screen.findAllByText('Club Mañanas')).length).toBeGreaterThanOrEqual(2)
    expect(screen.getByText('Elena Pendiente')).toBeInTheDocument()
    expect(screen.getByText('Pendiente')).toBeInTheDocument()

    fireEvent.click(screen.getByRole('tab', { name: /Objetivos y retos/i }))
    expect(await screen.findByText('Reto noviembre')).toBeInTheDocument()

    fireEvent.click(screen.getByRole('tab', { name: /Wrapped colectivo/i }))
    expect(await screen.findByText('Ritmo sólido')).toBeInTheDocument()
    expect(screen.getByText('Privado')).toBeInTheDocument()
  })
})
