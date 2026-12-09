import { Award, ShieldCheck, Sprout } from 'lucide-react'
import { getCatalogIcon } from './iconCatalog'
import './RankEmblem.css'

export type CoachRankTier = 'verified' | 'destacado_s' | 'destacado_ss' | 'destacado_sss'

export const COACH_RANK_META: Record<
  CoachRankTier,
  {
    code: string
    label: string
    shortLabel: string
    tone: 'verified' | 'rank-s' | 'rank-ss' | 'rank-sss'
    defaultIconKey: string
  }
> = {
  verified: {
    code: 'V',
    label: 'Verificado',
    shortLabel: 'Verificado',
    tone: 'verified',
    defaultIconKey: 'rank-verified',
  },
  destacado_s: {
    code: 'S',
    label: 'Destacado S',
    shortLabel: 'S',
    tone: 'rank-s',
    defaultIconKey: 'rank-s',
  },
  destacado_ss: {
    code: 'SS',
    label: 'Destacado SS',
    shortLabel: 'SS',
    tone: 'rank-ss',
    defaultIconKey: 'rank-ss',
  },
  destacado_sss: {
    code: 'SSS',
    label: 'Destacado SSS',
    shortLabel: 'SSS',
    tone: 'rank-sss',
    defaultIconKey: 'rank-sss',
  },
}

/**
 * Progressive SVG crest for internal coach rank progression (Verificado -> S -> SS -> SSS).
 * Clients never see S/SS/SSS; use PublicFeaturedBadge for client-facing views.
 */
export function RankCrestSvg({ tier, size = 44 }: { tier: CoachRankTier; size?: number }) {
  if (tier === 'verified') {
    return (
      <svg className="rank-crest-svg tone-verified" width={size} height={size} viewBox="0 0 48 48" fill="none" aria-hidden="true">
        <path
          d="M24 5L39 11.2V23.4C39 33.1 32.6 39.8 24 43C15.4 39.8 9 33.1 9 23.4V11.2L24 5Z"
          fill="currentColor"
          fillOpacity="0.12"
          stroke="currentColor"
          strokeWidth="2.4"
          strokeLinejoin="round"
        />
        <path
          d="M17.5 24.2L21.8 28.5L31 19.3"
          stroke="currentColor"
          strokeWidth="2.8"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
      </svg>
    )
  }

  if (tier === 'destacado_s') {
    return (
      <svg className="rank-crest-svg tone-rank-s" width={size} height={size} viewBox="0 0 48 48" fill="none" aria-hidden="true">
        <path
          d="M24 4.5L40 11V23.6C40 33.7 33.2 40.5 24 43.5C14.8 40.5 8 33.7 8 23.6V11L24 4.5Z"
          fill="currentColor"
          fillOpacity="0.14"
          stroke="currentColor"
          strokeWidth="2.4"
          strokeLinejoin="round"
        />
        <path d="M16 33.5L24 37.5L32 33.5" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" opacity="0.65" />
        <text
          x="24"
          y="29"
          textAnchor="middle"
          fill="currentColor"
          fontSize="18"
          fontWeight="800"
          fontFamily="inherit"
          letterSpacing="-0.04em"
        >
          S
        </text>
      </svg>
    )
  }

  if (tier === 'destacado_ss') {
    return (
      <svg className="rank-crest-svg tone-rank-ss" width={size} height={size} viewBox="0 0 48 48" fill="none" aria-hidden="true">
        <path
          d="M24 3.5L41 10.6V23.8C41 34.2 33.8 41.2 24 44.3C14.2 41.2 7 34.2 7 23.8V10.6L24 3.5Z"
          fill="currentColor"
          fillOpacity="0.16"
          stroke="currentColor"
          strokeWidth="2.4"
          strokeLinejoin="round"
        />
        <path
          d="M24 7.8L37 13.2V23.5C37 31.6 31.5 37.3 24 39.8C16.5 37.3 11 31.6 11 23.5V13.2L24 7.8Z"
          stroke="currentColor"
          strokeWidth="1.4"
          strokeOpacity="0.55"
          strokeLinejoin="round"
        />
        <path d="M16.5 33.2L24 36.8L31.5 33.2" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
        <text
          x="24"
          y="28.5"
          textAnchor="middle"
          fill="currentColor"
          fontSize="14.5"
          fontWeight="800"
          fontFamily="inherit"
          letterSpacing="-0.03em"
        >
          SS
        </text>
      </svg>
    )
  }

  return (
    <svg className="rank-crest-svg tone-rank-sss" width={size} height={size} viewBox="0 0 48 48" fill="none" aria-hidden="true">
      <path d="M15 9.5L19.2 12L24 5.5L28.8 12L33 9.5L31.4 14.5H16.6L15 9.5Z" fill="currentColor" fillOpacity="0.28" stroke="currentColor" strokeWidth="1.9" strokeLinejoin="round" />
      <path
        d="M24 11.5L41 16.2V25.2C41 34.8 33.9 41.5 24 44.5C14.1 41.5 7 34.8 7 25.2V16.2L24 11.5Z"
        fill="currentColor"
        fillOpacity="0.18"
        stroke="currentColor"
        strokeWidth="2.4"
        strokeLinejoin="round"
      />
      <path
        d="M24 15.2L37.4 19V25.1C37.4 32.5 31.7 37.9 24 40.4C16.3 37.9 10.6 32.5 10.6 25.1V19L24 15.2Z"
        stroke="currentColor"
        strokeWidth="1.4"
        strokeOpacity="0.65"
        strokeLinejoin="round"
      />
      <text
        x="24"
        y="31.5"
        textAnchor="middle"
        fill="currentColor"
        fontSize="12.5"
        fontWeight="900"
        fontFamily="inherit"
        letterSpacing="-0.04em"
      >
        SSS
      </text>
    </svg>
  )
}

