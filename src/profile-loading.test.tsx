import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { MemoryRouter } from 'react-router-dom'
import App, { Account, ProPortal, Trainings } from './App'

const { apiMock } = vi.hoisted(() => ({ apiMock: vi.fn() }))

vi.mock('./auth', () => ({
  AuthProvider: ({ children }: { children: React.ReactNode }) => children,
  useAuth: () => ({
    user: { id: 'coach-1', email: 'correo@example.com' },
    session: null,
    loading: false,
    signOut: vi.fn(),
  }),
}))

vi.mock('./lib/api', () => ({
  api: apiMock,
  ApiError: class ApiError extends Error {
    constructor(message: string, public status: number) { super(message) }
  },
}))

const pending = new Map<string, (value: unknown) => void>()

beforeEach(() => {
  pending.clear()
  apiMock.mockReset()
  apiMock.mockImplementation((path: string) => new Promise((resolve) => pending.set(path, resolve)))
  Object.defineProperty(window, 'localStorage', {
    configurable: true,
    value: { getItem: vi.fn(() => null), setItem: vi.fn(), removeItem: vi.fn(), clear: vi.fn() },
  })
})

afterEach(() => { cleanup(); window.history.replaceState(null, '', '/') })

async function resolveRequest(path: string, value: unknown) {
  await waitFor(() => expect(pending.has(path)).toBe(true))
  await act(async () => pending.get(path)?.(value))
}

