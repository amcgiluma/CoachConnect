import { describe, expect, it } from 'vitest'
import { getTrainingCoverVisual, resolveRootCategorySlug } from './media'
import {
  computeCoverPreviewLayout,
  computeCoverSourceRect,
  DEFAULT_COVER_CROP,
  SERVICE_COVER_MAX_SOURCE_BYTES,
  validateCoverSourceFile,
} from './serviceCover'

describe('serviceCover validation & geometry', () => {
  it('validates allowed image types and 5 MB limit', () => {
    const valid = new File([new Uint8Array(1024)], 'cover.webp', { type: 'image/webp' })
    expect(validateCoverSourceFile(valid)).toBeNull()

    const wrongType = new File([new Uint8Array(1024)], 'anim.gif', { type: 'image/gif' })
    expect(validateCoverSourceFile(wrongType)).toMatch(/JPG, PNG o WebP/)

    const empty = new File([], 'empty.jpg', { type: 'image/jpeg' })
    expect(validateCoverSourceFile(empty)).toMatch(/vacía/)

    const big = new File([new Uint8Array(SERVICE_COVER_MAX_SOURCE_BYTES + 1)], 'huge.png', { type: 'image/png' })
    expect(validateCoverSourceFile(big)).toMatch(/5 MB/)
  })

  it('computes 16:9 source crop rect inside bounds for portrait and wide photos', () => {
    // Portrait photo 1200x1600 -> 16:9 crop is 1200x675 centered vertically
    const portrait = computeCoverSourceRect(1200, 1600, DEFAULT_COVER_CROP)
    expect(portrait.sw).toBeCloseTo(1200, 3)
    expect(portrait.sh).toBeCloseTo(675, 3)
    expect(portrait.sx).toBeCloseTo(0, 3)
    expect(portrait.sy).toBeCloseTo((1600 - 675) / 2, 3)

    // Wide photo 2400x1000 zoomed 2x and panned to extreme edge stays in bounds
    const zoomed = computeCoverSourceRect(2400, 1000, { zoom: 2, offsetX: 1, offsetY: -1 })
    expect(zoomed.sw / zoomed.sh).toBeCloseTo(16 / 9, 3)
    expect(zoomed.sx).toBeGreaterThanOrEqual(0)
    expect(zoomed.sy).toBeGreaterThanOrEqual(0)
    expect(zoomed.sx + zoomed.sw).toBeLessThanOrEqual(2400.01)
    expect(zoomed.sy + zoomed.sh).toBeLessThanOrEqual(1000.01)

    const preview = computeCoverPreviewLayout(1600, 900, DEFAULT_COVER_CROP)
    expect(preview.widthPercent).toBeCloseTo(100, 3)
    expect(preview.heightPercent).toBeCloseTo(100, 3)
    expect(preview.translateXPercent).toBeCloseTo(0, 3)
    expect(preview.translateYPercent).toBeCloseTo(0, 3)
  })
})

describe('training cover fallback resolution', () => {
  it('prefers custom cover or thumb URL when present and falls back to category visual', () => {
    const customThumb = getTrainingCoverVisual({
      coverUrl: 'https://cdn.example/full.webp',
      coverThumbUrl: 'https://cdn.example/thumb.webp',
      variant: 'thumb',
      categorySlug: 'martial',
    })
    expect(customThumb).toEqual({
      src: 'https://cdn.example/thumb.webp',
      objectPosition: '50% 50%',
      isCustom: true,
    })

    const fallback = getTrainingCoverVisual({
      variant: 'thumb',
      categorySlug: 'boxeo',
      discipline: 'Boxeo técnico',
    })
    expect(fallback.isCustom).toBe(false)
    expect(fallback.src).toBe('/images/categories/martial.webp')
    expect(resolveRootCategorySlug('desconocida', '')).toBe('fitness')
  })
})
