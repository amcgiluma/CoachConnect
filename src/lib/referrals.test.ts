import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { api } from './api'
import {
  buildShareUrl,
  captureReferralFromLocation,
  claimPendingReferralOnLogin,
  clearAllPendingReferrals,
  clearPendingReferralWelcome,
  getEffectivePendingReferral,
  readPendingReferralWelcome,
  resetReferralClaimSession,
  saveManualReferralCode,
} from './referrals'

vi.mock('./api', () => ({
  api: vi.fn(),
  ApiError: class ApiError extends Error {
    status: number
    constructor(message: string, status: number) {
      super(message)
      this.status = status
    }
  },
}))

describe('referral attribution persistence and URL building', () => {
  beforeEach(() => {
    clearAllPendingReferrals()
  })

  afterEach(() => {
    clearAllPendingReferrals()
    resetReferralClaimSession()
    vi.clearAllMocks()
  })

  it('applies last-touch within 30 days for visited referral links', () => {
    captureReferralFromLocation('/entrenadores/coach-1', '?ref=FIRST-1')
    expect(getEffectivePendingReferral()?.code).toBe('FIRST-1')

    captureReferralFromLocation('/buscar', '?category=fitness&ref=SECOND-2')
    const effective = getEffectivePendingReferral()
    expect(effective?.code).toBe('SECOND-2')
    expect(effective?.landingKind).toBe('discipline')
    expect(effective?.landingPath).toBe('/buscar?category=fitness')
  })

  it('prioritizes explicit manual code over visited link and falls back to user_metadata across devices', () => {
    captureReferralFromLocation('/entrenadores/coach-1', '?ref=LINK-CODE')
    saveManualReferralCode('MANUAL-99', '/entrenadores/coach-2')
    expect(getEffectivePendingReferral()?.code).toBe('MANUAL-99')
    expect(getEffectivePendingReferral()?.source).toBe('manual')

    // Simulate confirming email on a fresh browser/device with no localStorage or cookies.
    clearAllPendingReferrals()
    const fromMetadata = getEffectivePendingReferral({
      referral_code: 'META-55',
      referral_source: 'link',
      referral_landing_path: '/entrenadores/coach-1?training=svc-1',
      referral_landing_kind: 'training',
    })
    expect(fromMetadata?.code).toBe('META-55')
    expect(fromMetadata?.source).toBe('metadata')
    expect(fromMetadata?.landingPath).toBe('/entrenadores/coach-1?training=svc-1')
  })

  it('discards link attributions older than 30 days', () => {
    const expiredDate = new Date(Date.now() - 31 * 24 * 60 * 60 * 1000).toISOString()
    const payload = encodeURIComponent(JSON.stringify({
      code: 'OLD-CODE',
      source: 'link',
      capturedAt: expiredDate,
      landingPath: '/',
      landingKind: 'generic',
    }))
    document.cookie = `cc_ref=${payload}; Path=/; SameSite=Lax`
    expect(getEffectivePendingReferral()).toBeNull()
  })

  it('builds clean share URLs with ref parameter and removes transient sid', () => {
    expect(
      buildShareUrl('/buscar?category=fitness&sid=abc123', 'ana-2026', 'https://coachconnect.es'),
    ).toBe('https://coachconnect.es/buscar?category=fitness&ref=ANA-2026')

    expect(
      buildShareUrl('/entrenadores/111?training=222', 'ana-2026', 'https://coachconnect.es'),
    ).toBe('https://coachconnect.es/entrenadores/111?training=222&ref=ANA-2026')
  })

  it('returns the claimed attribution only on first successful claim, not when already attributed', async () => {
    const mockApi = vi.mocked(api)
    mockApi.mockResolvedValueOnce({
      claimed: true,
      already_attributed: false,
      attribution: {
        id: 'attr-1',
        referrer_user_id: 'u2',
        invited_user_id: 'u1',
        referral_code_used: 'ANA-2026',
        attribution_source: 'manual',
        referrer_program: 'client',
        invited_role: 'client',
        landing_path: '/',
        landing_kind: 'generic',
        status: 'attributed',
        created_at: new Date().toISOString(),
      },
    })
    const first = await claimPendingReferralOnLogin({ referral_code: 'ANA-2026', referral_source: 'manual' })
    expect(first?.referral_code_used).toBe('ANA-2026')

    mockApi.mockResolvedValueOnce({
      claimed: false,
      already_attributed: true,
      attribution: {
        id: 'attr-1',
        referrer_user_id: 'u2',
        invited_user_id: 'u1',
        referral_code_used: 'ANA-2026',
        attribution_source: 'manual',
        referrer_program: 'client',
        invited_role: 'client',
        landing_path: '/',
        landing_kind: 'generic',
        status: 'attributed',
        created_at: new Date().toISOString(),
      },
    })
    const repeat = await claimPendingReferralOnLogin({ referral_code: 'ANA-2026', referral_source: 'manual' }, 'u1')
    expect(repeat).toBeNull()
  })

  it('deduplicates concurrent StrictMode claims and persists the welcome modal until dismissed', async () => {
    const mockApi = vi.mocked(api)
    mockApi.mockResolvedValueOnce({
      claimed: true,
      already_attributed: false,
      attribution: {
        id: 'attr-strict',
        referrer_user_id: 'u-ref',
        invited_user_id: 'u-strict',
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

    const meta = { referral_code: 'JUANMA-COCOBOLO', referral_source: 'manual' }
    const [first, second] = await Promise.all([
      claimPendingReferralOnLogin(meta, 'u-strict'),
      claimPendingReferralOnLogin(meta, 'u-strict'),
    ])

    expect(mockApi).toHaveBeenCalledTimes(1)
    expect(first?.referral_code_used).toBe('JUANMA-COCOBOLO')
    expect(second?.referral_code_used).toBe('JUANMA-COCOBOLO')
    expect(readPendingReferralWelcome('u-strict')).toBe('JUANMA-COCOBOLO')

    clearPendingReferralWelcome()
    expect(readPendingReferralWelcome('u-strict')).toBeNull()
  })

  it('preserves referrer program context (rp=coach / rp=client) through share URLs and capture', () => {
    const url = buildShareUrl('/entrenadores/111', 'marcos-pro', 'https://coachconnect.es', 'coach')
    expect(url).toBe('https://coachconnect.es/entrenadores/111?ref=MARCOS-PRO&rp=coach')

    const captured = captureReferralFromLocation('/entrenadores/111', '?ref=MARCOS-PRO&rp=coach')
    expect(captured?.referrerProgram).toBe('coach')
    expect(captured?.landingPath).toBe('/entrenadores/111')
    expect(getEffectivePendingReferral()?.referrerProgram).toBe('coach')
  })
})
