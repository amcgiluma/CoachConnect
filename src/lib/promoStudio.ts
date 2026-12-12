import { api } from './api'
import { buildShareUrl } from './referrals'
import { sanitizePublicSocialLinks, type CoachSocialLinks, type SocialPlatform } from './socialLinks'

export type PromoFormat = 'story' | 'post' | 'poster' | 'card'
export type PromoContentMode = 'profile' | 'training' | 'recognition'
export type PromoPaletteId = 'coachconnect' | 'paper' | 'slate' | 'clay' | 'forest'
export type PromoFontPair = 'technical' | 'editorial' | 'athletic'
export type PromoLayoutVariant = 'hero-top' | 'qr-top' | 'split'
export type PromoQrAlignment = 'left' | 'center' | 'right'
export type PromoPhotoSource = 'avatar' | 'service_cover' | 'custom' | 'none'
export type PromoPhotoFrame = 'auto' | 'square' | 'landscape' | 'portrait'

export type PromoExportKind = 'png' | 'pdf'

export type PromoFormatSpec = {
  id: PromoFormat
  label: string
  ratioLabel: string
  width: number
  height: number
  exports: PromoExportKind[]
  pdfMm?: { width: number; height: number; orientation: 'portrait' | 'landscape' }
}

export const PROMO_FORMATS: ReadonlyArray<PromoFormatSpec> = [
  {
    id: 'story',
    label: 'Historia',
    ratioLabel: '1080×1920',
    width: 1080,
    height: 1920,
    exports: ['png'],
  },
  {
    id: 'post',
    label: 'Publicación',
    ratioLabel: '1080×1350',
    width: 1080,
    height: 1350,
    exports: ['png'],
  },
  {
    id: 'poster',
    label: 'Cartel A4',
    ratioLabel: 'A4 PDF',
    width: 1754,
    height: 2480,
    exports: ['pdf'],
    pdfMm: { width: 210, height: 297, orientation: 'portrait' },
  },
  {
    id: 'card',
    label: 'Tarjeta',
    ratioLabel: '85×55 mm',
    width: 1205,
    height: 780,
    exports: ['png', 'pdf'],
    pdfMm: { width: 85, height: 55, orientation: 'landscape' },
  },
]

export function getPromoFormatSpec(format: PromoFormat): PromoFormatSpec {
  return PROMO_FORMATS.find((item) => item.id === format) || PROMO_FORMATS[0]
}

export type PromoPaletteSpec = {
  id: PromoPaletteId
  label: string
  isDark: boolean
  bg: string
  surface: string
  surfaceAlt: string
  ink: string
  muted: string
  border: string
  accent: string
  onAccent: string
  badgeBg: string
  badgeInk: string
  badgeBorder: string
}

export const PROMO_PALETTES: ReadonlyArray<PromoPaletteSpec> = [
  {
    id: 'coachconnect',
    label: 'CoachConnect',
    isDark: true,
    bg: '#11120f',
    surface: '#1b1e18',
    surfaceAlt: '#242920',
    ink: '#f7f7f2',
    muted: '#b9bdb2',
    border: '#343a2f',
    accent: '#c8ff20',
    onAccent: '#11120f',
    badgeBg: '#23281e',
    badgeInk: '#eef5d8',
    badgeBorder: '#434d39',
  },
  {
    id: 'paper',
    label: 'Papel y tinta',
    isDark: false,
    bg: '#f5f4ee',
    surface: '#ffffff',
    surfaceAlt: '#ebece4',
    ink: '#11120f',
    muted: '#555a4f',
    border: '#d6d8ce',
    accent: '#486600',
    onAccent: '#ffffff',
    badgeBg: '#edf1e1',
    badgeInk: '#243200',
    badgeBorder: '#c5d1a6',
  },
  {
    id: 'slate',
    label: 'Pizarra',
    isDark: true,
    bg: '#111722',
    surface: '#1a2333',
    surfaceAlt: '#222e42',
    ink: '#f4f7fc',
    muted: '#a9b8cf',
    border: '#314059',
    accent: '#7dd3fc',
    onAccent: '#0d1926',
    badgeBg: '#1e2c40',
    badgeInk: '#dff3ff',
    badgeBorder: '#3b5375',
  },
  {
    id: 'clay',
    label: 'Arcilla',
    isDark: false,
    bg: '#f6efe6',
    surface: '#fffdf9',
    surfaceAlt: '#ece2d6',
    ink: '#1f1916',
    muted: '#665a51',
    border: '#dccfc0',
    accent: '#c2512c',
    onAccent: '#ffffff',
    badgeBg: '#f6e4da',
    badgeInk: '#6e2812',
    badgeBorder: '#dfb8a6',
  },
  {
    id: 'forest',
    label: 'Bosque',
    isDark: true,
    bg: '#10211a',
    surface: '#183026',
    surfaceAlt: '#203d31',
    ink: '#f2f8f5',
    muted: '#a6c2b6',
    border: '#2f5244',
    accent: '#8ef0c3',
    onAccent: '#0d2018',
    badgeBg: '#1c3b2f',
    badgeInk: '#d7f9ea',
    badgeBorder: '#3a6b57',
  },
]

