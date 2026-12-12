import QRCode from 'qrcode'
import {
  getPromoFormatSpec,
  resolveEffectivePhotoFrame,
  resolvePromoCopy,
  resolvePromoFontPair,
  resolvePromoPalette,
  type PromoCoachContext,
  type PromoFontSpec,
  type PromoFormat,
  type PromoInternalRank,
  type PromoPaletteSpec,
  type PromoRecognitionItem,
  type PromoServiceSummary,
  type PromoStudioConfig,
  type ResolvedPromoCopy,
} from './promoStudio'
import type { SocialPlatform } from './socialLinks'

export type QrMatrix = {
  size: number
  data: Uint8Array
}

export type PromoRenderInput = {
  coach: PromoCoachContext
  config: PromoStudioConfig
  selectedService?: PromoServiceSummary | null
  recognitions: PromoRecognitionItem[]
  internalRank: PromoInternalRank | null
  targetUrl: string
  referralCode?: string | null
  photoImage?: HTMLImageElement | null
  avatarImage?: HTMLImageElement | null
}

const QR_QUIET_MODULES = 4
const QR_LOGO_RATIO = 0.19 // 19% of QR matrix width (~3.6% area, well within H-level 30% recovery)

export function generateQrMatrix(url: string): QrMatrix {
  const safeUrl = url.trim() || 'https://coachconnect.es'
  const qr = QRCode.create(safeUrl, { errorCorrectionLevel: 'H' })
  return {
    size: qr.modules.size,
    data: qr.modules.data,
  }
}

/**
 * Pure RGBA pixel rasterizer for the branded QR (identical geometry to drawBrandedQr)
 * used in automated scan verification tests without requiring a full browser canvas.
 */
export function rasterizeBrandedQrToRgba(
  url: string,
  pixelSize = 360,
): { data: Uint8ClampedArray; width: number; height: number } {
  const matrix = generateQrMatrix(url)
  const totalModules = matrix.size + QR_QUIET_MODULES * 2
  const modulePx = Math.max(2, Math.floor(pixelSize / totalModules))
  const width = totalModules * modulePx
  const height = width
  const data = new Uint8ClampedArray(width * height * 4)

  for (let i = 0; i < data.length; i += 4) {
    data[i] = 255
    data[i + 1] = 255
    data[i + 2] = 255
    data[i + 3] = 255
  }

  const setPixel = (px: number, py: number, r: number, g: number, b: number) => {
    if (px < 0 || py < 0 || px >= width || py >= height) return
    const idx = (py * width + px) * 4
    data[idx] = r
    data[idx + 1] = g
    data[idx + 2] = b
    data[idx + 3] = 255
  }

  for (let row = 0; row < matrix.size; row += 1) {
    for (let col = 0; col < matrix.size; col += 1) {
      if (!matrix.data[row * matrix.size + col]) continue
      const x0 = (col + QR_QUIET_MODULES) * modulePx
      const y0 = (row + QR_QUIET_MODULES) * modulePx
      for (let dy = 0; dy < modulePx; dy += 1) {
        for (let dx = 0; dx < modulePx; dx += 1) {
          setPixel(x0 + dx, y0 + dy, 17, 18, 15)
        }
      }
    }
  }

  const matrixPx = matrix.size * modulePx
  const badgeSize = Math.round(matrixPx * QR_LOGO_RATIO)
  const haloPad = Math.max(2, Math.round(modulePx * 1.1))
  const haloSize = badgeSize + haloPad * 2
  const center = Math.floor(width / 2)
  const hx0 = center - Math.floor(haloSize / 2)
  const hy0 = center - Math.floor(haloSize / 2)

  for (let py = hy0; py < hy0 + haloSize; py += 1) {
    for (let px = hx0; px < hx0 + haloSize; px += 1) {
      setPixel(px, py, 255, 255, 255)
    }
  }

  const bx0 = center - Math.floor(badgeSize / 2)
  const by0 = center - Math.floor(badgeSize / 2)
  const rOuter = badgeSize / 2
  const rRingOuter = badgeSize * 0.25
  const rRingInner = badgeSize * 0.12

  for (let py = by0; py < by0 + badgeSize; py += 1) {
    for (let px = bx0; px < bx0 + badgeSize; px += 1) {
      const dx = px - center
      const dy = py - center
      const dist = Math.hypot(dx, dy)
      const inTeardrop = dist <= rOuter || (dx <= 0 && dy >= 0 && px >= bx0 && py <= by0 + badgeSize)
      if (!inTeardrop) continue
      if (dist >= rRingInner && dist <= rRingOuter) {
        setPixel(px, py, 200, 255, 32)
      } else {
        setPixel(px, py, 17, 18, 15)
      }
    }
  }

  return { data, width, height }
}

function roundedRectPath(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number,
) {
  const radius = Math.min(r, w / 2, h / 2)
  ctx.beginPath()
  ctx.moveTo(x + radius, y)
  ctx.arcTo(x + w, y, x + w, y + h, radius)
  ctx.arcTo(x + w, y + h, x, y + h, radius)
  ctx.arcTo(x, y + h, x, y, radius)
  ctx.arcTo(x, y, x + w, y, radius)
  ctx.closePath()
}

export function drawCoachConnectMark(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  size: number,
  options?: { bodyFill?: string; ringStroke?: string },
) {
  const bodyFill = options?.bodyFill || '#11120f'
  const ringStroke = options?.ringStroke || '#c8ff20'
  const scale = size / 64

  ctx.save()
  ctx.translate(x, y)
  ctx.scale(scale, scale)

  ctx.beginPath()
  ctx.moveTo(31, 5)
  ctx.bezierCurveTo(16, 5, 7, 16, 7, 31)
  ctx.lineTo(7, 56)
  ctx.lineTo(32, 56)
  ctx.bezierCurveTo(47, 56, 57, 47, 57, 32)
  ctx.bezierCurveTo(57, 17, 46, 5, 31, 5)
  ctx.closePath()
  ctx.fillStyle = bodyFill
  ctx.fill()

  ctx.beginPath()
  ctx.arc(32, 31, 8, 0, Math.PI * 2)
  ctx.strokeStyle = ringStroke
  ctx.lineWidth = 5
  ctx.stroke()

  ctx.restore()
}

export function drawBrandedQr(
  ctx: CanvasRenderingContext2D,
  url: string,
  x: number,
  y: number,
  boxSize: number,
  borderRadius = 16,
) {
  const matrix = generateQrMatrix(url)
  const totalModules = matrix.size + QR_QUIET_MODULES * 2
  const modulePx = Math.floor(boxSize / totalModules)
  const qrRenderSize = totalModules * modulePx
  const padX = Math.floor((boxSize - qrRenderSize) / 2)
  const padY = Math.floor((boxSize - qrRenderSize) / 2)

  ctx.save()

  roundedRectPath(ctx, x, y, boxSize, boxSize, borderRadius)
  ctx.fillStyle = '#ffffff'
  ctx.fill()
  ctx.strokeStyle = 'rgba(17, 18, 15, 0.14)'
  ctx.lineWidth = Math.max(1.5, boxSize * 0.006)
  ctx.stroke()

  const startX = Math.round(x + padX + QR_QUIET_MODULES * modulePx)
  const startY = Math.round(y + padY + QR_QUIET_MODULES * modulePx)
  ctx.fillStyle = '#11120f'

  for (let row = 0; row < matrix.size; row += 1) {
    for (let col = 0; col < matrix.size; col += 1) {
      if (matrix.data[row * matrix.size + col]) {
        ctx.fillRect(startX + col * modulePx, startY + row * modulePx, modulePx, modulePx)
      }
    }
  }

  const matrixPx = matrix.size * modulePx
  const logoSize = Math.round(matrixPx * QR_LOGO_RATIO)
  const haloPad = Math.max(4, Math.round(modulePx * 1.15))
  const haloSize = logoSize + haloPad * 2
  const centerX = startX + matrixPx / 2
  const centerY = startY + matrixPx / 2

  roundedRectPath(
    ctx,
    Math.round(centerX - haloSize / 2),
    Math.round(centerY - haloSize / 2),
    haloSize,
    haloSize,
    Math.max(6, Math.round(haloSize * 0.24)),
  )
  ctx.fillStyle = '#ffffff'
  ctx.fill()

  drawCoachConnectMark(
    ctx,
    Math.round(centerX - logoSize / 2),
    Math.round(centerY - logoSize / 2),
    logoSize,
    { bodyFill: '#11120f', ringStroke: '#c8ff20' },
  )

  ctx.restore()
}

/* ---------- Bespoke Vector Icons (24x24 coordinate space) ---------- */

type VectorIconKind =
  | 'pin'
  | 'clock'
  | 'users'
  | 'globe'
  | 'shield-check'
  | 'award'
  | 'instagram'
  | 'tiktok'
  | 'youtube'
  | 'linkedin'
  | 'website'

function drawVectorIcon(
  ctx: CanvasRenderingContext2D,
  kind: VectorIconKind,
  x: number,
  y: number,
  size: number,
  color: string,
) {
  const s = size / 24
  ctx.save()
  ctx.translate(x, y)
  ctx.scale(s, s)
  ctx.strokeStyle = color
  ctx.fillStyle = color
  ctx.lineWidth = 2
  ctx.lineCap = 'round'
  ctx.lineJoin = 'round'

  if (kind === 'pin') {
    ctx.beginPath()
    ctx.moveTo(12, 21)
    ctx.bezierCurveTo(12, 21, 5, 14.5, 5, 9.5)
    ctx.arc(12, 9.5, 7, Math.PI, 0, false)
    ctx.bezierCurveTo(19, 14.5, 12, 21, 12, 21)
    ctx.stroke()
    ctx.beginPath()
    ctx.arc(12, 9.5, 2.4, 0, Math.PI * 2)
    ctx.stroke()
  } else if (kind === 'clock') {
    ctx.beginPath()
    ctx.arc(12, 12, 9, 0, Math.PI * 2)
    ctx.stroke()
    ctx.beginPath()
    ctx.moveTo(12, 7.2)
    ctx.lineTo(12, 12)
    ctx.lineTo(15.6, 14.2)
    ctx.stroke()
  } else if (kind === 'users') {
    ctx.beginPath()
    ctx.arc(9, 8.5, 3.2, 0, Math.PI * 2)
    ctx.stroke()
    ctx.beginPath()
    ctx.arc(16.5, 9.5, 2.5, 0, Math.PI * 2)
    ctx.stroke()
    ctx.beginPath()
    ctx.moveTo(3.5, 19.5)
    ctx.bezierCurveTo(3.5, 15.8, 6, 14.2, 9, 14.2)
    ctx.bezierCurveTo(12, 14.2, 14.5, 15.8, 14.5, 19.5)
    ctx.stroke()
    ctx.beginPath()
    ctx.moveTo(15.2, 14.8)
    ctx.bezierCurveTo(18, 14.8, 20.5, 16.2, 20.5, 19.5)
    ctx.stroke()
  } else if (kind === 'globe' || kind === 'website') {
    ctx.beginPath()
    ctx.arc(12, 12, 9, 0, Math.PI * 2)
    ctx.stroke()
    ctx.beginPath()
    ctx.moveTo(3.4, 12)
    ctx.lineTo(20.6, 12)
    ctx.stroke()
    ctx.beginPath()
    ctx.ellipse(12, 12, 4.2, 9, 0, 0, Math.PI * 2)
    ctx.stroke()
  } else if (kind === 'shield-check') {
    ctx.beginPath()
    ctx.moveTo(12, 3)
    ctx.lineTo(19.5, 6.2)
    ctx.lineTo(19.5, 12.2)
    ctx.bezierCurveTo(19.5, 16.8, 16.2, 19.8, 12, 21.2)
    ctx.bezierCurveTo(7.8, 19.8, 4.5, 16.8, 4.5, 12.2)
    ctx.lineTo(4.5, 6.2)
    ctx.closePath()
    ctx.stroke()
    ctx.beginPath()
    ctx.moveTo(8.8, 12.2)
    ctx.lineTo(11, 14.4)
    ctx.lineTo(15.4, 10)
    ctx.stroke()
  } else if (kind === 'award') {
    ctx.beginPath()
    ctx.arc(12, 9.2, 5.5, 0, Math.PI * 2)
    ctx.stroke()
    ctx.beginPath()
    ctx.moveTo(8.5, 13.8)
    ctx.lineTo(7, 21)
    ctx.lineTo(12, 18.4)
    ctx.lineTo(17, 21)
    ctx.lineTo(15.5, 13.8)
    ctx.stroke()
  } else if (kind === 'instagram') {
    roundedRectPath(ctx, 3.2, 3.2, 17.6, 17.6, 5)
    ctx.stroke()
    ctx.beginPath()
    ctx.arc(12, 12, 4.1, 0, Math.PI * 2)
    ctx.stroke()
    ctx.beginPath()
    ctx.arc(17.2, 6.8, 1.15, 0, Math.PI * 2)
    ctx.fill()
  } else if (kind === 'tiktok') {
    ctx.beginPath()
    ctx.moveTo(14.5, 4)
    ctx.lineTo(14.5, 15.2)
    ctx.arc(10.8, 15.2, 3.7, 0, Math.PI * 1.5, false)
    ctx.stroke()
    ctx.beginPath()
    ctx.moveTo(14.5, 5)
    ctx.bezierCurveTo(15.2, 7.6, 17.2, 9.2, 19.8, 9.4)
    ctx.stroke()
  } else if (kind === 'youtube') {
    roundedRectPath(ctx, 2.5, 5.5, 19, 13, 4)
    ctx.stroke()
    ctx.beginPath()
    ctx.moveTo(10.2, 9.3)
    ctx.lineTo(15.6, 12)
    ctx.lineTo(10.2, 14.7)
    ctx.closePath()
    ctx.fill()
  } else if (kind === 'linkedin') {
    roundedRectPath(ctx, 3.2, 3.2, 17.6, 17.6, 3.6)
    ctx.stroke()
    ctx.beginPath()
    ctx.arc(8, 8.2, 1.05, 0, Math.PI * 2)
    ctx.fill()
    ctx.beginPath()
    ctx.moveTo(8, 11)
    ctx.lineTo(8, 16.8)
    ctx.moveTo(11.8, 16.8)
    ctx.lineTo(11.8, 11)
    ctx.moveTo(11.8, 12.8)
    ctx.bezierCurveTo(12.2, 11.4, 13.5, 10.8, 14.8, 10.8)
    ctx.bezierCurveTo(16.2, 10.8, 16.8, 11.8, 16.8, 13.5)
    ctx.lineTo(16.8, 16.8)
    ctx.stroke()
  }

  ctx.restore()
}

