import { useEffect, useMemo, useState } from 'react'
import { Link } from 'react-router-dom'
import {
  Activity,
  Award,
  BarChart3,
  Calendar,
  Clock,
  Flame,
  LoaderCircle,
  RefreshCw,
  Search,
  Trophy,
  X,
} from 'lucide-react'
import { api } from '../lib/api'
import {
  DonutBreakdownCard,
  LockedFeaturePreview,
  MetricStatCard,
  MonthlyTrendChart,
  ProgressionRail,
} from './StatsVisualKit'
import './ClientStatsPanel.css'

export type WeekdayPoint = {
  day: string
  sessions: number
  share_percent?: number
}

export type ClientStatsResponse = {
  access: {
    level: 0 | 1 | 2
    tier: string
    attended_sessions: number
    qualifying_review_count: number
    review_milestone: number
    next_unlock_at: number | null
    remaining_reviews_for_next: number
    tiers: Array<{
      level: number
      threshold: number
      label: string
      rank_label: string
      unlocked: boolean
      features: string[]
    }>
  }
  summary: {
    completed_sessions: number
    unique_coaches: number
    unique_disciplines: number
    first_session_at: string | null
    last_session_at: string | null
  }
  disciplines: Array<{
    name: string
    icon_key: string
    sessions: number
    hours: number | null
    share_percent: number
  }>
  history: Array<{
    id: string
    starts_at: string
    service_name: string
    coach_name: string
    category_name: string
    category_icon: string
    mode: string
    duration_minutes: number
  }>
  advanced: null | {
    total_hours: number
    avg_session_minutes: number
    monthly_series: Array<{
      month_key: string
      label: string
      year: number
      sessions: number
      hours: number
    }>
    weekday_distribution: WeekdayPoint[]
    weekday_distribution_90d?: WeekdayPoint[]
    records: {
      longest_session_minutes: number
      best_month_label: string | null
      best_month_sessions: number
      best_month_hours: number
      top_discipline: string | null
      top_coach_name: string | null
      top_coach_sessions: number
    }
    streaks: {
      current_weeks: number
      best_weeks: number
      active_months_streak: number
      weekly_activity: Array<{
        week_start: string
        week_label: string
        sessions: number
        active: boolean
      }>
    }
  }
  elite: null | {
    comparisons: {
      sample_size: number
      avg_sessions: number
      avg_hours: number
      avg_categories: number
      sessions_percentile: number
      hours_percentile: number
      user_sessions: number
      user_hours: number
      user_categories: number
    }
    wrapped: {
      year: number
      archetype: string
      headline: string
      total_sessions: number
      total_hours: number
      favorite_discipline: string
      favorite_discipline_sessions?: number
      favorite_coach: string
      favorite_coach_sessions?: number
      best_month: string
      best_streak_weeks: number
      sessions_percentile: number
      disciplines?: Array<{
        name: string
        sessions: number
        share_percent: number
      }>
      slides: Array<{
        id: string
        eyebrow: string
        metric: string
        secondary: string
        copy: string
      }>
    }
    quarterly_reports: Array<{
      period_key: string
      label: string
      short_label?: string
      year: number
      quarter: number
      sessions: number
      hours: number
      top_discipline: string
      active_weeks: number
      delta_sessions_pct: number | null
    }>
    annual_reports: Array<{
      year: number
      sessions: number
      hours: number
      unique_coaches: number
      top_discipline: string
      best_month: string
      avg_monthly_sessions: number
    }>
  }
}

let statsCache: { userId: string; expiresAt: number; promise: Promise<ClientStatsResponse>; data?: ClientStatsResponse } | undefined

export function prefetchClientStats(userId: string) {
  if (statsCache?.userId === userId && statsCache.expiresAt > Date.now()) return statsCache.promise
  const promise = api<ClientStatsResponse>('/api/v1/client/stats', { cache: 'no-store' })
    .then((data) => {
      if (statsCache?.promise === promise) statsCache.data = data
      return data
    })
    .catch((err) => {
      if (statsCache?.promise === promise) statsCache = undefined
      throw err
    })
  statsCache = { userId, expiresAt: Date.now() + 15_000, promise }
  return promise
}

