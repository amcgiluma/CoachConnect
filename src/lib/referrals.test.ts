import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import {
  buildShareUrl,
  captureReferralFromLocation,
  clearAllPendingReferrals,
  getEffectivePendingReferral,
  saveManualReferralCode,
} from './referrals'

describe('referral attribution persistence and URL building', () => {
  beforeEach(() => {
    clearAllPendingReferrals()
  })

  afterEach(() => {
    clearAllPendingReferrals()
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
})
