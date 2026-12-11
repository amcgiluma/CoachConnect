import { useEffect, useRef, useState } from 'react'
import { Link } from 'react-router'
import { ArrowRight, MapPin, Video } from 'lucide-react'
import { useTranslation } from 'react-i18next'
import { api } from '../lib/api'
import { CoachAvatar } from './CoachAvatar'
import { getTrainingIcon } from './icons/trainingIcons'

type ShowcaseKind = 'featured' | 'rising'
type Placement = {
  kind: ShowcaseKind
  coach_id: string
  name: string
  avatar_url?: string
  city?: string
  service_id: string
  service_name: string
  mode: string
  discipline: string
  icon_key?: string
}

type ShowcaseResult = {
  items: Placement[]
  session: string
  status: 'loading' | 'ready' | 'error'
}

const pendingShowcases: ShowcaseResult = { items: [], session: '', status: 'loading' }
const scope = (userId?: string) => 'coachconnect:showcases:' + (userId || 'guest')

export function rememberShowcaseContext(answers: Record<string, string>, userId?: string) {
  const params = new URLSearchParams()
  const city = answers.city?.trim()
  if (city && !city.startsWith('Cualquier')) params.set('city', city)
  if (answers.category) params.set('category', answers.category)
  try {
    const key = scope(userId)
    const previous = new URLSearchParams(sessionStorage.getItem(key + ':context') || '')
    const cityChanged = (previous.get('city') ?? '').trim().toLowerCase() !== (params.get('city') ?? '').toLowerCase()
    const categoryChanged = previous.get('category') !== params.get('category')
    if (cityChanged || categoryChanged) sessionStorage.removeItem(key)
    sessionStorage.setItem(key + ':context', params.toString())
  } catch { /* Optional context. */ }
}

export function useHomeShowcases(userId: string | undefined, loading: boolean) {
  const [result, setResult] = useState<ShowcaseResult & { owner?: string }>(pendingShowcases)
  useEffect(() => {
    if (loading) return
    const controller = new AbortController()
    async function load() {
      const key = scope(userId)
      let session: string = crypto.randomUUID()
      let params = new URLSearchParams()
      try {
        session = sessionStorage.getItem(key) || session
        sessionStorage.setItem(key, session)
        params = new URLSearchParams(sessionStorage.getItem(key + ':context') || '')
      } catch { /* The current view still works without storage. */ }
      if (!params.has('city') && userId) {
        const profile = await api<{ city?: string }>('/api/v1/me', { signal: controller.signal }).catch(() => null)
        if (profile?.city) params.set('city', profile.city)
      }
      params.set('session_seed', session)
      const data = await api<{ items: Placement[] }>('/api/v1/home/showcases?' + params, {
        authenticated: false, cache: 'no-store', signal: controller.signal,
      })
      if (!Array.isArray(data?.items)) throw new Error('Invalid showcases response')
      if (!controller.signal.aborted) setResult({ items: data.items, session, status: 'ready', owner: userId })
    }
    void load().catch(() => {
      if (!controller.signal.aborted) setResult({ items: [], session: '', status: 'error', owner: userId })
    })
    return () => controller.abort()
  }, [userId, loading])
  return !loading && userId === result.owner ? result : pendingShowcases
}

function ShowcaseCard({ item, session, offset }: { item: Placement; session: string; offset: number }) {
  const tile = useRef<HTMLLIElement>(null)
  const link = useRef<HTMLAnchorElement>(null)
  const arrival = useRef<Animation | null>(null)
  const revealed = useRef(false)
  const { t } = useTranslation()
  const { kind, coach_id } = item
  function track(event: 'profile_click' | 'impression') {
    void api('/api/v1/home/showcases/events', {
      method: 'POST', authenticated: false, keepalive: true,
      body: JSON.stringify({ event, kind, coach_id, session_key: session }),
    }).catch(() => undefined)
  }
  useEffect(() => {
    const element = tile.current
    if (!element || typeof IntersectionObserver === 'undefined') return
    const motion = window.matchMedia('(prefers-reduced-motion: reduce)')
    const observer = new IntersectionObserver(([entry]) => {
      if (!entry.isIntersecting || document.hidden) return
      if (!revealed.current) {
        revealed.current = true
        if (!motion.matches && !link.current?.matches(':focus-within')) {
          arrival.current = link.current?.animate?.(
            [{ opacity: 0, transform: 'translateX(16px)' }, { opacity: 1, transform: 'none' }],
            { duration: 620, delay: offset, easing: 'cubic-bezier(0.16, 1, 0.3, 1)', fill: 'backwards' },
          ) ?? null
        }
      }
      if (entry.intersectionRatio >= 0.5) {
        track('impression')
        observer.disconnect()
      }
    }, { threshold: [0, 0.5] })
    const cancelMotion = () => arrival.current?.cancel()
    observer.observe(element)
    motion.addEventListener('change', cancelMotion)
    return () => {
      observer.disconnect()
      motion.removeEventListener('change', cancelMotion)
      cancelMotion()
    }
  }, [kind, coach_id, session, offset])
  const Icon = getTrainingIcon(item.service_name, item.discipline, item.icon_key)
  const online = item.mode === 'online'
  const PlaceIcon = online ? Video : MapPin
  const params = new URLSearchParams({ training: item.service_id, source: 'home_' + kind, session })
  const initials = item.name.trim().split(/\s+/).slice(0, 2).map(word => word[0]).join('')
  return (
    <li ref={tile}>
      <Link
        className="showcase-card"
        ref={link}
        to={'/entrenadores/' + coach_id + '?' + params}
        onClick={() => track('profile_click')}
        onFocus={() => { revealed.current = true; arrival.current?.cancel() }}
      >
        <div className="showcase-portrait" aria-hidden="true">
          <CoachAvatar coach={{ name: item.name, initials, avatarUrl: item.avatar_url }} />
        </div>
        <div className="showcase-card-body">
          <strong>{item.name}</strong>
          <span><Icon aria-hidden="true" />{item.service_name}</span>
          {(online || item.city) && <small><PlaceIcon aria-hidden="true" />{online ? t('home.onlineMode') : item.city}</small>}
        </div>
        <ArrowRight className="showcase-open" aria-hidden="true" />
      </Link>
    </li>
  )
}

export function HomeShowcases({ items, session, status }: ShowcaseResult) {
  const { t } = useTranslation()
  return <div className="home-featured" id="home-featured" tabIndex={-1}>
    {items.length === 0 && (
      <section className="home-featured-inner home-featured-empty" aria-labelledby="home-featured-title">
        <h2 id="home-featured-title">{t('home.featured')}</h2>
        <p role="status">{t(`home.showcaseStatus.${status}`)}</p>
      </section>
    )}
    {(['featured', 'rising'] as const).map(kind => {
      const group = items.filter(item => item.kind === kind)
      if (!group.length) return null
      return <section className="home-featured-inner" key={kind} aria-labelledby={'home-' + kind + '-title'}>
        <h2 id={'home-' + kind + '-title'}>{t('home.' + kind)}</h2>
        <ul className="showcase-cards" role="list">
          {group.map(item => (
            <ShowcaseCard key={item.coach_id} item={item} session={session} offset={kind === 'rising' ? 70 : 0} />
          ))}
        </ul>
      </section>
    })}
  </div>
}