export type PromoFontSpec = {
  id: PromoFontPair
  label: string
  sample: string
  display: string
  body: string
  mono: string
  uppercaseDisplay?: boolean
}

export const PROMO_FONT_PAIRS: ReadonlyArray<PromoFontSpec> = [
  {
    id: 'technical',
    label: 'Técnica',
    sample: 'Sora · Manrope',
    display: '"Sora", "Manrope", system-ui, -apple-system, sans-serif',
    body: '"Manrope", system-ui, -apple-system, sans-serif',
    mono: '"IBM Plex Mono", ui-monospace, monospace',
  },
  {
    id: 'editorial',
    label: 'Editorial',
    sample: 'Serif · Manrope',
    display: 'Georgia, "Times New Roman", serif',
    body: '"Manrope", system-ui, -apple-system, sans-serif',
    mono: '"IBM Plex Mono", ui-monospace, monospace',
  },
  {
    id: 'athletic',
    label: 'Atlética',
    sample: 'MAYÚSCULAS · Sora',
    display: '"Sora", "Arial Narrow", system-ui, sans-serif',
    body: '"Manrope", system-ui, -apple-system, sans-serif',
    mono: '"IBM Plex Mono", ui-monospace, monospace',
    uppercaseDisplay: true,
  },
]

export const PROMO_ACCENT_PRESETS: ReadonlyArray<string> = [
  '#c8ff20',
  '#486600',
  '#7dd3fc',
  '#c2512c',
  '#8ef0c3',
  '#f4d777',
]

export type PromoRecognitionItem = {
  id: string
  code: string
  label: string
  category: string
  icon_key: string
}

export type PromoInternalRank = {
  tier: 'destacado_s' | 'destacado_ss' | 'destacado_sss'
  code: 'S' | 'SS' | 'SSS'
  label: string
}

export type PromoStudioConfig = {
  format: PromoFormat
  content_mode: PromoContentMode
  service_id: string | null
  selected_recognitions: string[]
  include_internal_rank: boolean
  include_social_links: boolean
  selected_social_platforms: SocialPlatform[]
  show_coach_avatar_on_training: boolean
  palette_id: PromoPaletteId
  accent_color: string | null
  font_pair: PromoFontPair
  layout_variant: PromoLayoutVariant
  qr_alignment: PromoQrAlignment
  photo_source: PromoPhotoSource
  photo_frame: PromoPhotoFrame
  photo_focus_x: number
  photo_focus_y: number
  show_location: boolean
  show_rating: boolean
  show_modality: boolean
  emphasize_training_specs: boolean
  custom_headline: string | null
  custom_subtitle: string | null
  custom_cta: string | null
}

export const DEFAULT_PROMO_STUDIO_CONFIG: PromoStudioConfig = {
  format: 'story',
  content_mode: 'profile',
  service_id: null,
  selected_recognitions: ['verified'],
  include_internal_rank: false,
  include_social_links: true,
  selected_social_platforms: ['instagram', 'tiktok', 'youtube', 'linkedin', 'website'],
  show_coach_avatar_on_training: true,
  palette_id: 'coachconnect',
  accent_color: null,
  font_pair: 'technical',
  layout_variant: 'hero-top',
  qr_alignment: 'right',
  photo_source: 'avatar',
  photo_frame: 'auto',
  photo_focus_x: 50,
  photo_focus_y: 32,
  show_location: true,
  show_rating: true,
  show_modality: true,
  emphasize_training_specs: false,
  custom_headline: null,
  custom_subtitle: null,
  custom_cta: null,
}

export type PromoStudioState = {
  verified: boolean
  advanced_unlocked: boolean
  qualified_invitations: number
  required_invitations: number
  referral_code: string | null
  recognitions: PromoRecognitionItem[]
  internal_rank: PromoInternalRank | null
  custom_photo_url: string | null
  config: PromoStudioConfig
  updated_at?: string | null
}