function drawFivePointStar(
  ctx: CanvasRenderingContext2D,
  cx: number,
  cy: number,
  outerR: number,
  innerR: number,
) {
  ctx.beginPath()
  for (let i = 0; i < 10; i += 1) {
    const r = i % 2 === 0 ? outerR : innerR
    const angle = (Math.PI / 5) * i - Math.PI / 2
    const px = cx + Math.cos(angle) * r
    const py = cy + Math.sin(angle) * r
    if (i === 0) ctx.moveTo(px, py)
    else ctx.lineTo(px, py)
  }
  ctx.closePath()
}

function drawStarRatingBlock(
  ctx: CanvasRenderingContext2D,
  rating: number,
  reviewCount: number,
  x: number,
  y: number,
  scale: number,
  palette: PromoPaletteSpec,
  fonts: PromoFontSpec,
  compact = false,
): number {
  const starSize = Math.round((compact ? 17 : 22) * scale)
  const starGap = Math.round((compact ? 4 : 5) * scale)
  const gold = palette.isDark ? '#f4c842' : '#c68a00'
  const emptyColor = palette.isDark ? 'rgba(255,255,255,0.22)' : 'rgba(17,18,15,0.18)'
  const outerR = starSize / 2
  const innerR = outerR * 0.44
  const cy = y + starSize / 2

  ctx.save()
  let cursorX = x
  for (let i = 0; i < 5; i += 1) {
    const fillRatio = Math.max(0, Math.min(1, rating - i))
    const cx = cursorX + outerR
    drawFivePointStar(ctx, cx, cy, outerR, innerR)
    ctx.fillStyle = emptyColor
    ctx.fill()

    if (fillRatio > 0) {
      ctx.save()
      ctx.beginPath()
      ctx.rect(cursorX, y, starSize * fillRatio, starSize)
      ctx.clip()
      drawFivePointStar(ctx, cx, cy, outerR, innerR)
      ctx.fillStyle = gold
      ctx.fill()
      ctx.restore()
    }
    cursorX += starSize + starGap
  }

  const numFont = Math.round((compact ? 18 : 23) * scale)
  const labelFont = Math.round((compact ? 16 : 20) * scale)
  const formatted = rating.toFixed(1).replace('.', ',')
  ctx.fillStyle = palette.ink
  ctx.font = `700 ${numFont}px ${fonts.display}`
  ctx.textAlign = 'left'
  ctx.textBaseline = 'middle'
  const numX = cursorX + Math.round(6 * scale)
  ctx.fillText(formatted, numX, cy + 1)

  const numW = ctx.measureText(formatted).width
  ctx.fillStyle = palette.muted
  ctx.font = `500 ${labelFont}px ${fonts.body}`
  const reviewLabel = compact
    ? `(${reviewCount})`
    : `· ${reviewCount} ${reviewCount === 1 ? 'reseña' : 'reseñas'}`
  ctx.fillText(reviewLabel, numX + numW + Math.round(8 * scale), cy + 1)

  ctx.restore()
  return y + starSize
}

function getRankVisualTone(rank: PromoInternalRank, isDark: boolean) {
  if (rank.tier === 'destacado_sss') {
    return {
      metal: isDark ? '#f4d777' : '#8f6908',
      bg: isDark ? 'rgba(244, 215, 119, 0.14)' : 'rgba(244, 215, 119, 0.24)',
      border: isDark ? 'rgba(244, 215, 119, 0.5)' : 'rgba(143, 105, 8, 0.42)',
    }
  }
  if (rank.tier === 'destacado_ss') {
    return {
      metal: isDark ? '#cfe1f2' : '#2d4d6b',
      bg: isDark ? 'rgba(197, 217, 235, 0.14)' : 'rgba(197, 217, 235, 0.34)',
      border: isDark ? 'rgba(197, 217, 235, 0.46)' : 'rgba(45, 77, 107, 0.36)',
    }
  }
  return {
    metal: isDark ? '#e8c19e' : '#7d4e21',
    bg: isDark ? 'rgba(232, 193, 158, 0.14)' : 'rgba(232, 193, 158, 0.3)',
    border: isDark ? 'rgba(232, 193, 158, 0.46)' : 'rgba(125, 78, 33, 0.36)',
  }
}

function drawRankShield(
  ctx: CanvasRenderingContext2D,
  rank: PromoInternalRank,
  x: number,
  y: number,
  size: number,
  palette: PromoPaletteSpec,
) {
  const scale = size / 48
  const tone = getRankVisualTone(rank, palette.isDark)

  ctx.save()
  ctx.translate(x, y)
  ctx.scale(scale, scale)

  if (rank.tier === 'destacado_sss') {
    ctx.beginPath()
    ctx.moveTo(15, 9.5)
    ctx.lineTo(19.2, 12)
    ctx.lineTo(24, 5.5)
    ctx.lineTo(28.8, 12)
    ctx.lineTo(33, 9.5)
    ctx.lineTo(31.4, 14.5)
    ctx.lineTo(16.6, 14.5)
    ctx.closePath()
    ctx.fillStyle = tone.bg
    ctx.fill()
    ctx.strokeStyle = tone.metal
    ctx.lineWidth = 1.9
    ctx.stroke()
  }

  ctx.beginPath()
  if (rank.tier === 'destacado_sss') {
    ctx.moveTo(24, 11.5)
    ctx.lineTo(41, 16.2)
    ctx.lineTo(41, 25.2)
    ctx.bezierCurveTo(41, 34.8, 33.9, 41.5, 24, 44.5)
    ctx.bezierCurveTo(14.1, 41.5, 7, 34.8, 7, 25.2)
    ctx.lineTo(7, 16.2)
  } else {
    ctx.moveTo(24, 4.5)
    ctx.lineTo(40, 11)
    ctx.lineTo(40, 23.6)
    ctx.bezierCurveTo(40, 33.7, 33.2, 40.5, 24, 43.5)
    ctx.bezierCurveTo(14.8, 40.5, 8, 33.7, 8, 23.6)
    ctx.lineTo(8, 11)
  }
  ctx.closePath()
  ctx.fillStyle = tone.bg
  ctx.fill()
  ctx.strokeStyle = tone.metal
  ctx.lineWidth = 2.4
  ctx.lineJoin = 'round'
  ctx.stroke()

  ctx.fillStyle = tone.metal
  ctx.textAlign = 'center'
  ctx.textBaseline = 'middle'
  const textSize = rank.code === 'SSS' ? 12.5 : rank.code === 'SS' ? 15 : 17.5
  ctx.font = `700 ${textSize}px "Sora", sans-serif`
  ctx.fillText(rank.code, 24, rank.tier === 'destacado_sss' ? 28.5 : 24.5)

  ctx.restore()
}

/**
 * Unified metallic crest seal for voluntary S/SS/SSS display (never a floating black pill over faces).
 */
function drawRankSeal(
  ctx: CanvasRenderingContext2D,
  rank: PromoInternalRank,
  x: number,
  y: number,
  height: number,
  palette: PromoPaletteSpec,
  fonts: PromoFontSpec,
): number {
  const tone = getRankVisualTone(rank, palette.isDark)
  const shieldSize = Math.round(height * 0.72)
  const fontSize = Math.round(height * 0.4)
  const padX = Math.round(height * 0.28)
  const gap = Math.round(height * 0.18)

  ctx.save()
  ctx.font = `700 ${fontSize}px ${fonts.display}`
  const label = rank.label.toUpperCase()
  const textW = Math.ceil(ctx.measureText(label).width)
  const totalW = padX * 2 + shieldSize + gap + textW

  roundedRectPath(ctx, x, y, totalW, height, Math.round(height * 0.22))
  ctx.fillStyle = tone.bg
  ctx.fill()
  ctx.strokeStyle = tone.border
  ctx.lineWidth = Math.max(1.5, height * 0.036)
  ctx.stroke()

  drawRankShield(ctx, rank, x + padX, y + Math.round((height - shieldSize) / 2), shieldSize, palette)

  ctx.fillStyle = tone.metal
  ctx.textAlign = 'left'
  ctx.textBaseline = 'middle'
  ctx.fillText(label, x + padX + shieldSize + gap, y + height / 2 + 1)
  ctx.restore()

  return totalW
}

/**
 * Aspect-preserving cover crop with smooth horizontal & vertical framing range
 * across wide, square, and tall source photos.
 */
function drawCoverPhoto(
  ctx: CanvasRenderingContext2D,
  img: HTMLImageElement,
  x: number,
  y: number,
  w: number,
  h: number,
  radius: number,
  focusYPercent: number,
  borderColor: string,
  focusXPercent = 50,
) {
  const natW = Math.max(1, img.naturalWidth || img.width)
  const natH = Math.max(1, img.naturalHeight || img.height)
  const targetRatio = w / h
  const srcRatio = natW / natH
  const clampedFocusX = Math.min(1, Math.max(0, focusXPercent / 100))
  const clampedFocusY = Math.min(1, Math.max(0, focusYPercent / 100))

  // Base aspect-preserving cover crop
  let sw = srcRatio > targetRatio ? natH * targetRatio : natW
  let sh = srcRatio > targetRatio ? natH : natW / targetRatio

  // Subtle ~16% framing headroom so both horizontal & vertical sliders always glide smoothly
  const headroom = 1.16
  sw = sw / headroom
  sh = sh / headroom

  const sx = Math.max(0, natW - sw) * clampedFocusX
  const sy = Math.max(0, natH - sh) * clampedFocusY

  ctx.save()
  roundedRectPath(ctx, x, y, w, h, radius)
  ctx.clip()
  ctx.imageSmoothingEnabled = true
  ctx.imageSmoothingQuality = 'high'
  ctx.drawImage(img, sx, sy, sw, sh, x, y, w, h)
  ctx.restore()

  ctx.save()
  roundedRectPath(ctx, x, y, w, h, radius)
  ctx.strokeStyle = borderColor
  ctx.lineWidth = Math.max(1.5, w * 0.002)
  ctx.stroke()
  ctx.restore()
}

function wrapText(
  ctx: CanvasRenderingContext2D,
  text: string,
  maxWidth: number,
  maxLines: number,
): string[] {
  const cleaned = text.trim().replace(/\s+/g, ' ')
  if (!cleaned) return []
  const words = cleaned.split(' ')
  const lines: string[] = []
  let current = ''

  for (const word of words) {
    const candidate = current ? `${current} ${word}` : word
    if (ctx.measureText(candidate).width <= maxWidth) {
      current = candidate
      continue
    }
    if (!current) {
      let slice = word
      while (slice.length > 2 && ctx.measureText(`${slice}…`).width > maxWidth) {
        slice = slice.slice(0, -1)
      }
      lines.push(`${slice}…`)
      if (lines.length >= maxLines) return lines
      current = ''
      continue
    }
    lines.push(current)
    if (lines.length >= maxLines) {
      let last = lines[maxLines - 1]
      while (last.length > 2 && ctx.measureText(`${last}…`).width > maxWidth) {
        last = last.slice(0, -1)
      }
      lines[maxLines - 1] = `${last.replace(/[.,;:!?-]+$/, '')}…`
      return lines
    }
    current = word
  }

  if (current) lines.push(current)
  return lines.slice(0, maxLines)
}

/**
 * Clean inline editorial metadata strip (no rounded AI pill capsules).
 */
function drawEditorialMetaLine(
  ctx: CanvasRenderingContext2D,
  items: Array<{ icon: VectorIconKind; text: string }>,
  x: number,
  y: number,
  maxWidth: number,
  scale: number,
  palette: PromoPaletteSpec,
  fonts: PromoFontSpec,
  compact = false,
): number {
  if (!items.length) return y
  const fontSize = Math.round((compact ? 18 : 22) * scale)
  const iconSize = Math.round((compact ? 17 : 21) * scale)
  const iconGap = Math.round(7 * scale)
  const sepGap = Math.round((compact ? 16 : 22) * scale)
  const lineH = Math.round(fontSize * 1.35)

  ctx.save()
  ctx.font = `600 ${fontSize}px ${fonts.body}`
  ctx.textAlign = 'left'
  ctx.textBaseline = 'middle'

  let cursorX = x
  let cursorY = y
  for (let i = 0; i < items.length; i += 1) {
    const item = items[i]
    const textW = Math.ceil(ctx.measureText(item.text).width)
    const entryW = iconSize + iconGap + textW

    if (cursorX > x && cursorX + entryW > x + maxWidth) {
      cursorX = x
      cursorY += lineH + Math.round(4 * scale)
    } else if (cursorX > x) {
      // Hairline vertical divider between facts
      const divX = cursorX - Math.round(sepGap / 2)
      ctx.strokeStyle = palette.border
      ctx.lineWidth = Math.max(1.2, 1.5 * scale)
      ctx.beginPath()
      ctx.moveTo(divX, cursorY + Math.round(3 * scale))
      ctx.lineTo(divX, cursorY + lineH - Math.round(3 * scale))
      ctx.stroke()
    }

    drawVectorIcon(
      ctx,
      item.icon,
      cursorX,
      cursorY + Math.round((lineH - iconSize) / 2),
      iconSize,
      palette.accent,
    )
    ctx.fillStyle = palette.ink
    ctx.fillText(item.text, cursorX + iconSize + iconGap, cursorY + lineH / 2 + 1)
    cursorX += entryW + sepGap
  }

  ctx.restore()
  return cursorY + lineH
}

/**
 * Refined architectural recognition tags (crisp 7px corners + real icons, zero neon dots).
 */
