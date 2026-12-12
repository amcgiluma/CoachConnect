import QRCode from 'qrcode'
import {
  getPromoFormatSpec,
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
} from './promoStudio'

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

  // Fill pure white background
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

  // Draw QR modules (#11120f)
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

  // Draw centered CoachConnect logo halo + badge matching drawBrandedQr proportions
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
        setPixel(px, py, 200, 255, 32) // #c8ff20
      } else {
        setPixel(px, py, 17, 18, 15) // #11120f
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

/**
 * Draws the official CoachConnect teardrop brand mark at (x, y) with given size.
 * Matches public/favicon.svg geometry (viewBox 0 0 64 64).
 */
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

  // Official CoachConnect teardrop path from public/favicon.svg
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

/**
 * Draws a crisp, scanner-reliable QR code with quiet zone and centered CoachConnect logo.
 */
export function drawBrandedQr(
  ctx: CanvasRenderingContext2D,
  url: string,
  x: number,
  y: number,
  boxSize: number,
  borderRadius = 18,
) {
  const matrix = generateQrMatrix(url)
  const totalModules = matrix.size + QR_QUIET_MODULES * 2
  const modulePx = Math.floor(boxSize / totalModules)
  const qrRenderSize = totalModules * modulePx
  const padX = Math.floor((boxSize - qrRenderSize) / 2)
  const padY = Math.floor((boxSize - qrRenderSize) / 2)

  ctx.save()

  // Crisp pure white backing plate (guarantees high contrast on both dark and light palettes)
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
        ctx.fillRect(
          startX + col * modulePx,
          startY + row * modulePx,
          modulePx,
          modulePx,
        )
      }
    }
  }

  // Centered CoachConnect mark with clean white halo (19% of matrix width)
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

