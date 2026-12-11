import { getTrainingCoverVisual } from '../lib/media'

type TrainingCoverMediaProps = {
  coverUrl?: string | null
  coverThumbUrl?: string | null
  variant?: 'cover' | 'thumb'
  alt?: string
  eager?: boolean
  className?: string
}

export function TrainingCoverMedia({
  coverUrl,
  coverThumbUrl,
  variant = 'thumb',
  alt = '',
  eager = false,
  className = '',
}: TrainingCoverMediaProps) {
  const visual = getTrainingCoverVisual({
    coverUrl,
    coverThumbUrl,
    variant,
  })
  if (!visual) return null

  const width = variant === 'cover' ? 1600 : 640
  const height = variant === 'cover' ? 900 : 360

  return (
    <div className={`training-cover-media ${className}`.trim()}>
      <img
        src={visual.src}
        alt={alt}
        width={width}
        height={height}
        loading={eager ? 'eager' : 'lazy'}
        decoding="async"
        style={{ objectPosition: visual.objectPosition }}
      />
    </div>
  )
}