function drawRecognitionStrip(
  ctx: CanvasRenderingContext2D,
  recognitions: PromoRecognitionItem[],
  internalRank: PromoInternalRank | null,
  includeInternalRank: boolean,
  x: number,
  y: number,
  maxWidth: number,
  scale: number,
  palette: PromoPaletteSpec,
  fonts: PromoFontSpec,
  options?: { compact?: boolean; maxItems?: number; includeRankSealInline?: boolean; maxBottomY?: number },
): number {
  const compact = Boolean(options?.compact)
  const maxItems = options?.maxItems ?? 4
  const includeRankInline = options?.includeRankSealInline !== false
  const maxBottomY = options?.maxBottomY

  const filtered = includeInternalRank && internalRank
    ? recognitions.filter((item) => item.id !== 'featured')
    : recognitions

  const tagH = Math.round((compact ? 34 : 42) * scale)
  const fontSize = Math.round((compact ? 16 : 19) * scale)
  const iconSize = Math.round((compact ? 15 : 18) * scale)
  const iconGap = Math.round(7 * scale)
  const padX = Math.round((compact ? 11 : 15) * scale)
  const gap = Math.round((compact ? 8 : 11) * scale)

  if (maxBottomY !== undefined && y + tagH > maxBottomY) return y

  let cursorX = x
  let cursorY = y
  let drawn = 0
  let drawnTags = 0

  if (includeRankInline && includeInternalRank && internalRank) {
    const sealW = drawRankSeal(ctx, internalRank, cursorX, cursorY, tagH, palette, fonts)
    cursorX += sealW + gap
    drawn += 1
  }

  ctx.save()
  ctx.font = `600 ${fontSize}px ${fonts.body}`
  ctx.textAlign = 'left'
  ctx.textBaseline = 'middle'

  const maxLabelW = Math.max(40, maxWidth - padX * 2 - iconSize - iconGap)

  for (const rec of filtered) {
    if (drawnTags >= maxItems) break
    const labelText = wrapText(ctx, rec.label, maxLabelW, 1)[0] || rec.label
    const textW = Math.ceil(ctx.measureText(labelText).width)
    const tagW = Math.min(maxWidth, padX * 2 + iconSize + iconGap + textW)

    if (cursorX > x && cursorX + tagW > x + maxWidth) {
      const nextY = cursorY + tagH + gap
      if (maxBottomY !== undefined && nextY + tagH > maxBottomY) break
      cursorX = x
      cursorY = nextY
    } else if (maxBottomY !== undefined && cursorY + tagH > maxBottomY) {
      break
    }

    roundedRectPath(ctx, cursorX, cursorY, tagW, tagH, Math.round(8 * scale))
    ctx.fillStyle = palette.badgeBg
    ctx.fill()
    ctx.strokeStyle = palette.badgeBorder
    ctx.lineWidth = Math.max(1.2, 1.4 * scale)
    ctx.stroke()

    drawVectorIcon(
      ctx,
      rec.code === 'verified' ? 'shield-check' : 'award',
      cursorX + padX,
      cursorY + Math.round((tagH - iconSize) / 2),
      iconSize,
      palette.accent,
    )

    ctx.fillStyle = palette.badgeInk
    ctx.fillText(labelText, cursorX + padX + iconSize + iconGap, cursorY + tagH / 2 + 1)

    cursorX += tagW + gap
    drawn += 1
    drawnTags += 1
  }

  ctx.restore()
  return drawn > 0 ? cursorY + tagH : y
}

/**
 * Dedicated structured Offer Architecture block for Training mode:
 * bold hero price anchor + icon-led specs separated by hairlines (unmistakably distinct from Profile).
 */
function drawTrainingOfferBlock(
  ctx: CanvasRenderingContext2D,
  copy: ResolvedPromoCopy,
  x: number,
  y: number,
  width: number,
  scale: number,
  emphasized: boolean,
  palette: PromoPaletteSpec,
  fonts: PromoFontSpec,
  compact = false,
): number {
  const blockH = Math.round((compact ? (emphasized ? 114 : 98) : emphasized ? 156 : 124) * scale)
  const radius = Math.round((compact ? 14 : 18) * scale)

  ctx.save()
  roundedRectPath(ctx, x, y, width, blockH, radius)
  ctx.fillStyle = palette.surface
  ctx.fill()
  ctx.strokeStyle = emphasized ? palette.accent : palette.border
  ctx.lineWidth = Math.max(1.5, (emphasized ? 2.4 : 1.6) * scale)
  ctx.stroke()

  // Left Price Anchor Column (straight inner edge, outer corners follow card radius)
  const priceColW = Math.round(width * (compact ? 0.31 : emphasized ? 0.32 : 0.28))
  ctx.save()
  roundedRectPath(ctx, x, y, width, blockH, radius)
  ctx.clip()
  ctx.fillStyle = emphasized ? palette.accent : palette.surfaceAlt
  ctx.fillRect(x, y, priceColW, blockH)
  ctx.restore()

  // Hairline divider between price and specs
  ctx.strokeStyle = emphasized ? palette.accent : palette.border
  ctx.lineWidth = Math.max(1.2, 1.5 * scale)
  ctx.beginPath()
  ctx.moveTo(x + priceColW, y)
  ctx.lineTo(x + priceColW, y + blockH)
  ctx.stroke()

  const priceText = copy.trainingPrice || 'Consultar'
  const priceSize = Math.round(
    (compact ? (emphasized ? 36 : 31) : emphasized ? 56 : 44) * scale,
  )
  ctx.fillStyle = emphasized ? palette.onAccent : palette.accent
  ctx.font = `700 ${priceSize}px ${fonts.display}`
  ctx.textAlign = 'center'
  ctx.textBaseline = 'middle'
  ctx.fillText(priceText, x + priceColW / 2, y + blockH * 0.44)

  const unitLabel = copy.isGroupTraining ? 'por plaza' : 'por sesión'
  ctx.fillStyle = emphasized ? palette.onAccent : palette.muted
  ctx.globalAlpha = emphasized ? 0.82 : 1
  ctx.font = `600 ${Math.round((compact ? 13 : 16) * scale)}px ${fonts.mono}`
  ctx.fillText(unitLabel, x + priceColW / 2, y + blockH * 0.76)
  ctx.globalAlpha = 1

  // Right structured spec grid (Duration, Group/Format, Modality/Location)
  const specs: Array<{ icon: VectorIconKind; label: string; sub?: string }> = []
  if (copy.trainingDuration) {
    specs.push({ icon: 'clock', label: copy.trainingDuration })
  }
  if (copy.trainingGroupLabel) {
    specs.push({ icon: 'users', label: copy.trainingGroupLabel })
  }
  if (copy.modalityText) {
    specs.push({ icon: 'globe', label: copy.modalityText })
  }
  if (copy.locationText) {
    specs.push({ icon: 'pin', label: copy.locationText })
  }

  const rightX = x + priceColW + Math.round((compact ? 18 : 26) * scale)
  const rightW = width - priceColW - Math.round((compact ? 32 : 46) * scale)
  const shown = specs.slice(0, 4)
  const cols = shown.length <= 2 ? shown.length : 2
  const rows = Math.ceil(shown.length / Math.max(1, cols))
  const cellW = rightW / Math.max(1, cols)
  const cellH = (blockH - Math.round((compact ? 20 : 28) * scale)) / Math.max(1, rows)
  const startY = y + Math.round((compact ? 10 : 14) * scale)

  const specIconSize = Math.round((compact ? (emphasized ? 19 : 16) : emphasized ? 25 : 21) * scale)
  const specFontSize = Math.round((compact ? (emphasized ? 18 : 16) : emphasized ? 24 : 20) * scale)

  for (let idx = 0; idx < shown.length; idx += 1) {
    const col = idx % cols
    const row = Math.floor(idx / cols)
    const cx = rightX + col * cellW
    const cy = startY + row * cellH + cellH / 2
    const spec = shown[idx]

    drawVectorIcon(ctx, spec.icon, cx, cy - specIconSize / 2, specIconSize, palette.accent)
    ctx.fillStyle = palette.ink
    ctx.font = `${emphasized ? 700 : 600} ${specFontSize}px ${fonts.body}`
    ctx.textAlign = 'left'
    ctx.textBaseline = 'middle'
    const textMaxW = cellW - specIconSize - Math.round(16 * scale)
    const clipped = wrapText(ctx, spec.label, textMaxW, 1)[0] || spec.label
    ctx.fillText(clipped, cx + specIconSize + Math.round(10 * scale), cy + 1)
  }

  ctx.restore()
  return y + blockH
}

/**
 * Coach attribution strip paired with training pieces (shows coach avatar + name + rating).
 */
function drawCoachAttributionBar(
  ctx: CanvasRenderingContext2D,
  coach: PromoCoachContext,
  avatarImage: HTMLImageElement | null | undefined,
  copy: ResolvedPromoCopy,
  x: number,
  y: number,
  width: number,
  scale: number,
  focusY: number,
  palette: PromoPaletteSpec,
  fonts: PromoFontSpec,
  compact = false,
): number {
  const topDivPad = Math.round((compact ? 10 : 14) * scale)
  const avatarSize = Math.round((compact ? 48 : 60) * scale)
  const padY = Math.round((compact ? 8 : 10) * scale)
  const starSize = Math.round((compact ? 15 : 18) * scale)
  const starGap = Math.round(3 * scale)
  const gold = palette.isDark ? '#f4c842' : '#c68a00'
  const emptyStar = palette.isDark ? 'rgba(255,255,255,0.2)' : 'rgba(17,18,15,0.18)'

  ctx.save()

  // Crisp editorial hairline separating training offer details from the coach signature
  ctx.strokeStyle = palette.border
  ctx.lineWidth = Math.max(1.1, 1.3 * scale)
  ctx.beginPath()
  ctx.moveTo(x, y)
  ctx.lineTo(x + width, y)
  ctx.stroke()

  const rowY = y + topDivPad

  let ratingReservedW = 0
  if (copy.ratingValue !== null) {
    const ratingStr = `${copy.ratingValue.toFixed(1).replace('.', ',')} (${copy.reviewCount})`
    const numFont = Math.round((compact ? 16 : 19) * scale)
    ctx.font = `700 ${numFont}px ${fonts.display}`
    const strW = Math.ceil(ctx.measureText(ratingStr).width)
    const starsW = 5 * starSize + 4 * starGap
    ratingReservedW = starsW + Math.round(9 * scale) + strW

    const ratingStartX = x + width - ratingReservedW
    const cy = rowY + avatarSize / 2
    let sx = ratingStartX
    for (let i = 0; i < 5; i += 1) {
      const fillRatio = Math.min(1, Math.max(0, copy.ratingValue - i))
      const scx = sx + starSize / 2
      drawFivePointStar(ctx, scx, cy, starSize / 2, starSize * 0.22)
      ctx.fillStyle = emptyStar
      ctx.fill()
      if (fillRatio > 0) {
        ctx.save()
        ctx.beginPath()
        ctx.rect(sx, cy - starSize / 2, starSize * fillRatio, starSize)
        ctx.clip()
        drawFivePointStar(ctx, scx, cy, starSize / 2, starSize * 0.22)
        ctx.fillStyle = gold
        ctx.fill()
        ctx.restore()
      }
      sx += starSize + starGap
    }

    ctx.fillStyle = palette.ink
    ctx.textAlign = 'right'
    ctx.textBaseline = 'middle'
    ctx.fillText(ratingStr, x + width, cy + 1)
  }

  if (avatarImage) {
    drawCoverPhoto(ctx, avatarImage, x, rowY, avatarSize, avatarSize, avatarSize / 2, focusY, palette.border)
  } else {
    drawInitialsBadge(ctx, coach.displayName, x, rowY, avatarSize, palette, fonts)
  }

  const textX = x + avatarSize + Math.round((compact ? 14 : 18) * scale)
  const textW = Math.max(
    Math.round(120 * scale),
    width - avatarSize - Math.round((compact ? 14 : 18) * scale) - (ratingReservedW ? ratingReservedW + Math.round(18 * scale) : 0),
  )

  ctx.fillStyle = palette.accent
  ctx.font = `600 ${Math.round((compact ? 12 : 14) * scale)}px ${fonts.mono}`
  ctx.textAlign = 'left'
  ctx.textBaseline = 'top'
  ctx.fillText('ENTRENADOR', textX, rowY + Math.round(1 * scale))

  ctx.fillStyle = palette.ink
  ctx.font = `700 ${Math.round((compact ? 20 : 24) * scale)}px ${fonts.display}`
  const nameLine = wrapText(ctx, coach.displayName, textW, 1)[0] || coach.displayName
  ctx.fillText(nameLine, textX, rowY + Math.round((compact ? 18 : 20) * scale))

  if (!compact && coach.headline) {
    ctx.fillStyle = palette.muted
    ctx.font = `500 ${Math.round(16 * scale)}px ${fonts.body}`
    const specLine = wrapText(ctx, coach.headline, textW, 1)[0]
    if (specLine) {
      ctx.fillText(specLine, textX, rowY + Math.round(47 * scale))
    }
  }

  ctx.restore()
  return rowY + avatarSize + padY
}

function drawSocialIconsRow(
  ctx: CanvasRenderingContext2D,
  handles: Array<{ platform: SocialPlatform; label: string; handle: string }>,
  x: number,
  y: number,
  maxWidth: number,
  palette: PromoPaletteSpec,
  fonts: PromoFontSpec,
) {
  if (!handles.length) return
  const iconSize = 18
  const fontSize = 17
  const iconGap = 8
  const itemGap = 24
  const rowGap = 28

  ctx.save()
  ctx.font = `500 ${fontSize}px ${fonts.mono}`
  ctx.textAlign = 'left'
  ctx.textBaseline = 'middle'

  let cursorX = x
  let cursorY = y

  for (const item of handles.slice(0, 4)) {
    const textW = Math.ceil(ctx.measureText(item.handle).width)
    const entryW = iconSize + iconGap + textW
    if (cursorX > x && cursorX + entryW > x + maxWidth) {
      cursorX = x
      cursorY += rowGap
    }
    drawVectorIcon(ctx, item.platform, cursorX, cursorY - iconSize / 2, iconSize, palette.accent)
    ctx.fillStyle = palette.ink
    ctx.fillText(item.handle, cursorX + iconSize + iconGap, cursorY + 1)
    cursorX += entryW + itemGap
  }

  ctx.restore()
}

