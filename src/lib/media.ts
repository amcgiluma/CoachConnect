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

const disciplineRootKeywords: Array<[string, string[]]> = [
  ['martial', ['boxeo', 'muay', 'karate', 'judo', 'mma', 'kickboxing', 'taekwondo', 'kung fu', 'jiu', 'defensa']],
  ['running', ['running', 'trail', 'ciclismo', 'natacion', 'natación', 'triatlon', 'triatlón', 'atletismo', 'maraton', 'maratón']],
  ['mobility', ['yoga', 'pilates', 'movilidad', 'flexibilidad', 'estiramiento', 'postura']],
  ['sport', ['futbol', 'fútbol', 'padel', 'pádel', 'tenis', 'baloncesto', 'rendimiento', 'golf', 'escalada', 'bulder', 'búlder']],
  ['dance', ['danza', 'baile', 'ballet', 'salsa', 'bachata', 'urbana', 'contemporaneo', 'contemporáneo']],
  ['outdoor', ['parque', 'exterior', 'aire libre', 'grupo', 'bootcamp', 'senderismo', 'calistenia']],
  ['wellbeing', ['nutricion', 'nutrición', 'habitos', 'hábitos', 'recuperacion', 'recuperación', 'bienestar', 'respiracion', 'respiración']],
  ['fitness', ['fuerza', 'musculacion', 'musculación', 'funcional', 'hiit', 'crossfit', 'peso', 'hipertrofia', 'fitness']],
]

export function resolveRootCategorySlug(categorySlug?: string | null, discipline?: string | null): string {
  const direct = (categorySlug || '').trim().toLowerCase()
  if (direct && categoryVisuals[direct]) return direct

  const haystack = `${direct} ${(discipline || '').trim().toLowerCase()}`
  for (const [root, keywords] of disciplineRootKeywords) {
    if (keywords.some((word) => haystack.includes(word))) return root
  }
  return 'fitness'
}

export function getCategoryVisual(categoryId: string, imageUrl?: string | null, imageHidden?: boolean): ResponsiveImage | null {
  if (imageHidden) return null
  return imageUrl ? { src: imageUrl } : categoryVisuals[categoryId] ?? null
}

export type TrainingCoverVisual = ResponsiveImage & {
  isCustom: boolean
}

export function getTrainingCoverVisual(options: {
  coverUrl?: string | null
  coverThumbUrl?: string | null
  variant?: 'cover' | 'thumb'
  categorySlug?: string | null
  discipline?: string | null
  categoryImageUrl?: string | null
  categoryImageHidden?: boolean
}): TrainingCoverVisual {
  const {
    coverUrl,
    coverThumbUrl,
    variant = 'cover',
    categorySlug,
    discipline,
    categoryImageUrl,
    categoryImageHidden,
  } = options

  const customSrc = variant === 'thumb' ? (coverThumbUrl || coverUrl) : (coverUrl || coverThumbUrl)
  if (customSrc) {
    return {
      src: customSrc,
      objectPosition: '50% 50%',
      isCustom: true,
    }
  }

  const rootSlug = resolveRootCategorySlug(categorySlug, discipline)
  const fallback = getCategoryVisual(rootSlug, categoryImageUrl, categoryImageHidden) || categoryVisuals.fitness
  return {
    ...fallback,
    isCustom: false,
  }
}