describe('profile loading transitions', () => {
  it('never renders the email alias while the account profile is loading and keeps settings separate from trainings', async () => {
    render(<MemoryRouter><Account onAuth={vi.fn()} /></MemoryRouter>)

    expect(screen.getByText('Cargando…')).toBeInTheDocument()
    expect(screen.queryByText(/hola, correo/i)).not.toBeInTheDocument()

    await resolveRequest('/api/v1/me', { id: 'coach-1', display_name: 'Marta Entrenadora', role: 'coach', admin_enabled: true, email: 'correo@example.com', city: 'Madrid' })

    expect(await screen.findByRole('heading', { name: 'Ajustes de cuenta' })).toBeInTheDocument()
    expect(screen.getByRole('heading', { name: 'Mi perfil' })).toBeInTheDocument()
    expect(screen.getByRole('link', { name: 'Administración' })).toHaveAttribute('href', '/admin')
    expect(screen.getByRole('link', { name: 'Mi progreso' })).toHaveAttribute('href', '/cuenta/recompensas')
    expect(screen.getByRole('link', { name: 'Mi entrenamiento' })).toHaveAttribute('href', '/reservas')
    expect(screen.getByRole('link', { name: 'Mis mensajes' })).toHaveAttribute('href', '/mensajes')
    expect(screen.getByRole('link', { name: 'Together' })).toHaveAttribute('href', '/cuenta/together')
    expect(screen.getByRole('link', { name: 'Ajustes de cuenta' })).toHaveAttribute('href', '/cuenta')
    expect(screen.getByRole('link', { name: 'Área profesional' })).toHaveAttribute('href', '/profesional')
    expect(screen.getByRole('button', { name: 'Perfil' })).toHaveAttribute('aria-current', 'page')
    expect(screen.getByRole('button', { name: 'Notificaciones' })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Privacidad' })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Seguridad' })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Feedback' })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Denuncias e incidencias' })).toBeInTheDocument()
    expect(screen.queryByText(/hola, correo/i)).not.toBeInTheDocument()
    expect(screen.queryByRole('heading', { name: 'Sesiones' })).not.toBeInTheDocument()

    expect(screen.queryByText('Saldo promocional')).not.toBeInTheDocument()
    expect(apiMock).not.toHaveBeenCalledWith('/api/v1/loyalty', expect.anything())
  })

  it('shows bookings and pending session feedback in the dedicated trainings tab', async () => {
    render(<MemoryRouter initialEntries={['/reservas']}><Trainings onAuth={vi.fn()} /></MemoryRouter>)

    expect(screen.getByText('Cargando…')).toBeInTheDocument()

    await resolveRequest('/api/v1/me', { id: 'coach-1', display_name: 'Marta Entrenadora', role: 'coach', email: 'correo@example.com', city: 'Madrid' })
    await resolveRequest('/api/v1/bookings?perspective=consumer', [])
    await resolveRequest('/api/v1/packages', [])

    expect(await screen.findByRole('heading', { name: 'Mi entrenamiento' })).toBeInTheDocument()
    expect(screen.getByRole('heading', { name: 'Sesiones' })).toBeInTheDocument()

    await resolveRequest('/api/v1/feedback/pending?perspective=consumer', {
      items: [{
        booking: {
          id: 'booking-feedback-1', status: 'completed', starts_at: '2026-08-13T14:00:00Z', ends_at: '2026-08-13T15:00:00Z', amount_cents: 3500,
          coach_services: { name: 'Fuerza personal', duration_minutes: 60, mode: 'online' },
          coach_profiles: { profiles: { display_name: 'Carlos Entrenador' } },
        },
        perspective: 'consumer', needs_outcome: true, needs_review: true,
        review_deadline: '2026-08-27T15:00:00Z', action_url: '/reservas?booking=booking-feedback-1',
      }],
      reward: { qualifying_review_count: 0, tier: 'standard', attended_sessions: 3, review_milestone: 0, balance_cents: 500, next_tier_at: 10 },
    })

    expect(await screen.findByRole('heading', { name: /1 sesión pendiente de cerrar/i })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: /confirmar resultado/i })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: /valorar entrenador/i })).toBeInTheDocument()
  })

  it('keeps the vertical client sidebar mounted across sections, separates professional workspace, and redirects old rewards links', async () => {
    window.history.replaceState(null, '', '/cuenta#cliente-rewards')
    apiMock.mockImplementation(async (path: string) => {
      if (path === '/api/v1/me') return { id: 'coach-1', display_name: 'Marta Entrenadora', role: 'coach', admin_enabled: true, email: 'correo@example.com', city: 'Madrid' }
      if (path === '/api/v1/loyalty') return {
        qualifying_review_count: 2, review_milestone: 1, attended_sessions: 3, tier: 'standard', balance_cents: 500,
        session_milestones: [10, 25, 50, 100].map(sessions => ({ sessions, earned_credit_cents: null, configured_credit_cents: 0 })),
      }
      if (path === '/api/v1/feedback/pending' || path === '/api/v1/feedback/pending?perspective=consumer') {
        return {
          items: [],
          reward: { qualifying_review_count: 2, tier: 'standard', attended_sessions: 3, review_milestone: 0, balance_cents: 500, next_tier_at: 10 },
        }
      }
      if (path === '/api/v1/bookings?perspective=consumer') return []
      if (path === '/api/v1/packages') return []
      if (path === '/api/v1/conversations') return []
      if (path === '/api/v1/blocks') return []
      if (path === '/api/v1/notifications') return []
      if (path === '/api/v1/notification-preferences') return []
      if (path === '/api/v1/integrations') return { providers: [] }
      if (path === '/api/v1/me/feedback') return {
        reviews: [{ id: 'rev-1', rating: 5, comment: 'Gran técnica', revealed_at: '2026-12-10T10:00:00Z', created_at: '2026-12-09T10:00:00Z', subject_name: 'Carlos', service_name: 'Boxeo', reply: null }],
        product_feedback: [{ id: 1, kind: 'suggestion', message: 'Más filtros', status: 'reviewing', linked_poll_id: null, created_at: '2026-12-08T10:00:00Z' }],
      }
      if (path === '/api/v1/me/incidents') return {
        reports: [{ id: 'rep-1', reason: 'Contenido inapropiado', details: 'Aviso de prueba', status: 'open', created_at: '2026-12-10T10:00:00Z', reported_user_name: 'Usuario X' }],
        session_incidents: [],
      }
      if (path === '/api/v1/coach/profile') return { user_id: 'coach-1', headline: 'Fuerza', bio: 'Entrenamiento funcional', city: 'Madrid', mode: 'hibrido', verification_status: 'verified', responds_now: true, rating: 5, review_count: 1, availability_rules: [{}] }
      if (path === '/api/v1/coach/services') return [{ id: 'service-1' }]
      if (path === '/api/v1/bookings?perspective=coach') return []
      if (path === '/api/v1/categories') return [{ id: 'fitness', name: 'Fitness & fuerza', name_en: 'Fitness & strength', subcategories: ['Musculación'] }]
      return []
    })

    render(<App />)

    expect(await screen.findByRole('heading', { name: 'Mi progreso' })).toBeInTheDocument()
    const language = screen.getByRole('combobox', { name: 'Idioma' })
    const mainNavigation = screen.getByRole('navigation', { name: 'Navegación principal' })
    expect(within(mainNavigation).getByRole('link', { name: 'Marta Entrenadora' })).toHaveAttribute('aria-current', 'page')
    expect(within(mainNavigation).getByRole('link', { name: 'Marta Entrenadora' })).toHaveAttribute('href', '/reservas')

    const navBar = screen.getByRole('navigation', { name: /secciones de tu cuenta/i })
    expect(await screen.findByRole('heading', { name: 'Recompensas' })).toBeInTheDocument()
    expect(window.location.pathname).toBe('/cuenta/recompensas')
    expect(within(navBar).getByRole('link', { name: 'Mi progreso' })).toHaveAttribute('aria-current', 'page')
    expect(await screen.findByText('Saldo promocional')).toBeInTheDocument()

    const progressNav = screen.getByRole('navigation', { name: /secciones de mi progreso/i })
    expect(within(progressNav).getByRole('link', { name: /recompensas/i })).toHaveAttribute('aria-current', 'page')
    expect(within(progressNav).getByRole('link', { name: /estadísticas/i })).toHaveAttribute('href', '/cuenta/estadisticas')
    expect(within(progressNav).getByRole('link', { name: /invitaciones/i })).toHaveAttribute('href', '/cuenta/invitaciones')
    expect(within(progressNav).getByRole('link', { name: /votaciones/i })).toHaveAttribute('href', '/cuenta/votaciones')
    expect(within(progressNav).queryByLabelText(/bloquea/i)).not.toBeInTheDocument()

    // Switching subtabs keeps the Mi progreso subtab bar mounted without popping
    fireEvent.click(within(progressNav).getByRole('link', { name: /invitaciones/i }))
    expect(screen.getByRole('navigation', { name: /secciones de mi progreso/i })).toBe(progressNav)
    expect(within(progressNav).getByRole('link', { name: /invitaciones/i })).toHaveAttribute('aria-current', 'page')

    fireEvent.click(within(navBar).getByRole('link', { name: 'Mi entrenamiento' }))
    expect(await screen.findByRole('heading', { name: 'Mi entrenamiento' })).toBeInTheDocument()
    expect(screen.getByRole('navigation', { name: /secciones de tu cuenta/i })).toBe(navBar)
    expect(screen.queryByText('Cargando…')).not.toBeInTheDocument()
    expect(within(navBar).getByRole('link', { name: 'Mi entrenamiento' })).toHaveAttribute('aria-current', 'page')

    fireEvent.click(within(navBar).getByRole('link', { name: 'Mis mensajes' }))
    expect(await screen.findByRole('heading', { name: 'Tus conversaciones' })).toBeInTheDocument()
    expect(screen.getByRole('navigation', { name: /secciones de tu cuenta/i })).toBe(navBar)
    expect(screen.queryByText('Cargando…')).not.toBeInTheDocument()

    // Header bell opens the notification inbox directly without going through settings
    fireEvent.click(within(mainNavigation).getByRole('link', { name: 'Notificaciones' }))
    expect(await screen.findByRole('heading', { name: 'Notificaciones' })).toBeInTheDocument()
    expect(screen.getByRole('link', { name: /preferencias de avisos/i })).toHaveAttribute('href', '/cuenta?tab=notificaciones')

    // Settings hub with Feedback and Denuncias e incidencias subtabs
    fireEvent.click(within(navBar).getByRole('link', { name: 'Ajustes de cuenta' }))
    expect(await screen.findByRole('heading', { name: 'Ajustes de cuenta' })).toBeInTheDocument()
    expect(screen.getByRole('heading', { name: 'Mi perfil' })).toBeInTheDocument()

    const settingsNav = screen.getByRole('navigation', { name: /secciones de ajustes de cuenta/i })
    fireEvent.click(within(settingsNav).getByRole('button', { name: 'Feedback' }))
    expect(await screen.findByText('Gran técnica')).toBeInTheDocument()
    expect(screen.getByText('Más filtros')).toBeInTheDocument()

    fireEvent.click(within(settingsNav).getByRole('button', { name: 'Denuncias e incidencias' }))
    expect(await screen.findByText('Contenido inapropiado')).toBeInTheDocument()

    // Professional area is a sibling workspace without double left sidebar
    fireEvent.click(within(navBar).getByRole('link', { name: 'Área profesional' }))
    expect(await screen.findByRole('heading', { name: /panel profesional/i })).toBeInTheDocument()
    expect(screen.queryByRole('navigation', { name: /secciones de tu cuenta/i })).not.toBeInTheDocument()
    expect(screen.getByRole('link', { name: 'Modo cliente' })).toHaveAttribute('href', '/reservas')

    fireEvent.click(screen.getByRole('link', { name: /volver a coachconnect/i }))
    expect(await screen.findByRole('heading', { name: '¿Qué quieres entrenar?' })).toBeInTheDocument()
    expect(window.location.pathname).toBe('/')
    expect(screen.getByRole('combobox', { name: 'Idioma' })).toBe(language)

    // Re-entering client space from header avatar pill opens Mi entrenamiento immediately from cache
    fireEvent.click(within(mainNavigation).getByRole('link', { name: 'Marta Entrenadora' }))
    expect(screen.getByRole('heading', { name: 'Mi entrenamiento' })).toBeInTheDocument()
    expect(screen.queryByText('Cargando…')).not.toBeInTheDocument()
  })

  it('uses the unknown-route redirect for a signed-in user without administration permission', async () => {
    window.history.replaceState(null, '', '/admin')
    render(<App />)
    await resolveRequest('/api/v1/me', { id: 'coach-1', display_name: 'Marta', role: 'coach', admin_enabled: false })
    await waitFor(() => expect(window.location.pathname).toBe('/'))
    expect(screen.queryByRole('link', { name: 'Administración' })).not.toBeInTheDocument()
    expect(apiMock.mock.calls.every(([path]) => !path.startsWith('/api/v1/admin/'))).toBe(true)
  })

  it('loads, validates and saves the matching settings in the admin tab', async () => {
    window.history.replaceState(null, '', '/admin?tab=matching')
    const config = {
      fit_weight: 65, quality_weight: 18, reliability_weight: 12, response_weight: 5,
      prior_rating: 4.2, prior_reviews: 8, missing_reliability_percent: 50, missing_response_percent: 50,
      boost_points: 2, boost_days: 60, boost_sessions: 10, rotation_margin: 0.5,
    }
    const settingsPath = '/api/v1/admin/matching/settings'
    apiMock.mockImplementation(async (path: string, options?: RequestInit) => {
      if (path === '/api/v1/me') return { id: 'coach-1', role: 'coach', admin_enabled: true }
      if (path === '/api/v1/feedback/pending') return { items: [] }
      if (path === settingsPath) return options?.method === 'PUT' ? JSON.parse(String(options.body)) : config
      return []
    })
    render(<App />)

    const fit = await screen.findByRole('spinbutton', { name: 'Encaje (%)' })
    expect(fit).toHaveValue(65)
    const prior = screen.getByRole('spinbutton', { name: 'Valoración inicial (sobre 5)' })
    expect(prior).toHaveValue(4.2)
    const save = screen.getByRole('button', { name: 'Guardar configuración' })
    expect(save).toBeDisabled()
    fireEvent.change(prior, { target: { value: '4.4' } })
    fireEvent.change(fit, { target: { value: '70' } })
    fireEvent.click(save)
    expect(screen.getByRole('alert')).toHaveTextContent('Los pesos deben sumar 100 %.')

    fireEvent.change(screen.getByRole('spinbutton', { name: 'Rapidez de respuesta (%)' }), { target: { value: '0' } })
    fireEvent.change(screen.getByRole('spinbutton', { name: 'Duración (días)' }), { target: { value: '45' } })
    fireEvent.click(save)
    expect(await screen.findByText('Configuración guardada.')).toBeInTheDocument()
    expect(apiMock).toHaveBeenCalledWith(settingsPath, {
      method: 'PUT',
      body: JSON.stringify({ ...config, prior_rating: 4.4, fit_weight: 70, response_weight: 0, boost_days: 45 }),
    })
    expect(save).toBeDisabled()
  })

  it.each([true, false])('only shows matching scores when admin_enabled is %s', async (admin) => {
    window.history.replaceState(null, '', '/buscar?category=martial&sid=test')
    const publicPath = '/api/v1/matching/search'
    const adminPath = '/api/v1/admin/matching/search'
    const response = {
      items: [{
        id: 'marcos-sanz', name: 'Marcos Sanz', specialty: 'Muay Thai', category: 'martial', mode: 'presencial',
        city: 'Madrid', rating: 4.8, reviews: 20, price_from: 30, verified: true, specialties: [], languages: [],
      }],
      relaxed_filter: null,
    }

    apiMock.mockImplementation(async (path: string) => {
      if (path === '/api/v1/me') return { id: 'coach-1', role: 'coach', admin_enabled: admin }
      if (path === '/api/v1/feedback/pending') return { items: [] }
      if (path === adminPath) return { ...response, scores: { 'marcos-sanz': 92.16 }, breakdowns: { 'marcos-sanz': { fit: 65, quality: 16.16, reliability: 8, response: 3, boost: 0 } } }
      if (path === publicPath) return response
      return []
    })
    render(<App />)

    expect(await screen.findByText('Marcos Sanz')).toBeInTheDocument()
    if (admin) {
      expect(await screen.findByText('92,16')).toBeInTheDocument()
      expect(screen.getByText('16,16')).toBeInTheDocument()
      expect(apiMock).toHaveBeenCalledWith(adminPath, expect.objectContaining({ method: 'POST', cache: 'no-store' }))
    } else {
      expect(screen.queryByText('Puntuación de matching')).not.toBeInTheDocument()
      expect(screen.queryByText('16,16')).not.toBeInTheDocument()
      expect(apiMock).not.toHaveBeenCalledWith(adminPath, expect.anything())
    }
  })

  it.each(['owner', 'maximum', 'normal'])('shows role badges and limits permission actions for %s', async (role) => {
    window.history.replaceState(null, '', '/admin?tab=users')
    apiMock.mockImplementation(async (path: string) => {
      if (path === '/api/v1/me') return {
        id: 'coach-1', role: 'coach', admin_enabled: true, admin_owner: role === 'owner',
        admin_maximum: role === 'maximum', admin_maximum_available: true,
      }
      if (path === '/api/v1/admin/users') return [
        { id: 'owner-1', display_name: 'Juanma', role: 'consumer', admin_enabled: true, admin_owner: true, access_enabled: true, account_confirmed: true },
        { id: 'maximum-1', display_name: 'Máximo', role: 'consumer', admin_enabled: true, admin_maximum: true, access_enabled: true, account_confirmed: true },
        { id: 'admin-1', display_name: 'Álvaro', role: 'consumer', admin_enabled: true, access_enabled: true, account_confirmed: true },
      ]
      if (path === '/api/v1/feedback/pending') return { items: [] }
      return []
    })
    render(<App />)
    const owner = within((await screen.findByText('Juanma')).closest('article')!)
    const maximum = within(screen.getByText('Máximo').closest('article')!)
    const normal = within(screen.getByText('Álvaro').closest('article')!)
    expect(owner.getByText('Cuenta propietaria')).toHaveClass('role-maximum')
    expect(maximum.getByText('Administrador máximo')).toHaveClass('role-maximum')
    expect(normal.getByText('Administrador')).toHaveClass('role-admin')
    expect(owner.queryByRole('button', { name: /retirar permiso|revocar acceso/i })).not.toBeInTheDocument()
    if (role === 'normal') expect(normal.queryByRole('button', { name: 'Hacer administrador máximo' })).not.toBeInTheDocument()
    else {
      const promote = normal.getByRole('button', { name: 'Hacer administrador máximo' })
      expect(promote).toHaveClass('role-maximum')
      fireEvent.click(promote)
      expect(within(screen.getByRole('dialog')).getByRole('button', { name: 'Hacer administrador máximo' })).toHaveClass('role-maximum')
    }
    if (role === 'owner') expect(maximum.getByRole('button', { name: 'Quitar nivel máximo' })).toBeInTheDocument()
    else expect(maximum.queryByRole('button', { name: 'Quitar nivel máximo' })).not.toBeInTheDocument()
  })

  it('mounts the professional portal only after all overview data is ready', async () => {
    render(<MemoryRouter initialEntries={['/profesional']}><ProPortal onAuth={vi.fn()} /></MemoryRouter>)

    expect(screen.getByText('Cargando…')).toBeInTheDocument()
    expect(screen.queryByRole('heading', { name: /panel profesional/i })).not.toBeInTheDocument()

    await resolveRequest('/api/v1/me', { id: 'coach-1', display_name: 'Marta Entrenadora', role: 'coach', email: 'correo@example.com', city: 'Madrid' })
    expect(screen.getByText('Cargando…')).toBeInTheDocument()
    await resolveRequest('/api/v1/coach/profile', { user_id: 'coach-1', headline: 'Fuerza', bio: 'Entrenamiento funcional', city: 'Madrid', mode: 'hibrido', verification_status: 'verified', responds_now: true, rating: 5, review_count: 1, availability_rules: [{}] })
    await resolveRequest('/api/v1/coach/services', [{ id: 'service-1' }])
    await resolveRequest('/api/v1/bookings?perspective=coach', [])

    expect(await screen.findByRole('heading', { name: /panel profesional/i })).toBeInTheDocument()
    expect(screen.getByText('Marta Entrenadora')).toBeInTheDocument()
    expect(screen.queryByText('Preparando tu resumen')).not.toBeInTheDocument()

    fireEvent.click(screen.getByRole('button', { name: 'Mi perfil' }))
    expect(screen.getByLabelText('Nombre visible')).toHaveValue('Marta Entrenadora')
    expect(screen.queryByText('Cargando tu perfil')).not.toBeInTheDocument()
  })

  it('guides accounts without a coach profile to the overview and hides uploads', async () => {
    render(<MemoryRouter initialEntries={['/profesional?tab=recognition']}><ProPortal onAuth={vi.fn()} /></MemoryRouter>)
    await resolveRequest('/api/v1/me', { id: 'coach-1', display_name: 'Marta', role: 'consumer' })
    await resolveRequest('/api/v1/coach/profile', null)
    await resolveRequest('/api/v1/coach/services', [])
    await resolveRequest('/api/v1/bookings?perspective=coach', [])

    expect(await screen.findByRole('heading', { name: 'Completa tu perfil de entrenador' })).toBeVisible()
    for (const name of ['Validación', 'Servicios', 'Agenda', 'Valoraciones', 'Pagos y vídeo']) {
      expect(screen.queryByRole('button', { name })).not.toBeInTheDocument()
    }
    expect(document.querySelector('input[type="file"]')).toBeNull()
    expect(apiMock).not.toHaveBeenCalledWith('/api/v1/coach/recognition')
    expect(apiMock).not.toHaveBeenCalledWith('/api/v1/coach/credentials/status')

    fireEvent.click(screen.getByRole('link', { name: 'Ir a Resumen' }))
    expect(screen.getByText('Completa tu perfil y especialidad')).toBeVisible()
  })

  it('puts availability before services in the overview and unlocks service creation after saving', async () => {
    apiMock.mockImplementation(async (path: string) => {
      if (path === '/api/v1/me') return { id: 'coach-1', display_name: 'Marta', role: 'coach' }
      if (path === '/api/v1/coach/profile') return { user_id: 'coach-1', headline: 'Fuerza', bio: 'Entrenamiento funcional', city: 'Madrid', availability_rules: [] }
      if (path === '/api/v1/coach/availability') return { rules: [], exceptions: [] }
      if (path.startsWith('/api/v1/coach/calendar')) return { bookings: [], exceptions: [] }
      return []
    })
    render(<MemoryRouter initialEntries={['/profesional']}><ProPortal onAuth={vi.fn()} /></MemoryRouter>)

    const agendaStep = await screen.findByText('Configura tu disponibilidad')
    const serviceStep = screen.getByText('Añade un servicio con precio')
    expect(agendaStep.compareDocumentPosition(serviceStep) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()

    fireEvent.click(screen.getByRole('button', { name: /entrenamientos/i }))
    fireEvent.click(within(screen.getByRole('navigation', { name: /subsecciones de entrenamientos/i })).getByRole('button', { name: 'Servicios' }))
    expect(screen.getByRole('heading', { name: 'Configura tu agenda' })).toBeVisible()
    fireEvent.click(screen.getByRole('link', { name: 'Ir a Agenda' }))
    fireEvent.click(screen.getByRole('button', { name: 'Guardar disponibilidad' }))

    await waitFor(() => expect(apiMock).toHaveBeenCalledWith(
      '/api/v1/coach/availability',
      expect.objectContaining({ method: 'PUT' }),
    ))
    fireEvent.click(within(screen.getByRole('navigation', { name: /subsecciones de entrenamientos/i })).getByRole('button', { name: 'Servicios' }))
    expect(await screen.findByRole('heading', { name: 'Servicios y precios' })).toBeVisible()
  })

  it('switches instantly across all professional tabs without repeated loading screens and renders Spanish labels + inline review reply', async () => {
    window.history.replaceState(null, '', '/profesional')
    apiMock.mockImplementation(async (path: string) => {
      if (path === '/api/v1/me') return { id: 'coach-1', display_name: 'Marta Entrenadora', role: 'coach', email: 'correo@example.com', city: 'Madrid' }
      if (path === '/api/v1/coach/profile') return { user_id: 'coach-1', headline: 'Fuerza y técnica', bio: 'Entrenamiento funcional adaptado a tu nivel y objetivos.', city: 'Madrid', mode: 'hibrido', verification_status: 'verified', responds_now: true, rating: 4.9, review_count: 5, availability_rules: [{ weekday: 0, starts_at: '09:00', ends_at: '19:00' }] }
      if (path === '/api/v1/coach/services') return [{ id: 'service-1', category_id: 'fitness-0', name: 'Sesión de fuerza', description: 'Trabajo completo', mode: 'online', duration_minutes: 60, price_cents: 3500, package_size: 1, active: true, offer_type: 'single', booking_mode: 'instant' }]
      if (path === '/api/v1/bookings?perspective=coach') return []
      if (path === '/api/v1/coach/booking-requests') return [{ id: 'req-1', status: 'awaiting_coach', expires_at: '2026-12-10T10:00:00Z', created_at: '2026-12-08T10:00:00Z', client: { display_name: 'Carlos Ruiz' }, bookings: { starts_at: '2026-12-12T10:00:00Z', coach_services: { name: 'Sesión de fuerza' } }, client_reputation: { unique_reviewers: 4, star_rating: 4.8, reliability_percent: 96, completed_sessions: 8 } }]
      if (path === '/api/v1/coach/reviews') return { summary: { unique_reviewers: 4, star_rating: 4.9, reliability_percent: 98, median_response_minutes: 12 }, items: [{ id: 'rev-1', rating: 5, revealed_at: '2026-12-01T10:00:00Z', punctuality: 5, communication: 5, comment: 'Gran sesión', profiles: { display_name: 'Laura Pérez' }, review_replies: [] }] }
      if (path === '/api/v1/feedback/pending?perspective=coach') return { items: [], reward: { qualifying_review_count: 0, tier: 'standard', attended_sessions: 3, review_milestone: 0, balance_cents: 500, next_tier_at: 10 } }
      if (path === '/api/v1/coach/availability') return { rules: [{ weekday: 0, starts_at: '09:00', ends_at: '19:00' }], exceptions: [] }
      if (path.startsWith('/api/v1/coach/calendar')) return { bookings: [], exceptions: [] }
      if (path === '/api/v1/coach/credentials/status') return { verification_status: 'verified', video_status: 'none', updated_at: '2026-12-01T10:00:00Z', credential: { id: 'cred-1', title: 'CAFyD.pdf', status: 'approved', created_at: '2026-11-01T10:00:00Z' } }
      if (path === '/api/v1/coach/integrations') return { stripe: true, stripe_status: 'active', providers: ['google'], connections: [] }
      if (path === '/api/v1/feedback/pending' || path === '/api/v1/feedback/pending?perspective=consumer') return { items: [], reward: { qualifying_review_count: 0, tier: 'standard', attended_sessions: 3, review_milestone: 0, balance_cents: 500, next_tier_at: 10 } }
      return []
    })

    render(<App />)
    expect(await screen.findByRole('heading', { name: /^resumen$/i })).toBeInTheDocument()

    // Wait for background prewarm to populate requests & reviews cache
    await waitFor(() => expect(apiMock).toHaveBeenCalledWith('/api/v1/coach/booking-requests'))
    await waitFor(() => expect(apiMock).toHaveBeenCalledWith('/api/v1/coach/reviews'))
    await waitFor(() => expect(apiMock).toHaveBeenCalledWith('/api/v1/coach/credentials/status'))

    const proNav = screen.getByRole('navigation', { name: /secciones del panel profesional/i })

    // Open Entrenamientos -> Solicitudes (default subtab) — instant, no LoadingBlock, Spanish status label
    fireEvent.click(within(proNav).getByRole('button', { name: /entrenamientos/i }))
    expect(screen.queryByText('Cargando solicitudes')).not.toBeInTheDocument()
    expect(screen.getByText('Carlos Ruiz')).toBeInTheDocument()
    expect(screen.getByText('Pendiente de respuesta')).toBeInTheDocument()
    expect(screen.queryByText('awaiting coach')).not.toBeInTheDocument()

    // Switch to Servicios inside Entrenamientos via top horizontal subtabs — instant, no LoadingBlock
    const trainingsSubtabs = screen.getByRole('navigation', { name: /subsecciones de entrenamientos/i })
    fireEvent.click(within(trainingsSubtabs).getByRole('button', { name: /servicios/i }))
    expect(screen.queryByText('Cargando tus servicios')).not.toBeInTheDocument()
    expect(screen.getByText('Sesión de fuerza')).toBeInTheDocument()

    // Switch to Agenda inside Entrenamientos — instant, no calendar LoadingBlock
    fireEvent.click(within(trainingsSubtabs).getByRole('button', { name: /agenda/i }))
    expect(screen.queryByText('Cargando el calendario')).not.toBeInTheDocument()
    expect(screen.getByRole('heading', { name: /agenda profesional/i })).toBeInTheDocument()

    // Open Mi crecimiento -> Valoraciones via horizontal subtabs — instant, Spanish dimensions, inline reply composer
    fireEvent.click(within(proNav).getByRole('button', { name: /mi crecimiento/i }))
    const growthSubtabs = screen.getByRole('navigation', { name: /subsecciones de mi crecimiento/i })
    fireEvent.click(within(growthSubtabs).getByRole('button', { name: /valoraciones/i }))
    expect(screen.queryByText('Calculando tu reputación')).not.toBeInTheDocument()
    expect(screen.getByText('Laura Pérez')).toBeInTheDocument()
    expect(screen.getByText(/puntualidad:/i)).toBeInTheDocument()
    expect(screen.getByText(/comunicación:/i)).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: /responder públicamente/i }))
    expect(screen.getByLabelText(/tu respuesta pública/i)).toBeInTheDocument()

    // Open Mi perfil -> Verificación via horizontal subtabs — instant, no LoadingBlock
    fireEvent.click(within(proNav).getByRole('button', { name: /mi perfil/i }))
    const profileSubtabs = screen.getByRole('navigation', { name: /subsecciones de mi perfil/i })
    fireEvent.click(within(profileSubtabs).getByRole('button', { name: /verificación/i }))
    expect(screen.queryByText('Consultando tu validación')).not.toBeInTheDocument()
    expect(screen.getByText('Validación completada')).toBeInTheDocument()

    // Open Pagos -> Cuenta de cobro via horizontal subtabs — instant
    fireEvent.click(within(proNav).getByRole('button', { name: /^pagos/i }))
    const paymentsSubtabs = screen.getByRole('navigation', { name: /subsecciones de pagos/i })
    fireEvent.click(within(paymentsSubtabs).getByRole('button', { name: /cuenta de cobro/i }))
    expect(screen.getByText('Stripe Connect')).toBeInTheDocument()
  })

  it('hides the pending feedback reminder banner on home and shows it inside client and professional areas', async () => {
    window.history.replaceState(null, '', '/')
    const pendingItem = {
      booking: {
        id: 'booking-banner-1',
        status: 'completed',
        starts_at: '2026-12-08T11:00:00Z',
        ends_at: '2026-12-08T12:00:00Z',
        amount_cents: 3500,
      },
      perspective: 'consumer',
      needs_outcome: false,
      needs_review: true,
      review_deadline: '2026-12-22T12:00:00Z',
      action_url: '/reservas?booking=booking-banner-1&feedback=1',
    }
    apiMock.mockImplementation(async (path: string) => {
      if (path === '/api/v1/me') return { id: 'coach-1', display_name: 'Marta Entrenadora', role: 'coach', email: 'correo@example.com', city: 'Madrid' }
      if (path === '/api/v1/feedback/pending?perspective=consumer') return { items: [pendingItem] }
      if (path === '/api/v1/feedback/pending?perspective=coach') return { items: [{ ...pendingItem, perspective: 'coach', action_url: '/profesional?tab=reviews' }] }
      if (path === '/api/v1/categories') return [{ id: 'fitness', name: 'Fitness y fuerza', name_en: 'Fitness & strength', subcategories: ['Musculación'] }]
      if (path === '/api/v1/bookings?perspective=consumer') return []
      if (path === '/api/v1/packages') return []
      if (path === '/api/v1/conversations') return []
      if (path === '/api/v1/blocks') return []
      if (path === '/api/v1/notifications') return []
      if (path === '/api/v1/notification-preferences') return []
      if (path === '/api/v1/integrations') return { providers: [] }
      if (path === '/api/v1/coach/profile') return { user_id: 'coach-1', headline: 'Fuerza', bio: 'Bio', city: 'Madrid', mode: 'hibrido', verification_status: 'verified', availability_rules: [{}] }
      if (path === '/api/v1/coach/services') return []
      if (path === '/api/v1/bookings?perspective=coach') return []
      return []
    })

    render(<App />)

    expect(await screen.findByRole('heading', { name: '¿Qué quieres entrenar?' })).toBeInTheDocument()
    expect(screen.queryByText(/sesión pendiente de cerrar/i)).not.toBeInTheDocument()

    // Entering client space shows the consumer pending feedback banner
    const mainNavigation = screen.getByRole('navigation', { name: 'Navegación principal' })
    fireEvent.click(within(mainNavigation).getByRole('link', { name: 'Marta Entrenadora' }))
    expect(await screen.findByRole('heading', { name: 'Mi entrenamiento' })).toBeInTheDocument()
    expect(await screen.findByRole('link', { name: /valorar sesión/i })).toHaveAttribute('href', '/reservas?booking=booking-banner-1&feedback=1')

    // Entering professional space shows the coach pending feedback banner
    fireEvent.click(screen.getByRole('link', { name: 'Área profesional' }))
    expect(await screen.findByRole('heading', { name: /panel profesional/i })).toBeInTheDocument()
    expect(await screen.findByRole('link', { name: /valorar sesión/i })).toHaveAttribute('href', '/profesional?tab=reviews')
  })
})