function drawBrandHeader(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  maxWidth: number,
  scale: number,
  palette: PromoPaletteSpec,
  fonts: PromoFontSpec,
  rightLabel?: string,
) {
  const markSize = Math.round(42 * scale)
  drawCoachConnectMark(ctx, x, y, markSize, {
    bodyFill: palette.isDark ? '#c8ff20' : '#11120f',
    ringStroke: palette.isDark ? '#11120f' : '#c8ff20',
  })

  ctx.save()
  ctx.fillStyle = palette.ink
  ctx.font = `700 ${Math.round(24 * scale)}px ${fonts.display}`
  ctx.textBaseline = 'middle'
  ctx.textAlign = 'left'
  ctx.fillText('CoachConnect', x + markSize + Math.round(14 * scale), y + markSize / 2 + 1)

  if (rightLabel) {
    ctx.fillStyle = palette.accent
    ctx.font = `600 ${Math.round(16 * scale)}px ${fonts.mono}`
    ctx.textAlign = 'right'
    const clipped = rightLabel.length > 32 ? `${rightLabel.slice(0, 31)}…` : rightLabel
    ctx.fillText(clipped.toUpperCase(), x + maxWidth, y + markSize / 2 + 1)
  }
  ctx.restore()
  return y + markSize
}

function drawBackgroundAtmosphere(
  ctx: CanvasRenderingContext2D,
  width: number,
  height: number,
  palette: PromoPaletteSpec,
) {
  ctx.fillStyle = palette.bg
  ctx.fillRect(0, 0, width, height)

  ctx.save()
  ctx.globalAlpha = palette.isDark ? 0.07 : 0.055
  ctx.strokeStyle = palette.accent
  ctx.lineWidth = Math.max(2, width * 0.0022)
  ctx.beginPath()
  ctx.arc(width * 0.94, height * 0.08, width * 0.36, 0, Math.PI * 2)
  ctx.stroke()
  ctx.beginPath()
  ctx.arc(width * 0.94, height * 0.08, width * 0.24, 0, Math.PI * 2)
  ctx.stroke()
  ctx.restore()
}

function drawInitialsBadge(
  ctx: CanvasRenderingContext2D,
  name: string,
  x: number,
  y: number,
  size: number,
  palette: PromoPaletteSpec,
  fonts: PromoFontSpec,
) {
  const initials = name
    .trim()
    .split(/\s+/)
    .slice(0, 2)
    .map((part) => part[0]?.toUpperCase() || '')
    .join('') || 'CC'

  ctx.save()
  roundedRectPath(ctx, x, y, size, size, size * 0.5)
  ctx.fillStyle = palette.surfaceAlt
  ctx.fill()
  ctx.strokeStyle = palette.border
  ctx.lineWidth = Math.max(2, size * 0.02)
  ctx.stroke()

  ctx.fillStyle = palette.accent
  ctx.font = `700 ${Math.round(size * 0.36)}px ${fonts.display}`
  ctx.textAlign = 'center'
  ctx.textBaseline = 'middle'
  ctx.fillText(initials, x + size / 2, y + size / 2 + 2)
  ctx.restore()
}

function drawQrDockCard(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  width: number,
  height: number,
  targetUrl: string,
  cta: string,
  referralCode: string | null | undefined,
  qrAlignment: 'left' | 'center' | 'right',
  palette: PromoPaletteSpec,
  fonts: PromoFontSpec,
  scale: number,
) {
  ctx.save()
  roundedRectPath(ctx, x, y, width, height, Math.round(24 * scale))
  ctx.fillStyle = palette.surface
  ctx.fill()
  ctx.strokeStyle = palette.border
  ctx.lineWidth = Math.max(1.5, 1.8 * scale)
  ctx.stroke()

  const pad = Math.round(24 * scale)
  const qrSize = Math.min(height - pad * 2, Math.round(width * 0.34))

  if (qrAlignment === 'center') {
    const compactQr = Math.min(height - Math.round(92 * scale), Math.round(width * 0.42))
    const qrX = Math.round(x + (width - compactQr) / 2)
    const qrY = Math.round(y + Math.round(18 * scale))
    drawBrandedQr(ctx, targetUrl, qrX, qrY, compactQr, Math.round(14 * scale))

    ctx.fillStyle = palette.ink
    ctx.font = `700 ${Math.round(24 * scale)}px ${fonts.display}`
    ctx.textAlign = 'center'
    ctx.textBaseline = 'top'
    const ctaLines = wrapText(ctx, cta, width - pad * 2, 1)
    ctx.fillText(ctaLines[0] || cta, x + width / 2, qrY + compactQr + Math.round(14 * scale))

    if (referralCode) {
      ctx.fillStyle = palette.accent
      ctx.font = `600 ${Math.round(16 * scale)}px ${fonts.mono}`
      ctx.fillText(`Código ${referralCode}`, x + width / 2, qrY + compactQr + Math.round(46 * scale))
    }
    ctx.restore()
    return
  }

  const qrOnLeft = qrAlignment === 'left'
  const qrX = qrOnLeft ? Math.round(x + pad) : Math.round(x + width - pad - qrSize)
  const qrY = Math.round(y + (height - qrSize) / 2)
  drawBrandedQr(ctx, targetUrl, qrX, qrY, qrSize, Math.round(16 * scale))

  const textX = qrOnLeft ? qrX + qrSize + Math.round(28 * scale) : x + pad
  const textW = width - pad * 2 - qrSize - Math.round(28 * scale)
  const ctaFontSize = Math.round(31 * scale)

  ctx.fillStyle = palette.ink
  ctx.font = `700 ${ctaFontSize}px ${fonts.display}`
  ctx.textAlign = 'left'
  ctx.textBaseline = 'top'
  const ctaLines = wrapText(ctx, cta, textW, 2)
  const lineH = Math.round(ctaFontSize * 1.2)
  const subFontSize = Math.round(18 * scale)
  const blockH = ctaLines.length * lineH + Math.round(14 * scale) + subFontSize
  let lineY = Math.round(y + (height - blockH) / 2)

  for (const line of ctaLines) {
    ctx.fillText(line, textX, lineY)
    lineY += lineH
  }

  const subText = referralCode ? `Código ${referralCode}` : 'coachconnect.es'
  ctx.fillStyle = palette.accent
  ctx.font = `600 ${subFontSize}px ${fonts.mono}`
  ctx.fillText(subText, textX, lineY + Math.round(10 * scale))

  ctx.restore()
}

