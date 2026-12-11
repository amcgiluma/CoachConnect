import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { api } from '../lib/api'
import { AdminReferrals } from './AdminReferrals'

vi.mock('../lib/api', () => ({ api: vi.fn() }))
const mockApi = vi.mocked(api)

const mockOverview = {
  min_fee_floor_bps: 800,
  settings: {
    client_to_client_referrer_cents: 500,
    client_to_client_invited_cents: 500,
    client_to_coach_referrer_cents: 1000,
    client_to_coach_invited_cents: 1000,
    coach_to_client_referrer_cents: 500,
    coach_to_client_invited_cents: 500,
    coach_to_coach_referrer_cents: 1000,
    coach_to_coach_invited_cents: 1000,
    client_milestone_5_cents: 1000,
    client_milestone_25_cents: 2500,
    client_milestone_50_cents: 5000,
    coach_milestone_5_cents: 1500,
    coach_milestone_10_cents: 2500,
    coach_milestone_10_label: '',
    coach_milestone_25_cents: 5000,
    coach_milestone_50_cents: 10000,
    coach_milestone_50_label: '',
    coach_qualifying_min_sessions: 3,
    coach_qualifying_min_clients: 2,
  },
  metrics: {
    total_attributions: 12,
    qualified_count: 8,
    pending_count: 3,
    blocked_count: 1,
    revoked_count: 0,
    client_promo_issued_cents: 5500,
    client_promo_redeemed_cents: 2000,
    coach_credit_issued_cents: 4500,
    coach_credit_used_cents: 1500,
    revoked_rewards_cents: 0,
    total_active_cost_cents: 10000,
    avg_cost_per_qualified_cents: 1250,
  },
}

describe('AdminReferrals', () => {
  beforeEach(() => {
    mockApi.mockReset()
  })
  afterEach(cleanup)

  it('loads referral metrics and saves updated euro amounts as cents', async () => {
    mockApi
      .mockResolvedValueOnce(mockOverview)
      .mockResolvedValueOnce({ settings: { ...mockOverview.settings, client_to_client_referrer_cents: 750 } })

    render(<AdminReferrals />)

    expect(await screen.findByText(/^100\s*€$/)).toBeInTheDocument()
    expect(screen.getByText(/Suelo 8 %/)).toBeInTheDocument()

    const c2cInput = screen.getByLabelText('Cliente → Cliente · Quien invita (€)')
    fireEvent.change(c2cInput, { target: { value: '7.5' } })
    fireEvent.click(screen.getByRole('button', { name: 'Guardar ajustes' }))

    await waitFor(() => expect(screen.getByText('Ajustes guardados.')).toBeInTheDocument())
    const putCall = mockApi.mock.calls.find(([url, init]) => url === '/api/v1/admin/referrals' && init?.method === 'PUT')
    expect(putCall).toBeTruthy()
    const parsedBody = JSON.parse(String(putCall?.[1]?.body || '{}'))
    expect(parsedBody.client_to_client_referrer_cents).toBe(750)
  })
})
