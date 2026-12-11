import { getTrainingCoverVisual } from '../lib/media'

type TrainingCoverMediaProps = {
  coverUrl?: string | null
  coverThumbUrl?: string | null
  variant?: 'cover' | 'thumb'
  categorySlug?: string | null
  discipline?: string | null
  categoryImageUrl?: string | null
  categoryImageHidden?: boolean
  alt?: string
  eager?: boolean
  className?: string
}

export function TrainingCoverMedia({
  coverUrl,
  coverThumbUrl,
  variant = 'thumb',
  categorySlug,
  discipline,
  categoryImageUrl,
  categoryImageHidden,
  alt = '',
  eager = false,
  className = '',
}: TrainingCoverMediaProps) {
  const visual = getTrainingCoverVisual({
    coverUrl,
    coverThumbUrl,
    variant,
    categorySlug,
    discipline,
    categoryImageUrl,
    categoryImageHidden,
  })
  const width = variant === 'cover' ? 1600 : 640
  const height = variant === 'cover' ? 900 : 360
  const imgProps = {
    src: visual.src,
    alt,
    width,
    height,
    loading: (eager ? 'eager' : 'lazy') as 'eager' | 'lazy',
    decoding: 'async' as const,
    style: visual.objectPosition ? { objectPosition: visual.objectPosition } : undefined,
    'data-cover-source': visual.isCustom ? 'custom' : 'default',
  }

  return (
    <div className={`training-cover-media ${className}`.trim()}>
      {visual.avif ? (
        <picture>
          <source srcSet={visual.avif} type="image/avif" />
          <img {...imgProps} />
        </picture>
      ) : (
        <img {...imgProps} />
      )}
    </div>
  )
}
