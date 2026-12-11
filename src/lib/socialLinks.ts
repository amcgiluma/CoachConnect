export type SocialPlatform = 'instagram' | 'tiktok' | 'youtube' | 'linkedin' | 'website'

export type CoachSocialLinks = Partial<Record<SocialPlatform, string>>

export const SOCIAL_PLATFORMS: ReadonlyArray<{
  key: SocialPlatform
  label: string
  placeholder: string
}> = [
  { key: 'instagram', label: 'Instagram', placeholder: '@usuario o https://instagram.com/usuario' },
  { key: 'tiktok', label: 'TikTok', placeholder: '@usuario o https://tiktok.com/@usuario' },
  { key: 'youtube', label: 'YouTube', placeholder: '@canal o https://youtube.com/@canal' },
  { key: 'linkedin', label: 'LinkedIn', placeholder: '@usuario o https://linkedin.com/in/usuario' },
  { key: 'website', label: 'Web personal', placeholder: 'https://tuweb.com' },
]

const MAX_SOCIAL_URL_LENGTH = 300

const SHORTENER_DOMAINS = [
  'bit.ly', 'bitly.com', 'tinyurl.com', 't.co', 'goo.gl', 'ow.ly', 'is.gd',
  'buff.ly', 'cutt.ly', 'rb.gy', 'shorturl.at', 'tiny.cc', 'rebrand.ly',
  's.id', 'bl.ink', 'lnkd.in', 'v.gd', 'clck.ru', 'short.io',
]

const MESSAGING_DOMAINS = [
  'wa.me', 'whatsapp.com', 't.me', 'telegram.me', 'telegram.dog', 'telegram.org',
  'discord.gg', 'discord.com', 'signal.me', 'm.me', 'line.me', 'viber.com',
  'skype.com', 'wechat.com',
]

const INSTAGRAM_HANDLE_RE = /^[A-Za-z0-9](?:[A-Za-z0-9._]{0,28}[A-Za-z0-9])?$/
const INSTAGRAM_RESERVED = new Set(['p', 'reel', 'reels', 'stories', 'explore', 'accounts', 'direct', 'tv', 'about'])
const TIKTOK_HANDLE_RE = /^[A-Za-z0-9](?:[A-Za-z0-9._]{0,22}[A-Za-z0-9])?$/
const YOUTUBE_HANDLE_RE = /^[A-Za-z0-9._-]{3,30}$/
const YOUTUBE_CHANNEL_RE = /^[A-Za-z0-9_-]{6,64}$/
const YOUTUBE_CUSTOM_RE = /^[A-Za-z0-9._-]{2,64}$/
const LINKEDIN_SLUG_RE = /^[A-Za-z0-9][A-Za-z0-9-]{1,98}[A-Za-z0-9]$/
const LINKEDIN_HOST_RE = /^(?:(?:www|[a-z]{2})\.)?linkedin\.com$/
const HOST_LABEL_RE = /^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/
const IPV4_RE = /^\d{1,3}(?:\.\d{1,3}){3}$/

function matchesDomain(host: string, blocked: string[]): boolean {
  return blocked.some((domain) => host === domain || host.endsWith(`.${domain}`))
}

function parseHttpsUrl(raw: string, allowHandleHint: boolean): URL {
  if (!raw.toLowerCase().startsWith('https://')) {
    throw new Error(
      allowHandleHint
        ? 'Escribe un @usuario o un enlace que empiece por https://.'
        : 'La web personal debe empezar por https://.',
    )
  }
  if (raw.length > MAX_SOCIAL_URL_LENGTH) {
    throw new Error('El enlace es demasiado largo.')
  }
  let parsed: URL
  try {
    parsed = new URL(raw)
  } catch {
    throw new Error('El enlace no es válido.')
  }
  if (parsed.protocol !== 'https:' || !parsed.hostname) {
    throw new Error('El enlace no es válido.')
  }
  if (parsed.username || parsed.password) {
    throw new Error('El enlace no puede incluir credenciales.')
  }
  return parsed
}

