import { useEffect, useState } from 'react'
import {
  AlertTriangle,
  Award,
  CheckCircle2,
  CircleDashed,
  RefreshCw,
  ShieldCheck,
} from 'lucide-react'
import { euroPrice } from '../data'
import { getCatalogIcon } from './icons/iconCatalog'
import {
  MilestoneBadge,
  PublicFeaturedBadge,
  RankCrestSvg,
  RisingStarBadge,
  type CoachRankTier,
} from './icons/RankEmblem'
import type { ProTabsStore } from './useProTabsStore'
import './CoachRecognitionPanel.css'

export type CoachRecognitionRequirement = {
  metric: string
  label: string
  current: number | null
  required: number
  unit: string
  met: boolean
  tip: string
}

export type CoachRecognitionMilestone = {
  id: string
  code: string
  label: string
  description: string
  icon_key: string
  kind: 'manual' | 'sessions' | 'seniority'
  achieved_at?: string | null
}

export type CoachRecognitionDashboard = {
  tier: CoachRankTier
  tier_label: string
  is_featured: boolean
  consecutive_months: number
  effective_fee_bps: number
  effective_fee_percent: number
  base_fee_bps: number
  base_fee_percent: number
  min_fee_floor_bps: number
  min_fee_floor_percent: number
  lifetime_fee_savings_cents: number
  evaluation_window_days: number
  grace_period_days: number
  last_evaluated_at?: string | null
  next_review_at?: string | null
  next_tier: {
    target_tier: CoachRankTier | null
    target_label: string | null
    target_fee_bps: number
    months_completed: number
    months_required: number
    months_remaining: number
    progress_percent: number
    summary: string
  }
  metrics_90d: {
    sessions_90d: number
    rating_90d: number | null
    unique_reviewers_90d: number
    reliability_90d: number | null
    median_response_minutes_90d: number | null
    repeat_clients_90d: number
    unique_clients_90d: number
    repeat_rate_90d: number | null
  }
  requirements: CoachRecognitionRequirement[]
  grace: {
    active: boolean
    started_at?: string | null
    ends_at?: string | null
    days_remaining: number
    reasons: CoachRecognitionRequirement[]
  }
  rising_star: {
    active: boolean
    icon_key: string
    good_sessions: number
    min_good_sessions: number
    window_days: number
    max_sessions: number
  }
  public_badge: {
    featured: boolean
    featured_icon: string
    note: string
  }
  milestones: CoachRecognitionMilestone[]
  tier_ladder: Array<{
    tier: CoachRankTier
    label: string
    fee_bps: number
    fee_percent: number
    months_required: number
    icon_key: string
    requirement: string
  }>
  recent_events: Array<{
    id: string
    event_type: string
    previous_tier: CoachRankTier
    new_tier: CoachRankTier
    reason: string
    created_at: string
  }>
}

type RecognitionSubTab = 'career' | 'requirements' | 'milestones'

const TIER_ORDER: CoachRankTier[] = ['verified', 'destacado_s', 'destacado_ss', 'destacado_sss']
const SESSION_TARGETS = [10, 25, 50, 100]

function formatShortDate(iso?: string | null) {
  if (!iso) return '—'
  const date = new Date(iso)
  return Number.isNaN(date.getTime())
    ? '—'
    : date.toLocaleDateString('es-ES', { day: 'numeric', month: 'short' })
}

function formatMetricCompact(value: number | null, unit: string) {
  if (value === null || value === undefined) return '—'
  if (unit === 'estrellas') return value.toFixed(2)
  if (unit === '%') return `${value.toFixed(1)} %`
  if (unit === 'min') return `${Math.round(value)} min`
  return String(value)
}

function formatTargetCompact(required: number, unit: string) {
  if (unit === 'estrellas') return `${required.toFixed(2)}`
  if (unit === '%') return `${required.toFixed(0)} %`
  if (unit === 'min') return `≤ ${required} min`
  return String(required)
}