function renderVerticalOrPoster(
  ctx: CanvasRenderingContext2D,
  width: number,
  height: number,
  input: PromoRenderInput,
  palette: PromoPaletteSpec,
  fonts: PromoFontSpec,
) {
  const {
    coach,
    config,
    selectedService,
    recognitions,
    internalRank,
    targetUrl,
    referralCode,
    photoImage,
    avatarImage,
  } = input
  const scale = width / 1080
  const isPoster = config.format === 'poster'
  const isStory = config.format === 'story'
  const isTraining = config.content_mode === 'training' && Boolean(selectedService)
  const isRecognition = config.content_mode === 'recognition'
  const padX = Math.round((isPoster ? 86 : 72) * scale)
  const padTop = Math.round((isPoster ? 82 : 70) * scale)
  const padBottom = Math.round((isPoster ? 82 : 68) * scale)
  const contentW = width - padX * 2
  const focusX = config.photo_focus_x ?? 50

  const copy = resolvePromoCopy(coach, config, selectedService, recognitions, internalRank)
  const effectiveFrame = resolveEffectivePhotoFrame(config, photoImage)
  drawBackgroundAtmosphere(ctx, width, height, palette)

  // Header shows category/mode label, NEVER repeating city/location
  const headerBottom = drawBrandHeader(ctx, padX, padTop, contentW, scale, palette, fonts, copy.eyebrow)
  const dockHeight = Math.round((config.qr_alignment === 'center' ? (isStory ? 344 : 284) : (isStory ? 304 : 246)) * scale)
  const gap = Math.round(30 * scale)

  const drawHeroMediaBlock = (topY: number, boxH: number) => {
    if (isRecognition && !photoImage) {
      ctx.save()
      roundedRectPath(ctx, padX, topY, contentW, boxH, Math.round(26 * scale))
      ctx.fillStyle = palette.surface
      ctx.fill()
      ctx.strokeStyle = palette.border
      ctx.lineWidth = Math.max(1.8, 2 * scale)
      ctx.stroke()

      const emblemSize = Math.round(Math.min(boxH * 0.56, 224 * scale))
      const emblemX = Math.round(padX + (contentW - emblemSize) / 2)
      const emblemY = Math.round(topY + (boxH - emblemSize) / 2 - 14 * scale)
      if (config.include_internal_rank && internalRank) {
        drawRankShield(ctx, internalRank, emblemX, emblemY, emblemSize, palette)
      } else {
        drawCoachConnectMark(ctx, emblemX, emblemY, emblemSize, {
          bodyFill: palette.accent,
          ringStroke: palette.onAccent,
        })
      }

      ctx.fillStyle = palette.muted
      ctx.font = `600 ${Math.round(20 * scale)}px ${fonts.mono}`
      ctx.textAlign = 'center'
      ctx.textBaseline = 'top'
      ctx.fillText(
        coach.displayName.toUpperCase(),
        padX + contentW / 2,
        emblemY + emblemSize + Math.round(16 * scale),
      )
      ctx.restore()
      return
    }

    if (photoImage) {
      drawCoverPhoto(
        ctx,
        photoImage,
        padX,
        topY,
        contentW,
        boxH,
        Math.round(24 * scale),
        config.photo_focus_y,
        palette.border,
        focusX,
      )
      return
    }

    // Typographic identity card when no photo is selected
    ctx.save()
    roundedRectPath(ctx, padX, topY, contentW, boxH, Math.round(24 * scale))
    ctx.fillStyle = palette.surface
    ctx.fill()
    ctx.strokeStyle = palette.border
    ctx.lineWidth = Math.max(1.5, 1.8 * scale)
    ctx.stroke()
    const badgeSize = Math.round(Math.min(boxH * 0.56, 152 * scale))
    drawInitialsBadge(
      ctx,
      coach.displayName,
      Math.round(padX + 36 * scale),
      Math.round(topY + (boxH - badgeSize) / 2),
      badgeSize,
      palette,
      fonts,
    )
    const tx = padX + Math.round(36 * scale) + badgeSize + Math.round(28 * scale)
    const tw = contentW - (tx - padX) - Math.round(32 * scale)
    ctx.fillStyle = palette.ink
    ctx.font = `700 ${Math.round(36 * scale)}px ${fonts.display}`
    ctx.textAlign = 'left'
    ctx.textBaseline = 'top'
    const nameLines = wrapText(ctx, coach.displayName, tw, 2)
    let ny = topY + Math.round((boxH - nameLines.length * 44 * scale) / 2)
    for (const line of nameLines) {
      ctx.fillText(line, tx, ny)
      ny += Math.round(44 * scale)
    }
    ctx.restore()
  }

  const drawContentStack = (startY: number, maxAreaH: number) => {
    let cursorY = startY
    const displayHeadline = fonts.uppercaseDisplay ? copy.headline.toUpperCase() : copy.headline
    const baseHeadSize = displayHeadline.length > 34 ? 52 : displayHeadline.length > 22 ? 62 : 72
    const headFontSize = Math.round((isStory || isPoster ? baseHeadSize : baseHeadSize * 0.86) * scale)

    ctx.save()
    ctx.fillStyle = palette.ink
    ctx.font = `700 ${headFontSize}px ${fonts.display}`
    ctx.textAlign = 'left'
    ctx.textBaseline = 'top'
    const headLines = wrapText(ctx, displayHeadline, contentW, 2)
    for (const line of headLines) {
      ctx.fillText(line, padX, cursorY)
      cursorY += Math.round(headFontSize * 1.12)
    }

    cursorY += Math.round(10 * scale)
    const subSize = Math.round((isStory || isPoster ? 28 : 24) * scale)
    ctx.fillStyle = palette.muted
    ctx.font = `500 ${subSize}px ${fonts.body}`
    const subLines = wrapText(ctx, copy.subtitle, contentW, 2)
    for (const line of subLines) {
      ctx.fillText(line, padX, cursorY)
      cursorY += Math.round(subSize * 1.3)
    }
    ctx.restore()

    if (isTraining) {
      // Dedicated Offer Block with Price + Specs (distinct from Profile!)
      cursorY += Math.round(20 * scale)
      cursorY = drawTrainingOfferBlock(
        ctx,
        copy,
        padX,
        cursorY,
        contentW,
        scale,
        config.emphasize_training_specs,
        palette,
        fonts,
        !isStory && !isPoster,
      )

      // Coach Attribution Strip with profile avatar alongside the training (or standalone 5-star rating when avatar is off)
      if (config.show_coach_avatar_on_training && cursorY + Math.round(58 * scale) <= startY + maxAreaH) {
        cursorY += Math.round(16 * scale)
        cursorY = drawCoachAttributionBar(
          ctx,
          coach,
          avatarImage,
          copy,
          padX,
          cursorY,
          contentW,
          scale,
          config.photo_focus_y,
          palette,
          fonts,
          !isStory && !isPoster,
        )
      } else if (copy.ratingValue !== null && cursorY + Math.round(30 * scale) <= startY + maxAreaH) {
        cursorY += Math.round(16 * scale)
        cursorY = drawStarRatingBlock(
          ctx,
          copy.ratingValue,
          copy.reviewCount,
          padX,
          cursorY,
          scale,
          palette,
          fonts,
          !isStory && !isPoster,
        )
      }

      if (cursorY + Math.round(36 * scale) <= startY + maxAreaH) {
        cursorY += Math.round(12 * scale)
        drawRecognitionStrip(
          ctx,
          recognitions,
          internalRank,
          config.include_internal_rank,
          padX,
          cursorY,
          contentW,
          scale,
          palette,
          fonts,
          { compact: !isStory && !isPoster, maxItems: 4, maxBottomY: startY + maxAreaH },
        )
      }
      return
    }

    // PROFILE or RECOGNITION mode: bespoke 5-star graphic + inline location/modality + refined tags
    if (copy.ratingValue !== null && cursorY + Math.round(32 * scale) <= startY + maxAreaH) {
      cursorY += Math.round(18 * scale)
      cursorY = drawStarRatingBlock(
        ctx,
        copy.ratingValue,
        copy.reviewCount,
        padX,
        cursorY,
        scale,
        palette,
        fonts,
        !isStory && !isPoster,
      )
    }

    const metaEntries: Array<{ icon: VectorIconKind; text: string }> = []
    if (copy.locationText) metaEntries.push({ icon: 'pin', text: copy.locationText })
    if (copy.modalityText) metaEntries.push({ icon: 'globe', text: copy.modalityText })

    if (metaEntries.length > 0 && cursorY + Math.round(34 * scale) <= startY + maxAreaH) {
      cursorY += Math.round(14 * scale)
      cursorY = drawEditorialMetaLine(
        ctx,
        metaEntries,
        padX,
        cursorY,
        contentW,
        scale,
        palette,
        fonts,
        !isStory && !isPoster,
      )
    }

    if (cursorY + Math.round(36 * scale) <= startY + maxAreaH) {
      cursorY += Math.round(16 * scale)
      cursorY = drawRecognitionStrip(
        ctx,
        recognitions,
        internalRank,
        config.include_internal_rank,
        padX,
        cursorY,
        contentW,
        scale,
        palette,
        fonts,
        { compact: !isStory && !isPoster, maxItems: 4, maxBottomY: startY + maxAreaH },
      )
    }

    const detailExcerpt = !isRecognition ? coach.bio?.trim() : ''
    const remainingRoom = startY + maxAreaH - cursorY
    if (detailExcerpt && remainingRoom > Math.round(78 * scale) && config.layout_variant === 'hero-top') {
      ctx.save()
      const bioFont = Math.round((isStory || isPoster ? 24 : 21) * scale)
      ctx.fillStyle = palette.muted
      ctx.font = `400 ${bioFont}px ${fonts.body}`
      ctx.textAlign = 'left'
      ctx.textBaseline = 'top'
      const bioLines = wrapText(ctx, detailExcerpt, contentW, isStory ? 3 : 2)
      let by = cursorY + Math.round(16 * scale)
      for (const line of bioLines) {
        if (by + bioFont > startY + maxAreaH) break
        ctx.fillText(line, padX, by)
        by += Math.round(bioFont * 1.36)
      }
      ctx.restore()
    }
  }

  const drawStackedMeta = (
    entries: Array<{ icon: VectorIconKind; text: string }>,
    mx: number,
    my: number,
    mw: number,
    compactMeta = false,
  ): number => {
    if (!entries.length) return my
    const fontSize = Math.round((compactMeta ? 18 : 20) * scale)
    const iconSize = Math.round((compactMeta ? 17 : 19) * scale)
    const rowH = Math.round(fontSize * 1.48)
    ctx.save()
    ctx.font = `600 ${fontSize}px ${fonts.body}`
    ctx.textAlign = 'left'
    ctx.textBaseline = 'middle'
    let curY = my
    for (const entry of entries) {
      drawVectorIcon(ctx, entry.icon, mx, curY + Math.round((rowH - iconSize) / 2), iconSize, palette.accent)
      ctx.fillStyle = palette.ink
      const line = wrapText(ctx, entry.text, mw - iconSize - Math.round(10 * scale), 1)[0] || entry.text
      ctx.fillText(line, mx + iconSize + Math.round(10 * scale), curY + rowH / 2 + 1)
      curY += rowH + Math.round(4 * scale)
    }
    ctx.restore()
    return curY
  }

  if (config.layout_variant === 'qr-top') {
    const dockY = headerBottom + gap
    drawQrDockCard(
      ctx,
      padX,
      dockY,
      contentW,
      dockHeight,
      targetUrl,
      copy.cta,
      referralCode,
      config.qr_alignment,
      palette,
      fonts,
      scale,
    )
    const copyY = dockY + dockHeight + gap
    const copyReserve = Math.round((isStory ? 530 : isPoster ? 485 : isTraining ? 428 : 405) * scale)
    drawContentStack(copyY, copyReserve)
    const mediaY = copyY + copyReserve + Math.round(14 * scale)
    const mediaH = Math.max(Math.round(196 * scale), height - padBottom - mediaY)

    if (photoImage && effectiveFrame !== 'landscape') {
      const targetRatio = effectiveFrame === 'square' ? 1 : 0.8
      const frameH = mediaH
      const frameW = Math.min(contentW, Math.round(frameH * targetRatio))
      const remainingW = contentW - frameW - Math.round(28 * scale)
      const bioText = (!isRecognition ? coach.bio?.trim() : coach.headline?.trim()) || ''

      if (remainingW >= Math.round(240 * scale) && bioText) {
        drawCoverPhoto(ctx, photoImage, padX, mediaY, frameW, frameH, Math.round(22 * scale), config.photo_focus_y, palette.border, focusX)
        const bx = padX + frameW + Math.round(28 * scale)
        const bioFont = Math.round(21 * scale)
        ctx.save()
        ctx.font = `400 ${bioFont}px ${fonts.body}`
        const lines = wrapText(ctx, bioText, remainingW, 5)
        const blockH = Math.round(18 * scale) + lines.length * Math.round(bioFont * 1.4)
        let by = mediaY + Math.max(Math.round(8 * scale), Math.round((frameH - blockH) / 2))
        ctx.fillStyle = palette.accent
        ctx.fillRect(bx, by, Math.round(44 * scale), Math.round(4 * scale))
        by += Math.round(18 * scale)
        ctx.fillStyle = palette.muted
        ctx.textAlign = 'left'
        ctx.textBaseline = 'top'
        for (const line of lines) {
          ctx.fillText(line, bx, by)
          by += Math.round(bioFont * 1.4)
        }
        ctx.restore()
      } else {
        const fx = Math.round(padX + (contentW - frameW) / 2)
        drawCoverPhoto(ctx, photoImage, fx, mediaY, frameW, frameH, Math.round(22 * scale), config.photo_focus_y, palette.border, focusX)
      }
    } else {
      drawHeroMediaBlock(mediaY, mediaH)
    }
    return
  }

  if (config.layout_variant === 'split') {
    const dockY = height - padBottom - dockHeight
    const stageTop = headerBottom + gap
    const stageBottom = dockY - gap
    const stageH = Math.max(Math.round(320 * scale), stageBottom - stageTop)
    const colGap = Math.round(28 * scale)
    const photoOnRight = config.qr_alignment === 'left'

    const drawSplitPhotoPanel = (px: number, py: number, pw: number, ph: number) => {
      if (photoImage) {
        let drawH = ph
        if (effectiveFrame === 'square') {
          drawH = Math.min(ph, pw)
        } else if (effectiveFrame === 'landscape') {
          drawH = Math.min(ph, Math.round(pw * 0.72))
        }
        const drawY = Math.round(py + (ph - drawH) / 2)
        drawCoverPhoto(ctx, photoImage, px, drawY, pw, drawH, Math.round(22 * scale), config.photo_focus_y, palette.border, focusX)
        return
      }
      ctx.save()
      roundedRectPath(ctx, px, py, pw, ph, Math.round(22 * scale))
      ctx.fillStyle = palette.surface
      ctx.fill()
      ctx.strokeStyle = palette.border
      ctx.lineWidth = Math.max(1.5, 1.8 * scale)
      ctx.stroke()

      if (isRecognition && config.include_internal_rank && internalRank) {
        const shieldSize = Math.round(Math.min(pw, ph) * 0.46)
        drawRankShield(
          ctx,
          internalRank,
          Math.round(px + (pw - shieldSize) / 2),
          Math.round(py + (ph - shieldSize) / 2),
          shieldSize,
          palette,
        )
      } else if (isRecognition) {
        const markSize = Math.round(Math.min(pw, ph) * 0.42)
        drawCoachConnectMark(
          ctx,
          Math.round(px + (pw - markSize) / 2),
          Math.round(py + (ph - markSize) / 2),
          markSize,
          { bodyFill: palette.accent, ringStroke: palette.onAccent },
        )
      } else {
        const initSize = Math.round(Math.min(pw, ph) * 0.42)
        drawInitialsBadge(
          ctx,
          coach.displayName,
          Math.round(px + (pw - initSize) / 2),
          Math.round(py + (ph - initSize) / 2),
          initSize,
          palette,
          fonts,
        )
      }
      ctx.restore()
    }

    if (isTraining) {
      // Training Split: Training headline + full-width Offer Block on top,
      // then Training Photo on one side and Coach Identity & Proof Card on the other (zero duplication).
      let cy = stageTop
      const displayHeadline = fonts.uppercaseDisplay ? copy.headline.toUpperCase() : copy.headline
      const headSize = Math.round((displayHeadline.length > 26 ? 48 : 58) * scale)
      ctx.save()
      ctx.fillStyle = palette.ink
      ctx.font = `700 ${headSize}px ${fonts.display}`
      ctx.textAlign = 'left'
      ctx.textBaseline = 'top'
      for (const line of wrapText(ctx, displayHeadline, contentW, 2)) {
        ctx.fillText(line, padX, cy)
        cy += Math.round(headSize * 1.1)
      }
      cy += Math.round(8 * scale)
      ctx.fillStyle = palette.muted
      ctx.font = `500 ${Math.round(23 * scale)}px ${fonts.body}`
      for (const line of wrapText(ctx, copy.subtitle, contentW, 2)) {
        ctx.fillText(line, padX, cy)
        cy += Math.round(29 * scale)
      }
      ctx.restore()

      cy += Math.round(16 * scale)
      cy = drawTrainingOfferBlock(
        ctx,
        copy,
        padX,
        cy,
        contentW,
        scale,
        config.emphasize_training_specs,
        palette,
        fonts,
        !isStory,
      )

      const splitY = cy + Math.round(24 * scale)
      const splitH = Math.max(Math.round(260 * scale), stageBottom - splitY)
      const photoW = Math.round(contentW * 0.51)
      const infoW = contentW - photoW - colGap
      const photoX = photoOnRight ? padX + infoW + colGap : padX
      const infoX = photoOnRight ? padX : padX + photoW + colGap

      drawSplitPhotoPanel(photoX, splitY, photoW, splitH)

      // Open editorial coach column — same poised, borderless aesthetic as Profile mode
      ctx.save()
      const avSize = config.show_coach_avatar_on_training ? Math.round(Math.min(infoW * 0.22, 82 * scale)) : 0
      const avGap = avSize > 0 ? Math.round(16 * scale) : 0
      const headerTextW = Math.max(Math.round(140 * scale), infoW - avSize - avGap)
      const nameSize = Math.round(30 * scale)
      const subSize = Math.round(20 * scale)
      const bioSize = Math.round(18.5 * scale)

      ctx.font = `700 ${nameSize}px ${fonts.display}`
      const coachNameLines = wrapText(ctx, coach.displayName, headerTextW, 2)
      ctx.font = `500 ${subSize}px ${fonts.body}`
      const coachHeadlineLines = coach.headline ? wrapText(ctx, coach.headline, infoW, 2) : []
      ctx.font = `400 ${bioSize}px ${fonts.body}`
      const coachBioLines = coach.bio?.trim() ? wrapText(ctx, coach.bio.trim(), infoW, isStory ? 4 : 3) : []
      const hasRank = Boolean(config.include_internal_rank && internalRank)
      const hasRecs = recognitions.filter((item) => !(hasRank && item.id === 'featured')).length > 0

      const headerBlockH = Math.max(avSize, Math.round(20 * scale) + coachNameLines.length * Math.round(nameSize * 1.12))

      // Pre-measure vertical stack so the open editorial column sits balanced alongside the training photo
      let estH = Math.round(20 * scale) + headerBlockH
      if (coachHeadlineLines.length) estH += Math.round(12 * scale) + coachHeadlineLines.length * Math.round(subSize * 1.32)
      estH += Math.round(26 * scale) // hairline divider
      if (copy.ratingValue !== null) estH += Math.round(26 * scale) + Math.round(16 * scale)
      if (hasRank) estH += Math.round(40 * scale) + Math.round(14 * scale)
      if (hasRecs) estH += Math.round(40 * scale) + Math.round(14 * scale)

      const maxInnerH = splitH - Math.round(16 * scale)
      const includeBio =
        coachBioLines.length > 0 &&
        estH + Math.round(14 * scale) + coachBioLines.length * Math.round(bioSize * 1.38) <= maxInnerH
      if (includeBio) {
        estH += Math.round(14 * scale) + coachBioLines.length * Math.round(bioSize * 1.38)
      }

      let sideY = splitY + Math.max(Math.round(8 * scale), Math.round((splitH - estH) / 2))

      // Accent rule matching Profile editorial column
      ctx.fillStyle = palette.accent
      ctx.fillRect(infoX, sideY, Math.round(48 * scale), Math.round(4 * scale))
      sideY += Math.round(20 * scale)

      // Coach portrait beside mono eyebrow + display name
      const headerTopY = sideY
      if (avSize > 0) {
        if (avatarImage) {
          drawCoverPhoto(ctx, avatarImage, infoX, headerTopY, avSize, avSize, avSize / 2, config.photo_focus_y, palette.border)
        } else {
          drawInitialsBadge(ctx, coach.displayName, infoX, headerTopY, avSize, palette, fonts)
        }
      }

      const nameX = infoX + avSize + avGap
      const nameStackH = Math.round(20 * scale) + coachNameLines.length * Math.round(nameSize * 1.12)
      let nameY = headerTopY + Math.max(0, Math.round((headerBlockH - nameStackH) / 2))

      ctx.fillStyle = palette.accent
      ctx.font = `600 ${Math.round(13.5 * scale)}px ${fonts.mono}`
      ctx.textAlign = 'left'
      ctx.textBaseline = 'top'
      ctx.fillText('ENTRENADOR', nameX, nameY)
      nameY += Math.round(20 * scale)

      ctx.fillStyle = palette.ink
      ctx.font = `700 ${nameSize}px ${fonts.display}`
      for (const line of coachNameLines) {
        ctx.fillText(line, nameX, nameY)
        nameY += Math.round(nameSize * 1.12)
      }

      sideY = headerTopY + headerBlockH

      if (coachHeadlineLines.length) {
        sideY += Math.round(12 * scale)
        ctx.fillStyle = palette.muted
        ctx.font = `500 ${subSize}px ${fonts.body}`
        for (const line of coachHeadlineLines) {
          ctx.fillText(line, infoX, sideY)
          sideY += Math.round(subSize * 1.32)
        }
      }

      // Crisp hairline horizontal rule (same rhythm as Profile split)
      sideY += Math.round(18 * scale)
      ctx.strokeStyle = palette.border
      ctx.lineWidth = Math.max(1.2, 1.4 * scale)
      ctx.beginPath()
      ctx.moveTo(infoX, sideY)
      ctx.lineTo(infoX + infoW, sideY)
      ctx.stroke()
      sideY += Math.round(20 * scale)

      if (copy.ratingValue !== null && sideY + Math.round(26 * scale) <= stageBottom) {
        sideY = drawStarRatingBlock(ctx, copy.ratingValue, copy.reviewCount, infoX, sideY, scale, palette, fonts, true)
        sideY += Math.round(16 * scale)
      }

      if (hasRank && internalRank && sideY + Math.round(40 * scale) <= stageBottom) {
        drawRankSeal(ctx, internalRank, infoX, sideY, Math.round(38 * scale), palette, fonts)
        sideY += Math.round(52 * scale)
      }

      if (hasRecs && sideY + Math.round(36 * scale) <= stageBottom) {
        sideY = drawRecognitionStrip(
          ctx,
          recognitions,
          internalRank,
          config.include_internal_rank,
          infoX,
          sideY,
          infoW,
          scale,
          palette,
          fonts,
          { compact: true, maxItems: 4, includeRankSealInline: false, maxBottomY: stageBottom },
        )
        sideY += Math.round(16 * scale)
      }

      if (includeBio && sideY + bioSize <= stageBottom) {
        ctx.fillStyle = palette.muted
        ctx.font = `400 ${bioSize}px ${fonts.body}`
        for (const line of coachBioLines) {
          if (sideY + bioSize > stageBottom) break
          ctx.fillText(line, infoX, sideY)
          sideY += Math.round(bioSize * 1.38)
        }
      }
      ctx.restore()
    } else if (isStory) {
      // Story (9:16) Editorial Split for Profile / Recognition:
      // Full-width bold Headline + Subtitle on top, then balanced 2-column split (Photo + open editorial facts/bio — zero card void, zero duplication).
      const displayHeadline = fonts.uppercaseDisplay ? copy.headline.toUpperCase() : copy.headline
      const headSize = Math.round((displayHeadline.length > 26 ? 54 : 64) * scale)
      const subSize = Math.round(26 * scale)

      ctx.save()
      ctx.font = `700 ${headSize}px ${fonts.display}`
      const headLines = wrapText(ctx, displayHeadline, contentW, 2)
      ctx.font = `500 ${subSize}px ${fonts.body}`
      const subLines = wrapText(ctx, copy.subtitle, contentW, 2)
      ctx.restore()

      const topBandH = Math.round(16 * scale) + headLines.length * Math.round(headSize * 1.1) + Math.round(10 * scale) + subLines.length * Math.round(subSize * 1.3) + Math.round(28 * scale)
      const splitGap = Math.round(30 * scale)
      const idealSplitH = Math.min(stageH - topBandH - splitGap, Math.round(800 * scale))
      const totalBlockH = topBandH + splitGap + idealSplitH
      let cy = stageTop + Math.max(0, Math.round((stageH - totalBlockH) * 0.42))

      ctx.save()
      ctx.fillStyle = palette.accent
      ctx.fillRect(padX, cy, Math.round(62 * scale), Math.round(5 * scale))
      cy += Math.round(18 * scale)

      ctx.fillStyle = palette.ink
      ctx.font = `700 ${headSize}px ${fonts.display}`
      ctx.textAlign = 'left'
      ctx.textBaseline = 'top'
      for (const line of headLines) {
        ctx.fillText(line, padX, cy)
        cy += Math.round(headSize * 1.1)
      }
      cy += Math.round(10 * scale)
      ctx.fillStyle = palette.muted
      ctx.font = `500 ${subSize}px ${fonts.body}`
      for (const line of subLines) {
        ctx.fillText(line, padX, cy)
        cy += Math.round(subSize * 1.3)
      }
      ctx.restore()

      cy += Math.round(22 * scale)
      ctx.save()
      ctx.strokeStyle = palette.border
      ctx.lineWidth = Math.max(1.2, 1.5 * scale)
      ctx.beginPath()
      ctx.moveTo(padX, cy)
      ctx.lineTo(padX + contentW, cy)
      ctx.stroke()
      ctx.restore()

      const splitY = cy + splitGap
      const splitH = Math.max(Math.round(420 * scale), idealSplitH)
      const photoW = Math.round(contentW * 0.52)
      const infoW = contentW - photoW - colGap
      const photoX = photoOnRight ? padX + infoW + colGap : padX
      const infoX = photoOnRight ? padX : padX + photoW + colGap

      drawSplitPhotoPanel(photoX, splitY, photoW, splitH)

      // Open editorial right column (no empty card box, no repeated name/subtitle!)
      const metaEntries: Array<{ icon: VectorIconKind; text: string }> = []
      if (copy.locationText) metaEntries.push({ icon: 'pin', text: copy.locationText })
      if (copy.modalityText) metaEntries.push({ icon: 'globe', text: copy.modalityText })
      const hasRank = Boolean(config.include_internal_rank && internalRank)
      const nonFeaturedRecs = recognitions.filter((item) => !(hasRank && item.id === 'featured'))
      const bioText = coach.bio?.trim() || ''
      const bioFont = Math.round(21 * scale)
      ctx.save()
      ctx.font = `400 ${bioFont}px ${fonts.body}`
      const bioLines = bioText ? wrapText(ctx, bioText, infoW, 6) : []
      ctx.restore()

      let estH = 0
      if (hasRank) estH += Math.round(44 * scale) + Math.round(20 * scale)
      if (copy.ratingValue !== null) estH += Math.round(30 * scale) + Math.round(22 * scale)
      if (metaEntries.length) estH += metaEntries.length * Math.round(34 * scale) + Math.round(22 * scale)
      if (nonFeaturedRecs.length) estH += Math.round(88 * scale) + Math.round(20 * scale)
      if (bioLines.length) estH += bioLines.length * Math.round(bioFont * 1.42)

      let infoY = splitY + Math.max(Math.round(12 * scale), Math.round((splitH - estH) / 2))

      if (hasRank && internalRank) {
        drawRankSeal(ctx, internalRank, infoX, infoY, Math.round(42 * scale), palette, fonts)
        infoY += Math.round(62 * scale)
      }

      if (copy.ratingValue !== null) {
        infoY = drawStarRatingBlock(ctx, copy.ratingValue, copy.reviewCount, infoX, infoY, scale, palette, fonts, true)
        infoY += Math.round(22 * scale)
      }

      if (metaEntries.length) {
        infoY = drawStackedMeta(metaEntries, infoX, infoY, infoW, false)
        infoY += Math.round(18 * scale)
      }

      if (nonFeaturedRecs.length && infoY + Math.round(44 * scale) <= splitY + splitH) {
        infoY = drawRecognitionStrip(
          ctx,
          recognitions,
          internalRank,
          config.include_internal_rank,
          infoX,
          infoY,
          infoW,
          scale,
          palette,
          fonts,
          { compact: true, maxItems: 4, includeRankSealInline: false, maxBottomY: splitY + splitH },
        )
        infoY += Math.round(22 * scale)
      }

      if (bioLines.length && infoY + bioFont <= splitY + splitH) {
        ctx.save()
        ctx.strokeStyle = palette.border
        ctx.lineWidth = Math.max(1.2, 1.4 * scale)
        ctx.beginPath()
        ctx.moveTo(infoX, infoY)
        ctx.lineTo(infoX + Math.round(infoW * 0.35), infoY)
        ctx.stroke()
        infoY += Math.round(18 * scale)

        ctx.fillStyle = palette.muted
        ctx.font = `400 ${bioFont}px ${fonts.body}`
        ctx.textAlign = 'left'
        ctx.textBaseline = 'top'
        for (const line of bioLines) {
          if (infoY + bioFont > splitY + splitH) break
          ctx.fillText(line, infoX, infoY)
          infoY += Math.round(bioFont * 1.42)
        }
        ctx.restore()
      }
    } else {
      // Post (4:5) & Poster (A4) True Two-Column Editorial Split for Profile / Recognition:
      // Photo fills one full column; Headline, Subtitle, Rating, Location, Modality, Recognitions & Bio
      // sit in an open, vertically balanced editorial column on the other side — ZERO empty box, ZERO duplication!
      const photoW = Math.round(contentW * 0.47)
      const infoW = contentW - photoW - colGap
      const photoX = photoOnRight ? padX + infoW + colGap : padX
      const infoX = photoOnRight ? padX : padX + photoW + colGap

      drawSplitPhotoPanel(photoX, stageTop, photoW, stageH)

      const displayHeadline = fonts.uppercaseDisplay ? copy.headline.toUpperCase() : copy.headline
      const headSize = Math.round((displayHeadline.length > 26 ? 42 : displayHeadline.length > 16 ? 48 : 54) * scale)
      const subSize = Math.round(22 * scale)
      const bioSize = Math.round(19 * scale)

      ctx.save()
      ctx.font = `700 ${headSize}px ${fonts.display}`
      const headLines = wrapText(ctx, displayHeadline, infoW, 3)
      ctx.font = `500 ${subSize}px ${fonts.body}`
      const subLines = wrapText(ctx, copy.subtitle, infoW, 3)
      ctx.font = `400 ${bioSize}px ${fonts.body}`
      const bioLines = coach.bio?.trim() ? wrapText(ctx, coach.bio.trim(), infoW, isPoster ? 4 : 3) : []
      ctx.restore()

      const metaEntries: Array<{ icon: VectorIconKind; text: string }> = []
      if (copy.locationText) metaEntries.push({ icon: 'pin', text: copy.locationText })
      if (copy.modalityText) metaEntries.push({ icon: 'globe', text: copy.modalityText })

      const hasRank = Boolean(config.include_internal_rank && internalRank)
      const nonFeaturedRecs = recognitions.filter((item) => !(hasRank && item.id === 'featured'))

      // Estimate natural stack height to vertically center the editorial column cleanly alongside the photo
      let estH = Math.round(22 * scale) // accent bar + gap
      if (hasRank) estH += Math.round(40 * scale) + Math.round(16 * scale)
      estH += headLines.length * Math.round(headSize * 1.1)
      estH += Math.round(12 * scale) + subLines.length * Math.round(subSize * 1.32)
      estH += Math.round(26 * scale) // divider
      if (copy.ratingValue !== null) estH += Math.round(26 * scale) + Math.round(18 * scale)
      if (metaEntries.length) estH += metaEntries.length * Math.round(32 * scale) + Math.round(14 * scale)
      if (nonFeaturedRecs.length) estH += Math.round(44 * scale) + Math.round(18 * scale)
      const includeBio = bioLines.length > 0 && estH + Math.round(16 * scale) + bioLines.length * Math.round(bioSize * 1.38) <= stageH - Math.round(16 * scale)
      if (includeBio) estH += Math.round(16 * scale) + bioLines.length * Math.round(bioSize * 1.38)

      let infoY = stageTop + Math.max(Math.round(8 * scale), Math.round((stageH - estH) / 2))

      ctx.save()
      ctx.fillStyle = palette.accent
      ctx.fillRect(infoX, infoY, Math.round(52 * scale), Math.round(5 * scale))
      infoY += Math.round(22 * scale)

      if (hasRank && internalRank) {
        drawRankSeal(ctx, internalRank, infoX, infoY, Math.round(38 * scale), palette, fonts)
        infoY += Math.round(54 * scale)
      }

      ctx.fillStyle = palette.ink
      ctx.font = `700 ${headSize}px ${fonts.display}`
      ctx.textAlign = 'left'
      ctx.textBaseline = 'top'
      for (const line of headLines) {
        ctx.fillText(line, infoX, infoY)
        infoY += Math.round(headSize * 1.1)
      }

      infoY += Math.round(12 * scale)
      ctx.fillStyle = palette.muted
      ctx.font = `500 ${subSize}px ${fonts.body}`
      for (const line of subLines) {
        ctx.fillText(line, infoX, infoY)
        infoY += Math.round(subSize * 1.32)
      }

      infoY += Math.round(20 * scale)
      ctx.strokeStyle = palette.border
      ctx.lineWidth = Math.max(1.2, 1.4 * scale)
      ctx.beginPath()
      ctx.moveTo(infoX, infoY)
      ctx.lineTo(infoX + infoW, infoY)
      ctx.stroke()
      infoY += Math.round(22 * scale)
      ctx.restore()

      if (copy.ratingValue !== null && infoY + Math.round(26 * scale) <= stageBottom) {
        infoY = drawStarRatingBlock(ctx, copy.ratingValue, copy.reviewCount, infoX, infoY, scale, palette, fonts, true)
        infoY += Math.round(18 * scale)
      }

      if (metaEntries.length && infoY + Math.round(30 * scale) <= stageBottom) {
        infoY = drawStackedMeta(metaEntries, infoX, infoY, infoW, true)
        infoY += Math.round(14 * scale)
      }

      if (nonFeaturedRecs.length && infoY + Math.round(40 * scale) <= stageBottom) {
        infoY = drawRecognitionStrip(
          ctx,
          recognitions,
          internalRank,
          config.include_internal_rank,
          infoX,
          infoY,
          infoW,
          scale,
          palette,
          fonts,
          { compact: true, maxItems: 4, includeRankSealInline: false, maxBottomY: stageBottom },
        )
        infoY += Math.round(18 * scale)
      }

      if (includeBio && infoY + bioSize <= stageBottom) {
        ctx.save()
        ctx.fillStyle = palette.muted
        ctx.font = `400 ${bioSize}px ${fonts.body}`
        ctx.textAlign = 'left'
        ctx.textBaseline = 'top'
        for (const line of bioLines) {
          if (infoY + bioSize > stageBottom) break
          ctx.fillText(line, infoX, infoY)
          infoY += Math.round(bioSize * 1.38)
        }
        ctx.restore()
      }
    }

    drawQrDockCard(
      ctx,
      padX,
      dockY,
      contentW,
      dockHeight,
      targetUrl,
      copy.cta,
      referralCode,
      config.qr_alignment,
      palette,
      fonts,
      scale,
    )
    return
  }

  // Default hero-top layout (adapts cleanly to square 1:1 avatars, 4:5 portraits, and horizontal landscape covers)
  const dockY = height - padBottom - dockHeight
  const mediaY = headerBottom + gap

  if (photoImage && effectiveFrame === 'square' && isStory && !isTraining) {
    // Story (9:16) with 1:1 square avatar: dramatic full-width 1:1 square photo with zero top/bottom chop!
    const squareH = Math.min(contentW, Math.round(height * 0.48))
    drawCoverPhoto(ctx, photoImage, padX, mediaY, contentW, squareH, Math.round(24 * scale), config.photo_focus_y, palette.border, focusX)
    const copyY = mediaY + squareH + gap
    const availableCopyH = Math.max(Math.round(260 * scale), dockY - gap - copyY)
    drawContentStack(copyY, availableCopyH)
  } else if (photoImage && (effectiveFrame === 'square' || effectiveFrame === 'portrait')) {
    // Editorial Hero Row for Square (1:1) & Portrait (4:5) photos on Post, Poster, or Training Story:
    // Preserves true photo proportions on the left with headline & key details balanced on the right,
    // and full-width offer/recognitions/bio cleanly anchored below!
    const isPortraitFrame = effectiveFrame === 'portrait'
    const heroPhotoW = Math.round(contentW * (isPortraitFrame ? (isStory ? 0.48 : 0.44) : (isStory ? 0.5 : 0.5)))
    const heroPhotoH = isPortraitFrame ? Math.round(heroPhotoW * 1.24) : heroPhotoW
    const heroGap = Math.round(28 * scale)
    const infoX = padX + heroPhotoW + heroGap
    const infoW = contentW - heroPhotoW - heroGap

    // Gently balance vertical position between header and dock when not in training mode
    const stageRoom = dockY - gap - mediaY
    const estimatedBelowH = isTraining ? Math.round(260 * scale) : Math.round(170 * scale)
    const heroTopOffset = !isTraining && stageRoom > heroPhotoH + estimatedBelowH + Math.round(80 * scale)
      ? Math.round((stageRoom - heroPhotoH - estimatedBelowH) * 0.34)
      : 0
    const heroStartY = mediaY + heroTopOffset

    drawCoverPhoto(ctx, photoImage, padX, heroStartY, heroPhotoW, heroPhotoH, Math.round(22 * scale), config.photo_focus_y, palette.border, focusX)

    const displayHeadline = fonts.uppercaseDisplay ? copy.headline.toUpperCase() : copy.headline
    const headSize = Math.round((displayHeadline.length > 26 ? 40 : displayHeadline.length > 16 ? 46 : 52) * scale)
    const subSize = Math.round(21.5 * scale)
    ctx.save()
    ctx.font = `700 ${headSize}px ${fonts.display}`
    const headLines = wrapText(ctx, displayHeadline, infoW, 3)
    ctx.font = `500 ${subSize}px ${fonts.body}`
    const subLines = wrapText(ctx, copy.subtitle, infoW, 3)
    ctx.restore()

    const metaEntries: Array<{ icon: VectorIconKind; text: string }> = []
    if (!isTraining) {
      if (copy.locationText) metaEntries.push({ icon: 'pin', text: copy.locationText })
      if (copy.modalityText) metaEntries.push({ icon: 'globe', text: copy.modalityText })
    }

    let estHeroH = Math.round(18 * scale) + headLines.length * Math.round(headSize * 1.1) + Math.round(10 * scale) + subLines.length * Math.round(subSize * 1.32)
    if (!isTraining && copy.ratingValue !== null) estHeroH += Math.round(18 * scale) + Math.round(26 * scale)
    if (metaEntries.length) estHeroH += Math.round(14 * scale) + metaEntries.length * Math.round(30 * scale)

    let iy = heroStartY + Math.max(Math.round(6 * scale), Math.round((heroPhotoH - estHeroH) / 2))

    ctx.save()
    ctx.fillStyle = palette.accent
    ctx.fillRect(infoX, iy, Math.round(48 * scale), Math.round(4 * scale))
    iy += Math.round(18 * scale)

    ctx.fillStyle = palette.ink
    ctx.font = `700 ${headSize}px ${fonts.display}`
    ctx.textAlign = 'left'
    ctx.textBaseline = 'top'
    for (const line of headLines) {
      ctx.fillText(line, infoX, iy)
      iy += Math.round(headSize * 1.1)
    }

    iy += Math.round(10 * scale)
    ctx.fillStyle = palette.muted
    ctx.font = `500 ${subSize}px ${fonts.body}`
    for (const line of subLines) {
      ctx.fillText(line, infoX, iy)
      iy += Math.round(subSize * 1.32)
    }
    ctx.restore()

    if (!isTraining && copy.ratingValue !== null && iy + Math.round(26 * scale) <= heroStartY + heroPhotoH) {
      iy += Math.round(18 * scale)
      iy = drawStarRatingBlock(ctx, copy.ratingValue, copy.reviewCount, infoX, iy, scale, palette, fonts, true)
    }

    if (metaEntries.length && iy + Math.round(28 * scale) <= heroStartY + heroPhotoH) {
      iy += Math.round(14 * scale)
      drawStackedMeta(metaEntries, infoX, iy, infoW, true)
    }

    let belowY = Math.max(heroStartY + heroPhotoH, iy) + Math.round(26 * scale)
    const belowLimit = dockY - gap

    if (isTraining) {
      belowY = drawTrainingOfferBlock(
        ctx,
        copy,
        padX,
        belowY,
        contentW,
        scale,
        config.emphasize_training_specs,
        palette,
        fonts,
        !isStory && !isPoster,
      )
      if (config.show_coach_avatar_on_training && belowY + Math.round(64 * scale) <= belowLimit) {
        belowY += Math.round(18 * scale)
        belowY = drawCoachAttributionBar(
          ctx,
          coach,
          avatarImage,
          copy,
          padX,
          belowY,
          contentW,
          scale,
          config.photo_focus_y,
          palette,
          fonts,
          !isStory && !isPoster,
        )
      } else if (copy.ratingValue !== null && belowY + Math.round(30 * scale) <= belowLimit) {
        belowY += Math.round(16 * scale)
        belowY = drawStarRatingBlock(ctx, copy.ratingValue, copy.reviewCount, padX, belowY, scale, palette, fonts, !isStory && !isPoster)
      }
      if (belowY + Math.round(36 * scale) <= belowLimit) {
        belowY += Math.round(14 * scale)
        drawRecognitionStrip(
          ctx,
          recognitions,
          internalRank,
          config.include_internal_rank,
          padX,
          belowY,
          contentW,
          scale,
          palette,
          fonts,
          { compact: !isStory && !isPoster, maxItems: 4, maxBottomY: belowLimit },
        )
      }
    } else {
      // Hairline divider separating Hero Row from Recognitions + Bio
      ctx.save()
      ctx.strokeStyle = palette.border
      ctx.lineWidth = Math.max(1.2, 1.4 * scale)
      ctx.beginPath()
      ctx.moveTo(padX, belowY)
      ctx.lineTo(padX + contentW, belowY)
      ctx.stroke()
      ctx.restore()
      belowY += Math.round(22 * scale)

      if (belowY + Math.round(36 * scale) <= belowLimit) {
        belowY = drawRecognitionStrip(
          ctx,
          recognitions,
          internalRank,
          config.include_internal_rank,
          padX,
          belowY,
          contentW,
          scale,
          palette,
          fonts,
          { compact: !isStory && !isPoster, maxItems: 4, maxBottomY: belowLimit },
        )
        belowY += Math.round(18 * scale)
      }

      const bioText = coach.bio?.trim() || ''
      if (bioText && belowY + Math.round(26 * scale) <= belowLimit) {
        ctx.save()
        const bioFont = Math.round((isStory || isPoster ? 24 : 21) * scale)
        ctx.fillStyle = palette.muted
        ctx.font = `400 ${bioFont}px ${fonts.body}`
        ctx.textAlign = 'left'
        ctx.textBaseline = 'top'
        const bioLines = wrapText(ctx, bioText, contentW, isStory ? 4 : 3)
        for (const line of bioLines) {
          if (belowY + bioFont > belowLimit) break
          ctx.fillText(line, padX, belowY)
          belowY += Math.round(bioFont * 1.38)
        }
        ctx.restore()
      }
    }
  } else {
    const mediaRatio = isTraining
      ? (isStory ? 0.36 : isPoster ? 0.31 : 0.31)
      : (isStory ? 0.43 : isPoster ? 0.36 : 0.36)
    const mediaH = photoImage || isRecognition
      ? Math.round(height * mediaRatio)
      : Math.round(height * 0.18)

    drawHeroMediaBlock(mediaY, mediaH)

    const copyY = mediaY + mediaH + gap
    const availableCopyH = Math.max(Math.round(260 * scale), dockY - gap - copyY)
    drawContentStack(copyY, availableCopyH)
  }

  drawQrDockCard(
    ctx,
    padX,
    dockY,
    contentW,
    dockHeight,
    targetUrl,
    copy.cta,
    referralCode,
    config.qr_alignment,
    palette,
    fonts,
    scale,
  )
}