it('refreshes an open checkout even when the webhook confirmed it before sync', async () => {
  const booking = {
    id: 'booking-2', starts_at: '2031-02-05T10:00:00Z', ends_at: '2031-02-05T11:00:00Z',
    status: 'pending_payment', coach_services: { name: 'Movilidad' }, amount_cents: 2000,
  }
  render(<MemoryRouter initialEntries={['/reservas?checkout=success&booking=booking-2']}><Trainings onAuth={vi.fn()} /></MemoryRouter>)
  await resolveRequest('/api/v1/me', { id: 'coach-1', display_name: 'Cliente', role: 'consumer' })
  await resolveRequest('/api/v1/bookings?perspective=consumer', [booking])
  await resolveRequest('/api/v1/packages', [])
  const dialog = await screen.findByRole('dialog')
  expect(within(dialog).getByText(/Verificando el pago/)).toBeVisible()
  expect(screen.queryByText(/Pago pendiente/)).toBeNull()
  await resolveRequest('/api/v1/bookings/booking-2/sync-checkout', { status: 'confirmed', reconciled: false })
  await resolveRequest('/api/v1/bookings?perspective=consumer', [{ ...booking, status: 'confirmed' }])
  await resolveRequest('/api/v1/packages', [])
  expect(await within(dialog).findByText(/Confirmada/)).toBeVisible()
})

