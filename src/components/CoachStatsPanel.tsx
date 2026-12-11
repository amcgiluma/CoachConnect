import { useEffect, useState } from 'react'
import {
  Activity,
  Award,
  Crown,
  Info,
  LoaderCircle,
  RefreshCw,
  TrendingUp,
} from 'lucide-react'
import { euroPrice } from '../data'
import { api } from '../lib/api'
import type { WeekdayPoint } from './ClientStatsPanel'
import {
  DonutBreakdownCard,
  MetricStatCard,
  MonthlyTrendChart,
  ProgressionRail,
} from './StatsVisualKit'
import './ClientStatsPanel.css'

export type CoachStatsResponse = {
  informative_only: boolean
  note: string
  summary: {
    total_sessions: number
    sessions_90d: number
    total_hours: number
    hours_90d?: number
    unique_clients: number
    unique_clients_90d: number
    repeat_clients_90d: number
    repeat_rate_90d: number | null
    repeat_rate_all_time: number | null
    gross_revenue_cents_90d: number
    net_revenue_cents_90d: number
    total_gross_revenue_cents: number
    total_net_revenue_cents: number
    avg_ticket_cents: number
    median_response_minutes_90d: number | null
    avg_rating_90d: number | null
    reviews_count_90d: number
  }
  progression: {
    current_sessions: number
    steps: Array<{
      threshold: number
      label: string
      detail: string
      reached: boolean
    }>
  }
  monthly_series: Array<{
    month_key: string
    label: string
    year: number
    sessions: number
    hours: number
    gross_cents: number
    net_cents: number
    unique_clients: number
    repeat_clients: number
    median_response_minutes: number | null
  }>
  service_breakdown: Array<{
    name: string
    category_name: string
    icon_key: string
    sessions: number
    hours: number
    net_cents: number
    share_percent: number
  }>
  weekday_distribution: WeekdayPoint[]
  weekday_distribution_90d?: WeekdayPoint[]
  retention_buckets: Array<{ label: string; clients: number }>
}

const RETENTION_COLORS = [
  'color-mix(in srgb, var(--ink) 26%, var(--surface-muted))',
  'var(--info-ink)',
  'var(--acid-deep)',
]

