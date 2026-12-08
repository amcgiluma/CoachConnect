import { useEffect, useRef, useState, type CSSProperties, type KeyboardEvent, type TouchEvent } from 'react'
import { ArrowDown, ArrowRight } from 'lucide-react'
import { useTranslation } from 'react-i18next'
import type { Category } from '../data'
import { categoryImageSize, getCategoryVisual } from '../lib/media'
import { getCategoryIcon } from './icons/trainingIcons'
import { ParticleField } from './ParticleField'
import { Button } from './ui/button'
import './CategorySelector.css'

const rotationDelay = 6000
const wheelMedia = '(min-width: 600px) and (hover: hover)'

type CategorySelectorProps = {
  categories: Category[]
  initialCategoryId?: string
  onSelect: (category: Category) => void
}

type PreviewState = {
  index: number
  previous: number
  direction: number
  stepId: number
}

export function CategorySelector({ categories, initialCategoryId, onSelect }: CategorySelectorProps) {
  const { t } = useTranslation()
  const [preview, setPreview] = useState<PreviewState>(() => ({
    index: Math.max(0, categories.findIndex((item) => item.id === initialCategoryId)),
    previous: -1,
    direction: 0,
    stepId: 0,
  }))
  const [reducedMotion, setReducedMotion] = useState(() => window.matchMedia('(prefers-reduced-motion: reduce)').matches)
  const [playing, setPlaying] = useState(!initialCategoryId && !reducedMotion)
  const [visible, setVisible] = useState(!document.hidden)
  const [inView, setInView] = useState(true)
  const [downwardCue, setDownwardCue] = useState(false)
  const scene = useRef<HTMLDivElement>(null)
  const backdrop = useRef<HTMLDivElement>(null)
  const rail = useRef<HTMLDivElement>(null)
  const wheel = useRef({ time: -Infinity, lastSwitch: -Infinity, direction: 0, distance: 0, moved: false })
  const lastPageScroll = useRef(-Infinity)
  const downPulseTimer = useRef<number | null>(null)
  const touchSwipe = useRef({ active: false, startX: 0, startY: 0, lastX: 0, locked: false, horizontal: false })
  const active = categories[preview.index]
  const rotating = playing && !reducedMotion && visible && inView
  const showFeaturedPreview = import.meta.env.DEV
  const isAtEnd = preview.index === categories.length - 1

  useEffect(() => {
    const media = window.matchMedia('(prefers-reduced-motion: reduce)')
    function updateMotion() {
      setReducedMotion(media.matches)
      if (media.matches) setPlaying(false)
    }
    function updateVisibility() {
      setVisible(!document.hidden)
    }

    media.addEventListener('change', updateMotion)
    document.addEventListener('visibilitychange', updateVisibility)
    const observer = scene.current && typeof IntersectionObserver !== 'undefined'
      ? new IntersectionObserver(([entry]) => setInView(entry.isIntersecting))
      : null
    if (scene.current) observer?.observe(scene.current)
    return () => {
      media.removeEventListener('change', updateMotion)
      document.removeEventListener('visibilitychange', updateVisibility)
      observer?.disconnect()
      if (downPulseTimer.current) window.clearTimeout(downPulseTimer.current)
    }
  }, [])

  useEffect(() => {
    if (!rotating) return
    const timer = window.setInterval(() => {
      setPreview((current) => ({
        index: (current.index + 1) % categories.length,
        previous: current.index,
        direction: 1,
        stepId: current.stepId + 1,
      }))
    }, rotationDelay)
    return () => window.clearInterval(timer)
  }, [categories.length, rotating])

  useEffect(() => {
    const strip = rail.current
    const item = strip?.children[preview.index]
    if (!strip || !item || strip.scrollWidth <= strip.clientWidth) return
    const bounds = strip.getBoundingClientRect()
    const selected = item.getBoundingClientRect()
    if (selected.left < bounds.left || selected.right > bounds.right) {
      strip.scrollBy({
        left: selected.left - bounds.left - (bounds.width - selected.width) / 2,
        behavior: reducedMotion ? 'auto' : 'smooth',
      })
    }
  }, [preview.index, reducedMotion])

  useEffect(() => {
    if (reducedMotion || !visible || !inView) return
    const element = scene.current
    const layer = backdrop.current
    if (!element || !layer) return
    const finePointer = window.matchMedia('(hover: hover) and (pointer: fine)')
    if (!finePointer.matches) return

    let targetX = 0
    let targetY = 0
    let currentX = 0
    let currentY = 0
    let lastClientY: number | null = null
    let rafId = 0

    function onMove(event: PointerEvent) {
      if (event.pointerType === 'touch') return
      const rect = element!.getBoundingClientRect()
      const relX = (event.clientX - rect.left) / Math.max(1, rect.width)
      const relY = (event.clientY - rect.top) / Math.max(1, rect.height)
      const nx = (relX - 0.5) * 2
      const ny = (relY - 0.5) * 2
      targetX = Math.max(-1, Math.min(1, nx)) * -15
      targetY = Math.max(-1, Math.min(1, ny)) * -11

      // Reactively update ambient light focus & downward feedback when moving cursor downward
      layer!.style.setProperty('--light-x', `${Math.round(Math.max(10, Math.min(92, relX * 100)))}%`)
      layer!.style.setProperty('--light-y', `${Math.round(Math.max(10, Math.min(90, relY * 100)))}%`)

      const dy = lastClientY === null ? 0 : event.clientY - lastClientY
      lastClientY = event.clientY
      if (relY > 0.7 || dy > 16) {
        setDownwardCue(true)
        if (downPulseTimer.current) window.clearTimeout(downPulseTimer.current)
        downPulseTimer.current = window.setTimeout(() => setDownwardCue(false), 1100)
      }
    }

    function onLeave() {
      targetX = 0
      targetY = 0
      lastClientY = null
      setDownwardCue(false)
    }

    function tick() {
      currentX += (targetX - currentX) * 0.065
      currentY += (targetY - currentY) * 0.065
      layer!.style.setProperty('--parallax-x', `${currentX.toFixed(2)}px`)
      layer!.style.setProperty('--parallax-y', `${currentY.toFixed(2)}px`)
      rafId = window.requestAnimationFrame(tick)
    }

    element.addEventListener('pointermove', onMove, { passive: true })
    element.addEventListener('pointerleave', onLeave)
    rafId = window.requestAnimationFrame(tick)
    return () => {
      window.cancelAnimationFrame(rafId)
      element.removeEventListener('pointermove', onMove)
      element.removeEventListener('pointerleave', onLeave)
      layer.style.setProperty('--parallax-x', '0px')
      layer.style.setProperty('--parallax-y', '0px')
    }
  }, [inView, reducedMotion, visible])

  useEffect(() => {
    const element = scene.current
    if (!element) return
    const media = window.matchMedia(wheelMedia)
    function onScroll() {
      if (window.scrollY > 2) lastPageScroll.current = performance.now()
    }
    function onWheel(event: WheelEvent) {
      if (!media.matches || event.ctrlKey || event.shiftKey || Math.abs(event.deltaX) >= Math.abs(event.deltaY)) return
      if (window.scrollY > 2) {
        lastPageScroll.current = performance.now()
        return
      }
      setPlaying(false)
      const direction = Math.sign(event.deltaY)
      if (direction < 0 && performance.now() - lastPageScroll.current < 180) {
        event.preventDefault()
        return
      }
      if (direction > 0) {
        setDownwardCue(true)
        if (downPulseTimer.current) window.clearTimeout(downPulseTimer.current)
        downPulseTimer.current = window.setTimeout(() => setDownwardCue(false), 1200)
      }
      const gesture = wheel.current
      if (event.timeStamp - gesture.time > 140 || gesture.direction !== direction) {
        gesture.distance = 0
        gesture.moved = false
      }
      gesture.time = event.timeStamp
      gesture.direction = direction

      const index = preview.index + direction
      if (!gesture.moved && (index < 0 || index >= categories.length)) return
      event.preventDefault()
      if (gesture.moved) return

      const scale = event.deltaMode === 1 ? 16 : event.deltaMode === 2 ? window.innerHeight : 1
      gesture.distance += Math.abs(event.deltaY) * scale
      if (gesture.distance >= 36) {
        if (event.timeStamp - gesture.lastSwitch < 260) return
        gesture.moved = true
        gesture.lastSwitch = event.timeStamp
        setPreview((current) => ({
          index,
          previous: current.index,
          direction,
          stepId: current.stepId + 1,
        }))
        if (rail.current?.contains(document.activeElement)) {
          (rail.current.children[index] as HTMLButtonElement).focus({ preventScroll: true })
        }
      }
    }

    window.addEventListener('scroll', onScroll, { passive: true })
    element.addEventListener('wheel', onWheel, { passive: false })
    return () => {
      window.removeEventListener('scroll', onScroll)
      element.removeEventListener('wheel', onWheel)
    }
  }, [categories.length, preview.index])

  function choose(index: number, direction = Math.sign(index - preview.index)) {
    setPlaying(false)
    if (index !== preview.index) {
      setPreview((current) => ({
        index,
        previous: current.index,
        direction: direction || 1,
        stepId: current.stepId + 1,
      }))
    }
  }

  function handleCategoryKeys(event: KeyboardEvent<HTMLDivElement>) {
    const options = Array.from(event.currentTarget.querySelectorAll<HTMLButtonElement>('button'))
    const index = options.indexOf(event.target as HTMLButtonElement)
    if (index < 0) return
    const direction = event.key === 'ArrowUp' || event.key === 'ArrowLeft' ? -1 : 1
    let next = (index + direction + categories.length) % categories.length
    if (event.key === 'Home') next = 0
    else if (event.key === 'End') next = categories.length - 1
    else if (!['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight'].includes(event.key)) return
    event.preventDefault()
    choose(next, event.key === 'Home' ? -1 : direction)
    options[next].focus({ preventScroll: true })
  }

  function handleTouchStart(event: TouchEvent<HTMLDivElement>) {
    if (event.touches.length !== 1) return
    // Keep horizontal scrolling inside the category strip completely independent
    if (rail.current?.contains(event.target as Node)) {
      touchSwipe.current.active = false
      return
    }
    const touch = event.touches[0]
    touchSwipe.current = {
      active: true,
      startX: touch.clientX,
      startY: touch.clientY,
      lastX: touch.clientX,
      locked: false,
      horizontal: false,
    }
  }

  function handleTouchMove(event: TouchEvent<HTMLDivElement>) {
    const state = touchSwipe.current
    if (!state.active || event.touches.length !== 1) return
    const touch = event.touches[0]
    const dx = touch.clientX - state.startX
    const dy = touch.clientY - state.startY
    state.lastX = touch.clientX

    if (!state.locked && (Math.abs(dx) > 12 || Math.abs(dy) > 12)) {
      state.locked = true
      state.horizontal = Math.abs(dx) > Math.abs(dy) * 1.15
    }

    if (state.horizontal && backdrop.current && !reducedMotion) {
      const clamped = Math.max(-34, Math.min(34, dx * 0.25))
      backdrop.current.style.setProperty('--swipe-x', `${clamped.toFixed(1)}px`)
    }
  }

  function handleTouchEnd() {
    const state = touchSwipe.current
    if (backdrop.current) backdrop.current.style.setProperty('--swipe-x', '0px')
    if (!state.active) return
    state.active = false
    if (!state.horizontal) return

    const dx = state.lastX - state.startX
    if (Math.abs(dx) < 42) return
    const direction = dx < 0 ? 1 : -1
    const nextIndex = (preview.index + direction + categories.length) % categories.length
    choose(nextIndex, direction)
  }

  const cueLit = downwardCue || isAtEnd

  return (
    <section
      className={`home-category-selector accent-${active.accent}`}
      aria-labelledby="home-category-question"
      onFocusCapture={() => setPlaying(false)}
      onPointerDownCapture={() => setPlaying(false)}
    >
      <div
        className={`home-category-scene${cueLit ? ' is-downward-active' : ''}`}
        ref={scene}
        onTouchStart={handleTouchStart}
        onTouchMove={handleTouchMove}
        onTouchEnd={handleTouchEnd}
        onTouchCancel={handleTouchEnd}
        style={{
          '--photo-offset': `${16 * preview.direction}px`,
          '--step-dir': `${preview.direction || 1}`,
          '--rotation-duration': `${rotationDelay}ms`,
        } as CSSProperties}
      >
        <div className="home-category-backdrop" ref={backdrop} aria-hidden="true">
          <div className="home-category-ambient" />
          <div className="home-category-photos">
            {categories.map((item, index) => {
              const visual = getCategoryVisual(item.id)
              const selected = index === preview.index
              const previous = index === preview.previous && preview.previous !== preview.index
              const stateClass = selected
                ? `is-selected ${preview.direction ? 'is-entering' : 'is-first'}`
                : previous
                  ? 'is-previous'
                  : ''
              return (
                <picture
                  className={`home-category-photo${stateClass ? ` ${stateClass}` : ''}`}
                  key={item.id}
                >
                  <source srcSet={visual.avif} type="image/avif" />
                  <img
                    src={visual.webp}
                    alt=""
                    {...categoryImageSize}
                    {...{ fetchpriority: selected ? 'high' : 'auto' }}
                    decoding="sync"
                    style={{ objectPosition: visual.objectPosition }}
                  />
                </picture>
              )
            })}
          </div>
          <div className="home-category-vignette" />
          <div className="home-category-grain" />
        </div>

        <ParticleField
          accent={active.accent}
          active={visible && inView}
          reducedMotion={reducedMotion}
          stepId={preview.stepId}
          direction={preview.direction}
        />
        <div className="home-curtain" aria-hidden="true" />
        <div className="home-downward-horizon" aria-hidden="true" />

        <div className="home-category-layout">
          <div className="home-category-rail">
            <div className="home-category-rail-head">
              <h1 id="home-category-question">{t('home.question')}</h1>
              <span className="home-category-counter" aria-hidden="true">
                <b>{String(preview.index + 1).padStart(2, '0')}</b>
                <span>/{String(categories.length).padStart(2, '0')}</span>
              </span>
            </div>
            <div
              className="home-category-list"
              ref={rail}
              role="radiogroup"
              aria-labelledby="home-category-question"
              onKeyDown={handleCategoryKeys}
            >
              {categories.map((item, index) => {
                const Icon = getCategoryIcon(item.id)
                const selected = index === preview.index
                return (
                  <button
                    className={`home-category-option${selected && rotating ? ' is-rotating' : ''}`}
                    type="button"
                    key={item.id}
                    role="radio"
                    aria-checked={selected}
                    tabIndex={selected ? 0 : -1}
                    onClick={() => choose(index)}
                  >
                    <Icon aria-hidden="true" />
                    <span>{item.label}</span>
                  </button>
                )
              })}
            </div>
          </div>

          <div className="home-category-stage">
            <div className="home-category-copy">
              <div
                key={active.id}
                className="home-category-copy-body"
                aria-live={rotating ? 'off' : 'polite'}
                aria-atomic="true"
              >
                <span className="home-category-kicker">{active.kicker}</span>
                <h2>{active.label}</h2>
                <p>{active.examples.join(' · ')}</p>
              </div>
              <div className="home-category-actions">
                <Button className="home-category-search" size="lg" type="button" onClick={() => onSelect(active)}>
                  <span>{t('home.search')}</span>
                  <ArrowRight aria-hidden="true" />
                </Button>
                <span className="home-category-meta">{t('home.meta')}</span>
              </div>
            </div>
            <div className="home-mobile-dots" aria-hidden="true">
              {categories.map((item, index) => (
                <span key={item.id} className={index === preview.index ? 'is-active' : ''} />
              ))}
            </div>
          </div>
        </div>

        {showFeaturedPreview && (
          <a className={`home-featured-cue${cueLit ? ' is-lit' : ''}`} href="#home-featured">
            <span className="home-featured-cue-line" aria-hidden="true" />
            <span>{t('home.featured')}</span>
            <ArrowDown aria-hidden="true" />
          </a>
        )}
      </div>

      {showFeaturedPreview && (
        <section className="home-featured" id="home-featured" aria-labelledby="home-featured-title">
          <div className="home-featured-inner">
            <h2 id="home-featured-title">{t('home.featured')}</h2>
            <p>{t('home.featuredPreview')}</p>
          </div>
        </section>
      )}
    </section>
  )
}
