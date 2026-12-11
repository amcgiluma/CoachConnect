export type ResponsiveImage = {
  avif?: string
  src: string
  objectPosition?: string
}

export const categoryImageSize = { width: 1448, height: 1086 }

const categoryVisuals: Record<string, ResponsiveImage> = {
  fitness: { avif: '/images/categories/fitness.avif', src: '/images/categories/fitness.webp', objectPosition: '65% 6%' },
  martial: { avif: '/images/categories/martial.avif', src: '/images/categories/martial.webp', objectPosition: '70% 10%' },
  running: { avif: '/images/categories/running.avif', src: '/images/categories/running.webp', objectPosition: '64% 24%' },
  mobility: { avif: '/images/categories/mobility.avif', src: '/images/categories/mobility.webp', objectPosition: '67% 4%' },
  sport: { avif: '/images/categories/sport.avif', src: '/images/categories/sport.webp', objectPosition: '65% 28%' },
  dance: { avif: '/images/categories/dance.avif', src: '/images/categories/dance.webp', objectPosition: '69% 14%' },
  outdoor: { avif: '/images/categories/outdoor.avif', src: '/images/categories/outdoor.webp', objectPosition: '76% 0%' },
  wellbeing: { avif: '/images/categories/wellbeing.avif', src: '/images/categories/wellbeing.webp', objectPosition: '64% 38%' },
}

export function getCategoryVisual(categoryId: string, imageUrl?: string | null, imageHidden?: boolean): ResponsiveImage | null {
  if (imageHidden) return null
  return imageUrl ? { src: imageUrl } : categoryVisuals[categoryId] ?? null
}

export type TrainingCoverVisual = {
  src: string
  objectPosition: string
}

export function getTrainingCoverVisual(options: {
  coverUrl?: string | null
  coverThumbUrl?: string | null
  variant?: 'cover' | 'thumb'
}): TrainingCoverVisual | null {
  const { coverUrl, coverThumbUrl, variant = 'cover' } = options
  const src = variant === 'thumb' ? (coverThumbUrl || coverUrl) : (coverUrl || coverThumbUrl)
  if (!src) return null
  return {
    src,
    objectPosition: '50% 50%',
  }
}