export function CoachStatsPanel({ userId }: { userId: string }) {
  const [data, setData] = useState<CoachStatsResponse | null>(null)
  const [error, setError] = useState('')
  const [loading, setLoading] = useState(true)
  const [metric, setMetric] = useState<'sessions' | 'net_euros'>('sessions')
  const [weekdayScope, setWeekdayScope] = useState<'90d' | 'all'>('90d')
  const [attempt, setAttempt] = useState(0)

  useEffect(() => {
    let active = true
    setLoading(true)
    setError('')
    api<CoachStatsResponse>('/api/v1/coach/stats', { cache: 'no-store' })
      .then((res) => {
        if (!active) return
        setData(res)
        setLoading(false)
      })
      .catch((err) => {
        if (!active) return
        setError(err instanceof Error ? err.message : 'No se pudieron cargar las estadísticas')
        setLoading(false)
      })
    return () => { active = false }
  }, [userId, attempt])

  if (loading && !data) {
    return (
      <section className="stats-panel" aria-labelledby="coach-stats-title">
        <header className="stats-head">
          <h2 id="coach-stats-title" className="form-title">Estadísticas orientativas</h2>
        </header>
        <div className="stats-state-box" role="status">
          <LoaderCircle className="spin" aria-hidden="true" /> Cargando estadísticas de tu actividad…
        </div>
      </section>
    )
  }

  if (error || !data) {
    return (
      <section className="stats-panel" aria-labelledby="coach-stats-title">
        <header className="stats-head">
          <h2 id="coach-stats-title" className="form-title">Estadísticas orientativas</h2>
        </header>
        <div className="stats-state-box">
          <p role="alert">{error || 'No se pudieron cargar tus estadísticas.'}</p>
          <button type="button" className="login-button" onClick={() => setAttempt((a) => a + 1)}>
            <RefreshCw aria-hidden="true" /> Reintentar
          </button>
        </div>
      </section>
    )
  }

  const {
    summary,
    progression,
    monthly_series,
    service_breakdown,
    weekday_distribution,
    weekday_distribution_90d,
    retention_buckets,
  } = data
  const stepIcons = [Activity, TrendingUp, Award, Crown]

  const chartSeries = monthly_series.map((row) => ({
    ...row,
    net_euros: Math.round((row.net_cents / 100) * 100) / 100,
  }))

  const has90dWeekdays = Boolean(weekday_distribution_90d?.some((d) => d.sessions > 0))
  const effectiveWeekdayScope = weekdayScope === '90d' && !has90dWeekdays ? 'all' : weekdayScope
  const weekdayData = effectiveWeekdayScope === '90d' && weekday_distribution_90d
    ? weekday_distribution_90d
    : weekday_distribution

  const repeatLabel =
    summary.repeat_rate_90d !== null
      ? `${Math.round(summary.repeat_rate_90d)} %`
      : '—'

  const retentionCenterValue =
    summary.repeat_rate_all_time !== null
      ? `${Math.round(summary.repeat_rate_all_time)} %`
      : String(summary.unique_clients)

  const retentionCenterLabel =
    summary.repeat_rate_all_time !== null ? 'repiten' : summary.unique_clients === 1 ? 'cliente' : 'clientes'

  return (
    <section className="stats-panel" aria-labelledby="coach-stats-title">
      <header className="stats-head">
        <h2 id="coach-stats-title" className="form-title">Estadísticas orientativas</h2>
        <button
          type="button"
          className="rec-refresh-btn"
          aria-label="Actualizar estadísticas del entrenador"
          onClick={() => setAttempt((a) => a + 1)}
        >
          <RefreshCw aria-hidden="true" />
        </button>
      </header>

      <aside className="stats-informative-banner" role="note">
        <Info aria-hidden="true" />
        <span>{data.note}</span>
      </aside>

      <ProgressionRail
        title="Camino de actividad"
        counterLabel={`${progression.current_sessions} ${progression.current_sessions === 1 ? 'sesión' : 'sesiones'}`}
        currentValue={progression.current_sessions}
        unitSingular="sesión"
        unitPlural="sesiones"
        stops={progression.steps.map((step, idx) => ({
          key: step.threshold,
          threshold: step.threshold,
          shortLabel: `${step.threshold} ses.`,
          title: step.label,
          subtitle: step.detail,
          reached: step.reached,
          icon: stepIcons[idx] ?? Award,
        }))}
      />

      <div className="svk-kpi-grid">
        <MetricStatCard
          label="Sesiones (90 días)"
          value={String(summary.sessions_90d)}
          sub={`${summary.total_sessions} en total`}
          featured
        />
        <MetricStatCard
          label="Ingresos netos (90 días)"
          value={euroPrice.format(summary.net_revenue_cents_90d / 100)}
          sub={`${euroPrice.format(summary.total_net_revenue_cents / 100)} en total`}
        />
        <MetricStatCard
          label="Clientes que vuelven"
          value={repeatLabel}
          sub={
            summary.unique_clients_90d > 0
              ? `${summary.repeat_clients_90d} de ${summary.unique_clients_90d} en 90 días`
              : 'Sin clientes en 90 días'
          }
        />
        <MetricStatCard
          label="Horas impartidas"
          value={`${summary.total_hours} h`}
          sub={`${summary.unique_clients} ${summary.unique_clients === 1 ? 'cliente en total' : 'clientes en total'}`}
        />
      </div>

      <div className="svk-charts-grid">
        <MonthlyTrendChart
          title="Evolución mensual"
          data={chartSeries}
          seriesKey={metric}
          seriesLabel={metric === 'sessions' ? 'Sesiones' : 'Ingresos netos'}
          variant="area"
          valueFormatter={(val) =>
            metric === 'net_euros' ? euroPrice.format(val) : `${val} ses.`
          }
          controls={
            <>
              <button
                type="button"
                className={metric === 'sessions' ? 'is-active' : ''}
                onClick={() => setMetric('sessions')}
              >
                Sesiones
              </button>
              <button
                type="button"
                className={metric === 'net_euros' ? 'is-active' : ''}
                onClick={() => setMetric('net_euros')}
              >
                Ingresos netos
              </button>
            </>
          }
        />

        <MonthlyTrendChart
          title="Días con más reservas"
          data={weekdayData}
          xKey="day"
          seriesKey="sessions"
          seriesLabel="Sesiones"
          variant="bar"
          highlightPeak
          valueFormatter={(val) => `${val} ${val === 1 ? 'sesión' : 'sesiones'}`}
          controls={
            <>
              <button
                type="button"
                className={effectiveWeekdayScope === '90d' ? 'is-active' : ''}
                onClick={() => setWeekdayScope('90d')}
              >
                Últimos 90 días
              </button>
              <button
                type="button"
                className={effectiveWeekdayScope === 'all' ? 'is-active' : ''}
                onClick={() => setWeekdayScope('all')}
              >
                Histórico
              </button>
            </>
          }
        />
      </div>

      <div className="svk-charts-grid">
        <section className="svk-chart-card">
          <header className="svk-chart-head">
            <h3>Entrenamientos que mejor funcionan</h3>
          </header>
          {service_breakdown.length === 0 ? (
            <div className="svk-chart-empty" role="status">
              Todavía no hay sesiones completadas asociadas a tus servicios.
            </div>
          ) : (
            <ul className="stats-services-list">
              {service_breakdown.map((svc, idx) => (
                <li key={svc.name} className={`stats-service-row${idx === 0 ? ' is-top' : ''}`}>
                  <div className="stats-service-head">
                    <div className="stats-service-name">
                      <strong>{svc.name}</strong>
                      <span>{svc.category_name}</span>
                    </div>
                    <div className="stats-service-nums">
                      <strong>{svc.sessions} {svc.sessions === 1 ? 'sesión' : 'sesiones'}</strong>
                      <span>{euroPrice.format(svc.net_cents / 100)} netos</span>
                      <span>{svc.hours} h</span>
                    </div>
                  </div>
                  <div className="svk-bar-track" aria-hidden="true">
                    <span
                      className="svk-bar-fill"
                      style={{ width: `${Math.max(6, Math.min(100, svc.share_percent))}%` }}
                    />
                  </div>
                </li>
              ))}
            </ul>
          )}
        </section>

        <DonutBreakdownCard
          title="Fidelización de clientes"
          centerValue={retentionCenterValue}
          centerLabel={retentionCenterLabel}
          slices={retention_buckets.map((bucket, idx) => ({
            key: bucket.label,
            label: bucket.label,
            value: bucket.clients,
            valueLabel: `${bucket.clients} ${bucket.clients === 1 ? 'cliente' : 'clientes'}`,
            color: RETENTION_COLORS[idx % RETENTION_COLORS.length],
          }))}
          emptyCopy="Cuando impartas tus primeras sesiones verás aquí cuántos clientes repiten contigo."
        />
      </div>
    </section>
  )
}
