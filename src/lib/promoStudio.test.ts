import jsQR from 'jsqr'
import { describe, expect, it } from 'vitest'
import { captureReferralFromLocation, clearAllPendingReferrals, getEffectivePendingReferral } from './referrals'
import { buildExportFilename, rasterizeBrandedQrToRgba } from './promoRenderer'
import {
  buildPromoTargetUrl,
  DEFAULT_PROMO_STUDIO_CONFIG,
  formatSocialHandle,
  getPromoFormatSpec,
  resolveEffectivePhotoFrame,
  resolvePromoCopy,
  resolvePromoPalette,
  type PromoCoachContext,
  type PromoServiceSummary,
} from './promoStudio'

describe('Promo Studio QR scan & referral attribution', () => {
  const coachId = '11111111-2222-3333-4444-555555555555'
  const referralCode = 'COA-MARCOS2026'

  it('scans the branded QR with centered CoachConnect logo and preserves coach profile referral attribution', () => {
    clearAllPendingReferrals()
    const url = buildPromoTargetUrl(coachId, 'profile', null, referralCode, 'https://coachconnect.es')
    expect(url).toBe(`https://coachconnect.es/entrenadores/${coachId}?ref=${referralCode}&rp=coach`)

    const raster = rasterizeBrandedQrToRgba(url, 320)
    const decoded = jsQR(raster.data, raster.width, raster.height)
    expect(decoded?.data).toBe(url)

    const parsed = new URL(decoded!.data)
    const captured = captureReferralFromLocation(parsed.pathname, parsed.search)
    expect(captured?.code).toBe(referralCode)
    expect(captured?.referrerProgram).toBe('coach')
    expect(captured?.landingKind).toBe('coach_profile')
    expect(getEffectivePendingReferral()?.code).toBe(referralCode)
  })

  it('scans branded QR for individual and group trainings and preserves exact training landing context', () => {
    const individualService: PromoServiceSummary = {
      id: 'aaaa1111-bbbb-2222-cccc-333333333333',
      name: 'Fuerza funcional 1 a 1',
      mode: 'in_person',
      duration_minutes: 60,
      price_cents: 4500,
      service_format: 'individual',
    }
    const groupService: PromoServiceSummary = {
      id: 'dddd4444-eeee-5555-ffff-666666666666',
      name: 'Movilidad en grupo reducido',
      mode: 'both',
      duration_minutes: 50,
      price_cents: 1800,
      service_format: 'group',
      min_participants: 3,
      max_participants: 8,
    }

    for (const [svc, expectedKind] of [
      [individualService, 'training'],
      [groupService, 'group_training'],
    ] as const) {
      clearAllPendingReferrals()
      const url = buildPromoTargetUrl(coachId, 'training', svc, referralCode, 'https://coachconnect.es')
      const raster = rasterizeBrandedQrToRgba(url, 280)
      const decoded = jsQR(raster.data, raster.width, raster.height)
      expect(decoded?.data).toBe(url)

      const parsed = new URL(decoded!.data)
      const captured = captureReferralFromLocation(parsed.pathname, parsed.search)
      expect(captured?.code).toBe(referralCode)
      expect(captured?.referrerProgram).toBe('coach')
      expect(captured?.landingKind).toBe(expectedKind)
    }
  })

  it('defines all four MVP formats with agreed dimensions and export types', () => {
    expect(getPromoFormatSpec('story')).toMatchObject({ width: 1080, height: 1920, exports: ['png'] })
    expect(getPromoFormatSpec('post')).toMatchObject({ width: 1080, height: 1350, exports: ['png'] })
    expect(getPromoFormatSpec('poster')).toMatchObject({
      exports: ['pdf'],
      pdfMm: { width: 210, height: 297, orientation: 'portrait' },
    })
    expect(getPromoFormatSpec('card')).toMatchObject({
      exports: ['png', 'pdf'],
      pdfMm: { width: 85, height: 55, orientation: 'landscape' },
    })
  })

  it('formats COA-54 social handles cleanly and computes readable contrast on custom accents', () => {
    expect(formatSocialHandle('instagram', 'https://www.instagram.com/ana.coach')).toBe('@ana.coach')
    expect(formatSocialHandle('tiktok', 'https://www.tiktok.com/@anafit')).toBe('@anafit')
    expect(formatSocialHandle('youtube', 'https://www.youtube.com/@AnaCoach')).toBe('@AnaCoach')
    expect(formatSocialHandle('linkedin', 'https://www.linkedin.com/in/ana-coach')).toBe('in/ana-coach')
    expect(formatSocialHandle('website', 'https://www.anacoach.es/planes/')).toBe('anacoach.es/planes')

    expect(resolvePromoPalette('coachconnect', '#c8ff20').onAccent).toBe('#11120f')
    expect(resolvePromoPalette('paper', '#1d3557').onAccent).toBe('#ffffff')
  })

  it('builds natural Spanish defaults for group trainings and respects optional social links toggle', () => {
    const coach: PromoCoachContext = {
      userId: coachId,
      displayName: 'Ana Martín',
      headline: 'Fuerza y movilidad sin lesiones',
      city: 'Madrid',
      mode: 'both',
      socialLinks: {
        instagram: 'https://www.instagram.com/ana.martin',
        website: 'https://anacoach.es',
      },
    }
    const groupSvc: PromoServiceSummary = {
      id: 'svc-g1',
      name: 'Core y estabilidad',
      mode: 'in_person',
      duration_minutes: 45,
      price_cents: 1600,
      service_format: 'group',
      min_participants: 4,
      max_participants: 10,
      public_area_label: 'Retiro, Madrid',
    }

    const withSocials = resolvePromoCopy(
      coach,
      { ...DEFAULT_PROMO_STUDIO_CONFIG, content_mode: 'training', include_social_links: true },
      groupSvc,
      [],
      null,
    )
    expect(withSocials.headline).toBe('Core y estabilidad')
    expect(withSocials.metaPills).toContain('16 €')
    expect(withSocials.metaPills).toContain('4–10 plazas')
    expect(withSocials.socialHandles).toHaveLength(2)

    const withoutSocials = resolvePromoCopy(
      coach,
      { ...DEFAULT_PROMO_STUDIO_CONFIG, content_mode: 'profile', include_social_links: false },
      null,
      [],
      null,
    )
    expect(withoutSocials.socialHandles).toHaveLength(0)
    expect(buildExportFilename('Ana Martín', 'poster', 'pdf')).toBe('coachconnect-ana-martin-cartel-a4.pdf')
  })

  it('auto-selects square framing for square avatars, landscape for training covers, and respects explicit overrides', () => {
    expect(
      resolveEffectivePhotoFrame(
        { ...DEFAULT_PROMO_STUDIO_CONFIG, content_mode: 'profile', photo_source: 'avatar', photo_frame: 'auto' },
        { naturalWidth: 600, naturalHeight: 600 },
      ),
    ).toBe('square')
    expect(
      resolveEffectivePhotoFrame(
        { ...DEFAULT_PROMO_STUDIO_CONFIG, content_mode: 'training', photo_source: 'service_cover', photo_frame: 'auto' },
        { naturalWidth: 1200, naturalHeight: 800 },
      ),
    ).toBe('landscape')
    expect(
      resolveEffectivePhotoFrame(
        { ...DEFAULT_PROMO_STUDIO_CONFIG, content_mode: 'profile', photo_source: 'avatar', photo_frame: 'portrait' },
        { naturalWidth: 1200, naturalHeight: 800 },
      ),
    ).toBe('portrait')
  })
})
