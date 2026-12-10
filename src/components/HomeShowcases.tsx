import { useEffect, useRef, useState } from 'react'
import { Link } from 'react-router'
import { ArrowUpRight, MapPin, Video } from 'lucide-react'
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

const scope = (userId?: string) => 'coachconnect:showcases:' + (userId || 'guest')

export function rememberShowcaseContext(answers: Record<string, string>, userId?: string) {
  const params = new URLSearchParams()
  if (answers.city && !answers.city.startsWith('Cualquier')) params.set('city', answers.city)
  if (answers.category) params.set('category', answers.category)
  try { sessionStorage.setItem(scope(userId) + ':context', params.toString()) } catch { /* Optional context. */ }
}

export function useHomeShowcases(userId: string | undefined, loading: boolean) {
  const [result, setResult] = useState<{ items: Placement[]; session: string; owner?: string }>({ items: [], session: '' })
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
      if (!controller.signal.aborted) setResult({ items: Array.isArray(data?.items) ? data.items : [], session, owner: userId })
    }
    void load().catch(() => { if (!controller.signal.aborted) setResult({ items: [], session: '', owner: userId }) })
    return () => controller.abort()
  }, [userId, loading])
  return userId === result.owner ? result : { items: [], session: '' }
}

function ShowcaseCard({ item, session }: { item: Placement; session: string }) {
  const link = useRef<HTMLAnchorElement>(null)
  const { t } = useTranslation()
  const { kind, coach_id } = item
  function track(event: 'profile_click' | 'impression') {
    void api('/api/v1/home/showcases/events', {
      method: 'POST', authenticated: false, keepalive: true,
      body: JSON.stringify({ event, kind, coach_id, session_key: session }),
    }).catch(() => undefined)
  }
  useEffect(() => {
    if (!link.current || typeof IntersectionObserver === 'undefined') return
    const observer = new IntersectionObserver(([entry]) => {
      if (entry.isIntersecting && entry.intersectionRatio >= 0.5 && !document.hidden) {
        track('impression')
        observer.disconnect()
      }
    }, { threshold: 0.5 })
    observer.observe(link.current)
    return () => observer.disconnect()
  }, [kind, coach_id, session])
  const Icon = getTrainingIcon(item.service_name, item.discipline, item.icon_key)
  const online = item.mode === 'online'
  const PlaceIcon = online ? Video : MapPin
  const params = new URLSearchParams({ training: item.service_id, source: 'home_' + kind, session })
  const initials = item.name.trim().split(/\s+/).slice(0, 2).map(word => word[0]).join('')
  return <Link className="showcase-card" ref={link} to={'/entrenadores/' + coach_id + '?' + params} onClick={() => track('profile_click')}>
    <CoachAvatar coach={{ name: item.name, initials, avatarUrl: item.avatar_url }} />
    <div className="showcase-card-body">
      <strong>{item.name}</strong>
      <span><Icon aria-hidden="true" />{item.service_name}</span>
      {(online || item.city) && <small><PlaceIcon aria-hidden="true" />{online ? t('home.onlineMode') : item.city}</small>}
    </div>
    <ArrowUpRight className="showcase-open" aria-hidden="true" />
  </Link>
}

export function HomeShowcases({ items, session }: { items: Placement[]; session: string }) {
  const { t } = useTranslation()
  const paired = items.length === 2 && items[0].kind !== items[1].kind
  return <div className={'home-featured' + (paired ? ' home-featured-pair' : '')} id="home-featured">
    {(['featured', 'rising'] as const).map(kind => {
      const group = items.filter(item => item.kind === kind)
      if (!group.length) return null
      return <section className="home-featured-inner" key={kind} aria-labelledby={'home-' + kind + '-title'}>
        <h2 id={'home-' + kind + '-title'}>{t('home.' + kind)}</h2>
        <div className="showcase-cards">{group.map(item => <ShowcaseCard key={item.coach_id} item={item} session={session} />)}</div>
      </section>
    })}
  </div>
}
