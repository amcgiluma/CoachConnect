export type ResponsiveImage = {
  avif: string
  webp: string
  objectPosition?: string
}

export const categoryImageSize = { width: 1448, height: 1086 }

const categoryVisuals: Record<string, ResponsiveImage> = {
  fitness: { avif: '/images/categories/fitness.avif', webp: '/images/categories/fitness.webp', objectPosition: '65% 6%' },
  martial: { avif: '/images/categories/martial.avif', webp: '/images/categories/martial.webp', objectPosition: '70% 10%' },
  running: { avif: '/images/categories/running.avif', webp: '/images/categories/running.webp', objectPosition: '64% 24%' },
  mobility: { avif: '/images/categories/mobility.avif', webp: '/images/categories/mobility.webp', objectPosition: '67% 4%' },
  sport: { avif: '/images/categories/sport.avif', webp: '/images/categories/sport.webp', objectPosition: '65% 28%' },
  dance: { avif: '/images/categories/dance.avif', webp: '/images/categories/dance.webp', objectPosition: '69% 14%' },
  outdoor: { avif: '/images/categories/outdoor.avif', webp: '/images/categories/outdoor.webp', objectPosition: '76% 0%' },
  wellbeing: { avif: '/images/categories/wellbeing.avif', webp: '/images/categories/wellbeing.webp', objectPosition: '64% 38%' },
}

export const getCategoryVisual = (categoryId: string): ResponsiveImage =>
  categoryVisuals[categoryId] || categoryVisuals.fitness
