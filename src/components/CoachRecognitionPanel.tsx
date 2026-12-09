import { useEffect } from 'react'
import {
  AlertTriangle,
  Award,
  CalendarClock,
  CheckCircle2,
  CircleDashed,
  Coins,
  Info,
  RefreshCw,
  ShieldCheck,
  TrendingUp,
} from 'lucide-react'
import { euroPrice } from '../data'
import { getCatalogIcon } from './icons/iconCatalog'
import {
  MilestoneBadge,
  PublicFeaturedBadge,
  RankBadge,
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

function formatDate(iso?: string | null) {
  if (!iso) return 'Pendiente'
  const date = new Date(iso)
  return Number.isNaN(date.getTime())
    ? 'Pendiente'
    : date.toLocaleDateString('es-ES', { day: 'numeric', month: 'long', year: 'numeric' })
}

function formatRequirementValue(value: number | null, unit: string) {
  if (value === null || value === undefined) return 'Sin datos'
  if (unit === 'estrellas') return `${value.toFixed(2)} / 5`
  if (unit === '%') return `${value.toFixed(1)} %`
  if (unit === 'min') return `${Math.round(value)} min`
  return `${value} ${unit}`
}

function formatRequiredTarget(required: number, unit: string) {
  if (unit === 'estrellas') return `≥ ${required.toFixed(2)}`
  if (unit === '%') return `≥ ${required.toFixed(0)} %`
  if (unit === 'min') return `≤ ${required} min`
  return `≥ ${required} ${unit}`
}

const NEXT_SESSION_TARGETS = [10, 25, 50, 100]

export function CoachRecognitionPanel({ store }: { store: ProTabsStore }) {
  useEffect(() => {
    void store.loadRecognition()
  }, [store])

  if (!store.recognitionReady) {
    return (
      <div className="coach-recognition-loading" role="status">
        Cargando tu progreso de reconocimiento…
      </div>
    )
  }

  if (store.recognitionError || !store.recognitionData) {
    return (
      <section className="coach-recognition-panel">
        <h2 className="form-title">Reconocimiento profesional</h2>
        <p className="form-error" role="alert">
          {store.recognitionError || 'No se pudo cargar tu estado de reconocimiento.'}
        </p>
        <button type="button" className="button button-outline button-sm" onClick={() => void store.loadRecognition({ force: true })}>
          <RefreshCw aria-hidden="true" /> Reintentar
        </button>
      </section>
    )
  }

  const data = store.recognitionData
  const savingsEuros = euroPrice.format(data.lifetime_fee_savings_cents / 100)
  const feeDelta = Math.max(0, Number((data.base_fee_percent - data.effective_fee_percent).toFixed(2)))
  const achievedMilestoneCodes = new Set(data.milestones.map((item) => item.code))

  return (
    <section className="coach-recognition-panel" aria-labelledby="recognition-panel-title">
      <header className="recognition-panel-head">
        <div>
          <h2 id="recognition-panel-title" className="form-title">Reconocimiento profesional</h2>
          <p className="form-intro">
            Progresión por calidad sostenida en los últimos {data.evaluation_window_days} días. Premia tu constancia y reduce tu comisión sin crear monopolios en las búsquedas.
          </p>
        </div>
        <button
          type="button"
          className="button button-outline button-sm"
          onClick={() => void store.loadRecognition({ force: true })}
        >
          <RefreshCw aria-hidden="true" /> Actualizar
        </button>
      </header>

      {data.grace.active && (
        <aside className="recognition-grace-banner" role="status" aria-live="polite">
          <div className="recognition-grace-head">
            <AlertTriangle aria-hidden="true" />
            <div>
              <strong>
                Periodo de gracia activo: te quedan {data.grace.days_remaining}{' '}
                {data.grace.days_remaining === 1 ? 'día' : 'días'}
              </strong>
              <p>
                Conservas tu subrango <strong>{data.tier_label}</strong> y tu comisión del{' '}
                <strong>{data.effective_fee_percent} %</strong> hasta el {formatDate(data.grace.ends_at)}. Si al terminar el plazo sigue faltando algún indicador, descenderás solo un subrango.
              </p>
            </div>
          </div>
          {data.grace.reasons.length > 0 && (
            <ul className="recognition-grace-reasons">
              {data.grace.reasons.map((item) => (
                <li key={item.metric}>
                  <strong>{item.label}:</strong> estás en {formatRequirementValue(item.current, item.unit)} (objetivo {formatRequiredTarget(item.required, item.unit)}). {item.tip}
                </li>
              ))}
            </ul>
          )}
        </aside>
      )}

      <div className="recognition-hero-card">
        <div className="recognition-hero-rank">
          <RankCrestSvg tier={data.tier} size={64} />
          <div>
            <span className="recognition-eyebrow">Subrango actual</span>
            <div className="recognition-rank-row">
              <h3>{data.tier_label}</h3>
              <RankBadge tier={data.tier} compact />
            </div>
            <p className="recognition-streak-copy">
              {data.consecutive_months > 0
                ? `${data.consecutive_months} ${data.consecutive_months === 1 ? 'mes consecutivo' : 'meses consecutivos'} cumpliendo los estándares de calidad.`
                : 'Cumple los requisitos de los últimos 90 días para entrar en Destacado S (13 %).'}
            </p>
          </div>
        </div>

        <div className="recognition-kpi-strip">
          <div className="recognition-kpi">
            <span>Comisión actual</span>
            <strong>{data.effective_fee_percent} %</strong>
            <small>
              {feeDelta > 0
                ? `${feeDelta} puntos menos que la base (${data.base_fee_percent} %)`
                : `Base estándar · suelo mínimo ${data.min_fee_floor_percent} %`}
            </small>
          </div>
          <div className="recognition-kpi is-savings">
            <span><Coins aria-hidden="true" /> Ahorro acumulado</span>
            <strong>{savingsEuros}</strong>
            <small>Ahorrado frente a la comisión estándar del {data.base_fee_percent} %</small>
          </div>
          <div className="recognition-kpi">
            <span><CalendarClock aria-hidden="true" /> Próxima revisión</span>
            <strong>{formatDate(data.next_review_at)}</strong>
            <small>Revisión mensual sobre ventana móvil de {data.evaluation_window_days} días</small>
          </div>
        </div>

        <div className="recognition-progress-block">
          <div className="recognition-progress-meta">
            <span>
              <TrendingUp aria-hidden="true" />{' '}
              {data.next_tier.target_label
                ? `Progreso hacia ${data.next_tier.target_label} (${(data.next_tier.target_fee_bps / 100).toFixed(0)} %)`
                : 'Subrango máximo alcanzado'}
            </span>
            <strong>{data.next_tier.progress_percent} %</strong>
          </div>
          <div
            className="recognition-progress-track"
            role="progressbar"
            aria-valuenow={data.next_tier.progress_percent}
            aria-valuemin={0}
            aria-valuemax={100}
            aria-label={data.next_tier.target_label ? `Progreso hacia ${data.next_tier.target_label}` : 'Progreso de subrango'}
          >
            <span style={{ width: `${Math.min(100, Math.max(0, data.next_tier.progress_percent))}%` }} />
          </div>
          <p className="recognition-progress-summary">{data.next_tier.summary}</p>
        </div>

        <div className="recognition-public-preview">
          <span className="recognition-public-label">Visible para clientes:</span>
          <div className="recognition-public-badges">
            <span className="public-recognition-badge">
              <ShieldCheck aria-hidden="true" /> Verificado
            </span>
            {data.public_badge.featured && <PublicFeaturedBadge iconKey={data.public_badge.featured_icon} />}
            {data.rising_star.active && <RisingStarBadge iconKey={data.rising_star.icon_key} />}
          </div>
          <small>{data.public_badge.note}</small>
        </div>
      </div>

      <section className="recognition-section" aria-labelledby="recognition-ladder-title">
        <h3 id="recognition-ladder-title">Carrera de Entrenador Destacado</h3>
        <div className="recognition-ladder-grid">
          {data.tier_ladder.map((step) => {
            const current = step.tier === data.tier
            return (
              <article className={`recognition-ladder-step${current ? ' is-current' : ''}`} key={step.tier}>
                <div className="recognition-ladder-top">
                  <RankCrestSvg tier={step.tier} size={36} />
                  <div>
                    <strong>{step.label}</strong>
                    <span className="recognition-ladder-fee">{step.fee_percent} % comisión</span>
                  </div>
                </div>
                <p>{step.requirement}</p>
                {current && <span className="recognition-current-tag">Tu nivel actual</span>}
              </article>
            )
          })}
        </div>
        <p className="recognition-policy-note">
          <Info aria-hidden="true" /> Las reducciones financiadas por CoachConnect no se acumulan entre sí y respetan siempre el suelo mínimo del {data.min_fee_floor_percent} %. Una sanción grave retira el reconocimiento de inmediato.
        </p>
      </section>

      <section className="recognition-section" aria-labelledby="recognition-signals-title">
        <div className="recognition-section-head">
          <h3 id="recognition-signals-title">Señales de los últimos {data.evaluation_window_days} días</h3>
          <span>Evaluación mensual</span>
        </div>
        <div className="recognition-requirements-grid">
          {data.requirements.map((item) => (
            <article className={`recognition-req-card${item.met ? ' is-met' : ' is-pending'}`} key={item.metric}>
              <div className="recognition-req-head">
                <span className="recognition-req-status" aria-hidden="true">
                  {item.met ? <CheckCircle2 /> : <CircleDashed />}
                </span>
                <strong>{item.label}</strong>
              </div>
              <div className="recognition-req-values">
                <span className="recognition-req-current">{formatRequirementValue(item.current, item.unit)}</span>
                <small>Requisito: {formatRequiredTarget(item.required, item.unit)}</small>
              </div>
              {!item.met && <p className="recognition-req-tip">{item.tip}</p>}
            </article>
          ))}

          <article className="recognition-req-card is-informative">
            <div className="recognition-req-head">
              <span className="recognition-req-status" aria-hidden="true">
                <Info />
              </span>
              <strong>Tasa de repetición (informativa)</strong>
            </div>
            <div className="recognition-req-values">
              <span className="recognition-req-current">
                {data.metrics_90d.repeat_rate_90d !== null ? `${data.metrics_90d.repeat_rate_90d.toFixed(1)} %` : 'Sin datos'}
              </span>
              <small>
                {data.metrics_90d.repeat_clients_90d} de {data.metrics_90d.unique_clients_90d} clientes repiten
              </small>
            </div>
            <p className="recognition-req-tip">
              Señal orientativa para medir fidelidad; no bloquea el acceso a Destacado.
            </p>
          </article>
        </div>
      </section>

      <div className="recognition-two-col">
        <section className="recognition-section" aria-labelledby="recognition-milestones-title">
          <h3 id="recognition-milestones-title">Hitos permanentes y distinciones</h3>
          <p className="recognition-section-copy">
            Estos reconocimientos reflejan tu trayectoria, no caducan y nunca inflan el orden de búsqueda.
          </p>
          {data.milestones.length > 0 ? (
            <div className="recognition-milestones-list">
              {data.milestones.map((item) => (
                <article className="recognition-milestone-item" key={item.id}>
                  <MilestoneBadge
                    label={item.label}
                    iconKey={item.icon_key}
                    detail={item.description}
                    kind={item.kind === 'manual' ? 'manual' : 'milestone'}
                  />
                  <small>{item.description}</small>
                </article>
              ))}
            </div>
          ) : (
            <p className="recognition-empty-copy">
              Aún no tienes hitos desbloqueados. El primer hito permanente llega al completar 10 sesiones.
            </p>
          )}
          <div className="recognition-next-milestones">
            <span>Próximos hitos por sesiones:</span>
            <div className="recognition-milestone-chips">
              {NEXT_SESSION_TARGETS.map((target) => {
                const unlocked = achievedMilestoneCodes.has(`sessions-${target}`)
                return (
                  <span className={`recognition-session-chip${unlocked ? ' is-unlocked' : ''}`} key={target}>
                    {unlocked ? <CheckCircle2 aria-hidden="true" /> : <Award aria-hidden="true" />}
                    {target} sesiones
                  </span>
                )
              })}
            </div>
          </div>
        </section>

        <section className="recognition-section" aria-labelledby="recognition-rising-title">
          <h3 id="recognition-rising-title">Distinción Nueva promesa</h3>
          <p className="recognition-section-copy">
            Etiqueta temporal de arranque para nuevos entrenadores verificados. No es obligatoria para llegar a Destacado.
          </p>
          <div className="recognition-rising-box">
            {(() => {
              const RisingIcon = getCatalogIcon(data.rising_star.icon_key)
              return <RisingIcon className="recognition-rising-icon" aria-hidden="true" />
            })()}
            <div>
              <strong>{data.rising_star.active ? 'Activa en tu perfil público' : 'Ventana inicial de arranque'}</strong>
              <p>
                Se activa al completar {data.rising_star.min_good_sessions} buenas sesiones sin incidencias durante los primeros {data.rising_star.window_days} días o {data.rising_star.max_sessions} sesiones totales.
              </p>
            </div>
          </div>

          {data.recent_events.length > 0 && (
            <div className="recognition-history">
              <h4>Historial reciente</h4>
              <ul>
                {data.recent_events.slice(0, 5).map((ev) => (
                  <li key={ev.id}>
                    <strong>{formatDate(ev.created_at)}</strong>
                    <span>{ev.reason}</span>
                  </li>
                ))}
              </ul>
            </div>
          )}
        </section>
      </div>
    </section>
  )
}
