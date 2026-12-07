import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { MemoryRouter } from 'react-router-dom'
import App, { Account, ProPortal } from './App'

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
  it('never renders the email alias while the account profile is loading', async () => {
    render(<MemoryRouter><Account onAuth={vi.fn()} /></MemoryRouter>)

    expect(screen.getByText('Preparando tu espacio')).toBeInTheDocument()
    expect(screen.queryByText(/hola, correo/i)).not.toBeInTheDocument()

    await resolveRequest('/api/v1/me', { id: 'coach-1', display_name: 'Marta Entrenadora', role: 'coach', admin_enabled: true, email: 'correo@example.com', city: 'Madrid' })
    expect(screen.getByText('Preparando tu espacio')).toBeInTheDocument()
    await resolveRequest('/api/v1/bookings?perspective=consumer', [])
    await resolveRequest('/api/v1/packages', [])

    expect(await screen.findByRole('heading', { name: 'Hola, Marta Entrenadora.' })).toBeInTheDocument()
    expect(screen.getByRole('link', { name: 'Administración' })).toHaveAttribute('href', '/admin')
    expect(screen.getByRole('link', { name: 'Panel profesional' })).toHaveAttribute('href', '/profesional')
    expect(screen.queryByText(/hola, correo/i)).not.toBeInTheDocument()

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
      reward: { qualifying_review_count: 0, tier: 'standard', commission_discount_bps: 0, effective_platform_fee_percent: 15, next_tier_at: 10 },
    })

    expect(await screen.findByRole('heading', { name: /termina de cerrar tus entrenamientos/i })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: /confirmar resultado/i })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: /valorar entrenador/i })).toBeInTheDocument()
  })

  it('uses the unknown-route redirect for a signed-in user without administration permission', async () => {
    window.history.replaceState(null, '', '/admin')
    render(<App />)
    await resolveRequest('/api/v1/me', { id: 'coach-1', display_name: 'Marta', role: 'coach', admin_enabled: false })
    await waitFor(() => expect(window.location.pathname).toBe('/'))
    expect(screen.queryByRole('link', { name: 'Administración' })).not.toBeInTheDocument()
    expect(apiMock.mock.calls.every(([path]) => !path.startsWith('/api/v1/admin/'))).toBe(true)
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

    expect(screen.getByText('Preparando tu espacio')).toBeInTheDocument()
    expect(screen.queryByRole('heading', { name: /tu trabajo/i })).not.toBeInTheDocument()

    await resolveRequest('/api/v1/me', { id: 'coach-1', display_name: 'Marta Entrenadora', role: 'coach', email: 'correo@example.com', city: 'Madrid' })
    expect(screen.getByText('Preparando tu espacio')).toBeInTheDocument()
    await resolveRequest('/api/v1/coach/profile', { user_id: 'coach-1', headline: 'Fuerza', bio: 'Entrenamiento funcional', city: 'Madrid', mode: 'hibrido', verification_status: 'verified', responds_now: true, rating: 5, review_count: 1, availability_rules: [{}] })
    await resolveRequest('/api/v1/coach/services', [{ id: 'service-1' }])
    await resolveRequest('/api/v1/bookings?perspective=coach', [])

    expect(await screen.findByRole('heading', { name: /tu trabajo/i })).toBeInTheDocument()
    expect(screen.getByText('Marta Entrenadora')).toBeInTheDocument()
    expect(screen.queryByText('Preparando tu resumen')).not.toBeInTheDocument()

    fireEvent.click(screen.getByRole('button', { name: 'Perfil' }))
    expect(screen.getByLabelText('Nombre visible')).toHaveValue('Marta Entrenadora')
    expect(screen.queryByText('Cargando tu perfil')).not.toBeInTheDocument()
  })
})
