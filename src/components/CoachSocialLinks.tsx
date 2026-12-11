import {
  IconBrandInstagram,
  IconBrandLinkedin,
  IconBrandTiktok,
  IconBrandYoutube,
  IconWorld,
} from '@tabler/icons-react'
import { sanitizePublicSocialLinks, SOCIAL_PLATFORMS, type CoachSocialLinks, type SocialPlatform } from '../lib/socialLinks'

export const SOCIAL_PLATFORM_ICONS: Record<SocialPlatform, typeof IconWorld> = {
  instagram: IconBrandInstagram,
  tiktok: IconBrandTiktok,
  youtube: IconBrandYoutube,
  linkedin: IconBrandLinkedin,
  website: IconWorld,
}

export function CoachSocialLinksBar({
  links,
  coachName,
  compact = false,
}: {
  links?: CoachSocialLinks | null
  coachName: string
  compact?: boolean
}) {
  const safe = sanitizePublicSocialLinks(links)
  const entries = SOCIAL_PLATFORMS
    .map((platform) => ({ ...platform, href: safe[platform.key] }))
    .filter((entry): entry is typeof entry & { href: string } => Boolean(entry.href))

  if (!entries.length) return null

  return (
    <nav
      className={`coach-social-links${compact ? ' is-compact' : ''}`}
      aria-label={`Enlaces externos de ${coachName}`}
    >
      {entries.map((entry) => {
        const Icon = SOCIAL_PLATFORM_ICONS[entry.key]
        return (
          <a
            key={entry.key}
            href={entry.href}
            target="_blank"
            rel="noopener noreferrer"
            className="coach-social-link"
            aria-label={`${entry.label} de ${coachName}`}
            title={entry.label}
          >
            <Icon size={compact ? 17 : 18} stroke={1.8} aria-hidden="true" />
          </a>
        )
      })}
    </nav>
  )
}
