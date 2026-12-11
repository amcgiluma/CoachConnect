import { StrictMode, useEffect, useState } from 'react'
import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { api } from '../lib/api'
import {
  claimPendingReferralOnLogin,
  clearAllPendingReferrals,
  clearPendingReferralWelcome,
  readPendingReferralWelcome,
  REFERRAL_CLAIMED_EVENT,
  resetReferralClaimSession,
} from '../lib/referrals'
import { ReferralWelcomeModal } from './ReferralWelcomeModal'
import '../i18n'

vi.mock('../lib/api', () => ({
  api: vi.fn(),
  ApiError: class ApiError extends Error {
    status: number
    constructor(message: string, status: number) {
      super(message)
      this.status = status
    }
  },
}))

afterEach(() => {
  cleanup()
  clearAllPendingReferrals()
  resetReferralClaimSession()
  vi.clearAllMocks()
})

describe('ReferralWelcomeModal', () => {
  it('shows a centered confirmation with the applied referral code and closes on CTA or Escape', () => {
    const onClose = vi.fn()
    render(<ReferralWelcomeModal code="JUANMA-2026" onClose={onClose} />)

    const dialog = screen.getByRole('dialog')
    expect(dialog).toBeInTheDocument()
    expect(screen.getByRole('heading', { name: '¡Enhorabuena!' })).toHaveFocus()
    expect(screen.getByText(/Te has registrado usando el código/i)).toBeInTheDocument()
    expect(screen.getByText('JUANMA-2026')).toBeInTheDocument()

    fireEvent.keyDown(window, { key: 'Escape' })
    expect(onClose).toHaveBeenCalledTimes(1)

    fireEvent.click(screen.getByRole('button', { name: '¡Genial!' }))
    expect(onClose).toHaveBeenCalledTimes(2)
  })

  it('opens reliably under React StrictMode double-effect execution when a signup referral is claimed', async () => {
    const mockApi = vi.mocked(api)
    mockApi.mockResolvedValueOnce({
      claimed: true,
      already_attributed: false,
      attribution: {
        id: 'attr-1',
        referrer_user_id: 'u-ref',
        invited_user_id: 'u-new',
        referral_code_used: 'JUANMA-COCOBOLO',
        attribution_source: 'manual',
        referrer_program: 'client',
        invited_role: 'client',
        landing_path: '/',
        landing_kind: 'generic',
        status: 'attributed',
        created_at: new Date().toISOString(),
      },
    })

    function Harness() {
      const [code, setCode] = useState<string | null>(null)
      useEffect(() => {
        const onClaimed = (event: Event) => {
          const next = (event as CustomEvent<{ code?: string }>).detail?.code
          if (next) setCode(next)
        }
        window.addEventListener(REFERRAL_CLAIMED_EVENT, onClaimed)
        return () => window.removeEventListener(REFERRAL_CLAIMED_EVENT, onClaimed)
      }, [])
      useEffect(() => {
        const saved = readPendingReferralWelcome('u-new')
        if (saved) setCode(saved)
        let active = true
        void claimPendingReferralOnLogin({ referral_code: 'JUANMA-COCOBOLO', referral_source: 'manual' }, 'u-new')
          .then((attribution) => {
            if (active && attribution?.referral_code_used) {
              setCode(attribution.referral_code_used)
            }
          })
        return () => { active = false }
      }, [])
      return code ? (
        <ReferralWelcomeModal
          code={code}
          onClose={() => {
            clearPendingReferralWelcome()
            setCode(null)
          }}
        />
      ) : null
    }

    render(
      <StrictMode>
        <Harness />
      </StrictMode>,
    )

    expect(await screen.findByRole('heading', { name: '¡Enhorabuena!' })).toBeInTheDocument()
    expect(screen.getByText('JUANMA-COCOBOLO')).toBeInTheDocument()
    expect(mockApi).toHaveBeenCalledTimes(1)
  })
})