it('limits both lists and filters upcoming sessions by week', async () => {
  const rows = Array.from({ length: 8 }, (_, i) => {
    const start = new Date(Date.now() + (i < 4 ? -1 : 1) * (i + 1) * 86400000 * 10)
    return { id: String(i), status: i < 4 ? 'completed' : 'confirmed', starts_at: start.toISOString(),
      ends_at: new Date(+start + 3600000).toISOString(), amount_cents: 1000, coach_services: { name: 'Fuerza' } }
  })
  apiMock.mockImplementation(async (path: string) => path.includes('/bookings?') ? rows
    : path.includes('/feedback/') ? { items: [] } : [])
  render(<MemoryRouter initialEntries={['/reservas']}><Trainings onAuth={vi.fn()} /></MemoryRouter>)
  expect(await screen.findAllByText('Ver detalles')).toHaveLength(3)
  fireEvent.click(screen.getByText(/Ver más sesiones/))
  expect(screen.getAllByText('Ver detalles')).toHaveLength(4)
  fireEvent.click(screen.getByText(/Historial \(4\)/))
  expect(screen.getAllByText('Ver detalles')).toHaveLength(3)
  fireEvent.click(screen.getByText(/Próximas \(4\)/))
  fireEvent.change(screen.getByLabelText('Periodo'), { target: { value: 'week' } })
  expect(screen.getByText('No hay sesiones en este periodo.')).toBeVisible()
})

