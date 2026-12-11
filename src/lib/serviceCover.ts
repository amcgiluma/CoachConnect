export const SERVICE_COVER_MAX_SOURCE_BYTES = 5 * 1024 * 1024 // 5 MB original upload limit
export const SERVICE_COVER_ALLOWED_TYPES = ['image/jpeg', 'image/png', 'image/webp'] as const

export const SERVICE_COVER_WIDTH = 1600
export const SERVICE_COVER_HEIGHT = 900
export const SERVICE_THUMB_WIDTH = 640
export const SERVICE_THUMB_HEIGHT = 360

const COVER_TARGET_BYTES = 520 * 1024
const COVER_HARD_LIMIT_BYTES = 950 * 1024
const THUMB_TARGET_BYTES = 130 * 1024
const THUMB_HARD_LIMIT_BYTES = 320 * 1024

export const COVER_ASPECT_RATIO = 16 / 9

export type CoverCropState = {
  zoom: number // 1.0 to 2.5
  offsetX: number // -1 to 1 (0 = centered)
  offsetY: number // -1 to 1 (0 = centered)
}

export const DEFAULT_COVER_CROP: CoverCropState = {
  zoom: 1,
  offsetX: 0,
  offsetY: 0,
}

export type ServiceCoverDraft =
  | { status: 'upload'; coverBase64: string; thumbBase64: string; previewUrl: string }
  | { status: 'remove' }

export function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value))
}

export function validateCoverSourceFile(file: File): string | null {
  if (!SERVICE_COVER_ALLOWED_TYPES.includes(file.type as (typeof SERVICE_COVER_ALLOWED_TYPES)[number])) {
    return 'Usa una imagen JPG, PNG o WebP.'
  }
  if (file.size <= 0) {
    return 'La imagen seleccionada está vacía.'
  }
  if (file.size > SERVICE_COVER_MAX_SOURCE_BYTES) {
    return 'La imagen debe pesar 5 MB como máximo.'
  }
  return null
}

/**
 * Computes the 16:9 crop rectangle in natural image coordinates for a given
 * zoom (1..2.5) and normalized pan offset (-1..1).
 */
export function computeCoverSourceRect(
  naturalWidth: number,
  naturalHeight: number,
  crop: CoverCropState,
): { sx: number; sy: number; sw: number; sh: number } {
  const safeW = Math.max(1, naturalWidth)
  const safeH = Math.max(1, naturalHeight)
  const zoom = clamp(crop.zoom, 1, 2.5)
  const imgRatio = safeW / safeH

  let baseW: number
  let baseH: number
  if (imgRatio >= COVER_ASPECT_RATIO) {
    baseH = safeH
    baseW = safeH * COVER_ASPECT_RATIO
  } else {
    baseW = safeW
    baseH = safeW / COVER_ASPECT_RATIO
  }

  const sw = baseW / zoom
  const sh = baseH / zoom
  const maxOffsetX = Math.max(0, (safeW - sw) / 2)
  const maxOffsetY = Math.max(0, (safeH - sh) / 2)

  // Moving the image right (positive offsetX) shifts the crop window left.
  const sx = clamp((safeW - sw) / 2 - clamp(crop.offsetX, -1, 1) * maxOffsetX, 0, Math.max(0, safeW - sw))
  const sy = clamp((safeH - sh) / 2 - clamp(crop.offsetY, -1, 1) * maxOffsetY, 0, Math.max(0, safeH - sh))

  return { sx, sy, sw, sh }
}

/**
 * Computes CSS transform percentages to display the exact same 16:9 crop inside
 * an aspect-ratio: 16/9 viewport without distortion.
 */
export function computeCoverPreviewLayout(
  naturalWidth: number,
  naturalHeight: number,
  crop: CoverCropState,
): { widthPercent: number; heightPercent: number; translateXPercent: number; translateYPercent: number } {
  const { sx, sy, sw, sh } = computeCoverSourceRect(naturalWidth, naturalHeight, crop)
  const widthPercent = (naturalWidth / sw) * 100
  const heightPercent = (naturalHeight / sh) * 100
  const translateXPercent = -(sx / naturalWidth) * 100
  const translateYPercent = -(sy / naturalHeight) * 100
  return { widthPercent, heightPercent, translateXPercent, translateYPercent }
}