export function clearClientStatsCache() {
  statsCache = undefined
}

const dateFormatter = new Intl.DateTimeFormat('es-ES', { day: 'numeric', month: 'short', year: 'numeric' })
const modeLabels: Record<string, string> = {
  online: 'Online',
  in_person: 'Presencial',
  presencial: 'Presencial',
  hybrid: 'Mixto',
  hibrido: 'Mixto',
}
const HISTORY_PAGE_SIZE = 15

type StatsSubTab = 'overview' | 'wrapped' | 'history'

function computeOrbSizes(userVal: number, avgVal: number): { userPx: number; avgPx: number } {
  const maxVal = Math.max(userVal, avgVal, 1)
  const scale = (v: number) => Math.round(46 + Math.sqrt(Math.max(0, v) / maxVal) * 46)
  return { userPx: scale(userVal), avgPx: scale(avgVal) }
}

function formatCompactNum(val: number) {
  return Number.isInteger(val) ? String(val) : val.toFixed(1).replace('.', ',')
}

export function ClientStatsPanel({ userId }: { userId: string }) {
  const [data, setData] = useState<ClientStatsResponse | null>(() =>
    statsCache?.userId === userId && statsCache.expiresAt > Date.now() ? statsCache.data ?? null : null,
  )
  const [error, setError] = useState(false)
  const [subTab, setSubTab] = useState<StatsSubTab>('overview')
  const [monthlyMetric, setMonthlyMetric] = useState<'sessions' | 'hours'>('sessions')
  const [weekdayScope, setWeekdayScope] = useState<'90d' | 'all'>('90d')
  const [reportScope, setReportScope] = useState<'quarterly' | 'annual'>('quarterly')
  const [reportMetric, setReportMetric] = useState<'sessions' | 'hours'>('sessions')
  const [historyQuery, setHistoryQuery] = useState('')
  const [historyDiscipline, setHistoryDiscipline] = useState('all')
  const [historyCoach, setHistoryCoach] = useState('all')
  const [visibleHistoryCount, setVisibleHistoryCount] = useState(HISTORY_PAGE_SIZE)
  const [refreshTick, setRefreshTick] = useState(0)

  useEffect(() => {
    let active = true
    void prefetchClientStats(userId)
      .then((res) => {
        if (!active) return
        setData(res)
        setError(false)
      })
      .catch(() => {
        if (active) setError(true)
      })
    return () => { active = false }
  }, [userId, refreshTick])

  const history = data?.history ?? []

  const historyFilterOptions = useMemo(() => {
    const discSet = new Set<string>()
    const coachSet = new Set<string>()
    for (const item of history) {
      if (item.category_name) discSet.add(item.category_name)
      if (item.coach_name) coachSet.add(item.coach_name)
    }
    return {
      disciplines: Array.from(discSet).sort((a, b) => a.localeCompare(b, 'es')),
      coaches: Array.from(coachSet).sort((a, b) => a.localeCompare(b, 'es')),
    }
  }, [history])

  const filteredHistory = useMemo(() => {
    const q = historyQuery.trim().toLowerCase()
    return history.filter((item) => {
      if (historyDiscipline !== 'all' && item.category_name !== historyDiscipline) return false
      if (historyCoach !== 'all' && item.coach_name !== historyCoach) return false
      if (q) {
        const haystack = `${item.service_name} ${item.coach_name} ${item.category_name}`.toLowerCase()
        if (!haystack.includes(q)) return false
      }
      return true
    })
  }, [history, historyQuery, historyDiscipline, historyCoach])

  const hasActiveHistoryFilters =
    historyQuery.trim() !== '' || historyDiscipline !== 'all' || historyCoach !== 'all'

  const resetHistoryFilters = () => {
    setHistoryQuery('')
    setHistoryDiscipline('all')
    setHistoryCoach('all')
    setVisibleHistoryCount(HISTORY_PAGE_SIZE)
  }

  const handleRefresh = () => {
    clearClientStatsCache()
    setError(false)
    setRefreshTick((v) => v + 1)
  }

  if (!data && error) {
    return (
      <section className="stats-panel" aria-labelledby="client-stats-title">
        <header className="stats-head">
          <h2 id="client-stats-title" className="form-title">Mis estadísticas</h2>
        </header>
        <div className="stats-state-box">
          <p role="alert">No se pudieron cargar tus estadísticas personales.</p>
          <button type="button" className="login-button" onClick={handleRefresh}>
            <RefreshCw aria-hidden="true" /> Reintentar
          </button>
        </div>
      </section>
    )
  }

  if (!data) {
    return (
      <section className="stats-panel" aria-labelledby="client-stats-title">
        <header className="stats-head">
          <h2 id="client-stats-title" className="form-title">Mis estadísticas</h2>
        </header>
        <div className="stats-state-box" role="status">
          <LoaderCircle className="spin" aria-hidden="true" /> Cargando tus estadísticas…
        </div>
      </section>
    )
  }

  const { access, summary, disciplines, advanced, elite } = data
  const levelIcons = [Activity, BarChart3, Trophy]

  const progressionStops = access.tiers.map((tier, idx) => ({
    key: tier.level,
    threshold: tier.threshold,
    shortLabel: tier.threshold === 0 ? 'Inicio' : `${tier.threshold} ${tier.threshold === 1 ? 'reseña' : 'reseñas'}`,
    title: tier.label,
    subtitle: tier.rank_label,
    reached: tier.unlocked,
    icon: levelIcons[idx] ?? Award,
    features: tier.features,
    actionTo: !tier.unlocked ? '/reservas' : undefined,
    actionLabel: !tier.unlocked ? 'Dejar una reseña' : undefined,
  }))

  const weekdayData =
    weekdayScope === '90d' && advanced?.weekday_distribution_90d?.some((d) => d.sessions > 0)
      ? advanced.weekday_distribution_90d
      : advanced?.weekday_distribution ?? []

  const effectiveWeekdayScope =
    weekdayScope === '90d' && !advanced?.weekday_distribution_90d?.some((d) => d.sessions > 0)
      ? 'all'
      : weekdayScope

  const quarterlyChartData = (elite?.quarterly_reports ?? [])
    .slice()
    .reverse()
    .map((q) => ({
      label: q.label,
      sessions: q.sessions,
      hours: q.hours,
      top_discipline: q.top_discipline,
      period_key: q.period_key,
    }))

  const annualChartData = (elite?.annual_reports ?? [])
    .slice()
    .reverse()
    .map((a) => ({
      label: String(a.year),
      sessions: a.sessions,
      hours: a.hours,
      top_discipline: a.top_discipline,
      best_month: a.best_month,
    }))

  const wrappedDisciplines =
    elite?.wrapped.disciplines && elite.wrapped.disciplines.length > 0
      ? elite.wrapped.disciplines
      : disciplines.slice(0, 5).map((d) => ({ name: d.name, sessions: d.sessions, share_percent: d.share_percent }))

  const visibleHistory = filteredHistory.slice(0, visibleHistoryCount)
  const remainingHistory = Math.max(0, filteredHistory.length - visibleHistory.length)

  return (
    <section className="stats-panel" aria-labelledby="client-stats-title">
      <header className="stats-head">
        <h2 id="client-stats-title" className="form-title">Mis estadísticas</h2>
        <div className="stats-head-actions">
          <Link className="stats-pill-link" to="/cuenta/recompensas">
            <Award aria-hidden="true" /> Recompensas
          </Link>
          <button type="button" className="rec-refresh-btn" aria-label="Actualizar estadísticas" onClick={handleRefresh}>
            <RefreshCw aria-hidden="true" />
          </button>
        </div>
      </header>

      <ProgressionRail
        title="Camino de estadísticas"
        counterLabel={`${access.qualifying_review_count} ${access.qualifying_review_count === 1 ? 'reseña verificada' : 'reseñas verificadas'}`}
        currentValue={Math.max(access.qualifying_review_count, access.review_milestone)}
        unitSingular="reseña verificada"
        unitPlural="reseñas verificadas"
        stops={progressionStops}
      />

      <nav className="rec-subtabs" role="tablist" aria-label="Vistas de estadísticas personales">
        <button
          type="button"
          role="tab"
          aria-selected={subTab === 'overview'}
          className={subTab === 'overview' ? 'is-active' : ''}
          onClick={() => setSubTab('overview')}
        >
          Resumen y evolución
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={subTab === 'wrapped'}
          className={subTab === 'wrapped' ? 'is-active' : ''}
          onClick={() => setSubTab('wrapped')}
        >
          Wrapped e informes
          {!elite && <span className="rec-tab-count">15 reseñas</span>}
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={subTab === 'history'}
          className={subTab === 'history' ? 'is-active' : ''}
          onClick={() => setSubTab('history')}
        >
          Historial <span className="rec-tab-count">{summary.completed_sessions}</span>
        </button>
      </nav>

      {subTab === 'overview' && (
        <div className="stats-stage" role="tabpanel" aria-label="Resumen y evolución">
          <div className="svk-kpi-grid">
            <MetricStatCard
              label="Sesiones completadas"
              value={String(summary.completed_sessions)}
              sub={summary.last_session_at ? `Última: ${dateFormatter.format(new Date(summary.last_session_at))}` : undefined}
              featured
            />
            <MetricStatCard
              label="Horas entrenadas"
              value={advanced ? `${advanced.total_hours} h` : '—'}
              sub={advanced ? `Media ${advanced.avg_session_minutes} min` : '1 reseña verificada'}
              locked={!advanced}
            />
            <MetricStatCard
              label="Racha semanal"
              value={advanced ? `${advanced.streaks.current_weeks} sem.` : '—'}
              sub={advanced ? `Mejor: ${advanced.streaks.best_weeks} sem.` : '1 reseña verificada'}
              locked={!advanced}
            />
            <MetricStatCard
              label="Entrenadores"
              value={String(summary.unique_coaches)}
              sub={`${summary.unique_disciplines} ${summary.unique_disciplines === 1 ? 'disciplina' : 'disciplinas'}`}
            />
          </div>

          {advanced ? (
            <>
              <div className="svk-charts-grid">
                <MonthlyTrendChart
                  title="Evolución mensual"
                  data={advanced.monthly_series}
                  seriesKey={monthlyMetric}
                  seriesLabel={monthlyMetric === 'sessions' ? 'Sesiones' : 'Horas'}
                  variant="area"
                  valueFormatter={(val) => (monthlyMetric === 'hours' ? `${val} h` : `${val} ses.`)}
                  controls={
                    <>
                      <button
                        type="button"
                        className={monthlyMetric === 'sessions' ? 'is-active' : ''}
                        onClick={() => setMonthlyMetric('sessions')}
                      >
                        Sesiones
                      </button>
                      <button
                        type="button"
                        className={monthlyMetric === 'hours' ? 'is-active' : ''}
                        onClick={() => setMonthlyMetric('hours')}
                      >
                        Horas
                      </button>
                    </>
                  }
                />

                <MonthlyTrendChart
                  title="Días que más entrenas"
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
                    <h3>Constancia semanal</h3>
                    <span className="svk-rail-counter">
                      Racha actual: {advanced.streaks.current_weeks} {advanced.streaks.current_weeks === 1 ? 'sem.' : 'sem.'}
                    </span>
                  </header>
                  <div className="stats-streak-strip" aria-label="Sesiones por semana en las últimas 12 semanas">
                    {advanced.streaks.weekly_activity.map((week) => {
                      const intensity = week.sessions >= 2 ? 'is-strong' : week.sessions === 1 ? 'is-active' : ''
                      return (
                        <div
                          key={week.week_start}
                          className={`stats-streak-week ${intensity}`}
                          title={`Semana del ${week.week_label}: ${week.sessions} ${week.sessions === 1 ? 'sesión' : 'sesiones'}`}
                        >
                          <span className="stats-streak-orb">{week.sessions > 0 ? week.sessions : ''}</span>
                          <small>{week.week_label}</small>
                        </div>
                      )
                    })}
                  </div>
                </section>

                <section className="svk-chart-card">
                  <header className="svk-chart-head">
                    <h3>Récords personales</h3>
                  </header>
                  <dl className="stats-records-grid">
                    <div>
                      <dt><Trophy aria-hidden="true" /> Mejor mes</dt>
                      <dd>
                        <strong>{advanced.records.best_month_label || 'Sin datos'}</strong>
                        {advanced.records.best_month_sessions > 0 && (
                          <small>{advanced.records.best_month_sessions} sesiones</small>
                        )}
                      </dd>
                    </div>
                    <div>
                      <dt><Clock aria-hidden="true" /> Sesión más larga</dt>
                      <dd>
                        <strong>{advanced.records.longest_session_minutes ? `${advanced.records.longest_session_minutes} min` : '—'}</strong>
                      </dd>
                    </div>
                    <div>
                      <dt><Flame aria-hidden="true" /> Mejor racha</dt>
                      <dd>
                        <strong>{advanced.streaks.best_weeks} {advanced.streaks.best_weeks === 1 ? 'semana' : 'semanas'}</strong>
                      </dd>
                    </div>
                    <div>
                      <dt><Award aria-hidden="true" /> Entrenador habitual</dt>
                      <dd>
                        <strong>{advanced.records.top_coach_name || '—'}</strong>
                        {advanced.records.top_coach_sessions > 0 && (
                          <small>{advanced.records.top_coach_sessions} sesiones</small>
                        )}
                      </dd>
                    </div>
                  </dl>
                </section>
              </div>
            </>
          ) : (
            <LockedFeaturePreview
              title="Gráficas mensuales, récords y rachas"
              requirement="1 reseña verificada"
              remainingLabel="Deja tu primera reseña verificada tras un entrenamiento asistido."
              highlights={['Horas totales', 'Gráficas mensuales', 'Récords personales', 'Constancia semanal']}
              actionTo="/reservas"
              actionLabel="Ir a entrenamientos"
            />
          )}

          <DonutBreakdownCard
            title="Disciplinas entrenadas"
            centerValue={String(summary.completed_sessions)}
            centerLabel={summary.completed_sessions === 1 ? 'sesión' : 'sesiones'}
            slices={disciplines.map((d) => ({
              key: d.name,
              label: d.name,
              value: d.sessions,
              valueLabel: `${d.sessions} ${d.sessions === 1 ? 'sesión' : 'sesiones'}`,
              meta: d.hours !== null ? `${d.hours} h` : undefined,
            }))}
            emptyCopy="Cuando completes tu primera sesión asistida aparecerá aquí tu reparto por disciplinas."
          />
        </div>
      )}

      {subTab === 'wrapped' && (
        <div className="stats-stage" role="tabpanel" aria-label="Wrapped e informes">
          {elite ? (
            <>
              <section className="stats-wrapped-board" aria-label={`Resumen ${elite.wrapped.year}`}>
                <header className="svk-chart-head">
                  <div>
                    <h3>Resumen {elite.wrapped.year}</h3>
                    <p>{elite.wrapped.headline}</p>
                  </div>
                  <span className="svk-rail-counter">{elite.wrapped.archetype}</span>
                </header>

                <div className="stats-wrapped-visual">
                  <div className="stats-orb-cluster" aria-label={`Hitos principales de ${elite.wrapped.year}`}>
                    <div className="stats-orb stats-orb-xl stats-orb-acid">
                      <strong>{elite.wrapped.total_sessions}</strong>
                      <span>sesiones</span>
                    </div>
                    <div className="stats-orb stats-orb-lg stats-orb-ink">
                      <strong>{elite.wrapped.total_hours} h</strong>
                      <span>entrenadas</span>
                    </div>
                    <div className="stats-orb stats-orb-md stats-orb-soft">
                      <strong>{elite.wrapped.favorite_discipline}</strong>
                      <span>favorita</span>
                    </div>
                    <div className="stats-orb stats-orb-md stats-orb-neutral">
                      <strong>{elite.wrapped.favorite_coach}</strong>
                      <span>entrenador top</span>
                    </div>
                    <div className="stats-orb stats-orb-sm stats-orb-neutral">
                      <strong>{elite.wrapped.best_streak_weeks} sem.</strong>
                      <span>mejor racha</span>
                    </div>
                    <div className="stats-orb stats-orb-sm stats-orb-soft">
                      <strong>{elite.wrapped.best_month}</strong>
                      <span>mejor mes</span>
                    </div>
                  </div>

                  {wrappedDisciplines.length > 0 && (
                    <div className="stats-wrapped-mix">
                      <DonutBreakdownCard
                        title={`Tu reparto en ${elite.wrapped.year}`}
                        centerValue={String(elite.wrapped.total_sessions)}
                        centerLabel="sesiones"
                        slices={wrappedDisciplines.map((d) => ({
                          key: d.name,
                          label: d.name,
                          value: d.sessions,
                          valueLabel: `${d.sessions} ses.`,
                        }))}
                      />
                    </div>
                  )}
                </div>
              </section>

              <section className="svk-chart-card" aria-label="Tú frente a la comunidad">
                <header className="svk-chart-head">
                  <h3>Tú frente a la comunidad</h3>
                  {elite.comparisons.sample_size > 0 && (
                    <span className="stats-subtle-meta">Media de {elite.comparisons.sample_size} usuarios activos</span>
                  )}
                </header>

                <div className="stats-compare-grid">
                  {[
                    {
                      id: 'sessions',
                      title: 'Sesiones',
                      userVal: elite.comparisons.user_sessions,
                      avgVal: elite.comparisons.avg_sessions,
                      userLabel: formatCompactNum(elite.comparisons.user_sessions),
                      avgLabel: formatCompactNum(elite.comparisons.avg_sessions),
                    },
                    {
                      id: 'hours',
                      title: 'Horas entrenadas',
                      userVal: elite.comparisons.user_hours,
                      avgVal: elite.comparisons.avg_hours,
                      userLabel: `${formatCompactNum(elite.comparisons.user_hours)} h`,
                      avgLabel: `${formatCompactNum(elite.comparisons.avg_hours)} h`,
                    },
                    {
                      id: 'disciplines',
                      title: 'Disciplinas',
                      userVal: elite.comparisons.user_categories,
                      avgVal: elite.comparisons.avg_categories,
                      userLabel: formatCompactNum(elite.comparisons.user_categories),
                      avgLabel: formatCompactNum(elite.comparisons.avg_categories),
                    },
                  ].map((item) => {
                    const { userPx, avgPx } = computeOrbSizes(item.userVal, item.avgVal)
                    return (
                      <article className="stats-compare-card" key={item.id}>
                        <h4>{item.title}</h4>
                        <div className="stats-compare-orbs">
                          <div className="stats-compare-col">
                            <span
                              className="stats-compare-bubble is-user"
                              style={{ width: `${userPx}px`, height: `${userPx}px` }}
                            >
                              <strong>{item.userLabel}</strong>
                            </span>
                            <small>Tú</small>
                          </div>
                          <div className="stats-compare-col">
                            <span
                              className="stats-compare-bubble is-avg"
                              style={{ width: `${avgPx}px`, height: `${avgPx}px` }}
                            >
                              <strong>{item.avgLabel}</strong>
                            </span>
                            <small>Media</small>
                          </div>
                        </div>
                      </article>
                    )
                  })}
                </div>
              </section>

              <section className="svk-chart-card">
                <header className="svk-chart-head">
                  <h3>Evolución por periodo</h3>
                  <div className="stats-head-actions">
                    <div className="svk-chart-controls">
                      <button
                        type="button"
                        className={reportScope === 'quarterly' ? 'is-active' : ''}
                        onClick={() => setReportScope('quarterly')}
                      >
                        Trimestres
                      </button>
                      <button
                        type="button"
                        className={reportScope === 'annual' ? 'is-active' : ''}
                        onClick={() => setReportScope('annual')}
                      >
                        Años
                      </button>
                    </div>
                    <div className="svk-chart-controls">
                      <button
                        type="button"
                        className={reportMetric === 'sessions' ? 'is-active' : ''}
                        onClick={() => setReportMetric('sessions')}
                      >
                        Sesiones
                      </button>
                      <button
                        type="button"
                        className={reportMetric === 'hours' ? 'is-active' : ''}
                        onClick={() => setReportMetric('hours')}
                      >
                        Horas
                      </button>
                    </div>
                  </div>
                </header>

                <MonthlyTrendChart
                  title={reportScope === 'quarterly' ? 'Actividad por trimestre' : 'Actividad por año'}
                  data={reportScope === 'quarterly' ? quarterlyChartData : annualChartData}
                  xKey="label"
                  seriesKey={reportMetric}
                  seriesLabel={reportMetric === 'hours' ? 'Horas' : 'Sesiones'}
                  variant="bar"
                  highlightPeak
                  valueFormatter={(val) => (reportMetric === 'hours' ? `${val} h` : `${val} ses.`)}
                  emptyCopy={
                    reportScope === 'quarterly'
                      ? 'Aún no tienes trimestres con sesiones completadas.'
                      : 'Aún no tienes informes anuales disponibles.'
                  }
                />

                {reportScope === 'quarterly' && elite.quarterly_reports.length > 0 && (
                  <ul className="stats-period-chips" aria-label="Resumen por trimestre">
                    {elite.quarterly_reports.map((report) => (
                      <li key={report.period_key}>
                        <strong>{report.label}</strong>
                        <span>{report.sessions} ses. · {report.hours} h</span>
                        <small>{report.top_discipline}</small>
                      </li>
                    ))}
                  </ul>
                )}

                {reportScope === 'annual' && elite.annual_reports.length > 0 && (
                  <ul className="stats-period-chips" aria-label="Resumen por año">
                    {elite.annual_reports.map((report) => (
                      <li key={report.year}>
                        <strong>{report.year}</strong>
                        <span>{report.sessions} ses. · {report.hours} h</span>
                        <small>Mejor mes: {report.best_month}</small>
                      </li>
                    ))}
                  </ul>
                )}
              </section>
            </>
          ) : (
            <LockedFeaturePreview
              title="Resumen anual, comparativas e informes"
              requirement="15 reseñas verificadas"
              remainingLabel={`Te ${Math.max(1, 15 - Math.max(access.qualifying_review_count, access.review_milestone)) === 1 ? 'falta 1 reseña verificada' : `faltan ${Math.max(1, 15 - Math.max(access.qualifying_review_count, access.review_milestone))} reseñas verificadas`}.`}
              highlights={['Resumen anual visual', 'Tú frente a la comunidad', 'Informes trimestrales y anuales', 'Voto ×1,5']}
              actionTo="/cuenta/recompensas"
              actionLabel="Ver recompensas"
            />
          )}
        </div>
      )}

      {subTab === 'history' && (
        <div className="stats-stage" role="tabpanel" aria-label="Historial de entrenamientos">
          <section className="svk-chart-card">
            <header className="svk-chart-head">
              <h3>Historial de entrenamientos</h3>
              <span className="svk-rail-counter">
                {hasActiveHistoryFilters
                  ? `${filteredHistory.length} de ${history.length}`
                  : `${summary.completed_sessions} en total`}
              </span>
            </header>

            {history.length > 0 && (
              <div className="stats-history-filters" role="search" aria-label="Filtrar historial">
                <div className="stats-history-search">
                  <Search aria-hidden="true" />
                  <input
                    type="search"
                    aria-label="Buscar entrenamiento o entrenador"
                    placeholder="Buscar entrenamiento o entrenador…"
                    value={historyQuery}
                    onChange={(e) => {
                      setHistoryQuery(e.target.value)
                      setVisibleHistoryCount(HISTORY_PAGE_SIZE)
                    }}
                  />
                </div>

                <label className="stats-history-select">
                  <span>Disciplina</span>
                  <select
                    value={historyDiscipline}
                    onChange={(e) => {
                      setHistoryDiscipline(e.target.value)
                      setVisibleHistoryCount(HISTORY_PAGE_SIZE)
                    }}
                  >
                    <option value="all">Todas</option>
                    {historyFilterOptions.disciplines.map((disc) => (
                      <option key={disc} value={disc}>{disc}</option>
                    ))}
                  </select>
                </label>

                <label className="stats-history-select">
                  <span>Entrenador</span>
                  <select
                    value={historyCoach}
                    onChange={(e) => {
                      setHistoryCoach(e.target.value)
                      setVisibleHistoryCount(HISTORY_PAGE_SIZE)
                    }}
                  >
                    <option value="all">Todos</option>
                    {historyFilterOptions.coaches.map((coach) => (
                      <option key={coach} value={coach}>{coach}</option>
                    ))}
                  </select>
                </label>

                {hasActiveHistoryFilters && (
                  <button type="button" className="stats-filter-reset" onClick={resetHistoryFilters}>
                    <X aria-hidden="true" /> Limpiar
                  </button>
                )}
              </div>
            )}

            {history.length === 0 ? (
              <div className="svk-chart-empty">
                Aún no tienes sesiones completadas con asistencia confirmada.
              </div>
            ) : filteredHistory.length === 0 ? (
              <div className="svk-chart-empty">
                No hay sesiones que coincidan con estos filtros.
              </div>
            ) : (
              <>
                <ul className="stats-history-list">
                  {visibleHistory.map((item) => (
                    <li key={item.id}>
                      <div className="stats-history-main">
                        <strong>{item.service_name}</strong>
                        <span>{item.coach_name} · {item.category_name}</span>
                      </div>
                      <div className="stats-history-meta">
                        <span><Calendar aria-hidden="true" /> {dateFormatter.format(new Date(item.starts_at))}</span>
                        <span className="stats-history-chip">{item.duration_minutes} min</span>
                        <span className="stats-history-chip">{modeLabels[item.mode] || item.mode}</span>
                      </div>
                    </li>
                  ))}
                </ul>

                <footer className="stats-history-footer">
                  <span className="stats-subtle-meta">
                    Mostrando {visibleHistory.length} de {filteredHistory.length}
                  </span>
                  {remainingHistory > 0 && (
                    <div className="stats-history-pager">
                      <button
                        type="button"
                        className="stats-pill-link"
                        onClick={() => setVisibleHistoryCount((c) => c + HISTORY_PAGE_SIZE)}
                      >
                        Mostrar {Math.min(HISTORY_PAGE_SIZE, remainingHistory)} más
                      </button>
                      {remainingHistory > HISTORY_PAGE_SIZE && (
                        <button
                          type="button"
                          className="stats-pill-link"
                          onClick={() => setVisibleHistoryCount(filteredHistory.length)}
                        >
                          Ver todas ({filteredHistory.length})
                        </button>
                      )}
                    </div>
                  )}
                </footer>
              </>
            )}
          </section>
        </div>
      )}
    </section>
  )
}
