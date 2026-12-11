import { useEffect, useRef, useState } from 'react'
import { Link } from 'react-router-dom'
import { ArrowRight, Award, BarChart3, Check, Lightbulb, LoaderCircle, Lock, Sparkles, Vote, Wallet } from 'lucide-react'
import { euroPrice } from '../data'
import { api } from '../lib/api'
import { getCatalogIcon } from './icons/iconCatalog'
import './CoachRecognitionPanel.css'
import './ClientRewards.css'

export type ClientTier = 'standard' | 'bronze' | 'silver' | 'gold' | 'platinum'

export const clientTierLabels: Record<ClientTier, string> = {
  standard: 'Estándar',
  bronze: 'Bronce',
  silver: 'Plata',
  gold: 'Oro',
  platinum: 'Platino',
}

type RewardsData = {
  tier: ClientTier
  balance_cents: number
  attended_sessions: number
  qualifying_review_count: number
  review_milestone: number
  session_milestones: Array<{
    sessions: number
    earned_credit_cents: number | null
    configured_credit_cents: number
  }>
}

let rewardsRequest: { userId: string; expiresAt: number; promise: Promise<RewardsData>; data?: RewardsData } | undefined

export function prefetchClientRewards(userId: string) {
  if (rewardsRequest?.userId === userId && rewardsRequest.expiresAt > Date.now()) return rewardsRequest.promise

  const promise = api<RewardsData>('/api/v1/loyalty', { cache: 'no-store' }).then(data => {
    if (rewardsRequest?.promise === promise) rewardsRequest.data = data
    return data
  }).catch(error => {
    if (rewardsRequest?.promise === promise) rewardsRequest = undefined
    throw error
  })
  rewardsRequest = { userId, expiresAt: Date.now() + 10_000, promise }
  return promise
}

export function clearClientRewardsCache() {
  rewardsRequest = undefined
}

type RewardStep = {
  threshold: number
  label: string
  icon: string
  tone?: ClientTier
  credit: number
  reached: boolean
  benefit?: string
  actionTo?: string
  actionLabel?: string
}

const tierIcons: Record<ClientTier, string> = {
  standard: 'badge-check',
  bronze: 'medal',
  silver: 'award',
  gold: 'trophy',
  platinum: 'crown',
}

const sessionTiers: Record<number, ClientTier | undefined> = { 10: 'bronze', 25: 'silver', 50: 'gold', 100: 'platinum' }

const reviewSteps = [
  {
    threshold: 1,
    label: 'Primera aportación',
    icon: 'star',
    credit: 0,
    benefit: 'Estadísticas personales avanzadas (horas, gráficas, récords y rachas)',
    actionTo: '/cuenta/estadisticas',
    actionLabel: 'Abrir estadísticas',
  },
  {
    threshold: 5,
    label: 'Colaborador',
    icon: 'handshake',
    credit: 0,
    benefit: 'Votaciones de próximas funcionalidades (voto ×1)',
    actionTo: '/cuenta/votaciones',
    actionLabel: 'Ir a votaciones',
  },
  { threshold: 10, label: 'Colaborador activo', icon: 'gift', credit: 500 },
  {
    threshold: 15,
    label: 'Colaborador destacado',
    icon: 'ribbon',
    credit: 0,
    benefit: 'CoachConnect Wrapped, comparativas, informes y voto ×1,5',
    actionTo: '/cuenta/estadisticas',
    actionLabel: 'Ver Wrapped e informes',
  },
  {
    threshold: 25,
    label: 'Embajador',
    icon: 'award',
    credit: 1000,
    benefit: 'Voto ponderado ×2 en votaciones comunitarias',
    actionTo: '/cuenta/votaciones',
    actionLabel: 'Ir a votaciones',
  },
  { threshold: 50, label: 'Embajador veterano', icon: 'medal', credit: 1500 },
  {
    threshold: 75,
    label: 'Embajador de élite',
    icon: 'gem',
    credit: 0,
    benefit: 'Enviar propuestas de funcionalidades para futuras votaciones',
    actionTo: '/cuenta/votaciones',
    actionLabel: 'Proponer funcionalidad',
  },
  { threshold: 100, label: 'Leyenda de la comunidad', icon: 'crown', credit: 2500, benefit: 'Distinción permanente' },
]