function canvasToBlob(canvas: HTMLCanvasElement, mimeType: string, quality: number): Promise<Blob | null> {
  return new Promise((resolve) => {
    canvas.toBlob((blob) => resolve(blob), mimeType, quality)
  })
}

async function encodeCanvasVariant(
  image: HTMLImageElement,
  rect: { sx: number; sy: number; sw: number; sh: number },
  targetWidth: number,
  targetHeight: number,
  targetBytes: number,
  hardLimitBytes: number,
): Promise<Blob> {
  const canvas = document.createElement('canvas')
  canvas.width = targetWidth
  canvas.height = targetHeight
  const ctx = canvas.getContext('2d')
  if (!ctx) {
    throw new Error('Tu navegador no permite procesar la imagen.')
  }
  ctx.imageSmoothingEnabled = true
  ctx.imageSmoothingQuality = 'high'
  ctx.drawImage(image, rect.sx, rect.sy, rect.sw, rect.sh, 0, 0, targetWidth, targetHeight)

  const qualities = [0.84, 0.76, 0.68, 0.58]
  for (const mime of ['image/webp', 'image/jpeg'] as const) {
    let bestBlob: Blob | null = null
    for (const quality of qualities) {
      const blob = await canvasToBlob(canvas, mime, quality)
      if (!blob) break
      if (mime === 'image/webp' && blob.type !== 'image/webp') break
      bestBlob = blob
      if (blob.size <= targetBytes) return blob
    }
    if (bestBlob && bestBlob.size <= hardLimitBytes) return bestBlob
  }
  throw new Error('No pudimos comprimir la imagen por debajo del límite permitido.')
}

function blobToBase64(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader()
    reader.onload = () => {
      const result = typeof reader.result === 'string' ? reader.result : ''
      const comma = result.indexOf(',')
      resolve(comma >= 0 ? result.slice(comma + 1) : result)
    }
    reader.onerror = () => reject(new Error('No pudimos leer la imagen comprimida.'))
    reader.readAsDataURL(blob)
  })
}

export function loadImageElement(src: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image()
    img.decoding = 'async'
    img.onload = () => resolve(img)
    img.onerror = () => reject(new Error('No pudimos abrir esta imagen.'))
    img.src = src
  })
}

export async function buildServiceCoverUpload(
  sourceUrl: string,
  crop: CoverCropState,
): Promise<{ coverBase64: string; thumbBase64: string; previewUrl: string }> {
  const image = await loadImageElement(sourceUrl)
  const rect = computeCoverSourceRect(image.naturalWidth, image.naturalHeight, crop)

  const coverWidth = Math.min(SERVICE_COVER_WIDTH, Math.max(SERVICE_THUMB_WIDTH, Math.round(rect.sw)))
  const coverHeight = Math.max(SERVICE_THUMB_HEIGHT, Math.round(coverWidth / COVER_ASPECT_RATIO))

  const [coverBlob, thumbBlob] = await Promise.all([
    encodeCanvasVariant(image, rect, coverWidth, coverHeight, COVER_TARGET_BYTES, COVER_HARD_LIMIT_BYTES),
    encodeCanvasVariant(image, rect, SERVICE_THUMB_WIDTH, SERVICE_THUMB_HEIGHT, THUMB_TARGET_BYTES, THUMB_HARD_LIMIT_BYTES),
  ])

  const [coverBase64, thumbBase64] = await Promise.all([
    blobToBase64(coverBlob),
    blobToBase64(thumbBlob),
  ])
  const previewUrl = `data:${coverBlob.type || 'image/webp'};base64,${coverBase64}`
  return { coverBase64, thumbBase64, previewUrl }
}