it('summarizes unread coach bookings and lets the coach expand reviews beyond three', async () => {
  window.history.replaceState(null, '', '/profesional?tab=reviews')
  const pendingItems = Array.from({ length: 5 }, (_, i) => ({
    booking: {
      id: String(i), status: 'completed', amount_cents: 2500,
      starts_at: '2026-11-18T10:00:00Z', ends_at: '2026-11-18T11:00:00Z',
      profiles: { display_name: 'Cliente ' + i }, coach_services: { name: 'Fuerza' },
    },
    needs_review: true, needs_outcome: false, action_url: '/profesional?tab=reviews',
  }))
  apiMock.mockImplementation(async (path: string) => {
    if (path === '/api/v1/me') return { id: 'coach-1', display_name: 'Marta', role: 'coach' }
    if (path === '/api/v1/coach/profile') return { user_id: 'coach-1', verification_status: 'verified' }
    if (path === '/api/v1/notifications') return [
      { id: 'a', kind: 'booking.confirmed', action_url: '/profesional?tab=availability&booking=1', body: 'Ana entrenará mañana' },
      { id: 'b', kind: 'booking.confirmed', action_url: '/reservas?booking=2' },
      { id: 'c', kind: 'booking.confirmed', action_url: '/profesional?tab=availability&booking=3', read_at: '2026-12-01' },
    ]
    if (path === '/api/v1/feedback/pending?perspective=coach') return { items: pendingItems }
    if (path === '/api/v1/coach/reviews') return { items: [], summary: {} }
    return []
  })
  render(<App />)
  expect(await screen.findByRole('link', { name: /Nueva reserva.*Ana entrenará mañana/ })).toHaveAttribute('href', '/notificaciones')
  expect(await screen.findAllByText('Valorar cliente')).toHaveLength(3)
  fireEvent.click(screen.getByText('Ver las 2 restantes'))
  expect(screen.getAllByText('Valorar cliente')).toHaveLength(5)
  fireEvent.click(screen.getByText('Ver menos'))
  expect(screen.getAllByText('Valorar cliente')).toHaveLength(3)
})