function drawRankShield(
  ctx: CanvasRenderingContext2D,
  rank: PromoInternalRank,
  x: number,
  y: number,
  size: number,
  palette: PromoPaletteSpec,
) {
  const scale = size / 48
  const strokeColor =
    rank.tier === 'destacado_sss'
      ? '#f4d777'
      : rank.tier === 'destacado_ss'
        ? '#c5d9eb'
        : palette.isDark
          ? '#e8c19e'
          : '#8a5a2b'
  const fillTint =
    rank.tier === 'destacado_sss'
      ? 'rgba(244, 215, 119, 0.2)'
      : rank.tier === 'destacado_ss'
        ? 'rgba(197, 217, 235, 0.2)'
        : 'rgba(232, 193, 158, 0.2)'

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
    ctx.fillStyle = fillTint
    ctx.fill()
    ctx.strokeStyle = strokeColor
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
  ctx.fillStyle = fillTint
  ctx.fill()
  ctx.strokeStyle = strokeColor
  ctx.lineWidth = 2.4
  ctx.lineJoin = 'round'
  ctx.stroke()

  ctx.fillStyle = strokeColor
  ctx.textAlign = 'center'
  ctx.textBaseline = 'middle'
  const textSize = rank.code === 'SSS' ? 12.5 : rank.code === 'SS' ? 15 : 17.5
  ctx.font = `700 ${textSize}px "Sora", sans-serif`
  ctx.fillText(rank.code, 24, rank.tier === 'destacado_sss' ? 28.5 : 24.5)

  ctx.restore()
}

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
  bottomFadeColor?: string,
) {
  const natW = Math.max(1, img.naturalWidth || img.width)
  const natH = Math.max(1, img.naturalHeight || img.height)
  const targetRatio = w / h
  const srcRatio = natW / natH

  let sw = natW
  let sh = natH
  let sx = 0
  let sy = 0

  if (srcRatio > targetRatio) {
    sw = natH * targetRatio
    sx = (natW - sw) / 2
  } else {
    sh = natW / targetRatio
    const maxShift = Math.max(0, natH - sh)
    sy = maxShift * Math.min(1, Math.max(0, focusYPercent / 100))
  }

  ctx.save()
  roundedRectPath(ctx, x, y, w, h, radius)
  ctx.clip()
  ctx.imageSmoothingEnabled = true
  ctx.imageSmoothingQuality = 'high'
  ctx.drawImage(img, sx, sy, sw, sh, x, y, w, h)

  if (bottomFadeColor) {
    const grad = ctx.createLinearGradient(0, y + h * 0.56, 0, y + h)
    grad.addColorStop(0, 'rgba(0,0,0,0)')
    grad.addColorStop(1, bottomFadeColor)
    ctx.fillStyle = grad
    ctx.fillRect(x, y, w, h)
  }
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
      // Single very long word: trim cleanly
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

function drawPillRow(
  ctx: CanvasRenderingContext2D,
  items: string[],
  x: number,
  y: number,
  maxWidth: number,
  options: {
    fontSize: number
    fontFamily: string
    bg: string
    ink: string
    border: string
    accentDot?: string
    padX: number
    padY: number
    gap: number
    maxRows?: number
    align?: 'left' | 'center'
  },
): number {
  if (!items.length) return y
  ctx.save()
  ctx.font = `600 ${options.fontSize}px ${options.fontFamily}`
  ctx.textBaseline = 'middle'

  const pillHeight = options.fontSize + options.padY * 2
  const dotSpace = options.accentDot ? options.fontSize * 0.85 : 0
  const maxRows = options.maxRows ?? 2

  type PillEntry = { text: string; width: number }
  const rows: PillEntry[][] = [[]]
  let rowWidth = 0

  for (const item of items) {
    const textW = Math.ceil(ctx.measureText(item).width)
    const width = Math.min(maxWidth, textW + options.padX * 2 + dotSpace)
    if (rows[rows.length - 1].length > 0 && rowWidth + options.gap + width > maxWidth) {
      if (rows.length >= maxRows) break
      rows.push([{ text: item, width }])
      rowWidth = width
    } else {
      rows[rows.length - 1].push({ text: item, width })
      rowWidth = rows[rows.length - 1].length === 1 ? width : rowWidth + options.gap + width
    }
  }

  let cursorY = y
  for (const row of rows) {
    const totalW = row.reduce((acc, item) => acc + item.width, 0) + Math.max(0, row.length - 1) * options.gap
    let cursorX = options.align === 'center' ? x + (maxWidth - totalW) / 2 : x
    for (const pill of row) {
      roundedRectPath(ctx, cursorX, cursorY, pill.width, pillHeight, pillHeight / 2)
      ctx.fillStyle = options.bg
      ctx.fill()
      ctx.strokeStyle = options.border
      ctx.lineWidth = Math.max(1.2, options.fontSize * 0.06)
      ctx.stroke()

      let textX = cursorX + options.padX
      if (options.accentDot) {
        ctx.beginPath()
        ctx.arc(textX + options.fontSize * 0.22, cursorY + pillHeight / 2, options.fontSize * 0.22, 0, Math.PI * 2)
        ctx.fillStyle = options.accentDot
        ctx.fill()
        textX += dotSpace
      }

      ctx.fillStyle = options.ink
      ctx.textAlign = 'left'
      ctx.fillText(pill.text, textX, cursorY + pillHeight / 2 + 1)
      cursorX += pill.width + options.gap
    }
    cursorY += pillHeight + options.gap
  }

  ctx.restore()
  return cursorY
}

function drawBrandHeader(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  maxWidth: number,
  scale: number,
  palette: PromoPaletteSpec,
  fonts: PromoFontSpec,
  eyebrow?: string,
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

  if (eyebrow) {
    ctx.fillStyle = palette.accent
    ctx.font = `600 ${Math.round(17 * scale)}px ${fonts.mono}`
    ctx.textAlign = 'right'
    const clipped = eyebrow.length > 32 ? `${eyebrow.slice(0, 31)}…` : eyebrow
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

  // Subtle architectural geometric contour in corner — refined brand texture without clutter
  ctx.save()
  ctx.globalAlpha = palette.isDark ? 0.08 : 0.06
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
  roundedRectPath(ctx, x, y, size, size, size * 0.24)
  ctx.fillStyle = palette.surfaceAlt
  ctx.fill()
  ctx.strokeStyle = palette.border
  ctx.lineWidth = Math.max(2, size * 0.015)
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
  roundedRectPath(ctx, x, y, width, height, Math.round(28 * scale))
  ctx.fillStyle = palette.surface
  ctx.fill()
  ctx.strokeStyle = palette.border
  ctx.lineWidth = Math.max(1.5, 2 * scale)
  ctx.stroke()

  const pad = Math.round(26 * scale)
  const qrSize = Math.min(height - pad * 2, Math.round(width * 0.34))

  if (qrAlignment === 'center') {
    const compactQr = Math.min(height - Math.round(92 * scale), Math.round(width * 0.42))
    const qrX = Math.round(x + (width - compactQr) / 2)
    const qrY = Math.round(y + Math.round(20 * scale))
    drawBrandedQr(ctx, targetUrl, qrX, qrY, compactQr, Math.round(16 * scale))

    ctx.fillStyle = palette.ink
    ctx.font = `700 ${Math.round(24 * scale)}px ${fonts.display}`
    ctx.textAlign = 'center'
    ctx.textBaseline = 'top'
    const ctaLines = wrapText(ctx, cta, width - pad * 2, 1)
    ctx.fillText(ctaLines[0] || cta, x + width / 2, qrY + compactQr + Math.round(16 * scale))

    if (referralCode) {
      ctx.fillStyle = palette.muted
      ctx.font = `500 ${Math.round(16 * scale)}px ${fonts.mono}`
      ctx.fillText(`Código ${referralCode}`, x + width / 2, qrY + compactQr + Math.round(48 * scale))
    }
    ctx.restore()
    return
  }

  const qrOnLeft = qrAlignment === 'left'
  const qrX = qrOnLeft ? Math.round(x + pad) : Math.round(x + width - pad - qrSize)
  const qrY = Math.round(y + (height - qrSize) / 2)
  drawBrandedQr(ctx, targetUrl, qrX, qrY, qrSize, Math.round(18 * scale))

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

  const subText = referralCode
    ? `Código ${referralCode}`
    : 'coachconnect.es'
  ctx.fillStyle = palette.accent
  ctx.font = `600 ${subFontSize}px ${fonts.mono}`
  ctx.fillText(subText, textX, lineY + Math.round(12 * scale))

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
  const { coach, config, selectedService, recognitions, internalRank, targetUrl, referralCode, photoImage } = input
  const scale = width / 1080
  const isPoster = config.format === 'poster'
  const isStory = config.format === 'story'
  const padX = Math.round((isPoster ? 86 : 72) * scale)
  const padTop = Math.round((isPoster ? 84 : 74) * scale)
  const padBottom = Math.round((isPoster ? 84 : 72) * scale)
  const contentW = width - padX * 2

  const copy = resolvePromoCopy(coach, config, selectedService, recognitions, internalRank)
  drawBackgroundAtmosphere(ctx, width, height, palette)

  const headerBottom = drawBrandHeader(ctx, padX, padTop, contentW, scale, palette, fonts, copy.eyebrow)
  const dockHeight = Math.round((config.qr_alignment === 'center' ? (isStory ? 348 : 290) : (isStory ? 316 : 254)) * scale)

  const drawHeroMediaBlock = (topY: number, boxH: number) => {
    if (config.content_mode === 'recognition' && !photoImage) {
      // Dedicated recognition crest showcase
      ctx.save()
      roundedRectPath(ctx, padX, topY, contentW, boxH, Math.round(32 * scale))
      ctx.fillStyle = palette.surface
      ctx.fill()
      ctx.strokeStyle = palette.border
      ctx.lineWidth = Math.max(2, 2 * scale)
      ctx.stroke()

      const emblemSize = Math.round(Math.min(boxH * 0.56, 220 * scale))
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
        Math.round(32 * scale),
        config.photo_focus_y,
        palette.border,
      )
      if (config.include_internal_rank && internalRank) {
        const badgeW = Math.round(196 * scale)
        const badgeH = Math.round(58 * scale)
        const bx = padX + contentW - badgeW - Math.round(22 * scale)
        const by = topY + Math.round(22 * scale)
        ctx.save()
        roundedRectPath(ctx, bx, by, badgeW, badgeH, badgeH / 2)
        ctx.fillStyle = 'rgba(17, 18, 15, 0.86)'
        ctx.fill()
        ctx.strokeStyle = 'rgba(255, 255, 255, 0.22)'
        ctx.lineWidth = Math.max(1.5, 1.5 * scale)
        ctx.stroke()
        drawRankShield(ctx, internalRank, bx + Math.round(14 * scale), by + Math.round(9 * scale), Math.round(40 * scale), palette)
        ctx.fillStyle = '#f7f7f2'
        ctx.font = `700 ${Math.round(20 * scale)}px ${fonts.display}`
        ctx.textAlign = 'left'
        ctx.textBaseline = 'middle'
        ctx.fillText(internalRank.label, bx + Math.round(60 * scale), by + badgeH / 2 + 1)
        ctx.restore()
      }
      return
    }

    // Intentional typographic card when no photo is selected
    ctx.save()
    roundedRectPath(ctx, padX, topY, contentW, boxH, Math.round(32 * scale))
    ctx.fillStyle = palette.surface
    ctx.fill()
    ctx.strokeStyle = palette.border
    ctx.lineWidth = Math.max(1.5, 2 * scale)
    ctx.stroke()
    const badgeSize = Math.round(Math.min(boxH * 0.56, 160 * scale))
    drawInitialsBadge(
      ctx,
      coach.displayName,
      Math.round(padX + 40 * scale),
      Math.round(topY + (boxH - badgeSize) / 2),
      badgeSize,
      palette,
      fonts,
    )
    const tx = padX + Math.round(40 * scale) + badgeSize + Math.round(32 * scale)
    const tw = contentW - (tx - padX) - Math.round(36 * scale)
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

  const drawCopyAndBadges = (startY: number, maxAreaH: number) => {
    let cursorY = startY
    const displayHeadline = fonts.uppercaseDisplay ? copy.headline.toUpperCase() : copy.headline
    const baseHeadSize = displayHeadline.length > 34 ? 54 : displayHeadline.length > 22 ? 64 : 74
    const headFontSize = Math.round((isStory || isPoster ? baseHeadSize : baseHeadSize * 0.88) * scale)

    ctx.save()
    ctx.fillStyle = palette.ink
    ctx.font = `700 ${headFontSize}px ${fonts.display}`
    ctx.textAlign = 'left'
    ctx.textBaseline = 'top'
    const headLines = wrapText(ctx, displayHeadline, contentW, 3)
    for (const line of headLines) {
      ctx.fillText(line, padX, cursorY)
      cursorY += Math.round(headFontSize * 1.12)
    }

    cursorY += Math.round(14 * scale)
    const subSize = Math.round((isStory || isPoster ? 30 : 26) * scale)
    ctx.fillStyle = palette.muted
    ctx.font = `500 ${subSize}px ${fonts.body}`
    const subLines = wrapText(ctx, copy.subtitle, contentW, 2)
    for (const line of subLines) {
      ctx.fillText(line, padX, cursorY)
      cursorY += Math.round(subSize * 1.32)
    }
    ctx.restore()

    cursorY += Math.round(24 * scale)
    if (copy.metaPills.length > 0 && cursorY < startY + maxAreaH - 70 * scale) {
      cursorY = drawPillRow(ctx, copy.metaPills, padX, cursorY, contentW, {
        fontSize: Math.round(22 * scale),
        fontFamily: fonts.body,
        bg: palette.surfaceAlt,
        ink: palette.ink,
        border: palette.border,
        padX: Math.round(22 * scale),
        padY: Math.round(11 * scale),
        gap: Math.round(12 * scale),
        maxRows: 1,
      })
      cursorY += Math.round(8 * scale)
    }

    const dedupedRecs = (config.include_internal_rank && internalRank)
      ? recognitions.filter((item) => item.id !== 'featured')
      : recognitions
    const recLabels = dedupedRecs.map((item) => item.label)
    if (config.include_internal_rank && internalRank && !photoImage) {
      recLabels.unshift(internalRank.label)
    }
    if (recLabels.length > 0 && cursorY < startY + maxAreaH - 54 * scale) {
      cursorY = drawPillRow(ctx, recLabels.slice(0, 4), padX, cursorY, contentW, {
        fontSize: Math.round(21 * scale),
        fontFamily: fonts.body,
        bg: palette.badgeBg,
        ink: palette.badgeInk,
        border: palette.badgeBorder,
        accentDot: palette.accent,
        padX: Math.round(20 * scale),
        padY: Math.round(10 * scale),
        gap: Math.round(12 * scale),
        maxRows: 2,
      })
    }

    // On tall Story/Poster hero-top layouts, fill lower breathing room with concise coach bio or service description
    const detailExcerpt = config.content_mode === 'training'
      ? selectedService?.description?.trim()
      : coach.bio?.trim()
    const remainingRoom = startY + maxAreaH - cursorY
    if (detailExcerpt && remainingRoom > Math.round(92 * scale) && config.layout_variant === 'hero-top') {
      ctx.save()
      const bioFont = Math.round((isStory || isPoster ? 25 : 22) * scale)
      ctx.fillStyle = palette.muted
      ctx.font = `400 ${bioFont}px ${fonts.body}`
      ctx.textAlign = 'left'
      ctx.textBaseline = 'top'
      const bioLines = wrapText(ctx, detailExcerpt, contentW, isStory ? 3 : 2)
      let by = cursorY + Math.round(18 * scale)
      for (const line of bioLines) {
        if (by + bioFont > startY + maxAreaH) break
        ctx.fillText(line, padX, by)
        by += Math.round(bioFont * 1.38)
      }
      ctx.restore()
    }
  }

  const gap = Math.round(36 * scale)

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
    const copyReserve = Math.round((isStory ? 440 : isPoster ? 380 : 330) * scale)
    drawCopyAndBadges(copyY, copyReserve)
    const mediaY = copyY + copyReserve + Math.round(16 * scale)
    const mediaH = Math.max(Math.round(220 * scale), height - padBottom - mediaY)
    drawHeroMediaBlock(mediaY, mediaH)
    return
  }

  if (config.layout_variant === 'split') {
    const dockY = height - padBottom - dockHeight
    const copyY = headerBottom + gap
    const copyH = Math.round((isStory ? 350 : isPoster ? 320 : 275) * scale)
    drawCopyAndBadges(copyY, copyH)

    const splitY = copyY + copyH + Math.round(24 * scale)
    const splitH = Math.max(Math.round(280 * scale), dockY - gap - splitY)
    const colGap = Math.round(26 * scale)
    const photoW = Math.round(contentW * 0.54)
    const cardW = contentW - photoW - colGap
    const photoOnRight = config.qr_alignment === 'left'
    const photoX = photoOnRight ? padX + cardW + colGap : padX
    const cardX = photoOnRight ? padX : padX + photoW + colGap

    if (photoImage) {
      drawCoverPhoto(ctx, photoImage, photoX, splitY, photoW, splitH, Math.round(28 * scale), config.photo_focus_y, palette.border)
    } else {
      ctx.save()
      roundedRectPath(ctx, photoX, splitY, photoW, splitH, Math.round(28 * scale))
      ctx.fillStyle = palette.surface
      ctx.fill()
      ctx.strokeStyle = palette.border
      ctx.lineWidth = Math.max(1.5, 2 * scale)
      ctx.stroke()
      const initSize = Math.round(Math.min(photoW, splitH) * 0.42)
      drawInitialsBadge(
        ctx,
        coach.displayName,
        Math.round(photoX + (photoW - initSize) / 2),
        Math.round(splitY + (splitH - initSize) / 2),
        initSize,
        palette,
        fonts,
      )
      ctx.restore()
    }

    // Companion highlight card
    ctx.save()
    roundedRectPath(ctx, cardX, splitY, cardW, splitH, Math.round(28 * scale))
    ctx.fillStyle = palette.surface
    ctx.fill()
    ctx.strokeStyle = palette.border
    ctx.lineWidth = Math.max(1.5, 2 * scale)
    ctx.stroke()

    const innerPad = Math.round(28 * scale)
    let cy = splitY + innerPad
    if (config.include_internal_rank && internalRank) {
      drawRankShield(ctx, internalRank, cardX + innerPad, cy, Math.round(64 * scale), palette)
      cy += Math.round(76 * scale)
      ctx.fillStyle = palette.ink
      ctx.font = `700 ${Math.round(26 * scale)}px ${fonts.display}`
      ctx.textAlign = 'left'
      ctx.textBaseline = 'top'
      ctx.fillText(internalRank.label, cardX + innerPad, cy)
      cy += Math.round(42 * scale)
    }

    ctx.fillStyle = palette.ink
    ctx.font = `700 ${Math.round(28 * scale)}px ${fonts.display}`
    ctx.textAlign = 'left'
    ctx.textBaseline = 'top'
    const coachLines = wrapText(ctx, coach.displayName, cardW - innerPad * 2, 2)
    for (const line of coachLines) {
      ctx.fillText(line, cardX + innerPad, cy)
      cy += Math.round(36 * scale)
    }

    cy += Math.round(10 * scale)
    ctx.fillStyle = palette.muted
    ctx.font = `500 ${Math.round(21 * scale)}px ${fonts.body}`
    const splitSummary = config.content_mode === 'training' && selectedService?.description
      ? selectedService.description
      : coach.headline || copy.subtitle
    const detailLines = wrapText(ctx, splitSummary, cardW - innerPad * 2, 4)
    for (const line of detailLines) {
      if (cy > splitY + splitH - innerPad - 82 * scale) break
      ctx.fillText(line, cardX + innerPad, cy)
      cy += Math.round(29 * scale)
    }

    // Bottom fact anchor inside split companion card
    const splitFacts: string[] = []
    const place = selectedService?.public_area_label || coach.city
    if (place) splitFacts.push(place)
    if (coach.rating && coach.reviewCount && coach.reviewCount > 0) {
      splitFacts.push(`${coach.rating.toFixed(1)} ★ · ${coach.reviewCount} reseñas`)
    } else if (coach.yearsExperience && coach.yearsExperience > 0) {
      splitFacts.push(`${coach.yearsExperience} años de experiencia`)
    }
    if (splitFacts.length > 0) {
      const footerTop = splitY + splitH - innerPad - splitFacts.length * Math.round(28 * scale) - Math.round(14 * scale)
      ctx.strokeStyle = palette.border
      ctx.lineWidth = Math.max(1.2, 1.5 * scale)
      ctx.beginPath()
      ctx.moveTo(cardX + innerPad, footerTop)
      ctx.lineTo(cardX + cardW - innerPad, footerTop)
      ctx.stroke()

      let fy = footerTop + Math.round(14 * scale)
      ctx.fillStyle = palette.ink
      ctx.font = `600 ${Math.round(19 * scale)}px ${fonts.body}`
      for (const fact of splitFacts) {
        ctx.fillText(wrapText(ctx, fact, cardW - innerPad * 2, 1)[0] || fact, cardX + innerPad, fy)
        fy += Math.round(28 * scale)
      }
    }
    ctx.restore()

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

  // Default: hero-top (Photo/Emblem hero at top, editorial typography & recognitions, QR dock at bottom)
  const dockY = height - padBottom - dockHeight
  const mediaY = headerBottom + gap
  const mediaRatio = isStory ? 0.45 : isPoster ? 0.37 : 0.38
  const mediaH = photoImage || config.content_mode === 'recognition'
    ? Math.round(height * mediaRatio)
    : Math.round(height * 0.2)

  drawHeroMediaBlock(mediaY, mediaH)

  const copyY = mediaY + mediaH + gap
  const availableCopyH = Math.max(Math.round(260 * scale), dockY - gap - copyY)
  drawCopyAndBadges(copyY, availableCopyH)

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
  const { coach, config, selectedService, recognitions, internalRank, targetUrl, referralCode, photoImage } = input
  const copy = resolvePromoCopy(coach, config, selectedService, recognitions, internalRank)
  drawBackgroundAtmosphere(ctx, width, height, palette)

  const pad = 54
  const innerW = width - pad * 2
  const innerH = height - pad * 2

  // Subtle card inner accent rule at top
  ctx.fillStyle = palette.accent
  ctx.fillRect(pad, pad, 76, 6)

  const qrPanelW = config.layout_variant === 'qr-top' ? innerW : 352
  const qrOnLeft = config.qr_alignment === 'left'
  const gap = 42

  if (config.layout_variant === 'qr-top') {
    // Inverted business card: brand + QR strip at top, identity & socials at bottom
    const topBandH = 264
    const qrSize = 234
    const qrX = config.qr_alignment === 'left'
      ? pad
      : config.qr_alignment === 'center'
        ? Math.round((width - qrSize) / 2)
        : width - pad - qrSize
    drawBrandedQr(ctx, targetUrl, qrX, pad + 20, qrSize, 18)

    if (config.qr_alignment !== 'center') {
      const infoX = qrOnLeft ? qrX + qrSize + 34 : pad
      const infoW = innerW - qrSize - 34
      drawBrandHeader(ctx, infoX, pad + 24, infoW, 0.85, palette, fonts)

      ctx.save()
      ctx.fillStyle = palette.ink
      ctx.font = `700 32px ${fonts.display}`
      ctx.textAlign = 'left'
      ctx.textBaseline = 'top'
      const ctaLines = wrapText(ctx, copy.cta, infoW, 2)
      let cy = pad + 92
      for (const line of ctaLines) {
        ctx.fillText(line, infoX, cy)
        cy += 40
      }
      if (referralCode) {
        ctx.fillStyle = palette.accent
        ctx.font = `600 18px ${fonts.mono}`
        ctx.fillText(`Código ${referralCode}`, infoX, cy + 8)
      }
      ctx.restore()
    }

    // Divider
    const divY = pad + topBandH + 18
    ctx.strokeStyle = palette.border
    ctx.lineWidth = 2
    ctx.beginPath()
    ctx.moveTo(pad, divY)
    ctx.lineTo(width - pad, divY)
    ctx.stroke()

    const bottomY = divY + 28
    const avatarSize = photoImage ? 128 : 0
    if (photoImage) {
      drawCoverPhoto(ctx, photoImage, pad, bottomY, avatarSize, avatarSize, 24, config.photo_focus_y, palette.border)
    }
    const tx = pad + (avatarSize ? avatarSize + 28 : 0)
    const tw = innerW - (avatarSize ? avatarSize + 28 : 0)

    ctx.save()
    ctx.fillStyle = palette.ink
    ctx.font = `700 42px ${fonts.display}`
    ctx.textAlign = 'left'
    ctx.textBaseline = 'top'
    const displayHead = fonts.uppercaseDisplay ? copy.headline.toUpperCase() : copy.headline
    const headLines = wrapText(ctx, displayHead, tw, 1)
    ctx.fillText(headLines[0] || displayHead, tx, bottomY)

    ctx.fillStyle = palette.muted
    ctx.font = `500 22px ${fonts.body}`
    const subLines = wrapText(ctx, copy.subtitle, tw, 2)
    let sy = bottomY + 54
    for (const line of subLines) {
      ctx.fillText(line, tx, sy)
      sy += 30
    }
    ctx.restore()

    const recLabels = recognitions.map((r) => r.label)
    if (config.include_internal_rank && internalRank) recLabels.unshift(internalRank.label)
    if (recLabels.length > 0) {
      drawPillRow(ctx, recLabels.slice(0, 3), tx, bottomY + 124, tw, {
        fontSize: 18,
        fontFamily: fonts.body,
        bg: palette.badgeBg,
        ink: palette.badgeInk,
        border: palette.badgeBorder,
        accentDot: palette.accent,
        padX: 16,
        padY: 8,
        gap: 10,
        maxRows: 1,
      })
    }

    if (copy.socialHandles.length > 0) {
      const socialLine = copy.socialHandles.map((s) => `${s.label} ${s.handle}`).join('  ·  ')
      ctx.save()
      ctx.fillStyle = palette.muted
      ctx.font = `500 18px ${fonts.mono}`
      ctx.textAlign = 'left'
      ctx.textBaseline = 'bottom'
      ctx.fillText(wrapText(ctx, socialLine, innerW, 1)[0] || socialLine, pad, height - pad)
      ctx.restore()
    }
    return
  }

  // Standard & Split horizontal card: Info column + QR column
  const qrColX = qrOnLeft ? pad : width - pad - qrPanelW
  const infoColX = qrOnLeft ? pad + qrPanelW + gap : pad
  const infoColW = innerW - qrPanelW - gap

  // QR side card
  ctx.save()
  roundedRectPath(ctx, qrColX, pad, qrPanelW, innerH, 28)
  ctx.fillStyle = palette.surface
  ctx.fill()
  ctx.strokeStyle = palette.border
  ctx.lineWidth = 2
  ctx.stroke()

  const qrSize = 278
  const qrX = Math.round(qrColX + (qrPanelW - qrSize) / 2)
  const qrY = pad + 38
  drawBrandedQr(ctx, targetUrl, qrX, qrY, qrSize, 18)

  ctx.fillStyle = palette.ink
  ctx.font = `700 22px ${fonts.display}`
  ctx.textAlign = 'center'
  ctx.textBaseline = 'top'
  const ctaLines = wrapText(ctx, copy.cta, qrPanelW - 36, 2)
  let cy = qrY + qrSize + 24
  for (const line of ctaLines) {
    ctx.fillText(line, qrColX + qrPanelW / 2, cy)
    cy += 30
  }

  ctx.fillStyle = palette.muted
  ctx.font = `500 17px ${fonts.mono}`
  ctx.fillText(
    referralCode ? `Código ${referralCode}` : 'coachconnect.es',
    qrColX + qrPanelW / 2,
    height - pad - 40,
  )
  ctx.restore()

  // Info column
  let cursorY = pad + 26
  const brandBottom = drawBrandHeader(ctx, infoColX, cursorY, infoColW, 0.86, palette, fonts)
  cursorY = brandBottom + 36

  // Avatar + Name row (or full-width headline if no photo)
  const showAvatar = Boolean(photoImage)
  const avatarSize = config.layout_variant === 'split' ? 148 : 112
  if (showAvatar && photoImage) {
    drawCoverPhoto(
      ctx,
      photoImage,
      infoColX,
      cursorY,
      avatarSize,
      avatarSize,
      config.layout_variant === 'split' ? 24 : 56,
      config.photo_focus_y,
      palette.border,
    )
  }

  const headX = showAvatar ? infoColX + avatarSize + 26 : infoColX
  const headW = showAvatar ? infoColW - avatarSize - 26 : infoColW
  const displayHeadline = fonts.uppercaseDisplay ? copy.headline.toUpperCase() : copy.headline
  const headSize = displayHeadline.length > 26 ? 38 : 46

  ctx.save()
  ctx.fillStyle = palette.ink
  ctx.font = `700 ${headSize}px ${fonts.display}`
  ctx.textAlign = 'left'
  ctx.textBaseline = 'top'
  const headLines = wrapText(ctx, displayHeadline, headW, 2)
  let hy = cursorY + (showAvatar ? 4 : 0)
  for (const line of headLines) {
    ctx.fillText(line, headX, hy)
    hy += Math.round(headSize * 1.15)
  }

  ctx.fillStyle = palette.muted
  ctx.font = `500 23px ${fonts.body}`
  const subLines = wrapText(ctx, copy.subtitle, headW, 2)
  hy += 6
  for (const line of subLines) {
    ctx.fillText(line, headX, hy)
    hy += 31
  }
  ctx.restore()

  cursorY = Math.max(cursorY + (showAvatar ? avatarSize + 26 : 0), hy + 22)

  if (copy.metaPills.length > 0) {
    cursorY = drawPillRow(ctx, copy.metaPills.slice(0, 3), infoColX, cursorY, infoColW, {
      fontSize: 19,
      fontFamily: fonts.body,
      bg: palette.surfaceAlt,
      ink: palette.ink,
      border: palette.border,
      padX: 16,
      padY: 8,
      gap: 10,
      maxRows: 1,
    })
    cursorY += 4
  }

  // Voluntary internal rank shield + earned recognition pills
  let recStartX = infoColX
  let recWidth = infoColW
  if (config.include_internal_rank && internalRank) {
    drawRankShield(ctx, internalRank, infoColX, cursorY - 2, 46, palette)
    recStartX += 56
    recWidth -= 56
  }

  const dedupedCardRecs = (config.include_internal_rank && internalRank)
    ? recognitions.filter((r) => r.id !== 'featured')
    : recognitions
  const recLabels = [
    ...(config.include_internal_rank && internalRank ? [internalRank.label] : []),
    ...dedupedCardRecs.map((r) => r.label),
  ].slice(0, 3)

  if (recLabels.length > 0) {
    drawPillRow(ctx, recLabels, recStartX, cursorY, recWidth, {
      fontSize: 18,
      fontFamily: fonts.body,
      bg: palette.badgeBg,
      ink: palette.badgeInk,
      border: palette.badgeBorder,
      accentDot: palette.accent,
      padX: 16,
      padY: 8,
      gap: 10,
      maxRows: 2,
    })
  }

  // Optional COA-54 social handles at the bottom of the business card
  if (copy.socialHandles.length > 0) {
    const socialBaseY = height - pad - 54
    ctx.strokeStyle = palette.border
    ctx.lineWidth = 1.5
    ctx.beginPath()
    ctx.moveTo(infoColX, socialBaseY - 12)
    ctx.lineTo(infoColX + infoColW, socialBaseY - 12)
    ctx.stroke()

    const pairs = copy.socialHandles.slice(0, 4)
    const line1 = pairs.slice(0, 2).map((s) => `${s.label}  ${s.handle}`).join('   ·   ')
    const line2 = pairs.slice(2, 4).map((s) => `${s.label}  ${s.handle}`).join('   ·   ')

    ctx.save()
    ctx.fillStyle = palette.ink
    ctx.font = `500 18px ${fonts.mono}`
    ctx.textAlign = 'left'
    ctx.textBaseline = 'top'
    ctx.fillText(wrapText(ctx, line1, infoColW, 1)[0] || line1, infoColX, socialBaseY + 2)
    if (line2) {
      ctx.fillStyle = palette.muted
      ctx.fillText(wrapText(ctx, line2, infoColW, 1)[0] || line2, infoColX, socialBaseY + 30)
    }
    ctx.restore()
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

export async function exportPromoPng(canvas: HTMLCanvasElement, filename: string): Promise<Blob> {
  const blob = await new Promise<Blob | null>((resolve) => {
    canvas.toBlob((result) => resolve(result), 'image/png')
  })
  if (!blob) throw new Error('No pudimos generar la imagen PNG.')
  triggerDownload(blob, filename)
  return blob
}

export async function exportPromoPdf(
  canvas: HTMLCanvasElement,
  format: PromoFormat,
  filename: string,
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
  const blob = doc.output('blob')
  triggerDownload(blob, filename)
  return blob
}