export function CoachRecognitionPanel({ store }: { store: ProTabsStore }) {
  const [subTab, setSubTab] = useState<RecognitionSubTab>('career')
  const [inspectedTier, setInspectedTier] = useState<CoachRankTier | null>(null)

  useEffect(() => {
    void store.loadRecognition()
  }, [store])

  if (!store.recognitionReady) {
    return (
      <div className="rec-loading" role="status">
        Cargando reconocimiento…
      </div>
    )
  }

  if (store.recognitionError || !store.recognitionData) {
    return (
      <section className="rec-panel">
        <h2 className="form-title">Reconocimiento</h2>
        <p className="form-error" role="alert">
          {store.recognitionError || 'No se pudo cargar tu reconocimiento.'}
        </p>
        <div className="rec-error-actions">
          <button
            type="button"
            className="button button-outline button-sm"
            onClick={() => void store.loadRecognition({ force: true })}
          >
            <RefreshCw aria-hidden="true" /> Reintentar
          </button>
        </div>
      </section>
    )
  }

  const data = store.recognitionData
  const currentIdx = Math.max(0, TIER_ORDER.indexOf(data.tier))
  const activeStepTier = inspectedTier || data.tier
  const activeStep = data.tier_ladder.find((item) => item.tier === activeStepTier) || data.tier_ladder[currentIdx]
  const activeStepIdx = Math.max(0, TIER_ORDER.indexOf(activeStep.tier))
  const metCount = data.requirements.filter((item) => item.met).length
  const totalReqs = data.requirements.length
  const savingsEuros = euroPrice.format(data.lifetime_fee_savings_cents / 100)
  const achievedCodes = new Set(data.milestones.map((item) => item.code))

  // Timeline fill: spans completed segments + partial segment toward next tier
  const segmentWidth = 100 / Math.max(1, data.tier_ladder.length - 1)
  const timelineFillPercent = Math.min(
    100,
    currentIdx >= data.tier_ladder.length - 1
      ? 100
      : currentIdx * segmentWidth + (data.next_tier.progress_percent / 100) * segmentWidth,
  )

  const stepStatusLabel = (stepIdx: number, monthsRequired: number) => {
    if (stepIdx === currentIdx) return 'Nivel actual'
    if (stepIdx < currentIdx) return 'Alcanzado'
    if (stepIdx === 1 && currentIdx === 0) return `${metCount}/${totalReqs} requisitos`
    const remaining = Math.max(1, monthsRequired - data.consecutive_months)
    return `Faltan ${remaining} ${remaining === 1 ? 'mes' : 'meses'}`
  }

  return (
    <section className="rec-panel" aria-labelledby="rec-panel-title">
      <header className="rec-head">
        <h2 id="rec-panel-title" className="form-title">Reconocimiento</h2>
        <button
          type="button"
          className="rec-refresh-btn"
          aria-label="Actualizar reconocimiento"
          onClick={() => void store.loadRecognition({ force: true })}
        >
          <RefreshCw aria-hidden="true" />
        </button>
      </header>

      {data.grace.active && (
        <aside className="rec-grace-bar" role="status" aria-live="polite">
          <AlertTriangle aria-hidden="true" />
          <div className="rec-grace-copy">
            <strong>
              Periodo de gracia activo: {data.grace.days_remaining}{' '}
              {data.grace.days_remaining === 1 ? 'día restante' : 'días restantes'}
            </strong>
            <span>
              Mantienes {data.effective_fee_percent} % hasta el {formatShortDate(data.grace.ends_at)}.{' '}
              {data.grace.reasons.map((r) => `${r.label} (${formatMetricCompact(r.current, r.unit)} / ${formatTargetCompact(r.required, r.unit)})`).join(', ')}
            </span>
          </div>
        </aside>
      )}

      <nav className="rec-subtabs" role="tablist" aria-label="Secciones de reconocimiento">
        <button
          type="button"
          role="tab"
          aria-selected={subTab === 'career'}
          className={subTab === 'career' ? 'is-active' : ''}
          onClick={() => setSubTab('career')}
        >
          Carrera
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={subTab === 'requirements'}
          className={subTab === 'requirements' ? 'is-active' : ''}
          onClick={() => setSubTab('requirements')}
        >
          Requisitos <span className="rec-tab-count">{metCount}/{totalReqs}</span>
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={subTab === 'milestones'}
          className={subTab === 'milestones' ? 'is-active' : ''}
          onClick={() => setSubTab('milestones')}
        >
          Hitos <span className="rec-tab-count">{data.milestones.length}</span>
        </button>
      </nav>

      {subTab === 'career' && (
        <div className="rec-stage" role="tabpanel" aria-label="Carrera">
          <div className="rec-summary-band">
            <div className="rec-identity">
              <RankCrestSvg tier={data.tier} size={52} />
              <div>
                <strong className="rec-rank-title">{data.tier_label}</strong>
                <span className="rec-rank-meta">
                  {data.consecutive_months > 0
                    ? `${data.consecutive_months} ${data.consecutive_months === 1 ? 'mes seguido' : 'meses seguidos'}`
                    : `${metCount} de ${totalReqs} requisitos`}
                </span>
              </div>
            </div>

            <div className="rec-numbers">
              <div className="rec-number-primary">
                <span>Comisión</span>
                <strong>{data.effective_fee_percent} %</strong>
              </div>
              <div className="rec-number-secondary">
                <span>Ahorro</span>
                <strong>{savingsEuros}</strong>
              </div>
              <div className="rec-number-secondary">
                <span>Revisión</span>
                <strong>{formatShortDate(data.next_review_at)}</strong>
              </div>
            </div>
          </div>

          <section className="rec-timeline-block" aria-label="Línea de tiempo de subrangos">
            <div
              className="rec-timeline-track-wrap"
              onMouseLeave={() => setInspectedTier(null)}
            >
              <div
                className="rec-timeline-rail"
                role="progressbar"
                aria-valuenow={data.next_tier.progress_percent}
                aria-valuemin={0}
                aria-valuemax={100}
                aria-label={data.next_tier.target_label ? `Progreso hacia ${data.next_tier.target_label}` : 'Progreso de carrera'}
              >
                <span className="rec-timeline-fill" style={{ width: `${timelineFillPercent}%` }} />
              </div>

              <div className="rec-timeline-nodes">
                {data.tier_ladder.map((step, idx) => {
                  const isCurrent = step.tier === data.tier
                  const isReached = idx < currentIdx
                  const isInspected = step.tier === activeStep.tier
                  return (
                    <button
                      type="button"
                      key={step.tier}
                      className={`rec-node${isCurrent ? ' is-current' : ''}${isReached ? ' is-reached' : ''}${isInspected ? ' is-inspected' : ''}`}
                      aria-pressed={isInspected}
                      onMouseEnter={() => setInspectedTier(step.tier)}
                      onFocus={() => setInspectedTier(step.tier)}
                      onClick={() => setInspectedTier(step.tier)}
                    >
                      <span className="rec-node-crest">
                        <RankCrestSvg tier={step.tier} size={34} />
                      </span>
                      <span className="rec-node-label">{step.label.replace('Destacado ', '')}</span>
                      <span className="rec-node-fee">{step.fee_percent} %</span>
                    </button>
                  )
                })}
              </div>
            </div>

            <div className="rec-timeline-inspector" aria-live="polite">
              <div className="rec-inspector-main">
                <strong>{activeStep.label}</strong>
                <span className="rec-inspector-fee">{activeStep.fee_percent} % comisión</span>
                <span className="rec-inspector-req">{activeStep.requirement}</span>
              </div>
              <span className="rec-inspector-status">
                {stepStatusLabel(activeStepIdx, activeStep.months_required)}
              </span>
            </div>
          </section>

          <footer className="rec-footer-strip">
            <div className="rec-public-row">
              <span className="rec-footer-label">Vista cliente</span>
              <span className="public-recognition-badge">
                <ShieldCheck aria-hidden="true" /> Verificado
              </span>
              {data.public_badge.featured && (
                <PublicFeaturedBadge iconKey={data.public_badge.featured_icon} compact />
              )}
              {data.rising_star.active && (
                <RisingStarBadge iconKey={data.rising_star.icon_key} compact />
              )}
            </div>
            <span className="rec-footer-rule">
              Suelo mínimo {data.min_fee_floor_percent} % · S, SS y SSS muestran la misma insignia pública
            </span>
          </footer>
        </div>
      )}

      {subTab === 'requirements' && (
        <div className="rec-stage" role="tabpanel" aria-label="Requisitos">
          <ul className="rec-req-list">
            {data.requirements.map((item) => (
              <li className={`rec-req-row${item.met ? ' is-met' : ''}`} key={item.metric}>
                <span className="rec-req-icon" aria-hidden="true">
                  {item.met ? <CheckCircle2 /> : <CircleDashed />}
                </span>
                <div className="rec-req-copy">
                  <strong>{item.label}</strong>
                  {!item.met && <small>{item.tip}</small>}
                </div>
                <div className="rec-req-metric">
                  <strong>{formatMetricCompact(item.current, item.unit)}</strong>
                  <span>/ {formatTargetCompact(item.required, item.unit)}</span>
                </div>
              </li>
            ))}

            <li className="rec-req-row is-informative">
              <span className="rec-req-icon" aria-hidden="true">
                <Award />
              </span>
              <div className="rec-req-copy">
                <strong>Tasa de repetición</strong>
                <small>
                  Informativa · {data.metrics_90d.repeat_clients_90d} de {data.metrics_90d.unique_clients_90d} clientes repiten
                </small>
              </div>
              <div className="rec-req-metric">
                <strong>
                  {data.metrics_90d.repeat_rate_90d !== null
                    ? `${data.metrics_90d.repeat_rate_90d.toFixed(1)} %`
                    : '—'}
                </strong>
              </div>
            </li>
          </ul>
        </div>
      )}

      {subTab === 'milestones' && (
        <div className="rec-stage" role="tabpanel" aria-label="Hitos">
          <section className="rec-milestones-track" aria-label="Hitos por sesiones">
            <div className="rec-session-line" aria-hidden="true" />
            <div className="rec-session-stops">
              {SESSION_TARGETS.map((target) => {
                const unlocked = achievedCodes.has(`sessions-${target}`)
                return (
                  <div className={`rec-session-stop${unlocked ? ' is-unlocked' : ''}`} key={target}>
                    <span className="rec-stop-dot" aria-hidden="true">
                      {unlocked ? <CheckCircle2 /> : <Award />}
                    </span>
                    <strong>{target}</strong>
                    <span>sesiones</span>
                  </div>
                )
              })}
            </div>
          </section>

          {data.milestones.length > 0 && (
            <div className="rec-badge-wall">
              {data.milestones.map((item) => (
                <div className="rec-badge-cell" key={item.id}>
                  <MilestoneBadge
                    label={item.label}
                    iconKey={item.icon_key}
                    detail={item.description}
                    kind={item.kind === 'manual' ? 'manual' : 'milestone'}
                  />
                </div>
              ))}
            </div>
          )}

          {data.rising_star.active && (
            <div className="rec-rising-strip">
              {(() => {
                const RisingIcon = getCatalogIcon(data.rising_star.icon_key)
                return <RisingIcon aria-hidden="true" />
              })()}
              <strong>Nueva promesa activa</strong>
              <span>
                {data.rising_star.window_days} días iniciales o {data.rising_star.max_sessions} sesiones
              </span>
            </div>
          )}

          {data.recent_events.length > 0 && (
            <ul className="rec-history-list" aria-label="Historial reciente">
              {data.recent_events.slice(0, 5).map((ev) => (
                <li key={ev.id}>
                  <time dateTime={ev.created_at}>{formatShortDate(ev.created_at)}</time>
                  <span>{ev.reason}</span>
                </li>
              ))}
            </ul>
          )}
        </div>
      )}
    </section>
  )
}