it('shows upcoming and past trainings at a glance inside ProOverview', async () => {
  window.history.replaceState(null, '', '/profesional')
  apiMock.mockImplementation(async (path: string) => {
    if (path === '/api/v1/me') return { id: 'coach-1', display_name: 'Marta', role: 'coach' }
    if (path === '/api/v1/coach/profile') return { user_id: 'coach-1', verification_status: 'verified', availability_rules: [{}] }
    if (path === '/api/v1/coach/services') return [{ id: 's-1', name: 'Fuerza' }]
    if (path === '/api/v1/bookings?perspective=coach') return [
      {
        id: 'b-upcoming', status: 'confirmed', amount_cents: 3500,
        starts_at: '2027-05-10T10:00:00Z', ends_at: '2027-05-10T11:00:00Z',
        profiles: { display_name: 'Sofía' }, coach_services: { name: 'Fuerza funcional', mode: 'online' },
      },
      {
        id: 'b-past', status: 'completed', amount_cents: 3500,
        starts_at: '2026-01-10T10:00:00Z', ends_at: '2026-01-10T11:00:00Z',
        profiles: { display_name: 'Pablo' }, coach_services: { name: 'Movilidad', mode: 'presencial' },
      },
    ]
    return []
  })
  render(<App />)
  expect(await screen.findByText('Próximos entrenamientos')).toBeInTheDocument()
  expect(screen.getByText('Entrenamientos pasados')).toBeInTheDocument()
  expect(screen.getByText('Fuerza funcional')).toBeInTheDocument()
  expect(screen.getByText('Movilidad')).toBeInTheDocument()
})

