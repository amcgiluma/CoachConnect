import { useEffect, useRef, useState, type CSSProperties, type KeyboardEvent } from 'react'
import { ArrowDown, ArrowRight, Pause, Play } from 'lucide-react'
import { useTranslation } from 'react-i18next'
import type { Category } from '../data'
import { getCategoryVisual } from '../lib/media'
import { getCategoryIcon } from './icons/trainingIcons'
import { Button } from './ui/button'
import './CategorySelector.css'

const rotationDelay = 6000
const wheelMedia = '(min-width: 600px) and (hover: hover)'

type CategorySelectorProps = {
  categories: Category[]
  initialCategoryId?: string
  onSelect: (category: Category) => void
}

export function CategorySelector({ categories, initialCategoryId, onSelect }: CategorySelectorProps) {
  const { t } = useTranslation()
  const [preview, setPreview] = useState({
    index: Math.max(0, categories.findIndex((item) => item.id === initialCategoryId)),
    direction: 0,
  })
  const [reducedMotion, setReducedMotion] = useState(() => window.matchMedia('(prefers-reduced-motion: reduce)').matches)
  const [playing, setPlaying] = useState(!initialCategoryId && !reducedMotion)
  const [visible, setVisible] = useState(!document.hidden)
  const [inView, setInView] = useState(true)
  const scene = useRef<HTMLDivElement>(null)
  const rail = useRef<HTMLDivElement>(null)
  const rotationButton = useRef<HTMLButtonElement>(null)
  const wheel = useRef({ time: -Infinity, direction: 0, distance: 0, moved: false })
  const active = categories[preview.index]
  const rotating = playing && !reducedMotion && visible && inView
  const showFeaturedPreview = import.meta.env.DEV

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
    }
  }, [])

  useEffect(() => {
    if (!rotating) return
    const timer = window.setInterval(() => {
      setPreview(({ index }) => ({ index: (index + 1) % categories.length, direction: 1 }))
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
    const element = scene.current
    if (!element) return
    const media = window.matchMedia(wheelMedia)
    function onWheel(event: WheelEvent) {
      if (!media.matches || event.ctrlKey || event.shiftKey || Math.abs(event.deltaX) >= Math.abs(event.deltaY)) return
      setPlaying(false)
      const direction = Math.sign(event.deltaY)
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
        gesture.moved = true
        setPreview({ index, direction })
        if (rail.current?.contains(document.activeElement)) {
          (rail.current.children[index] as HTMLButtonElement).focus({ preventScroll: true })
        }
      }
    }

    element.addEventListener('wheel', onWheel, { passive: false })
    return () => element.removeEventListener('wheel', onWheel)
  }, [categories.length, preview.index])

  function choose(index: number, direction = Math.sign(index - preview.index)) {
    setPlaying(false)
    if (index !== preview.index) setPreview({ index, direction })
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

  function stopOnInteraction(target: EventTarget) {
    if (target instanceof Node && !rotationButton.current?.contains(target)) setPlaying(false)
  }

  return (
    <section
      className="home-category-selector"
      aria-labelledby="home-category-question"
      onFocusCapture={(event) => stopOnInteraction(event.target)}
      onPointerDownCapture={(event) => stopOnInteraction(event.target)}
    >
      <div className="home-category-layout">
        <div className="home-category-rail">
          <h1 id="home-category-question">{t('home.question')}</h1>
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
                  className="home-category-option"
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

        <div className="home-category-scene" ref={scene} style={{ '--photo-offset': `${16 * preview.direction}px` } as CSSProperties}>
          {categories.map((item, index) => {
            const visual = getCategoryVisual(item.id)
            const selected = index === preview.index
            return (
              <picture
                className={`home-category-photo${selected ? ` is-selected ${preview.direction ? 'is-entering' : 'is-first'}` : ''}`}
                key={item.id}
                aria-hidden="true"
              >
                <source srcSet={visual.avif} type="image/avif" />
                <img
                  src={visual.webp}
                  alt=""
                  width={800}
                  height={600}
                  {...{ fetchpriority: selected ? 'high' : 'low' }}
                  decoding="async"
                  style={{ objectPosition: visual.objectPosition }}
                />
              </picture>
            )
          })}
          <div className="home-category-copy">
            <div aria-live={rotating ? 'off' : 'polite'} aria-atomic="true">
              <h2>{active.label}</h2>
              <p>{active.examples.join(', ')}</p>
            </div>
            <Button className="home-category-search" size="lg" type="button" onClick={() => onSelect(active)}>
              {t('home.search')} <ArrowRight aria-hidden="true" />
            </Button>
          </div>
        </div>

        <div className="home-category-controls">
          <span className="home-category-wheel-hint">{t('home.wheelHint')}</span>
          {!reducedMotion && (
            <button type="button" ref={rotationButton} className="home-category-rotate" onClick={() => setPlaying((current) => !current)}>
              {playing ? <Pause aria-hidden="true" /> : <Play aria-hidden="true" />}
              {t(playing ? 'home.pauseRotation' : 'home.resumeRotation')}
            </button>
          )}
          {showFeaturedPreview && (
            <a className="home-featured-link" href="#home-featured">
              {t('home.featured')} <ArrowDown aria-hidden="true" />
            </a>
          )}
        </div>

        {showFeaturedPreview && (
          <section className="home-featured" id="home-featured" aria-labelledby="home-featured-title">
            <h2 id="home-featured-title">{t('home.featured')}</h2>
            <p>{t('home.featuredPreview')}</p>
          </section>
        )}
      </div>
    </section>
  )
}
