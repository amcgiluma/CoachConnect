import { useEffect, useState } from 'react'
import {
  Activity,
  Award,
  Clock,
  Crown,
  Info,
  LoaderCircle,
  RefreshCw,
  Repeat,
  Star,
  TrendingUp,
  Wallet,
} from 'lucide-react'
import { euroPrice } from '../data'
import { api } from '../lib/api'
import {
  MetricStatCard,
  MonthlyTrendChart,
  ProgressionRail,
  RankedBreakdownList,
} from './StatsVisualKit'
import './ClientStatsPanel.css'

export type CoachStatsResponse = {
  informative_only: boolean
  note: string
  summary: {
    total_sessions: number
    sessions_90d: number
    total_hours: number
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
  weekday_distribution: Array<{ day: string; sessions: number }>
  retention_buckets: Array<{ label: string; clients: number }>
}

function formatResponseDuration(minutes: number | null) {
  if (minutes === null || minutes === undefined) return 'Sin datos'
  const rounded = Math.round(minutes)
  if (rounded < 60) return `${rounded} min`
  const h = Math.floor(rounded / 60)
  const rem = rounded % 60
  return rem === 0 ? `${h} h` : `${h} h ${rem} min`
}

export function CoachStatsPanel({ userId }: { userId: string }) {
  const [data, setData] = useState<CoachStatsResponse | null>(null)
  const [error, setError] = useState('')
  const [loading, setLoading] = useState(true)
  const [metric, setMetric] = useState<'sessions' | 'net_euros' | 'median_response_minutes'>('sessions')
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

  const { summary, progression, monthly_series, service_breakdown, weekday_distribution, retention_buckets } = data
  const stepIcons = [Activity, TrendingUp, Award, Crown]

  const chartSeries = monthly_series.map((row) => ({
    ...row,
    net_euros: Math.round((row.net_cents / 100) * 100) / 100,
  }))

  const totalBucketClients = retention_buckets.reduce((acc, b) => acc + b.clients, 0)

  return (
    <section className="stats-panel" aria-labelledby="coach-stats-title">
      <header className="stats-head">
        <div>
          <h2 id="coach-stats-title" className="form-title">Estadísticas orientativas</h2>
          <p className="stats-subtitle">
            Evolución de tus sesiones, repetición de clientes, ingresos y tiempos de respuesta.
          </p>
        </div>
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
        title="Camino de actividad profesional"
        subtitle="Referencia orientativa de tu volumen acumulado de sesiones impartidas."
        counterLabel={`${progression.current_sessions} ${progression.current_sessions === 1 ? 'sesión impartida' : 'sesiones impartidas'}`}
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
          label="Repetición clientes (90 d)"
          value={summary.repeat_rate_90d !== null ? `${summary.repeat_rate_90d} %` : 'Sin datos'}
          sub={
            summary.unique_clients_90d > 0
              ? `${summary.repeat_clients_90d} de ${summary.unique_clients_90d} clientes repitieron`
              : 'Sin clientes en los últimos 90 días'
          }
          icon={Repeat}
          accent="lime"
        />
        <MetricStatCard
          label="Sesiones (90 d)"
          value={String(summary.sessions_90d)}
          sub={`${summary.total_sessions} acumuladas · ${summary.total_hours} h totales`}
          icon={Activity}
          accent="blue"
        />
        <MetricStatCard
          label="Ingresos netos (90 d)"
          value={euroPrice.format(summary.net_revenue_cents_90d / 100)}
          sub={`Bruto: ${euroPrice.format(summary.gross_revenue_cents_90d / 100)} · Ticket medio: ${euroPrice.format(summary.avg_ticket_cents / 100)}`}
          icon={Wallet}
          accent="gold"
        />
        <MetricStatCard
          label="Respuesta mediana (90 d)"
          value={formatResponseDuration(summary.median_response_minutes_90d)}
          sub={
            summary.avg_rating_90d !== null
              ? `Valoración 90 d: ${summary.avg_rating_90d.toFixed(2)} ★ (${summary.reviews_count_90d})`
              : 'Sin valoraciones en los últimos 90 días'
          }
          icon={summary.median_response_minutes_90d !== null ? Clock : Star}
          accent="violet"
        />
      </div>

      <div className="svk-charts-grid">
        <MonthlyTrendChart
          title="Evolución mensual"
          subtitle="Últimos 12 meses de actividad profesional"
          data={chartSeries}
          seriesKey={metric}
          seriesLabel={
            metric === 'sessions'
              ? 'Sesiones'
              : metric === 'net_euros'
                ? 'Ingresos netos'
                : 'Respuesta mediana'
          }
          variant={metric === 'median_response_minutes' ? 'bar' : 'area'}
          valueFormatter={(val) =>
            metric === 'net_euros'
              ? euroPrice.format(val)
              : metric === 'median_response_minutes'
                ? formatResponseDuration(val)
                : `${val} ses.`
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
                Ingresos
              </button>
              <button
                type="button"
                className={metric === 'median_response_minutes' ? 'is-active' : ''}
                onClick={() => setMetric('median_response_minutes')}
              >
                Respuesta
              </button>
            </>
          }
        />

        <MonthlyTrendChart
          title="Carga por día de la semana"
          subtitle="Distribución de sesiones completadas"
          data={weekday_distribution}
          xKey="day"
          seriesKey="sessions"
          seriesLabel="Sesiones"
          variant="bar"
          valueFormatter={(val) => `${val} ${val === 1 ? 'sesión' : 'sesiones'}`}
        />
      </div>

      <div className="svk-charts-grid">
        <RankedBreakdownList
          title="Fidelización de clientes"
          subtitle={
            summary.repeat_rate_all_time !== null
              ? `Tasa histórica de repetición: ${summary.repeat_rate_all_time} % sobre ${summary.unique_clients} clientes`
              : 'Distribución de clientes según número de sesiones'
          }
          items={retention_buckets.map((bucket) => ({
            key: bucket.label,
            label: bucket.label,
            valueLabel: `${bucket.clients} ${bucket.clients === 1 ? 'cliente' : 'clientes'}`,
            percent: totalBucketClients > 0 ? Math.round((bucket.clients / totalBucketClients) * 100) : 0,
            meta: totalBucketClients > 0 ? `${Math.round((bucket.clients / totalBucketClients) * 100)} %` : '0 %',
          }))}
          emptyCopy="Cuando impartas tus primeras sesiones verás aquí cuántos clientes repiten contigo."
        />

        <RankedBreakdownList
          title="Rendimiento por servicio"
          subtitle="Servicios con mayor demanda e ingreso neto acumulado"
          items={service_breakdown.map((svc) => ({
            key: svc.name,
            label: svc.name,
            meta: `${svc.category_name} · ${svc.hours} h · ${euroPrice.format(svc.net_cents / 100)} neto`,
            valueLabel: `${svc.sessions} ses.`,
            percent: svc.share_percent,
          }))}
          emptyCopy="Todavía no hay sesiones completadas asociadas a tus servicios."
        />
      </div>
    </section>
  )
}
