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
}

type TrailSpark = {
  x: number
  y: number
  vx: number
  vy: number
  radius: number
  life: number
  maxLife: number
  tintMix: number
}

type ParticleFieldProps = {
  accent: string
  active: boolean
  reducedMotion: boolean
}

function mixRgb(a: Rgb, b: Rgb, t: number): string {
  const r = Math.round(a[0] + (b[0] - a[0]) * t)
  const g = Math.round(a[1] + (b[1] - a[1]) * t)
  const bl = Math.round(a[2] + (b[2] - a[2]) * t)
  return `${r}, ${g}, ${bl}`
}

export function ParticleField({ accent, active, reducedMotion }: ParticleFieldProps) {
  const canvasRef = useRef<HTMLCanvasElement>(null)
  const targetAccentRef = useRef<Rgb>(ACCENT_RGB[accent] ?? ACCENT_RGB.lime)

  useEffect(() => {
    targetAccentRef.current = ACCENT_RGB[accent] ?? ACCENT_RGB.lime
  }, [accent])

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
    const sparks: TrailSpark[] = []

    const pointer = {
      x: 0,
      y: 0,
      smoothX: 0,
      smoothY: 0,
      vx: 0,
      vy: 0,
      inside: false,
      alpha: 0,
    }

    function createMote(randomY = true): AmbientMote {
      const depth = 0.35 + Math.random() * 0.65
      const baseVx = (Math.random() - 0.45) * 9 * depth
      const baseVy = -(6 + Math.random() * 14) * depth
      return {
        x: Math.random() * width,
        y: randomY ? Math.random() * height : height + 12,
        vx: baseVx,
        vy: baseVy,
        baseVx,
        baseVy,
        radius: 0.8 + depth * 1.45,
        depth,
        phase: Math.random() * Math.PI * 2,
        phaseSpeed: 0.7 + Math.random() * 1.1,
        tintMix: Math.random() < 0.42 ? 0.85 : 0.2,
        excitement: 0,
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

      const desiredCount = Math.min(54, Math.max(20, Math.round((width * height) / 30000)))
      while (motes.length < desiredCount) motes.push(createMote(true))
      if (motes.length > desiredCount) motes.length = desiredCount
    }

    function spawnSparks(prevX: number, prevY: number, x: number, y: number) {
      const dx = x - prevX
      const dy = y - prevY
      const speed = Math.hypot(dx, dy)
      if (speed < 1.2) return
      const count = Math.min(4, Math.max(1, Math.floor(speed / 10)))
      const nx = -dy / speed
      const ny = dx / speed
      for (let i = 0; i < count; i += 1) {
        if (sparks.length >= 90) sparks.shift()
        const t = Math.random()
        const lateral = (Math.random() - 0.5) * Math.min(22, 8 + speed * 0.22)
        const sx = prevX + dx * t + nx * lateral
        const sy = prevY + dy * t + ny * lateral
        const spread = (Math.random() - 0.5) * 1.45
        const angle = Math.atan2(dy, dx) + spread
        const inherit = 10 + Math.min(speed * 1.9, 54) * (0.25 + Math.random() * 0.65)
        sparks.push({
          x: sx,
          y: sy,
          vx: Math.cos(angle) * inherit * 0.36 + nx * (Math.random() - 0.5) * 16,
          vy: Math.sin(angle) * inherit * 0.36 + ny * (Math.random() - 0.5) * 16 - (6 + Math.random() * 14),
          radius: 0.6 + Math.random() * 1.45,
          life: 0,
          maxLife: 0.55 + Math.random() * 0.65,
          tintMix: Math.random() < 0.62 ? 0.9 : 0.22,
        })
      }
    }

    function onPointerMove(event: PointerEvent) {
      if (event.pointerType === 'touch') return
      const rect = canvas!.getBoundingClientRect()
      const nextX = event.clientX - rect.left
      const nextY = event.clientY - rect.top
      const inside = nextX >= 0 && nextX <= rect.width && nextY >= 0 && nextY <= rect.height
      if (!inside) {
        pointer.inside = false
        return
      }
      if (!pointer.inside) {
        pointer.x = nextX
        pointer.y = nextY
        pointer.smoothX = nextX
        pointer.smoothY = nextY
        pointer.inside = true
        return
      }
      const prevX = pointer.x
      const prevY = pointer.y
      pointer.vx = nextX - prevX
      pointer.vy = nextY - prevY
      pointer.x = nextX
      pointer.y = nextY
      spawnSparks(prevX, prevY, nextX, nextY)
    }

    function onPointerLeave() {
      pointer.inside = false
    }

    function drawGlowParticle(x: number, y: number, radius: number, rgb: string, alpha: number) {
      if (alpha <= 0.005) return
      const haloRadius = radius * 4.4
      const grad = ctx!.createRadialGradient(x, y, 0, x, y, haloRadius)
      grad.addColorStop(0, `rgba(${rgb}, ${Math.min(1, alpha * 0.95)})`)
      grad.addColorStop(0.28, `rgba(${rgb}, ${alpha * 0.36})`)
      grad.addColorStop(1, `rgba(${rgb}, 0)`)
      ctx!.fillStyle = grad
      ctx!.beginPath()
      ctx!.arc(x, y, haloRadius, 0, Math.PI * 2)
      ctx!.fill()

      ctx!.fillStyle = `rgba(255, 255, 255, ${Math.min(1, alpha * 0.85)})`
      ctx!.beginPath()
      ctx!.arc(x, y, radius * 0.55, 0, Math.PI * 2)
      ctx!.fill()
    }

    function frame(now: number) {
      const dt = Math.min(0.05, Math.max(0.001, (now - lastTime) / 1000))
      lastTime = now

      const target = targetAccentRef.current
      const lerp = 1 - Math.exp(-dt * 4.2)
      currentAccent[0] += (target[0] - currentAccent[0]) * lerp
      currentAccent[1] += (target[1] - currentAccent[1]) * lerp
      currentAccent[2] += (target[2] - currentAccent[2]) * lerp

      const pointerLerp = 1 - Math.exp(-dt * 11)
      pointer.smoothX += (pointer.x - pointer.smoothX) * pointerLerp
      pointer.smoothY += (pointer.y - pointer.smoothY) * pointerLerp
      pointer.alpha += ((pointer.inside ? 1 : 0) - pointer.alpha) * (1 - Math.exp(-dt * 6))
      pointer.vx *= 0.86
      pointer.vy *= 0.86

      ctx!.clearRect(0, 0, width, height)
      ctx!.globalCompositeOperation = 'lighter'

      if (pointer.alpha > 0.01) {
        const auraRadius = Math.min(240, Math.max(150, width * 0.14))
        const auraRgb = mixRgb(WHITE_RGB, currentAccent, 0.85)
        const aura = ctx!.createRadialGradient(
          pointer.smoothX,
          pointer.smoothY,
          0,
          pointer.smoothX,
          pointer.smoothY,
          auraRadius,
        )
        aura.addColorStop(0, `rgba(${auraRgb}, ${0.065 * pointer.alpha})`)
        aura.addColorStop(0.5, `rgba(${auraRgb}, ${0.02 * pointer.alpha})`)
        aura.addColorStop(1, `rgba(${auraRgb}, 0)`)
        ctx!.fillStyle = aura
        ctx!.beginPath()
        ctx!.arc(pointer.smoothX, pointer.smoothY, auraRadius, 0, Math.PI * 2)
        ctx!.fill()
      }

      const influenceRadius = 175
      const influenceSq = influenceRadius * influenceRadius

      for (let i = 0; i < motes.length; i += 1) {
        const mote = motes[i]
        mote.phase += mote.phaseSpeed * dt

        if (pointer.alpha > 0.02) {
          const dx = mote.x - pointer.smoothX
          const dy = mote.y - pointer.smoothY
          const distSq = dx * dx + dy * dy
          if (distSq < influenceSq && distSq > 1) {
            const dist = Math.sqrt(distSq)
            const falloff = 1 - dist / influenceRadius
            const nx = dx / dist
            const ny = dy / dist
            const push = falloff * falloff * 145 * mote.depth * dt
            mote.vx += (nx * push) + (-ny * push * 0.35) + pointer.vx * falloff * 0.55
            mote.vy += (ny * push) + (nx * push * 0.35) + pointer.vy * falloff * 0.55
            mote.excitement = Math.min(1, mote.excitement + falloff * 4.5 * dt)
          }
        }

        mote.excitement = Math.max(0, mote.excitement - 1.4 * dt)
        const relax = 1 - Math.exp(-dt * 2.2)
        mote.vx += (mote.baseVx + Math.sin(mote.phase) * 7 * mote.depth - mote.vx) * relax
        mote.vy += (mote.baseVy - mote.vy) * relax

        mote.x += mote.vx * dt
        mote.y += mote.vy * dt

        if (mote.y < -18) {
          mote.y = height + 14
          mote.x = Math.random() * width
        } else if (mote.y > height + 24) {
          mote.y = -14
        }
        if (mote.x < -18) mote.x = width + 14
        else if (mote.x > width + 18) mote.x = -14

        const pulse = 0.58 + 0.42 * Math.sin(mote.phase * 1.4)
        const baseAlpha = (0.14 + mote.depth * 0.24) * pulse + mote.excitement * 0.42
        const rgb = mixRgb(WHITE_RGB, currentAccent, Math.min(1, mote.tintMix + mote.excitement * 0.5))
        drawGlowParticle(mote.x, mote.y, mote.radius * (1 + mote.excitement * 0.35), rgb, baseAlpha)
      }

      const damping = Math.pow(0.08, dt)
      for (let i = sparks.length - 1; i >= 0; i -= 1) {
        const spark = sparks[i]
        spark.life += dt
        if (spark.life >= spark.maxLife) {
          sparks.splice(i, 1)
          continue
        }
        spark.vx *= damping
        spark.vy = spark.vy * damping - 12 * dt
        spark.x += spark.vx * dt
        spark.y += spark.vy * dt

        const progress = spark.life / spark.maxLife
        const fadeIn = Math.min(1, progress * 7)
        const fadeOut = Math.pow(1 - progress, 1.8)
        const alpha = fadeIn * fadeOut * 0.82
        const radius = spark.radius * (1 - progress * 0.35)
        const rgb = mixRgb(WHITE_RGB, currentAccent, spark.tintMix)
        drawGlowParticle(spark.x, spark.y, radius, rgb, alpha)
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
