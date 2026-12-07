export type ResponsiveImage = {
  avif?: string
  src: string
  objectPosition?: string
}

const categoryVisuals: Record<string, ResponsiveImage> = {
  fitness: { avif: '/images/categories/fitness.avif', src: '/images/categories/fitness.webp', objectPosition: '56% center' },
  martial: { avif: '/images/categories/martial.avif', src: '/images/categories/martial.webp', objectPosition: '50% center' },
  running: { avif: '/images/categories/running.avif', src: '/images/categories/running.webp', objectPosition: '54% center' },
  mobility: { avif: '/images/categories/mobility.avif', src: '/images/categories/mobility.webp', objectPosition: '50% center' },
  sport: { avif: '/images/categories/sport.avif', src: '/images/categories/sport.webp', objectPosition: '51% center' },
  dance: { avif: '/images/categories/dance.avif', src: '/images/categories/dance.webp', objectPosition: '50% center' },
  outdoor: { avif: '/images/categories/outdoor.avif', src: '/images/categories/outdoor.webp', objectPosition: '48% center' },
  wellbeing: { avif: '/images/categories/wellbeing.avif', src: '/images/categories/wellbeing.webp', objectPosition: '56% center' },
}

export function getCategoryVisual(categoryId: string, imageUrl?: string | null, imageHidden?: boolean): ResponsiveImage | null {
  if (imageHidden) return null
  return imageUrl ? { src: imageUrl } : categoryVisuals[categoryId] ?? null
}