export type PromoServiceSummary = {
  id: string
  name: string
  description?: string | null
  mode: string
  duration_minutes: number
  price_cents: number
  offer_type?: 'single' | 'flex_pack' | 'recurring_plan'
  package_size?: number
  service_format?: 'individual' | 'group'
  min_participants?: number | null
  max_participants?: number | null
  public_area_label?: string | null
  cover_url?: string | null
  cover_thumb_url?: string | null
  categories?: { slug?: string; name_es?: string } | null
}

export type PromoCoachContext = {
  userId: string
  displayName: string
  headline: string
  bio?: string | null
  city?: string | null
  mode: string
  avatarUrl?: string | null
  rating?: number
  reviewCount?: number
  yearsExperience?: number
  socialLinks?: CoachSocialLinks | null
}

export type ResolvedPromoCopy = {
  eyebrow: string
  headline: string
  subtitle: string
  cta: string
  locationText: string | null
  modalityText: string | null
  ratingValue: number | null
  reviewCount: number
  trainingPrice: string | null
  trainingDuration: string | null
  trainingGroupLabel: string | null
  isGroupTraining: boolean
  metaPills: string[]
  socialHandles: Array<{ platform: SocialPlatform; label: string; handle: string }>
}

function hexToRgb(hex: string): { r: number; g: number; b: number } | null {
  const cleaned = hex.replace('#', '').trim()
  if (!/^[0-9a-fA-F]{6}$/.test(cleaned)) return null
  return {
    r: Number.parseInt(cleaned.slice(0, 2), 16),
    g: Number.parseInt(cleaned.slice(2, 4), 16),
    b: Number.parseInt(cleaned.slice(4, 6), 16),
  }
}

export function getReadableInkOn(hex: string): '#11120f' | '#ffffff' {
  const rgb = hexToRgb(hex)
  if (!rgb) return '#11120f'
  const toLinear = (c: number) => {
    const s = c / 255
    return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4
  }
  const lum = 0.2126 * toLinear(rgb.r) + 0.7152 * toLinear(rgb.g) + 0.0722 * toLinear(rgb.b)
  return lum > 0.34 ? '#11120f' : '#ffffff'
}