function RewardTrack({ kind, count, steps }: { kind: 'sessions' | 'reviews'; count: number; steps: RewardStep[] }) {
  const [picked, setPicked] = useState<number | null>(null)
  const detail = useRef<HTMLDivElement>(null)
  const sessions = kind === 'sessions'
  const title = sessions ? 'Sesiones asistidas' : 'Reseñas verificadas'
  const subtitle = sessions
    ? 'Premios directos en saldo promocional al acumular asistencia confirmada.'
    : 'Desbloquea estadísticas, votaciones ponderadas, propuestas y saldo extra.'
  const unit = sessions ? 'sesiones' : 'reseñas'
  const singular = sessions ? 'sesión' : 'reseña'
  const next = steps.find(step => !step.reached)
  const selected = picked ?? next?.threshold ?? steps.at(-1)?.threshold
  const detailId = `reward-${kind}-detail`

  useEffect(() => {
    if (picked !== null) detail.current?.scrollIntoView?.({ block: 'nearest' })
  }, [picked])

  const upperIndex = steps.findIndex(step => step.threshold > count)
  let progress = 100
  if (upperIndex === 0) progress = 0
  if (upperIndex > 0) {
    const lower = steps[upperIndex - 1].threshold
    const fraction = (count - lower) / (steps[upperIndex].threshold - lower)
    progress = ((upperIndex - 1 + fraction) / (steps.length - 1)) * 100
  }

  return (
    <section className={`rec-timeline-block reward-track reward-track-${kind}`} aria-labelledby={`reward-${kind}-title`}>
      <header className="reward-track-heading">
        <div>
          <h3 id={`reward-${kind}-title`}>{title}</h3>
          <p className="reward-track-sub">{subtitle}</p>
        </div>
        <span className="reward-track-pill" aria-label={`${count} ${count === 1 ? singular : unit}`}>
          {count} {count === 1 ? singular : unit}
        </span>
      </header>
      <div className="rec-timeline-track-wrap">
        <div className="rec-timeline-rail" aria-hidden="true">
          <span className="rec-timeline-fill" style={{ width: `${progress}%` }} />
        </div>
        <ol className="rec-timeline-nodes reward-track-nodes" role="list">
          {steps.map(step => {
            const Icon = getCatalogIcon(step.icon, Award)
            const isNext = step === next
            const active = step.threshold === selected
            const amount = step.credit > 0 ? euroPrice.format(step.credit / 100) : null
            const left = step.threshold - count
            const status = step.reached ? 'Alcanzado' : isNext ? 'Próximo hito' : 'Pendiente'
            const goal = `${step.threshold} ${step.threshold === 1 ? singular : unit}`
            const name = step.label === goal ? goal : `${step.label}, ${goal}`

            return (
              <li key={step.threshold} role="listitem" className={`reward-step${step.reached ? ' is-reached' : ''}`}>
                <button
                  type="button"
                  className={`rec-node reward-node${isNext ? ' is-current' : ''}${step.reached ? ' is-reached' : ''}${active ? ' is-inspected' : ''}`}
                  data-tone={step.tone}
                  aria-label={`${name}, ${status}${amount ? ', ' + amount : ''}`}
                  aria-pressed={active}
                  aria-describedby={active ? detailId : undefined}
                  onClick={() => setPicked(step.threshold)}
                >
                  <span className="rec-node-crest reward-node-crest" aria-hidden="true">
                    <Icon />
                    {step.reached && <Check className="reward-reached-check" />}
                  </span>
                  <span className="reward-node-copy">
                    <span className="rec-node-label">{step.threshold}</span>
                    {(!sessions || step.tone) && <span className="reward-node-name">
                      {step.tone ? clientTierLabels[step.tone] : step.label}
                    </span>}
                    {amount && <span className="rec-node-fee">+{amount}</span>}
                  </span>
                </button>
                {active && <div id={detailId} ref={detail} className="rec-timeline-inspector reward-inspector">
                  <div className="reward-inspector-copy">
                    <strong>{step.label}</strong>
                    {amount && <span className="reward-credit">+{amount} de saldo</span>}
                    {step.benefit && <span>{step.benefit}</span>}
                  </div>
                  <div className="reward-inspector-actions">
                    <span className={`reward-step-status${step.reached || isNext ? ' is-emphasized' : ''}`}>
                      {step.reached ? <Check aria-hidden="true" /> : <Lock aria-hidden="true" />}
                      {step.reached || !isNext || left <= 0 ? status : `${left === 1 ? 'Falta' : 'Faltan'} ${left} ${left === 1 ? singular : unit}`}
                    </span>
                    {step.actionTo && step.actionLabel && (
                      <Link className="reward-inspector-cta" to={step.actionTo}>
                        {step.actionLabel} <ArrowRight aria-hidden="true" />
                      </Link>
                    )}
                  </div>
                </div>}
              </li>
            )
          })}
        </ol>
      </div>
    </section>
  )
}