function renderBusinessCard(
  ctx: CanvasRenderingContext2D,
  width: number,
  height: number,
  input: PromoRenderInput,
  palette: PromoPaletteSpec,
  fonts: PromoFontSpec,
) {
  const {
    coach,
    config,
    selectedService,
    recognitions,
    internalRank,
    targetUrl,
    referralCode,
    photoImage,
    avatarImage,
  } = input
  const isTraining = config.content_mode === 'training' && Boolean(selectedService)
  const focusX = config.photo_focus_x ?? 50
  const copy = resolvePromoCopy(coach, config, selectedService, recognitions, internalRank)
  const effectiveFrame = resolveEffectivePhotoFrame(config, photoImage)
  drawBackgroundAtmosphere(ctx, width, height, palette)

  const pad = 52
  const innerW = width - pad * 2
  const innerH = height - pad * 2

  ctx.fillStyle = palette.accent
  ctx.fillRect(pad, pad, 72, 5)

  const qrPanelW = 348
  const qrOnLeft = config.qr_alignment === 'left'
  const gap = 40

  if (config.layout_variant === 'qr-top') {
    const topBandH = 254
    const qrSize = 224
    const qrX = config.qr_alignment === 'left'
      ? pad
      : config.qr_alignment === 'center'
        ? Math.round((width - qrSize) / 2)
        : width - pad - qrSize
    drawBrandedQr(ctx, targetUrl, qrX, pad + 16, qrSize, 16)

    if (config.qr_alignment !== 'center') {
      const infoX = qrOnLeft ? qrX + qrSize + 32 : pad
      const infoW = innerW - qrSize - 32
      drawBrandHeader(ctx, infoX, pad + 20, infoW, 0.84, palette, fonts)

      ctx.save()
      ctx.fillStyle = palette.ink
      ctx.font = `700 30px ${fonts.display}`
      ctx.textAlign = 'left'
      ctx.textBaseline = 'top'
      let cy = pad + 88
      for (const line of wrapText(ctx, copy.cta, infoW, 2)) {
        ctx.fillText(line, infoX, cy)
        cy += 38
      }
      if (referralCode) {
        ctx.fillStyle = palette.accent
        ctx.font = `600 18px ${fonts.mono}`
        ctx.fillText(`Código ${referralCode}`, infoX, cy + 8)
      }
      ctx.restore()
    }

    const divY = pad + topBandH + 12
    ctx.strokeStyle = palette.border
    ctx.lineWidth = 1.5
    ctx.beginPath()
    ctx.moveTo(pad, divY)
    ctx.lineTo(width - pad, divY)
    ctx.stroke()

    const bottomY = divY + 22
    const mediaW = photoImage
      ? (effectiveFrame === 'landscape' ? 140 : effectiveFrame === 'portrait' ? 92 : 108)
      : 0
    const mediaH = photoImage
      ? (effectiveFrame === 'landscape' ? 96 : effectiveFrame === 'portrait' ? 114 : 108)
      : 0
    const mediaRadius = effectiveFrame === 'square' && !isTraining ? mediaW / 2 : 16
    if (photoImage) {
      drawCoverPhoto(ctx, photoImage, pad, bottomY, mediaW, mediaH, mediaRadius, config.photo_focus_y, palette.border, focusX)
      if (isTraining && config.show_coach_avatar_on_training && avatarImage && avatarImage !== photoImage) {
        const miniAv = 38
        const avX = pad + mediaW - miniAv + 7
        const avY = bottomY + mediaH - miniAv + 7
        ctx.save()
        ctx.beginPath()
        ctx.arc(avX + miniAv / 2, avY + miniAv / 2, miniAv / 2 + 3.5, 0, Math.PI * 2)
        ctx.fillStyle = palette.bg
        ctx.fill()
        ctx.restore()
        drawCoverPhoto(ctx, avatarImage, avX, avY, miniAv, miniAv, miniAv / 2, config.photo_focus_y, palette.border)
      }
    }
    const tx = pad + (mediaW ? mediaW + 24 : 0)
    const tw = innerW - (mediaW ? mediaW + 24 : 0)

    const displayHead = fonts.uppercaseDisplay ? copy.headline.toUpperCase() : copy.headline
    const qrTopHeadSize = displayHead.length > 34 ? 28 : displayHead.length > 22 ? 32 : 38
    ctx.save()
    ctx.fillStyle = palette.ink
    ctx.font = `700 ${qrTopHeadSize}px ${fonts.display}`
    ctx.textAlign = 'left'
    ctx.textBaseline = 'top'
    let headBottomY = bottomY
    for (const line of wrapText(ctx, displayHead, tw, 2)) {
      ctx.fillText(line, tx, headBottomY)
      headBottomY += Math.round(qrTopHeadSize * 1.12)
    }

    ctx.fillStyle = palette.muted
    ctx.font = `500 19px ${fonts.body}`
    const subText = isTraining ? `Con ${coach.displayName}` : copy.subtitle
    ctx.fillText(wrapText(ctx, subText, tw, 1)[0] || subText, tx, headBottomY + 4)
    ctx.restore()

    let rowY = headBottomY + 32
    if (copy.ratingValue !== null) {
      rowY = drawStarRatingBlock(ctx, copy.ratingValue, copy.reviewCount, tx, rowY, 0.9, palette, fonts, false)
    }

    let nextY = Math.max(bottomY + mediaH + 18, rowY + 14)
    const socialReserveTop = copy.socialHandles.length > 0 ? height - pad - 68 : height - pad - 10

    if (isTraining) {
      nextY = drawTrainingOfferBlock(
        ctx,
        copy,
        pad,
        nextY,
        innerW,
        0.84,
        config.emphasize_training_specs,
        palette,
        fonts,
        true,
      )
      nextY += 14
    } else {
      const metaEntries: Array<{ icon: VectorIconKind; text: string }> = []
      if (copy.locationText) metaEntries.push({ icon: 'pin', text: copy.locationText })
      if (copy.modalityText) metaEntries.push({ icon: 'globe', text: copy.modalityText })
      if (metaEntries.length > 0 && nextY + 30 <= socialReserveTop) {
        nextY = drawEditorialMetaLine(ctx, metaEntries, pad, nextY, innerW, 0.94, palette, fonts, true)
        nextY += 14
      }
    }

    if (nextY + 34 <= socialReserveTop) {
      drawRecognitionStrip(
        ctx,
        recognitions,
        internalRank,
        config.include_internal_rank,
        pad,
        nextY,
        innerW,
        0.92,
        palette,
        fonts,
        { compact: true, maxItems: 4, maxBottomY: socialReserveTop },
      )
    }

    if (copy.socialHandles.length > 0) {
      const socialTop = height - pad - 46
      ctx.strokeStyle = palette.border
      ctx.lineWidth = 1.4
      ctx.beginPath()
      ctx.moveTo(pad, socialTop - 16)
      ctx.lineTo(pad + innerW, socialTop - 16)
      ctx.stroke()
      drawSocialIconsRow(ctx, copy.socialHandles, pad, socialTop + 8, innerW, palette, fonts)
    }
    return
  }

  // Horizontal Business Card (hero-top & split)
  const qrColX = qrOnLeft ? pad : width - pad - qrPanelW
  const infoColX = qrOnLeft ? pad + qrPanelW + gap : pad
  const infoColW = innerW - qrPanelW - gap

  // QR side panel
  ctx.save()
  roundedRectPath(ctx, qrColX, pad, qrPanelW, innerH, 24)
  ctx.fillStyle = palette.surface
  ctx.fill()
  ctx.strokeStyle = palette.border
  ctx.lineWidth = 1.6
  ctx.stroke()

  const qrSize = 272
  const qrX = Math.round(qrColX + (qrPanelW - qrSize) / 2)
  const qrY = pad + 34
  drawBrandedQr(ctx, targetUrl, qrX, qrY, qrSize, 16)

  ctx.fillStyle = palette.ink
  ctx.font = `700 22px ${fonts.display}`
  ctx.textAlign = 'center'
  ctx.textBaseline = 'top'
  let cy = qrY + qrSize + 24
  for (const line of wrapText(ctx, copy.cta, qrPanelW - 32, 2)) {
    ctx.fillText(line, qrColX + qrPanelW / 2, cy)
    cy += 30
  }

  ctx.fillStyle = palette.accent
  ctx.font = `600 17px ${fonts.mono}`
  ctx.fillText(
    referralCode ? `Código ${referralCode}` : 'coachconnect.es',
    qrColX + qrPanelW / 2,
    height - pad - 38,
  )
  ctx.restore()

  // Info column
  let cursorY = pad + 20
  const brandBottom = drawBrandHeader(
    ctx,
    infoColX,
    cursorY,
    infoColW,
    0.84,
    palette,
    fonts,
    isTraining ? copy.eyebrow : undefined,
  )
  cursorY = brandBottom + 28

  const showPhoto = Boolean(photoImage)
  const photoW = effectiveFrame === 'landscape' ? 152 : effectiveFrame === 'portrait' ? 96 : config.layout_variant === 'split' ? 124 : 112
  const photoH = effectiveFrame === 'landscape' ? 102 : effectiveFrame === 'portrait' ? 120 : photoW
  const photoRadius =
    effectiveFrame === 'square' && !isTraining && config.layout_variant !== 'split'
      ? photoW / 2
      : 16

  if (showPhoto && photoImage) {
    drawCoverPhoto(
      ctx,
      photoImage,
      infoColX,
      cursorY,
      photoW,
      photoH,
      photoRadius,
      config.photo_focus_y,
      palette.border,
      focusX,
    )
    // In Training mode with coach avatar enabled, tuck a crisp framed avatar badge cleanly beside/corner of training photo
    if (isTraining && config.show_coach_avatar_on_training && avatarImage && avatarImage !== photoImage) {
      const miniAv = 44
      const avX = infoColX + photoW - miniAv + 8
      const avY = cursorY + photoH - miniAv + 8
      ctx.save()
      ctx.beginPath()
      ctx.arc(avX + miniAv / 2, avY + miniAv / 2, miniAv / 2 + 4, 0, Math.PI * 2)
      ctx.fillStyle = palette.bg
      ctx.fill()
      ctx.restore()
      drawCoverPhoto(ctx, avatarImage, avX, avY, miniAv, miniAv, miniAv / 2, config.photo_focus_y, palette.border)
    }
  }

  const headX = showPhoto ? infoColX + photoW + 24 : infoColX
  const headW = showPhoto ? infoColW - photoW - 24 : infoColW
  const displayHeadline = fonts.uppercaseDisplay ? copy.headline.toUpperCase() : copy.headline
  const headSize = displayHeadline.length > 26 ? 34 : 42

  ctx.save()
  ctx.fillStyle = palette.ink
  ctx.font = `700 ${headSize}px ${fonts.display}`
  ctx.textAlign = 'left'
  ctx.textBaseline = 'top'
  let hy = cursorY + 2
  for (const line of wrapText(ctx, displayHeadline, headW, 2)) {
    ctx.fillText(line, headX, hy)
    hy += Math.round(headSize * 1.14)
  }

  ctx.fillStyle = palette.muted
  ctx.font = `500 20px ${fonts.body}`
  hy += 5
  for (const line of wrapText(ctx, isTraining ? `Con ${coach.displayName}` : copy.subtitle, headW, 2)) {
    ctx.fillText(line, headX, hy)
    hy += 27
  }
  ctx.restore()

  cursorY = Math.max(cursorY + (showPhoto ? photoH + 22 : 0), hy + 18)

  if (isTraining) {
    cursorY = drawTrainingOfferBlock(
      ctx,
      copy,
      infoColX,
      cursorY,
      infoColW,
      0.9,
      config.emphasize_training_specs,
      palette,
      fonts,
      true,
    )
    cursorY += 14
    if (copy.ratingValue !== null) {
      cursorY = drawStarRatingBlock(ctx, copy.ratingValue, copy.reviewCount, infoColX, cursorY, 0.94, palette, fonts, false)
      cursorY += 14
    }
  } else {
    if (copy.ratingValue !== null) {
      cursorY = drawStarRatingBlock(ctx, copy.ratingValue, copy.reviewCount, infoColX, cursorY, 0.96, palette, fonts, false)
      cursorY += 12
    }
    const metaEntries: Array<{ icon: VectorIconKind; text: string }> = []
    if (copy.locationText) metaEntries.push({ icon: 'pin', text: copy.locationText })
    if (copy.modalityText) metaEntries.push({ icon: 'globe', text: copy.modalityText })
    if (metaEntries.length > 0) {
      cursorY = drawEditorialMetaLine(ctx, metaEntries, infoColX, cursorY, infoColW, 0.96, palette, fonts, true)
      cursorY += 14
    }
  }

  // Recognitions + unified Rank Seal (all 4 fit cleanly onto 1–2 rows above socials)
  const socialReserve = copy.socialHandles.length > 0 ? 84 : 18
  const recMaxBottomY = height - pad - socialReserve
  if (cursorY + 34 <= recMaxBottomY) {
    drawRecognitionStrip(
      ctx,
      recognitions,
      internalRank,
      config.include_internal_rank,
      infoColX,
      cursorY,
      infoColW,
      0.92,
      palette,
      fonts,
      { compact: true, maxItems: 4, maxBottomY: recMaxBottomY },
    )
  }

  // Elegant vector social icons row at bottom
  if (copy.socialHandles.length > 0) {
    const socialTop = height - pad - 54
    ctx.strokeStyle = palette.border
    ctx.lineWidth = 1.4
    ctx.beginPath()
    ctx.moveTo(infoColX, socialTop - 16)
    ctx.lineTo(infoColX + infoColW, socialTop - 16)
    ctx.stroke()

    drawSocialIconsRow(ctx, copy.socialHandles, infoColX, socialTop + 8, infoColW, palette, fonts)
  }
}

