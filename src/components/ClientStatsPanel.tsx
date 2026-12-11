import { useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import {
  Activity,
  Award,
  BarChart3,
  Calendar,
  ChevronLeft,
  ChevronRight,
  Clock,
  Flame,
  LoaderCircle,
  RefreshCw,
  Sparkles,
  Trophy,
  Users,
} from 'lucide-react'
import { api } from '../lib/api'
import {
  LockedFeaturePreview,
  MetricStatCard,
  MonthlyTrendChart,
  ProgressionRail,
  RankedBreakdownList,
} from './StatsVisualKit'
import './ClientStatsPanel.css'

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
    weekday_distribution: Array<{ day: string; sessions: number }>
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
      favorite_coach: string
      best_month: string
      best_streak_weeks: number
      sessions_percentile: number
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
const modeLabels: Record<string, string> = { online: 'Online', in_person: 'Presencial', hybrid: 'Mixto' }

type StatsSubTab = 'overview' | 'wrapped' | 'history'

export function ClientStatsPanel({ userId }: { userId: string }) {
  const [data, setData] = useState<ClientStatsResponse | null>(() =>
    statsCache?.userId === userId && statsCache.expiresAt > Date.now() ? statsCache.data ?? null : null,
  )
  const [error, setError] = useState(false)
  const [subTab, setSubTab] = useState<StatsSubTab>('overview')
  const [monthlyMetric, setMonthlyMetric] = useState<'sessions' | 'hours'>('sessions')
  const [slideIdx, setSlideIdx] = useState(0)
  const [reportScope, setReportScope] = useState<'quarterly' | 'annual'>('quarterly')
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

  const { access, summary, disciplines, history, advanced, elite } = data
  const levelIcons = [Activity, BarChart3, Sparkles]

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

  const slides = elite?.wrapped.slides ?? []
  const currentSlide = slides[slideIdx % Math.max(1, slides.length)]

  return (
    <section className="stats-panel" aria-labelledby="client-stats-title">
      <header className="stats-head">
        <div>
          <h2 id="client-stats-title" className="form-title">Mis estadísticas</h2>
          <p className="stats-subtitle">
            Tus entrenamientos completados, evolución mensual y desbloqueos según tus reseñas verificadas.
          </p>
        </div>
        <div className="stats-head-actions">
          <Link className="stats-pill-link" to="/cuenta/recompensas">
            <Award aria-hidden="true" /> Ver recompensas
          </Link>
          <button type="button" className="rec-refresh-btn" aria-label="Actualizar estadísticas" onClick={handleRefresh}>
            <RefreshCw aria-hidden="true" />
          </button>
        </div>
      </header>

      <ProgressionRail
        title="Camino de estadísticas"
        subtitle="Cada reseña verificada amplía tus métricas, gráficas y resúmenes personalizados."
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
              sub={summary.last_session_at ? `Última: ${dateFormatter.format(new Date(summary.last_session_at))}` : 'Asistencia confirmada'}
              icon={Activity}
              accent="lime"
            />
            <MetricStatCard
              label="Horas entrenadas"
              value={advanced ? `${advanced.total_hours} h` : 'Bloqueado'}
              sub={advanced ? `Media de ${advanced.avg_session_minutes} min por sesión` : 'Se desbloquea con 1 reseña verificada'}
              icon={Clock}
              accent="blue"
              locked={!advanced}
            />
            <MetricStatCard
              label="Racha semanal"
              value={advanced ? `${advanced.streaks.current_weeks} sem.` : 'Bloqueado'}
              sub={advanced ? `Mejor racha: ${advanced.streaks.best_weeks} semanas seguidas` : 'Se desbloquea con 1 reseña verificada'}
              icon={Flame}
              accent="gold"
              locked={!advanced}
            />
            <MetricStatCard
              label="Entrenadores"
              value={String(summary.unique_coaches)}
              sub={`${summary.unique_disciplines} ${summary.unique_disciplines === 1 ? 'disciplina distinta' : 'disciplinas distintas'}`}
              icon={Users}
              accent="violet"
            />
          </div>

          {advanced ? (
            <>
              <div className="svk-charts-grid">
                <MonthlyTrendChart
                  title="Evolución mensual"
                  subtitle="Últimos 12 meses de entrenamientos con asistencia confirmada"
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
                  title="Ritmo por día de la semana"
                  subtitle="Cuándo entrenas con mayor frecuencia"
                  data={advanced.weekday_distribution}
                  xKey="day"
                  seriesKey="sessions"
                  seriesLabel="Sesiones"
                  variant="bar"
                  valueFormatter={(val) => `${val} ${val === 1 ? 'sesión' : 'sesiones'}`}
                />
              </div>

              <div className="svk-charts-grid">
                <section className="svk-chart-card">
                  <header className="svk-chart-head">
                    <div>
                      <h3>Rachas de constancia</h3>
                      <p>Actividad en las últimas 12 semanas</p>
                    </div>
                    <span className="svk-rail-counter">
                      {advanced.streaks.active_months_streak} {advanced.streaks.active_months_streak === 1 ? 'mes seguido' : 'meses seguidos'}
                    </span>
                  </header>
                  <div className="stats-streak-grid" aria-label="Actividad de las últimas 12 semanas">
                    {advanced.streaks.weekly_activity.map((week) => (
                      <div
                        key={week.week_start}
                        className={`stats-streak-cell${week.active ? ' is-active' : ''}`}
                        title={`${week.week_label}: ${week.sessions} ${week.sessions === 1 ? 'sesión' : 'sesiones'}`}
                      >
                        <span className="stats-streak-dot">{week.sessions || '·'}</span>
                        <small>{week.week_label}</small>
                      </div>
                    ))}
                  </div>
                </section>

                <section className="svk-chart-card">
                  <header className="svk-chart-head">
                    <div>
                      <h3>Récords personales</h3>
                      <p>Tus mejores marcas acumuladas</p>
                    </div>
                  </header>
                  <dl className="stats-records-grid">
                    <div>
                      <dt><Trophy aria-hidden="true" /> Mejor mes</dt>
                      <dd>
                        <strong>{advanced.records.best_month_label || 'Sin datos'}</strong>
                        {advanced.records.best_month_sessions > 0 && (
                          <small>{advanced.records.best_month_sessions} sesiones · {advanced.records.best_month_hours} h</small>
                        )}
                      </dd>
                    </div>
                    <div>
                      <dt><Clock aria-hidden="true" /> Sesión más larga</dt>
                      <dd>
                        <strong>{advanced.records.longest_session_minutes ? `${advanced.records.longest_session_minutes} min` : '—'}</strong>
                        <small>Duración confirmada</small>
                      </dd>
                    </div>
                    <div>
                      <dt><Flame aria-hidden="true" /> Mejor racha</dt>
                      <dd>
                        <strong>{advanced.streaks.best_weeks} {advanced.streaks.best_weeks === 1 ? 'semana' : 'semanas'}</strong>
                        <small>Semanas consecutivas entrenando</small>
                      </dd>
                    </div>
                    <div>
                      <dt><Award aria-hidden="true" /> Entrenador frecuente</dt>
                      <dd>
                        <strong>{advanced.records.top_coach_name || '—'}</strong>
                        {advanced.records.top_coach_sessions > 0 && (
                          <small>{advanced.records.top_coach_sessions} sesiones completadas</small>
                        )}
                      </dd>
                    </div>
                  </dl>
                </section>
              </div>
            </>
          ) : (
            <LockedFeaturePreview
              title="Desbloquea tus gráficas mensuales, récords y rachas"
              requirement="Nivel 1 · 1 reseña verificada"
              remainingLabel="Completa tu primera reseña verificada tras un entrenamiento asistido para activar las horas totales, la evolución mensual y tus récords."
              highlights={['Horas totales entrenadas', 'Gráficas mensuales interactivas', 'Récords personales', 'Rachas de constancia']}
              actionTo="/reservas"
              actionLabel="Ir a mis entrenamientos"
            />
          )}

          <RankedBreakdownList
            title="Disciplinas entrenadas"
            subtitle="Reparto de tus sesiones completadas por categoría"
            items={disciplines.map((d) => ({
              key: d.name,
              label: d.name,
              meta: d.hours !== null ? `${d.hours} h · ${d.share_percent} %` : `${d.share_percent} %`,
              valueLabel: `${d.sessions} ${d.sessions === 1 ? 'sesión' : 'sesiones'}`,
              percent: d.share_percent,
            }))}
            emptyCopy="Cuando completes tu primera sesión asistida aparecerá aquí tu reparto por disciplinas."
          />
        </div>
      )}

      {subTab === 'wrapped' && (
        <div className="stats-stage" role="tabpanel" aria-label="Wrapped e informes">
          {elite ? (
            <>
              <section className="stats-wrapped-hero" aria-label={`CoachConnect Wrapped ${elite.wrapped.year}`}>
                <div className="stats-wrapped-top">
                  <span className="stats-wrapped-tag">
                    <Sparkles aria-hidden="true" /> CoachConnect Wrapped {elite.wrapped.year}
                  </span>
                  <span className="stats-wrapped-archetype">{elite.wrapped.archetype}</span>
                </div>

                {currentSlide && (
                  <div className="stats-wrapped-slide" key={currentSlide.id}>
                    <span className="stats-wrapped-eyebrow">{currentSlide.eyebrow}</span>
                    <strong className="stats-wrapped-metric">{currentSlide.metric}</strong>
                    <span className="stats-wrapped-secondary">{currentSlide.secondary}</span>
                    <p>{currentSlide.copy}</p>
                  </div>
                )}

                <div className="stats-wrapped-controls">
                  <div className="stats-wrapped-dots" role="tablist" aria-label="Tarjetas del Wrapped">
                    {slides.map((slide, idx) => (
                      <button
                        key={slide.id}
                        type="button"
                        role="tab"
                        aria-selected={idx === slideIdx}
                        aria-label={`Tarjeta ${idx + 1}: ${slide.eyebrow}`}
                        className={idx === slideIdx ? 'is-active' : ''}
                        onClick={() => setSlideIdx(idx)}
                      />
                    ))}
                  </div>
                  <div className="stats-wrapped-nav">
                    <button
                      type="button"
                      aria-label="Tarjeta anterior"
                      onClick={() => setSlideIdx((i) => (i - 1 + slides.length) % slides.length)}
                    >
                      <ChevronLeft aria-hidden="true" />
                    </button>
                    <button
                      type="button"
                      aria-label="Siguiente tarjeta"
                      onClick={() => setSlideIdx((i) => (i + 1) % slides.length)}
                    >
                      <ChevronRight aria-hidden="true" />
                    </button>
                  </div>
                </div>
              </section>

              <section className="svk-chart-card" aria-label="Comparativas anónimas con la comunidad">
                <header className="svk-chart-head">
                  <div>
                    <h3>Comparativa anónima con la comunidad</h3>
                    <p>
                      Percentiles y medias agregadas sobre {elite.comparisons.sample_size} usuarios activos. Nunca se muestran datos identificables de terceros.
                    </p>
                  </div>
                </header>
                <div className="stats-benchmarks-grid">
                  <article className="stats-benchmark-tile">
                    <span>Percentil en sesiones</span>
                    <strong>Top {Math.max(1, 100 - elite.comparisons.sessions_percentile + 1)} %</strong>
                    <small>
                      Tú: {elite.comparisons.user_sessions} · Media comunidad: {elite.comparisons.avg_sessions}
                    </small>
                    <div className="svk-bar-track" aria-hidden="true">
                      <span className="svk-bar-fill" style={{ width: `${elite.comparisons.sessions_percentile}%` }} />
                    </div>
                  </article>
                  <article className="stats-benchmark-tile">
                    <span>Percentil en horas</span>
                    <strong>Percentil {elite.comparisons.hours_percentile}</strong>
                    <small>
                      Tú: {elite.comparisons.user_hours} h · Media comunidad: {elite.comparisons.avg_hours} h
                    </small>
                    <div className="svk-bar-track" aria-hidden="true">
                      <span className="svk-bar-fill" style={{ width: `${elite.comparisons.hours_percentile}%` }} />
                    </div>
                  </article>
                  <article className="stats-benchmark-tile">
                    <span>Variedad de disciplinas</span>
                    <strong>{elite.comparisons.user_categories}</strong>
                    <small>Media comunidad: {elite.comparisons.avg_categories} disciplinas</small>
                  </article>
                </div>
              </section>

              <section className="svk-chart-card">
                <header className="svk-chart-head">
                  <div>
                    <h3>Informes trimestrales y anuales</h3>
                    <p>Evolución resumida por periodos</p>
                  </div>
                  <div className="svk-chart-controls">
                    <button
                      type="button"
                      className={reportScope === 'quarterly' ? 'is-active' : ''}
                      onClick={() => setReportScope('quarterly')}
                    >
                      Trimestrales
                    </button>
                    <button
                      type="button"
                      className={reportScope === 'annual' ? 'is-active' : ''}
                      onClick={() => setReportScope('annual')}
                    >
                      Anuales
                    </button>
                  </div>
                </header>

                {reportScope === 'quarterly' ? (
                  elite.quarterly_reports.length === 0 ? (
                    <div className="svk-chart-empty">Aún no tienes trimestres con sesiones completadas.</div>
                  ) : (
                    <div className="stats-reports-grid">
                      {elite.quarterly_reports.map((report) => (
                        <article className="stats-report-card" key={report.period_key}>
                          <header>
                            <strong>{report.label}</strong>
                            {report.delta_sessions_pct !== null && (
                              <span className={`stats-delta${report.delta_sessions_pct >= 0 ? ' is-up' : ' is-down'}`}>
                                {report.delta_sessions_pct >= 0 ? `+${report.delta_sessions_pct}%` : `${report.delta_sessions_pct}%`}
                              </span>
                            )}
                          </header>
                          <div className="stats-report-nums">
                            <span><strong>{report.sessions}</strong> sesiones</span>
                            <span><strong>{report.hours} h</strong> entrenadas</span>
                            <span><strong>{report.active_weeks}</strong> sem. activas</span>
                          </div>
                          <small>Disciplina principal: {report.top_discipline}</small>
                        </article>
                      ))}
                    </div>
                  )
                ) : elite.annual_reports.length === 0 ? (
                  <div className="svk-chart-empty">Aún no tienes informes anuales disponibles.</div>
                ) : (
                  <div className="stats-reports-grid">
                    {elite.annual_reports.map((report) => (
                      <article className="stats-report-card" key={report.year}>
                        <header>
                          <strong>Año {report.year}</strong>
                          <span className="svk-rail-counter">{report.avg_monthly_sessions} ses./mes</span>
                        </header>
                        <div className="stats-report-nums">
                          <span><strong>{report.sessions}</strong> sesiones</span>
                          <span><strong>{report.hours} h</strong> entrenadas</span>
                          <span><strong>{report.unique_coaches}</strong> entrenadores</span>
                        </div>
                        <small>Mejor mes: {report.best_month} · Top: {report.top_discipline}</small>
                      </article>
                    ))}
                  </div>
                )}
              </section>
            </>
          ) : (
            <LockedFeaturePreview
              title="Desbloquea tu CoachConnect Wrapped, comparativas e informes"
              requirement="Nivel 2 · 15 reseñas verificadas (Colaborador destacado)"
              remainingLabel={`Te ${Math.max(1, 15 - Math.max(access.qualifying_review_count, access.review_milestone)) === 1 ? 'falta 1 reseña verificada' : `faltan ${Math.max(1, 15 - Math.max(access.qualifying_review_count, access.review_milestone))} reseñas verificadas`} para acceder a tus comparativas anónimas, informes trimestrales/anuales y Wrapped personalizado.`}
              highlights={['CoachConnect Wrapped interactivo', 'Comparativas agregadas anónimas', 'Informes trimestrales y anuales', 'Voto comunitario ×1,5']}
              actionTo="/cuenta/recompensas"
              actionLabel="Ver mi progreso de reseñas"
            />
          )}
        </div>
      )}

      {subTab === 'history' && (
        <div className="stats-stage" role="tabpanel" aria-label="Historial de entrenamientos">
          <section className="svk-chart-card">
            <header className="svk-chart-head">
              <div>
                <h3>Historial de entrenamientos completados</h3>
                <p>Sesiones con asistencia confirmada</p>
              </div>
              <span className="svk-rail-counter">{summary.completed_sessions} en total</span>
            </header>
            {history.length === 0 ? (
              <div className="svk-chart-empty">
                Aún no tienes sesiones completadas con asistencia confirmada.
              </div>
            ) : (
              <ul className="stats-history-list">
                {history.map((item) => (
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
            )}
          </section>
        </div>
      )}
    </section>
  )
}
