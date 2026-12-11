import { cleanup, fireEvent, render, screen, within } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { api } from '../lib/api'
import { ClientRewards, clearClientRewardsCache, prefetchClientRewards } from './ClientRewards'

vi.mock('../lib/api', () => ({ api: vi.fn() }))
const mockApi = vi.mocked(api)

const rewards = {
  tier: 'silver',
  balance_cents: 1200,
  attended_sessions: 28,
  qualifying_review_count: 10,
  review_milestone: 10,
  session_milestones: [
    { sessions: 10, earned_credit_cents: 0, configured_credit_cents: 500 },
    { sessions: 25, earned_credit_cents: 400, configured_credit_cents: 900 },
    { sessions: 50, earned_credit_cents: null, configured_credit_cents: 1000 },
    { sessions: 100, earned_credit_cents: null, configured_credit_cents: 0 },
  ],
}

describe('ClientRewards', () => {
  beforeEach(() => {
    mockApi.mockReset()
    clearClientRewardsCache()
  })
  afterEach(cleanup)

  it('shows both tracks and keeps earned credits separate from current settings', async () => {
    mockApi.mockResolvedValue(rewards)
    const prefetched = prefetchClientRewards('client-1')
    render(<ClientRewards userId="client-1" />)
    await prefetched

    expect(mockApi).toHaveBeenCalledTimes(1)
    expect(await screen.findByText('Saldo promocional')).toBeInTheDocument()
    expect(screen.getByText(/^12\s*€$/)).toBeInTheDocument()
    const sessions = within(screen.getByRole('region', { name: 'Sesiones asistidas' }))
    const reviews = within(screen.getByRole('region', { name: 'Reseñas verificadas' }))
    expect(sessions.getAllByRole('button')).toHaveLength(5)
    expect(reviews.getAllByRole('button')).toHaveLength(8)
    expect(sessions.getByRole('button', { name: /nivel oro.*próximo hito/i })).toHaveAttribute('aria-pressed', 'true')
    expect(sessions.getByText('Faltan 22 sesiones')).toBeInTheDocument()

    fireEvent.click(sessions.getByRole('button', { name: /nivel plata.*alcanzado/i }))
    expect(sessions.getByText(/\+4\s*€ de saldo/)).toBeInTheDocument()
    expect(sessions.queryByText(/\+9\s*€/)).not.toBeInTheDocument()
    fireEvent.click(sessions.getByRole('button', { name: /nivel bronce.*alcanzado/i }))
    expect(sessions.queryByText(/\+5\s*€/)).not.toBeInTheDocument()

    expect(reviews.getByText('Faltan 5 reseñas')).toBeInTheDocument()
    expect(reviews.getByText('Previsto')).toBeInTheDocument()
    fireEvent.click(reviews.getByRole('button', { name: /leyenda de la comunidad.*pendiente/i }))
    expect(reviews.getByText(/\+25\s*€ de saldo/)).toBeInTheDocument()
    expect(reviews.getByText('Distinción permanente')).toBeInTheDocument()
  })

  it('offers a retry instead of showing an empty balance if the request fails', async () => {
    mockApi.mockRejectedValueOnce(new Error('Unavailable')).mockResolvedValueOnce(rewards)
    render(<ClientRewards userId="client-1" />)

    expect(await screen.findByRole('alert')).toHaveTextContent('No se pudieron cargar tus recompensas.')
    expect(screen.queryByText('Saldo promocional')).not.toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: 'Reintentar' }))
    expect(await screen.findByText('Saldo promocional')).toBeInTheDocument()
  })
})