export function normalizeSocialLink(platform: SocialPlatform, raw?: string | null): string | undefined {
  const value = (raw ?? '').trim()
  if (!value) return undefined
  if (/[\s\u0000-\u001f\u007f]/.test(value)) {
    throw new Error('El enlace no puede contener espacios.')
  }

  if (platform === 'instagram') {
    if (value.startsWith('@')) {
      const handle = value.slice(1)
      if (!INSTAGRAM_HANDLE_RE.test(handle) || handle.includes('..') || INSTAGRAM_RESERVED.has(handle.toLowerCase())) {
        throw new Error('Usuario de Instagram no válido.')
      }
      return `https://www.instagram.com/${handle}`
    }
    const parsed = parseHttpsUrl(value, true)
    const host = parsed.hostname.toLowerCase()
    if (!['instagram.com', 'www.instagram.com', 'm.instagram.com'].includes(host)) {
      throw new Error('El enlace debe pertenecer a instagram.com.')
    }
    const segments = parsed.pathname.split('/').filter(Boolean)
    if (segments.length !== 1) {
      throw new Error('Indica el enlace a tu perfil de Instagram.')
    }
    const handle = segments[0].replace(/^@/, '')
    if (!INSTAGRAM_HANDLE_RE.test(handle) || handle.includes('..') || INSTAGRAM_RESERVED.has(handle.toLowerCase())) {
      throw new Error('Perfil de Instagram no válido.')
    }
    return `https://www.instagram.com/${handle}`
  }

  if (platform === 'tiktok') {
    if (value.startsWith('@')) {
      const handle = value.slice(1)
      if (!TIKTOK_HANDLE_RE.test(handle) || handle.includes('..')) {
        throw new Error('Usuario de TikTok no válido.')
      }
      return `https://www.tiktok.com/@${handle}`
    }
    const parsed = parseHttpsUrl(value, true)
    const host = parsed.hostname.toLowerCase()
    if (!['tiktok.com', 'www.tiktok.com', 'm.tiktok.com'].includes(host)) {
      throw new Error('El enlace debe pertenecer a tiktok.com.')
    }
    const segments = parsed.pathname.split('/').filter(Boolean)
    if (segments.length !== 1 || !segments[0].startsWith('@')) {
      throw new Error('Indica el enlace a tu perfil de TikTok.')
    }
    const handle = segments[0].slice(1)
    if (!TIKTOK_HANDLE_RE.test(handle) || handle.includes('..')) {
      throw new Error('Perfil de TikTok no válido.')
    }
    return `https://www.tiktok.com/@${handle}`
  }

  if (platform === 'youtube') {
    if (value.startsWith('@')) {
      const handle = value.slice(1)
      if (!YOUTUBE_HANDLE_RE.test(handle)) {
        throw new Error('Canal de YouTube no válido.')
      }
      return `https://www.youtube.com/@${handle}`
    }
    const parsed = parseHttpsUrl(value, true)
    const host = parsed.hostname.toLowerCase()
    if (!['youtube.com', 'www.youtube.com', 'm.youtube.com'].includes(host)) {
      throw new Error('El enlace debe pertenecer a youtube.com.')
    }
    const segments = parsed.pathname.split('/').filter(Boolean)
    if (segments.length === 1 && segments[0].startsWith('@') && YOUTUBE_HANDLE_RE.test(segments[0].slice(1))) {
      return `https://www.youtube.com/@${segments[0].slice(1)}`
    }
    if (segments.length === 2 && segments[0] === 'channel' && YOUTUBE_CHANNEL_RE.test(segments[1])) {
      return `https://www.youtube.com/channel/${segments[1]}`
    }
    if (segments.length === 2 && (segments[0] === 'c' || segments[0] === 'user') && YOUTUBE_CUSTOM_RE.test(segments[1])) {
      return `https://www.youtube.com/${segments[0]}/${segments[1]}`
    }
    throw new Error('Indica @canal o un enlace a tu canal de YouTube.')
  }

  if (platform === 'linkedin') {
    if (value.startsWith('@')) {
      const slug = value.slice(1)
      if (!LINKEDIN_SLUG_RE.test(slug)) {
        throw new Error('Usuario de LinkedIn no válido.')
      }
      return `https://www.linkedin.com/in/${slug}`
    }
    const parsed = parseHttpsUrl(value, true)
    const host = parsed.hostname.toLowerCase()
    if (!LINKEDIN_HOST_RE.test(host)) {
      throw new Error('El enlace debe pertenecer a linkedin.com.')
    }
    const segments = parsed.pathname.split('/').filter(Boolean)
    if (segments.length === 2 && (segments[0] === 'in' || segments[0] === 'company') && LINKEDIN_SLUG_RE.test(segments[1])) {
      return `https://www.linkedin.com/${segments[0]}/${segments[1]}`
    }
    throw new Error('Indica @usuario o un enlace a tu perfil de LinkedIn.')
  }

  const parsed = parseHttpsUrl(value, false)
  const host = parsed.hostname.toLowerCase().replace(/\.$/, '')
  if (parsed.port) {
    throw new Error('No incluyas un puerto en la dirección web.')
  }
  if (
    host === 'localhost'
    || host.endsWith('.localhost')
    || host.endsWith('.local')
    || host.endsWith('.internal')
    || host.includes(':')
    || IPV4_RE.test(host)
  ) {
    throw new Error('Introduce un dominio público válido.')
  }
  const labels = host.split('.')
  if (labels.length < 2 || labels[labels.length - 1].length < 2 || !/^[a-z]+$/.test(labels[labels.length - 1]) || labels.some((label) => !HOST_LABEL_RE.test(label))) {
    throw new Error('Introduce una dirección web válida (por ejemplo, https://tuweb.com).')
  }
  if (matchesDomain(host, SHORTENER_DOMAINS)) {
    throw new Error('No se admiten acortadores de enlaces.')
  }
  if (matchesDomain(host, MESSAGING_DOMAINS)) {
    throw new Error('No se admiten enlaces a apps de mensajería externa.')
  }
  const cleanPath = parsed.pathname === '/' ? '' : parsed.pathname
  const normalized = `https://${host}${cleanPath}${parsed.search}`
  if (normalized.length > MAX_SOCIAL_URL_LENGTH) {
    throw new Error('El enlace es demasiado largo.')
  }
  return normalized
}

export function sanitizePublicSocialLinks(raw?: CoachSocialLinks | null): CoachSocialLinks {
  if (!raw) return {}
  const cleaned: CoachSocialLinks = {}
  for (const { key } of SOCIAL_PLATFORMS) {
    const candidate = raw[key]
    if (typeof candidate !== 'string') continue
    try {
      const normalized = normalizeSocialLink(key, candidate)
      if (normalized) cleaned[key] = normalized
    } catch {
      // Ignore malformed stored links on public render.
    }
  }
  return cleaned
}