export function RankBadge({
  tier,
  iconKey,
  compact = false,
}: {
  tier: CoachRankTier
  iconKey?: string | null
  compact?: boolean
}) {
  const meta = COACH_RANK_META[tier] || COACH_RANK_META.verified
  const CustomIcon = iconKey ? getCatalogIcon(iconKey, ShieldCheck) : null
  return (
    <span className={`coach-rank-pill tone-${meta.tone}${compact ? ' is-compact' : ''}`}>
      {CustomIcon ? <CustomIcon className="coach-rank-pill-icon" aria-hidden="true" /> : <RankCrestSvg tier={tier} size={compact ? 18 : 22} />}
      <span>{meta.label}</span>
    </span>
  )
}

/**
 * Unified client-facing featured badge. S, SS, and SSS intentionally render the exact
 * same public mark so clients see consistent credibility without visibility monopolies.
 */
export function PublicFeaturedBadge({
  iconKey = 'award',
  compact = false,
}: {
  iconKey?: string | null
  compact?: boolean
}) {
  const Icon = getCatalogIcon(iconKey, Award)
  return (
    <span className={`public-recognition-badge is-featured${compact ? ' is-compact' : ''}`}>
      <Icon aria-hidden="true" />
      <span>Destacado</span>
    </span>
  )
}

export function RisingStarBadge({
  iconKey = 'sprout',
  compact = false,
}: {
  iconKey?: string | null
  compact?: boolean
}) {
  const Icon = getCatalogIcon(iconKey, Sprout)
  return (
    <span className={`public-recognition-badge is-rising${compact ? ' is-compact' : ''}`}>
      <Icon aria-hidden="true" />
      <span>Nueva promesa</span>
    </span>
  )
}

export function MilestoneBadge({
  label,
  iconKey,
  detail,
  kind = 'milestone',
}: {
  label: string
  iconKey?: string | null
  detail?: string | null
  kind?: 'manual' | 'milestone'
}) {
  const Icon = getCatalogIcon(iconKey, Award)
  return (
    <span className={`public-recognition-badge is-${kind}`} title={detail || undefined}>
      <Icon aria-hidden="true" />
      <span>{label}</span>
    </span>
  )
}