it('paginates coach training history with filters and shows coach incidents under Mi perfil', async () => {
  window.history.replaceState(null, '', '/profesional?tab=history')
  const bookings = Array.from({ length: 8 }, (_, idx) => ({
    id: `hist-${idx + 1}`,
    status: idx % 2 === 0 ? 'completed' : 'cancelled',
    amount_cents: 3000,
    starts_at: new Date(Date.UTC(2026, 0, idx + 1, 10, 0)).toISOString(),
    ends_at: new Date(Date.UTC(2026, 0, idx + 1, 11, 0)).toISOString(),
    profiles: { display_name: `Cliente ${idx + 1}` },
    coach_services: { name: `Sesión ${idx + 1}`, mode: 'online' },
  }))
  apiMock.mockImplementation(async (path: string) => {
    if (path === '/api/v1/me') return { id: 'coach-1', display_name: 'Marta', role: 'coach' }
    if (path === '/api/v1/coach/profile') return { user_id: 'coach-1', verification_status: 'verified', availability_rules: [{}] }
    if (path === '/api/v1/coach/services') return [{ id: 's-1', name: 'Fuerza' }]
    if (path === '/api/v1/bookings?perspective=coach') return bookings
    if (path === '/api/v1/me/incidents') {
      return {
        reports: [],
        session_incidents: [
          {
            id: 'inc-active',
            booking_id: 'hist-1',
            outcome: 'disputed',
            circumstances: [],
            note: '',
            created_at: '2026-12-12T10:00:00Z',
            booking_status: 'disputed',
            outcome_status: 'disputed',
            service_name: 'Pilates individual',
            counterparty_name: 'Luis Gómez',
            session_starts_at: '2026-12-11T10:00:00Z',
            role: 'coach',
          },
        ],
      }
    }
    return []
  })
  render(<App />)
  expect(await screen.findByText(/Página 1 de 2/i)).toBeInTheDocument()
  fireEvent.click(screen.getByRole('button', { name: /página siguiente/i }))
  expect(screen.getByText(/Página 2 de 2/i)).toBeInTheDocument()

  const proNav = screen.getByRole('navigation', { name: /secciones del panel profesional/i })
  fireEvent.click(within(proNav).getByRole('button', { name: /mi perfil/i }))
  const profileSubtabs = screen.getByRole('navigation', { name: /subsecciones de mi perfil/i })
  fireEvent.click(within(profileSubtabs).getByRole('button', { name: /incidencias/i }))
  expect(await screen.findByText('Pilates individual')).toBeInTheDocument()
  expect(screen.getByRole('button', { name: /abrir disputa/i })).toBeInTheDocument()
})