export async function loadImageCorsSafe(url: string | null | undefined): Promise<HTMLImageElement | null> {
  if (!url) return null
  if (typeof window === 'undefined' || typeof Image === 'undefined') return null

  const loadElement = (src: string, crossOrigin?: string) =>
    new Promise<HTMLImageElement>((resolve, reject) => {
      const img = new Image()
      if (crossOrigin) img.crossOrigin = crossOrigin
      img.decoding = 'async'
      img.onload = () => resolve(img)
      img.onerror = () => reject(new Error('Image load failed'))
      img.src = src
    })

  if (url.startsWith('data:') || url.startsWith('blob:') || url.startsWith('/')) {
    try {
      return await loadElement(url)
    } catch {
      return null
    }
  }

  try {
    return await loadElement(url, 'anonymous')
  } catch {
    try {
      const response = await fetch(url, { mode: 'cors' })
      if (!response.ok) return null
      const blob = await response.blob()
      const objectUrl = URL.createObjectURL(blob)
      try {
        return await loadElement(objectUrl)
      } finally {
        URL.revokeObjectURL(objectUrl)
      }
    } catch {
      return null
    }
  }
}

export function renderPromoPiece(
  canvas: HTMLCanvasElement,
  input: PromoRenderInput,
): { width: number; height: number } {
  const spec = getPromoFormatSpec(input.config.format)
  if (canvas.width !== spec.width || canvas.height !== spec.height) {
    canvas.width = spec.width
    canvas.height = spec.height
  }
  const ctx = canvas.getContext('2d')
  if (!ctx) return { width: spec.width, height: spec.height }

  const palette = resolvePromoPalette(input.config.palette_id, input.config.accent_color)
  const fonts = resolvePromoFontPair(input.config.font_pair)

  ctx.clearRect(0, 0, spec.width, spec.height)

  if (input.config.format === 'card') {
    renderBusinessCard(ctx, spec.width, spec.height, input, palette, fonts)
  } else {
    renderVerticalOrPoster(ctx, spec.width, spec.height, input, palette, fonts)
  }

  return { width: spec.width, height: spec.height }
}