export function resolvePromoPalette(
  paletteId: PromoPaletteId,
  accentOverride?: string | null,
): PromoPaletteSpec {
  const base = PROMO_PALETTES.find((item) => item.id === paletteId) || PROMO_PALETTES[0]
  if (!accentOverride || !/^#[0-9a-fA-F]{6}$/.test(accentOverride)) return base
  return {
    ...base,
    accent: accentOverride,
    onAccent: getReadableInkOn(accentOverride),
  }
}

export function resolvePromoFontPair(fontPair: PromoFontPair): PromoFontSpec {
  return PROMO_FONT_PAIRS.find((item) => item.id === fontPair) || PROMO_FONT_PAIRS[0]
}

export function formatModeLabel(mode?: string | null): string {
  if (mode === 'online') return 'Online'
  if (mode === 'in_person' || mode === 'presencial') return 'Presencial'
  if (mode === 'both' || mode === 'hybrid' || mode === 'hibrido' || mode === 'híbrido' || mode === 'ambos') {
    return 'Presencial y online'
  }
  return ''
}

export function formatEuroAmount(cents: number): string {
  const euros = cents / 100
  if (cents % 100 === 0) return `${Math.round(euros)} €`
  return `${euros.toFixed(2).replace('.', ',')} €`
}

export function formatSocialHandle(platform: SocialPlatform, rawUrl: string): string {
  try {
    const parsed = new URL(rawUrl)
    const segments = parsed.pathname.split('/').filter(Boolean)
    if (platform === 'instagram') {
      return segments[0] ? `@${segments[0].replace(/^@/, '')}` : 'Instagram'
    }
    if (platform === 'tiktok') {
      return segments[0] ? (segments[0].startsWith('@') ? segments[0] : `@${segments[0]}`) : 'TikTok'
    }
    if (platform === 'youtube') {
      if (segments[0]?.startsWith('@')) return segments[0]
      if (segments[1]) return segments[1]
      return 'YouTube'
    }
    if (platform === 'linkedin') {
      return segments[1] ? `in/${segments[1]}` : 'LinkedIn'
    }
    const host = parsed.hostname.replace(/^www\./, '')
    const path = parsed.pathname && parsed.pathname !== '/' ? parsed.pathname.replace(/\/$/, '') : ''
    const combined = `${host}${path}`
    return combined.length > 28 ? `${combined.slice(0, 27)}…` : combined
  } catch {
    return rawUrl.slice(0, 28)
  }
}

const SOCIAL_SHORT_LABELS: Record<SocialPlatform, string> = {
  instagram: 'IG',
  tiktok: 'TikTok',
  youtube: 'YT',
  linkedin: 'IN',
  website: 'Web',
}

export function buildPromoTargetPath(
  coachId: string,
  contentMode: PromoContentMode,
  selectedService?: PromoServiceSummary | null,
): string {
  if (contentMode === 'training' && selectedService?.id) {
    const groupSuffix = selectedService.service_format === 'group' ? '&group=1' : ''
    return `/entrenadores/${coachId}?training=${encodeURIComponent(selectedService.id)}${groupSuffix}`
  }
  return `/entrenadores/${coachId}`
}

export function buildPromoTargetUrl(
  coachId: string,
  contentMode: PromoContentMode,
  selectedService: PromoServiceSummary | null | undefined,
  referralCode?: string | null,
  origin?: string,
): string {
  const path = buildPromoTargetPath(coachId, contentMode, selectedService)
  return buildShareUrl(path, referralCode, origin, 'coach')
}

export function resolveEffectivePhotoFrame(
  config: PromoStudioConfig,
  image?: { naturalWidth?: number; naturalHeight?: number; width?: number; height?: number } | null,
): 'square' | 'landscape' | 'portrait' {
  if (config.photo_frame && config.photo_frame !== 'auto') {
    return config.photo_frame
  }
  if (config.content_mode === 'training' && config.photo_source === 'service_cover') {
    return 'landscape'
  }
  const w = image?.naturalWidth || image?.width || 0
  const h = image?.naturalHeight || image?.height || 0
  if (w > 0 && h > 0) {
    const ratio = w / h
    if (ratio >= 0.84 && ratio <= 1.2) return 'square'
    if (ratio > 1.2) return 'landscape'
    return 'portrait'
  }
  if (config.photo_source === 'avatar') return 'square'
  return config.content_mode === 'training' ? 'landscape' : 'square'
}

export function resolvePromoPhotoUrl(
  config: PromoStudioConfig,
  coach: PromoCoachContext,
  selectedService: PromoServiceSummary | null | undefined,
  customPhotoUrl?: string | null,
): string | null {
  if (config.photo_source === 'none') return null
  if (config.photo_source === 'custom' && customPhotoUrl) return customPhotoUrl
  if (config.photo_source === 'service_cover') {
    return selectedService?.cover_url || selectedService?.cover_thumb_url || coach.avatarUrl || null
  }
  if (config.content_mode === 'training' && selectedService?.cover_url && config.photo_source === 'avatar') {
    return coach.avatarUrl || selectedService.cover_url
  }
  return coach.avatarUrl || null
}

export function resolvePromoCopy(
  coach: PromoCoachContext,
  config: PromoStudioConfig,
  selectedService: PromoServiceSummary | null | undefined,
  activeRecognitions: PromoRecognitionItem[],
  internalRank: PromoInternalRank | null,
): ResolvedPromoCopy {
  const rawModeLabel = formatModeLabel(selectedService?.mode || coach.mode)
  const rawLocationLabel = selectedService?.public_area_label || coach.city || ''
  const locationText = config.show_location && rawLocationLabel ? rawLocationLabel : null
  const modalityText = config.show_modality && rawModeLabel ? rawModeLabel : null
  const hasRating = Boolean(config.show_rating && coach.rating && coach.reviewCount && coach.reviewCount > 0)
  const ratingValue = hasRating ? Number(coach.rating) : null
  const reviewCount = hasRating ? Number(coach.reviewCount) : 0
  const metaPills: string[] = []

  let defaultEyebrow = 'Perfil profesional'
  let defaultHeadline = coach.displayName || 'Entrenador profesional'
  let defaultSubtitle = coach.headline || 'Reserva tu próxima sesión en CoachConnect.'
  let defaultCta = 'Escanea para reservar'
  let trainingPrice: string | null = null
  let trainingDuration: string | null = null
  let trainingGroupLabel: string | null = null
  let isGroupTraining = false

  if (config.content_mode === 'training' && selectedService) {
    isGroupTraining = selectedService.service_format === 'group'
    defaultEyebrow = isGroupTraining
      ? 'Entrenamiento grupal'
      : (selectedService.categories?.name_es || 'Entrenamiento 1 a 1')
    defaultHeadline = selectedService.name
    defaultSubtitle = selectedService.description?.trim() || coach.headline || `Entrena con ${coach.displayName}`
    defaultCta = isGroupTraining ? 'Escanea y reserva plaza' : 'Escanea para reservar sesión'

    trainingPrice = formatEuroAmount(selectedService.price_cents)
    metaPills.push(trainingPrice)
    if (selectedService.duration_minutes) {
      trainingDuration = `${selectedService.duration_minutes} min`
      metaPills.push(trainingDuration)
    }
    if (isGroupTraining && selectedService.max_participants) {
      const minP = selectedService.min_participants || 2
      trainingGroupLabel = `${minP}–${selectedService.max_participants} plazas`
      metaPills.push(trainingGroupLabel)
    } else if (selectedService.offer_type === 'flex_pack' && (selectedService.package_size || 0) > 1) {
      trainingGroupLabel = `Bono ${selectedService.package_size} sesiones`
      metaPills.push(trainingGroupLabel)
    } else {
      trainingGroupLabel = 'Sesión individual'
    }
    if (modalityText) metaPills.push(modalityText)
    if (locationText && !metaPills.includes(locationText)) metaPills.push(locationText)
  } else if (config.content_mode === 'recognition') {
    const primaryRec = config.include_internal_rank && internalRank
      ? internalRank.label
      : (activeRecognitions[0]?.label || 'Entrenador verificado')
    defaultEyebrow = 'Reconocimiento profesional'
    defaultHeadline = primaryRec
    defaultSubtitle = `${coach.displayName}${coach.headline ? ` · ${coach.headline}` : ''}`
    defaultCta = 'Ver perfil y reservar'

    if (locationText) metaPills.push(locationText)
    if (modalityText) metaPills.push(modalityText)
    if (ratingValue !== null) metaPills.push(`${ratingValue.toFixed(1)} ★ (${reviewCount})`)
  } else {
    if (locationText) metaPills.push(locationText)
    if (modalityText) metaPills.push(modalityText)
    if (ratingValue !== null) {
      metaPills.push(`${ratingValue.toFixed(1)} ★ (${reviewCount})`)
    } else if (coach.yearsExperience && coach.yearsExperience > 0) {
      metaPills.push(`${coach.yearsExperience} años de experiencia`)
    }
  }

  const sanitizedLinks = sanitizePublicSocialLinks(coach.socialLinks)
  const socialHandles: Array<{ platform: SocialPlatform; label: string; handle: string }> = []
  if (config.include_social_links) {
    for (const platform of config.selected_social_platforms) {
      const url = sanitizedLinks[platform]
      if (!url) continue
      socialHandles.push({
        platform,
        label: SOCIAL_SHORT_LABELS[platform],
        handle: formatSocialHandle(platform, url),
      })
    }
  }

  return {
    eyebrow: defaultEyebrow,
    headline: config.custom_headline?.trim() || defaultHeadline,
    subtitle: config.custom_subtitle?.trim() || defaultSubtitle,
    cta: config.custom_cta?.trim() || defaultCta,
    locationText,
    modalityText,
    ratingValue,
    reviewCount,
    trainingPrice,
    trainingDuration,
    trainingGroupLabel,
    isGroupTraining,
    metaPills: metaPills.slice(0, 4),
    socialHandles: socialHandles.slice(0, 4),
  }
}

let promoStudioCache:
  | { userId: string; expiresAt: number; promise: Promise<PromoStudioState>; data?: PromoStudioState }
  | undefined

export function getCachedPromoStudioState(userId?: string | null): PromoStudioState | null {
  if (!userId || promoStudioCache?.userId !== userId || promoStudioCache.expiresAt <= Date.now()) {
    return null
  }
  return promoStudioCache.data ?? null
}

export function prefetchPromoStudioState(userId: string, force = false): Promise<PromoStudioState> {
  if (!force && promoStudioCache?.userId === userId && promoStudioCache.expiresAt > Date.now()) {
    return promoStudioCache.promise
  }
  const promise = api<PromoStudioState>('/api/v1/coach/promo-studio', { cache: 'no-store' })
    .then((data) => {
      if (promoStudioCache?.promise === promise) promoStudioCache.data = data
      return data
    })
    .catch((error) => {
      if (promoStudioCache?.promise === promise) promoStudioCache = undefined
      throw error
    })
  promoStudioCache = { userId, expiresAt: Date.now() + 90_000, promise }
  return promise
}

export function patchCachedPromoStudioState(
  userId: string,
  updater: (prev: PromoStudioState) => PromoStudioState,
) {
  if (promoStudioCache?.userId === userId && promoStudioCache.data) {
    promoStudioCache.data = updater(promoStudioCache.data)
    promoStudioCache.expiresAt = Date.now() + 90_000
  }
}

export function clearPromoStudioCache() {
  promoStudioCache = undefined
}

export async function fetchPromoStudioState(userId?: string, force = false): Promise<PromoStudioState> {
  if (userId) return prefetchPromoStudioState(userId, force)
  return api<PromoStudioState>('/api/v1/coach/promo-studio', { cache: 'no-store' })
}

export async function savePromoStudioConfig(
  config: PromoStudioConfig,
): Promise<{ config: PromoStudioConfig; custom_photo_url: string | null; updated_at: string }> {
  return api<{ config: PromoStudioConfig; custom_photo_url: string | null; updated_at: string }>(
    '/api/v1/coach/promo-studio/config',
    {
      method: 'PUT',
      body: JSON.stringify(config),
    },
  )
}

export async function uploadPromoStudioPhoto(
  photoBase64: string,
): Promise<{ custom_photo_url: string; width: number; height: number; updated_at: string }> {
  return api<{ custom_photo_url: string; width: number; height: number; updated_at: string }>(
    '/api/v1/coach/promo-studio/photo',
    {
      method: 'PUT',
      body: JSON.stringify({ photo_base64: photoBase64 }),
    },
  )
}

export async function deletePromoStudioPhoto(): Promise<{
  custom_photo_url: null
  config: PromoStudioConfig
  updated_at: string
}> {
  return api<{ custom_photo_url: null; config: PromoStudioConfig; updated_at: string }>(
    '/api/v1/coach/promo-studio/photo',
    { method: 'DELETE' },
  )
}

export async function preparePromoPhotoBase64(file: File): Promise<{ base64: string; previewUrl: string }> {
  if (!['image/jpeg', 'image/png', 'image/webp'].includes(file.type)) {
    throw new Error('Usa una imagen JPG, PNG o WebP.')
  }
  if (file.size <= 0 || file.size > 6 * 1024 * 1024) {
    throw new Error('La imagen debe pesar 6 MB como máximo.')
  }

  const objectUrl = URL.createObjectURL(file)
  try {
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const el = new Image()
      el.onload = () => resolve(el)
      el.onerror = () => reject(new Error('No pudimos abrir esta imagen.'))
      el.src = objectUrl
    })
    const maxSide = 1600
    const scale = Math.min(1, maxSide / Math.max(img.naturalWidth, img.naturalHeight))
    const width = Math.max(240, Math.round(img.naturalWidth * scale))
    const height = Math.max(240, Math.round(img.naturalHeight * scale))

    const canvas = document.createElement('canvas')
    canvas.width = width
    canvas.height = height
    const ctx = canvas.getContext('2d')
    if (!ctx) throw new Error('Tu navegador no permite procesar imágenes.')
    ctx.imageSmoothingEnabled = true
    ctx.imageSmoothingQuality = 'high'
    ctx.drawImage(img, 0, 0, width, height)

    const blob = await new Promise<Blob | null>((resolve) => {
      canvas.toBlob(
        (result) => {
          if (result && result.type === 'image/webp' && result.size <= 1_300_000) {
            resolve(result)
            return
          }
          canvas.toBlob((jpeg) => resolve(jpeg), 'image/jpeg', 0.84)
        },
        'image/webp',
        0.84,
      )
    })
    if (!blob) throw new Error('No pudimos comprimir la imagen.')

    const dataUrl = await new Promise<string>((resolve, reject) => {
      const reader = new FileReader()
      reader.onload = () => resolve(typeof reader.result === 'string' ? reader.result : '')
      reader.onerror = () => reject(new Error('No pudimos leer la imagen procesada.'))
      reader.readAsDataURL(blob)
    })
    const comma = dataUrl.indexOf(',')
    return {
      base64: comma >= 0 ? dataUrl.slice(comma + 1) : dataUrl,
      previewUrl: dataUrl,
    }
  } finally {
    URL.revokeObjectURL(objectUrl)
  }
}