export function ClientRewards({ userId }: { userId: string }) {
  const [data, setData] = useState<RewardsData | null>(() =>
    rewardsRequest?.userId === userId && rewardsRequest.expiresAt > Date.now() ? rewardsRequest.data ?? null : null,
  )
  const [failed, setFailed] = useState(false)
  const [attempt, setAttempt] = useState(0)

  useEffect(() => {
    let active = true
    void prefetchClientRewards(userId)
      .then(rewards => { if (active) setData(rewards) })
      .catch(() => { if (active) setFailed(true) })
    return () => { active = false }
  }, [attempt, userId])

  const TierIcon = data ? getCatalogIcon(tierIcons[data.tier], Award) : null
  const sessionSteps: RewardStep[] = data ? [
    { threshold: 0, label: 'Nivel Estándar', icon: tierIcons.standard, tone: 'standard', credit: 0, reached: true },
    ...data.session_milestones.map(milestone => {
      const tone = sessionTiers[milestone.sessions]
      const reached = milestone.earned_credit_cents !== null || data.attended_sessions >= milestone.sessions
      return {
        threshold: milestone.sessions,
        label: tone ? `Nivel ${clientTierLabels[tone]}` : `${milestone.sessions} sesiones`,
        tone,
        icon: tone ? tierIcons[tone] : 'crown',
        credit: reached ? milestone.earned_credit_cents ?? 0 : milestone.configured_credit_cents,
        reached,
      }
    }),
  ] : []

  const voteWeight = !data ? 0 : data.review_milestone >= 25 ? 2 : data.review_milestone >= 15 ? 1.5 : data.review_milestone >= 5 ? 1 : 0
  const statsTierLabel = !data
    ? ''
    : data.review_milestone >= 15
      ? 'Wrapped e informes activos'
      : data.review_milestone >= 1
        ? 'Estadísticas avanzadas activas'
        : 'Nivel base · 1 reseña para avanzadas'

  return (
    <section className="rec-panel client-rewards" aria-labelledby="client-rewards-title">
      <header className="rec-head">
        <div>
          <h2 id="client-rewards-title" className="form-title">Recompensas</h2>
          <p className="reward-head-copy">
            Tu saldo promocional, niveles permanentes por sesiones y ventajas desbloqueadas con tus reseñas verificadas.
          </p>
        </div>
      </header>
      {!data && (failed
        ? <div className="rec-loading reward-load">
          <p role="alert">No se pudieron cargar tus recompensas.</p>
          <button type="button" className="login-button" onClick={() => {
            setFailed(false)
            setAttempt(attempt + 1)
          }}>Reintentar</button>
        </div>
        : <div className="rec-loading reward-load" role="status"><LoaderCircle className="spin" aria-hidden="true" />Cargando recompensas…</div>
      )}
      {data && TierIcon && <>
        <div className="reward-hero">
          <div className="reward-hero-identity">
            <span className="reward-emblem" data-tone={data.tier} aria-hidden="true"><TierIcon /></span>
            <div>
              <span className="reward-hero-eyebrow">Nivel permanente</span>
              <strong className="reward-hero-tier">{clientTierLabels[data.tier]}</strong>
              <span className="reward-hero-meta">
                {data.attended_sessions} {data.attended_sessions === 1 ? 'sesión asistida' : 'sesiones asistidas'} · {data.qualifying_review_count} {data.qualifying_review_count === 1 ? 'reseña verificada' : 'reseñas verificadas'}
              </span>
            </div>
          </div>
          <div className="reward-balance">
            <span><Wallet aria-hidden="true" /> Saldo promocional</span>
            <strong>{euroPrice.format(data.balance_cents / 100)}</strong>
            <small>{data.balance_cents > 0 ? 'Se aplica al reservar tu próxima sesión' : 'Acumula sesiones o reseñas para ganar saldo'}</small>
          </div>
        </div>

        <div className="reward-unlocks-grid" aria-label="Accesos a ventajas desbloqueables">
          <Link className={`reward-unlock-card${data.review_milestone >= 1 ? ' is-active' : ''}`} to="/cuenta/estadisticas">
            <div className="reward-unlock-top">
              <span className="reward-unlock-icon" aria-hidden="true"><BarChart3 /></span>
              <span className={`reward-unlock-pill${data.review_milestone >= 1 ? ' is-unlocked' : ''}`}>
                {data.review_milestone >= 15 ? <><Sparkles aria-hidden="true" /> Nivel máximo</> : data.review_milestone >= 1 ? <><Check aria-hidden="true" /> Desbloqueado</> : 'Nivel base'}
              </span>
            </div>
            <strong>Estadísticas y Wrapped</strong>
            <p>{statsTierLabel}</p>
            <span className="reward-unlock-cta">Ver mis estadísticas <ArrowRight aria-hidden="true" /></span>
          </Link>

          <Link className={`reward-unlock-card${voteWeight > 0 ? ' is-active' : ''}`} to="/cuenta/votaciones">
            <div className="reward-unlock-top">
              <span className="reward-unlock-icon" aria-hidden="true"><Vote /></span>
              <span className={`reward-unlock-pill${voteWeight > 0 ? ' is-unlocked' : ''}`}>
                {voteWeight > 0 ? <><Check aria-hidden="true" /> Voto ×{String(voteWeight).replace('.', ',')}</> : <><Lock aria-hidden="true" /> Desde 5 reseñas</>}
              </span>
            </div>
            <strong>Votaciones de la comunidad</strong>
            <p>
              {voteWeight > 0
                ? 'Vota qué nuevas funcionalidades priorizamos y sigue los resultados en directo.'
                : 'Consulta las rondas abiertas en modo lectura y desbloquea tu voto con 5 reseñas.'}
            </p>
            <span className="reward-unlock-cta">Ir a votaciones <ArrowRight aria-hidden="true" /></span>
          </Link>

          <Link className={`reward-unlock-card${data.review_milestone >= 75 ? ' is-active' : ''}`} to="/cuenta/votaciones">
            <div className="reward-unlock-top">
              <span className="reward-unlock-icon" aria-hidden="true"><Lightbulb /></span>
              <span className={`reward-unlock-pill${data.review_milestone >= 75 ? ' is-unlocked' : ''}`}>
                {data.review_milestone >= 75 ? <><Check aria-hidden="true" /> Embajador de élite</> : <><Lock aria-hidden="true" /> 75 reseñas</>}
              </span>
            </div>
            <strong>Proponer funcionalidades</strong>
            <p>
              {data.review_milestone >= 75
                ? 'Envía ideas directas para que Administración las someta a votación comunitaria.'
                : `Te faltan ${Math.max(1, 75 - Math.max(data.qualifying_review_count, data.review_milestone))} reseñas verificadas para enviar propuestas directas.`}
            </p>
            <span className="reward-unlock-cta">Ver propuestas <ArrowRight aria-hidden="true" /></span>
          </Link>
        </div>

        <RewardTrack kind="sessions" count={data.attended_sessions} steps={sessionSteps} />
        <p className="reward-attendance-total">
          <strong>{euroPrice.format(sessionSteps.reduce((total, step) => total + step.credit, 0) / 100)}</strong> en premios por asistencia hasta Platino
        </p>
        <RewardTrack kind="reviews" count={data.qualifying_review_count} steps={reviewSteps.map(step => ({
          ...step, reached: data.review_milestone >= step.threshold,
        }))} />
      </>}
    </section>
  )
}
