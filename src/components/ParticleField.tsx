import { useEffect, useRef } from 'react'

type Rgb = [number, number, number]

const ACCENT_RGB: Record<string, Rgb> = {
  lime: [200, 255, 32],
  coral: [255, 146, 125],
  blue: [158, 216, 255],
  gold: [243, 212, 122],
  violet: [201, 192, 255],
  pink: [255, 190, 216],
  mint: [169, 239, 214],
  sand: [223, 198, 162],
}

const WHITE_RGB: Rgb = [244, 246, 238]

type AmbientMote = {
  x: number
  y: number
  vx: number
  vy: number
  baseVx: number
  baseVy: number
  radius: number
  depth: number
  phase: number
  phaseSpeed: number
  tintMix: number
  excitement: number
  spark: boolean
}

type ParticleFieldProps = {
  accent: string
  active: boolean
  reducedMotion: boolean
  stepId?: number
  direction?: number
}

function mixRgb(a: Rgb, b: Rgb, t: number): string {
  const r = Math.round(a[0] + (b[0] - a[0]) * t)
  const g = Math.round(a[1] + (b[1] - a[1]) * t)
  const bl = Math.round(a[2] + (b[2] - a[2]) * t)
  return `${r}, ${g}, ${bl}`
}

export function ParticleField({ accent, active, reducedMotion, stepId = 0, direction = 0 }: ParticleFieldProps) {
  const canvasRef = useRef<HTMLCanvasElement>(null)
  const targetAccentRef = useRef<Rgb>(ACCENT_RGB[accent] ?? ACCENT_RGB.lime)
  const breezeRef = useRef({ vx: 0, glow: 0 })
  const lastStepRef = useRef(stepId)

  useEffect(() => {
    targetAccentRef.current = ACCENT_RGB[accent] ?? ACCENT_RGB.lime
  }, [accent])

  useEffect(() => {
    if (stepId === lastStepRef.current) return
    lastStepRef.current = stepId
    if (reducedMotion || !active) return
    const dir = direction || 1
    breezeRef.current = { vx: -dir * 135, glow: 0.38 }
  }, [active, direction, reducedMotion, stepId])

  useEffect(() => {
    if (reducedMotion || !active) return
    if (typeof navigator !== 'undefined' && /jsdom/i.test(navigator.userAgent)) return
    const canvas = canvasRef.current
    if (!canvas) return
    const ctx = canvas.getContext('2d', { alpha: true })
    if (!ctx) return

    let width = 0
    let height = 0
    let dpr = 1
    let rafId = 0
    let lastTime = performance.now()

    const currentAccent: Rgb = [...targetAccentRef.current]
    const motes: AmbientMote[] = []

    const pointer = {
      x: 0,
      y: 0,
      smoothX: 0,
      smoothY: 0,
      vx: 0,
      vy: 0,
      normX: 0,
      normY: 0,
      smoothNormX: 0,
      smoothNormY: 0,
      inside: false,
      alpha: 0,
    }

    function createMote(randomY = true): AmbientMote {
      const depth = 0.28 + Math.random() * 0.72
      const spark = depth > 0.56 && Math.random() < 0.62
      const baseVx = (Math.random() - 0.48) * 6.5 * depth
      const baseVy = -(4.4 + Math.random() * 9.5) * depth
      return {
        x: Math.random() * width,
        y: randomY ? Math.random() * height : height + 16,
        vx: baseVx,
        vy: baseVy,
        baseVx,
        baseVy,
        radius: spark ? 0.8 + depth * 0.85 : 0.65 + depth * 1.15,
        depth,
        phase: Math.random() * Math.PI * 2,
        phaseSpeed: 0.5 + Math.random() * 0.9,
        tintMix: Math.random() < 0.52 ? 0.86 : 0.26,
        excitement: 0,
        spark,
      }
    }

    function resize() {
      if (!canvas) return
      const rect = canvas.getBoundingClientRect()
      width = Math.max(1, rect.width)
      height = Math.max(1, rect.height)
      dpr = Math.min(window.devicePixelRatio || 1, 2)
      canvas.width = Math.round(width * dpr)
      canvas.height = Math.round(height * dpr)
      ctx!.setTransform(dpr, 0, 0, dpr, 0, 0)

      const desiredCount = Math.min(62, Math.max(26, Math.round((width * height) / 25000)))
      while (motes.length < desiredCount) motes.push(createMote(true))
      if (motes.length > desiredCount) motes.length = desiredCount
    }

    function onPointerMove(event: PointerEvent) {
      if (event.pointerType === 'touch') return
      const rect = canvas!.getBoundingClientRect()
      const nextX = event.clientX - rect.left
      const nextY = event.clientY - rect.top
      const inside = nextX >= 0 && nextX <= rect.width && nextY >= 0 && nextY <= rect.height
      if (!inside) {
        pointer.inside = false
        pointer.normX = 0
        pointer.normY = 0
        return
      }
      pointer.normX = (nextX / Math.max(1, rect.width) - 0.5) * 2
      pointer.normY = (nextY / Math.max(1, rect.height) - 0.5) * 2
      if (!pointer.inside) {
        pointer.x = nextX
        pointer.y = nextY
        pointer.smoothX = nextX
        pointer.smoothY = nextY
        pointer.inside = true
        return
      }
      pointer.vx = Math.max(-42, Math.min(42, nextX - pointer.x))
      pointer.vy = Math.max(-42, Math.min(42, nextY - pointer.y))
      pointer.x = nextX
      pointer.y = nextY
    }

    function onPointerLeave() {
      pointer.inside = false
      pointer.normX = 0
      pointer.normY = 0
    }

    function subjectAttenuation(x: number, y: number): number {
      // Keep the photographic subject zone (coach + athlete on center-right) clean and free of specks
      const cx = width * 0.64
      const cy = height * 0.38
      const rx = Math.max(1, width * 0.27)
      const ry = Math.max(1, height * 0.34)
      const dx = (x - cx) / rx
      const dy = (y - cy) / ry
      const dist = Math.sqrt(dx * dx + dy * dy)
      if (dist >= 1.35) return 1
      const t = Math.max(0, Math.min(1, (dist - 0.45) / 0.9))
      const smooth = t * t * (3 - 2 * t)
      return 0.16 + 0.84 * smooth
    }

    function drawMote(
      x: number,
      y: number,
      vx: number,
      vy: number,
      radius: number,
      rgb: string,
      alpha: number,
      spark: boolean,
      excitement: number,
    ) {
      if (alpha <= 0.005) return

      const speed = Math.hypot(vx, vy)
      if (spark && speed > 18) {
        const stretch = Math.min(18, (speed - 14) * (0.14 + excitement * 0.22))
        const nx = vx / speed
        const ny = vy / speed
        const tailX = x - nx * stretch
        const tailY = y - ny * stretch
        const lineGrad = ctx!.createLinearGradient(tailX, tailY, x, y)
        lineGrad.addColorStop(0, `rgba(${rgb}, 0)`)
        lineGrad.addColorStop(1, `rgba(${rgb}, ${Math.min(0.85, alpha * 0.95)})`)
        ctx!.strokeStyle = lineGrad
        ctx!.lineWidth = Math.max(0.85, radius * 0.9)
        ctx!.lineCap = 'round'
        ctx!.beginPath()
        ctx!.moveTo(tailX, tailY)
        ctx!.lineTo(x, y)
        ctx!.stroke()
      }

      const haloRadius = radius * (spark ? 2.6 : 3.1)
      const grad = ctx!.createRadialGradient(x, y, 0, x, y, haloRadius)
      grad.addColorStop(0, `rgba(${rgb}, ${Math.min(0.95, alpha * (spark ? 0.95 : 0.72))})`)
      grad.addColorStop(0.38, `rgba(${rgb}, ${alpha * 0.22})`)
      grad.addColorStop(1, `rgba(${rgb}, 0)`)
      ctx!.fillStyle = grad
      ctx!.beginPath()
      ctx!.arc(x, y, haloRadius, 0, Math.PI * 2)
      ctx!.fill()

      if (spark || excitement > 0.25) {
        ctx!.fillStyle = `rgba(255, 255, 255, ${Math.min(0.92, alpha * 0.85)})`
        ctx!.beginPath()
        ctx!.arc(x, y, radius * 0.45, 0, Math.PI * 2)
        ctx!.fill()
      }
    }

    function frame(now: number) {
      const dt = Math.min(0.05, Math.max(0.001, (now - lastTime) / 1000))
      lastTime = now

      const target = targetAccentRef.current
      const colorLerp = 1 - Math.exp(-dt * 4)
      currentAccent[0] += (target[0] - currentAccent[0]) * colorLerp
      currentAccent[1] += (target[1] - currentAccent[1]) * colorLerp
      currentAccent[2] += (target[2] - currentAccent[2]) * colorLerp

      const pointerLerp = 1 - Math.exp(-dt * 8.5)
      pointer.smoothX += (pointer.x - pointer.smoothX) * pointerLerp
      pointer.smoothY += (pointer.y - pointer.smoothY) * pointerLerp
      pointer.smoothNormX += (pointer.normX - pointer.smoothNormX) * (1 - Math.exp(-dt * 4.5))
      pointer.smoothNormY += (pointer.normY - pointer.smoothNormY) * (1 - Math.exp(-dt * 4.5))
      pointer.alpha += ((pointer.inside ? 1 : 0) - pointer.alpha) * (1 - Math.exp(-dt * 5))
      pointer.vx *= Math.pow(0.04, dt)
      pointer.vy *= Math.pow(0.04, dt)

      const breeze = breezeRef.current
      if (Math.abs(breeze.vx) > 0.5 || breeze.glow > 0.005) {
        const decay = Math.exp(-dt * 3.8)
        breeze.vx *= decay
        breeze.glow *= decay
      } else {
        breeze.vx = 0
        breeze.glow = 0
      }

      ctx!.clearRect(0, 0, width, height)
      ctx!.globalCompositeOperation = 'lighter'

      // Soft studio rim-light pool that follows the cursor delicately
      if (pointer.alpha > 0.01) {
        const auraRadius = Math.min(300, Math.max(180, width * 0.18))
        const auraRgb = mixRgb(WHITE_RGB, currentAccent, 0.72)
        const aura = ctx!.createRadialGradient(
          pointer.smoothX,
          pointer.smoothY,
          0,
          pointer.smoothX,
          pointer.smoothY,
          auraRadius,
        )
        aura.addColorStop(0, `rgba(${auraRgb}, ${0.036 * pointer.alpha})`)
        aura.addColorStop(0.5, `rgba(${auraRgb}, ${0.012 * pointer.alpha})`)
        aura.addColorStop(1, `rgba(${auraRgb}, 0)`)
        ctx!.fillStyle = aura
        ctx!.beginPath()
        ctx!.arc(pointer.smoothX, pointer.smoothY, auraRadius, 0, Math.PI * 2)
        ctx!.fill()
      }

      const influenceRadius = Math.min(240, Math.max(150, width * 0.15))
      const influenceSq = influenceRadius * influenceRadius
      const pointerSpeed = Math.hypot(pointer.vx, pointer.vy)

      for (let i = 0; i < motes.length; i += 1) {
        const mote = motes[i]
        mote.phase += mote.phaseSpeed * dt

        if (Math.abs(breeze.vx) > 1) {
          mote.vx += breeze.vx * mote.depth * dt * 2.4
          mote.excitement = Math.min(1, mote.excitement + breeze.glow * mote.depth * dt * 2.2)
        }

        if (pointer.alpha > 0.02) {
          const dx = mote.x - pointer.smoothX
          const dy = mote.y - pointer.smoothY
          const distSq = dx * dx + dy * dy
          if (distSq < influenceSq && distSq > 1) {
            const dist = Math.sqrt(distSq)
            const falloff = 1 - dist / influenceRadius
            const smoothFalloff = falloff * falloff
            const nx = dx / dist
            const ny = dy / dist
            const radialPush = smoothFalloff * (82 + pointerSpeed * 4.8) * mote.depth * dt
            const swirl = smoothFalloff * 32 * mote.depth * dt
            mote.vx += nx * radialPush - ny * swirl + pointer.vx * smoothFalloff * 1.35 * mote.depth
            mote.vy += ny * radialPush + nx * swirl + pointer.vy * smoothFalloff * 1.35 * mote.depth
            mote.excitement = Math.min(1, mote.excitement + smoothFalloff * (2.5 + pointerSpeed * 0.08) * dt)
          }
        }

        mote.excitement = Math.max(0, mote.excitement - 1.25 * dt)
        const relax = 1 - Math.exp(-dt * 1.9)
        mote.vx += (mote.baseVx + Math.sin(mote.phase) * 5.2 * mote.depth - mote.vx) * relax
        mote.vy += (mote.baseVy + Math.cos(mote.phase * 0.7) * 2.8 * mote.depth - mote.vy) * relax

        mote.x += mote.vx * dt
        mote.y += mote.vy * dt

        if (mote.y < -22) {
          mote.y = height + 18
          mote.x = Math.random() * width
        } else if (mote.y > height + 26) {
          mote.y = -16
        }
        if (mote.x < -22) mote.x = width + 18
        else if (mote.x > width + 22) mote.x = -16

        const parallaxX = pointer.smoothNormX * -14 * mote.depth
        const parallaxY = pointer.smoothNormY * -10 * mote.depth
        const renderX = mote.x + parallaxX
        const renderY = mote.y + parallaxY

        const zoneMask = Math.min(1, subjectAttenuation(renderX, renderY) + mote.excitement * 0.68)
        const pulse = 0.66 + 0.34 * Math.sin(mote.phase * 1.2)
        const baseAlpha = ((0.16 + mote.depth * 0.32) * pulse + mote.excitement * 0.48) * zoneMask
        const rgb = mixRgb(WHITE_RGB, currentAccent, Math.min(1, mote.tintMix + mote.excitement * 0.52))
        drawMote(
          renderX,
          renderY,
          mote.vx,
          mote.vy,
          mote.radius * (1 + mote.excitement * 0.28),
          rgb,
          baseAlpha,
          mote.spark,
          mote.excitement,
        )
      }

      ctx!.globalCompositeOperation = 'source-over'
      rafId = window.requestAnimationFrame(frame)
    }

    resize()
    const resizeObserver = typeof ResizeObserver !== 'undefined' ? new ResizeObserver(resize) : null
    resizeObserver?.observe(canvas)
    window.addEventListener('resize', resize)
    window.addEventListener('pointermove', onPointerMove, { passive: true })
    document.addEventListener('pointerleave', onPointerLeave)
    rafId = window.requestAnimationFrame(frame)

    return () => {
      window.cancelAnimationFrame(rafId)
      resizeObserver?.disconnect()
      window.removeEventListener('resize', resize)
      window.removeEventListener('pointermove', onPointerMove)
      document.removeEventListener('pointerleave', onPointerLeave)
    }
  }, [active, reducedMotion])

  if (reducedMotion) return null

  return <canvas ref={canvasRef} className="home-particle-canvas" aria-hidden="true" />
}