function triggerDownload(blob: Blob, filename: string) {
  const url = URL.createObjectURL(blob)
  const link = document.createElement('a')
  link.href = url
  link.download = filename
  document.body.appendChild(link)
  link.click()
  link.remove()
  window.setTimeout(() => URL.revokeObjectURL(url), 1500)
}

export function buildExportFilename(
  coachName: string,
  format: PromoFormat,
  extension: 'png' | 'pdf',
): string {
  const slug = coachName
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 32) || 'coachconnect'
  const formatName: Record<PromoFormat, string> = {
    story: 'historia',
    post: 'publicacion',
    poster: 'cartel-a4',
    card: 'tarjeta',
  }
  return `coachconnect-${slug}-${formatName[format]}.${extension}`
}

export async function createPromoPngBlob(canvas: HTMLCanvasElement): Promise<Blob> {
  const blob = await new Promise<Blob | null>((resolve) => {
    canvas.toBlob((result) => resolve(result), 'image/png')
  })
  if (!blob) throw new Error('No pudimos generar la imagen PNG.')
  return blob
}

export async function exportPromoPng(canvas: HTMLCanvasElement, filename: string): Promise<Blob> {
  const blob = await createPromoPngBlob(canvas)
  triggerDownload(blob, filename)
  return blob
}

export async function createPromoPdfBlob(
  canvas: HTMLCanvasElement,
  format: PromoFormat,
): Promise<Blob> {
  const { jsPDF } = await import('jspdf')
  const spec = getPromoFormatSpec(format)
  const pdfSpec = spec.pdfMm || { width: 210, height: 297, orientation: 'portrait' as const }
  const doc = new jsPDF({
    orientation: pdfSpec.orientation,
    unit: 'mm',
    format: [pdfSpec.width, pdfSpec.height],
    compress: true,
  })
  const imageData = canvas.toDataURL('image/png')
  doc.addImage(imageData, 'PNG', 0, 0, pdfSpec.width, pdfSpec.height, undefined, 'FAST')
  return doc.output('blob')
}

export async function exportPromoPdf(
  canvas: HTMLCanvasElement,
  format: PromoFormat,
  filename: string,
): Promise<Blob> {
  const blob = await createPromoPdfBlob(canvas, format)
  triggerDownload(blob, filename)
  return blob
}
