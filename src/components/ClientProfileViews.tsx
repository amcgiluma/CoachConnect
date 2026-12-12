import { useEffect, useRef, useState, type ReactNode } from 'react'
import { Link } from 'react-router-dom'
import {
  Activity,
  AlertTriangle,
  Award,
  Calendar,
  Check,
  Clock,
  Eye,
  EyeOff,
  Flame,
  LoaderCircle,
  ShieldCheck,
  Star,
  UserCheck,
  UserMinus,
  Users,
  X,
} from 'lucide-react'
import {
  fetchFriendSocialProfile,
  fetchOperationalProfileForCoach,
  fetchSelfSocialPreview,
  getCachedOwnOperationalPreview,
  getCachedSelfSocialPreview,
  prefetchOwnOperationalPreview,
  prefetchSelfSocialPreview,
  projectSocialSelfPreview,
  saveTogetherPrivacy,
  setCachedSelfSocialPreview,
  type OperationalProfileData,
  type OperationalWindowMetrics,
  type SocialProfileData,
  type TogetherPrivacySettings,
} from '../lib/together'
import { DonutBreakdownCard, LockedFeaturePreview, MonthlyTrendChart } from './StatsVisualKit'
import './ClientProfileViews.css'

const monthYearFormatter = new Intl.DateTimeFormat('es-ES', { month: 'short', year: 'numeric' })

function formatMonthYear(iso?: string | null): string {
  if (!iso) return ''
  const dt = new Date(iso)
  return Number.isNaN(dt.getTime()) ? '' : monthYearFormatter.format(dt)
}

function formatNumberEs(value: number): string {
  return Number.isInteger(value) ? String(value) : value.toFixed(1).replace('.', ',')
}

export function ClientAvatarBadge({
  name,
  avatarUrl,
  size = 'md',
}: {
  name: string
  avatarUrl?: string | null
  size?: 'sm' | 'md' | 'lg'
}) {
  const initials = (name || 'CC')
    .trim()
    .split(/\s+/)
    .slice(0, 2)
    .map((p) => p[0]?.toUpperCase() || '')
    .join('') || 'CC'

  return (
    <span className={`cpv-avatar cpv-avatar-${size}`} aria-hidden={!avatarUrl}>
      {avatarUrl ? <img src={avatarUrl} alt={`Foto de ${name}`} /> : initials}
    </span>
  )
}

export function ClientIdentityHeader({
  name,
  avatarUrl,
  meta,
  badge,
}: {
  name: string
  avatarUrl?: string | null
  meta?: string
  badge?: ReactNode
}) {
  return (
    <div className="cpv-identity">
      <ClientAvatarBadge name={name} avatarUrl={avatarUrl} size="lg" />
      <div className="cpv-identity-copy">
        <div className="cpv-identity-title-row">
          <h3>{name}</h3>
          {badge}
        </div>
        {meta && <p className="cpv-identity-meta">{meta}</p>}
      </div>
    </div>
  )
}

const HISTORY_STATE_META: Record<
  OperationalProfileData['history_state'],
  { label: string; tone: 'neutral' | 'ok' | 'warn'; icon: typeof ShieldCheck }
> = {
  no_history: {
    label: 'Sin historial',
    tone: 'neutral',
    icon: Calendar,
  },
  clean: {
    label: 'Sin incidencias',
    tone: 'ok',
    icon: ShieldCheck,
  },
  has_incidents: {
    label: 'Con incidencias',
    tone: 'warn',
    icon: AlertTriangle,
  },
}

const CONDUCT_DIM_LABELS: Array<{ key: keyof NonNullable<OperationalProfileData['conduct_dimensions']>; label: string }> = [
  { key: 'punctuality', label: 'Puntualidad' },
  { key: 'communication', label: 'Comunicación' },
  { key: 'respect', label: 'Trato' },
  { key: 'commitment', label: 'Compromiso' },
]

export function OperationalProfileContent({
  data,
  compact = false,
}: {
  data: OperationalProfileData
  compact?: boolean
}) {
  const [windowKey, setWindowKey] = useState<'last_90_days' | 'all_time'>('last_90_days')

  useEffect(() => {
    setWindowKey('last_90_days')
  }, [data.client_id])

  const hasWindows = Boolean(data.windows)
  const activeMetrics: OperationalWindowMetrics = data.windows ? data.windows[windowKey] : data
  const stateInfo = HISTORY_STATE_META[activeMetrics.history_state]
  const StateIcon = stateInfo.icon
  const since = formatMonthYear(data.member_since)
  const hasHistory = activeMetrics.history_state !== 'no_history'
  const recentDays = data.window_days ?? 90

  const statusDetail =
    activeMetrics.history_state === 'no_history'
      ? hasWindows && windowKey === 'last_90_days' && data.windows!.all_time.history_state !== 'no_history'
        ? `Sin sesiones completadas en los últimos ${recentDays} días. Puedes consultar el histórico.`
        : 'Aún no tiene sesiones completadas en CoachConnect.'
      : activeMetrics.history_state === 'has_incidents'
        ? `${hasWindows ? (windowKey === 'last_90_days' ? `En los últimos ${recentDays} días: ` : 'En el histórico: ') : 'Registradas '}${activeMetrics.late_cancellations} ${activeMetrics.late_cancellations === 1 ? 'cancelación tardía' : 'cancelaciones tardías'} y ${activeMetrics.no_shows} ${activeMetrics.no_shows === 1 ? 'ausencia' : 'ausencias'}.`
        : null

  return (
    <div className={`cpv-body${compact ? ' is-compact' : ''}`}>
      <div className="cpv-op-head">
        <ClientIdentityHeader
          name={data.display_name}
          avatarUrl={data.avatar_url}
          meta={since ? `En CoachConnect desde ${since}` : undefined}
          badge={
            <span className={`cpv-state-pill is-${stateInfo.tone}`}>
              <StateIcon size={14} aria-hidden="true" />
              {stateInfo.label}
            </span>
          }
        />

        {hasWindows && (
          <div className="cpv-view-tabs cpv-window-tabs" role="tablist" aria-label="Periodo del historial operativo">
            <button
              type="button"
              role="tab"
              aria-selected={windowKey === 'last_90_days'}
              className={windowKey === 'last_90_days' ? 'is-active' : ''}
              onClick={() => setWindowKey('last_90_days')}
            >
              Últimos {recentDays} días
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={windowKey === 'all_time'}
              className={windowKey === 'all_time' ? 'is-active' : ''}
              onClick={() => setWindowKey('all_time')}
            >
              Histórico
            </button>
          </div>
        )}
      </div>

      {statusDetail && (
        <div className={`cpv-status-note is-${stateInfo.tone}`} role="status">
          <StateIcon size={16} aria-hidden="true" />
          <span>{statusDetail}</span>
        </div>
      )}

      <dl className="cpv-metric-grid" aria-label="Indicadores operativos del cliente">
        <div className="cpv-metric-item is-primary">
          <dt>Sesiones completadas</dt>
          <dd>{activeMetrics.completed_sessions}</dd>
        </div>
        <div className="cpv-metric-item">
          <dt>Asistencia</dt>
          <dd>
            {activeMetrics.reliability_percent != null
              ? `${formatNumberEs(activeMetrics.reliability_percent)} %`
              : hasHistory
                ? 'Sin cálculo'
                : 'Sin historial'}
          </dd>
        </div>
        <div className={`cpv-metric-item${activeMetrics.late_cancellations > 0 ? ' is-alert' : ''}`}>
          <dt>Cancelaciones tardías</dt>
          <dd>{activeMetrics.late_cancellations}</dd>
        </div>
        <div className={`cpv-metric-item${activeMetrics.no_shows > 0 ? ' is-alert' : ''}`}>
          <dt>Ausencias</dt>
          <dd>{activeMetrics.no_shows}</dd>
        </div>
      </dl>

      {activeMetrics.rating_visible && activeMetrics.star_rating != null && (
        <section className="cpv-section" aria-label="Valoración de entrenadores">
          <div className="cpv-section-head">
            <h4>Valoración agregada</h4>
            <span className="cpv-rating-chip">
              <Star size={14} fill="currentColor" aria-hidden="true" />
              {formatNumberEs(activeMetrics.star_rating)} / 5
              <small>
                ({activeMetrics.review_count} {activeMetrics.review_count === 1 ? 'reseña' : 'reseñas'})
              </small>
            </span>
          </div>
          {activeMetrics.conduct_dimensions && (
            <dl className="cpv-dims-grid">
              {CONDUCT_DIM_LABELS.map(({ key, label }) => {
                const score = activeMetrics.conduct_dimensions?.[key]
                if (score == null) return null
                return (
                  <div key={key} className="cpv-dim-row">
                    <dt>{label}</dt>
                    <dd>{formatNumberEs(score)} / 5</dd>
                  </div>
                )
              })}
            </dl>
          )}
        </section>
      )}
    </div>
  )
}

export function ClientOperationalProfileModal({
  clientId,
  clientName,
  chatProfile,
  requestSummary,
  canDecide = false,
  onAccept,
  onReject,
  onClose,
}: {
  clientId: string
  clientName?: string
  chatProfile?: { display_name: string; avatar_url?: string | null }
  requestSummary?: string
  canDecide?: boolean
  onAccept?: () => void
  onReject?: () => void
  onClose: () => void
}) {
  const [data, setData] = useState<OperationalProfileData | null>(null)
  const [error, setError] = useState('')
  const [loading, setLoading] = useState(true)
  const dialogRef = useRef<HTMLDivElement>(null)

  useEffect(() => {
    dialogRef.current?.focus()
  }, [])

  useEffect(() => {
    let active = true
    setLoading(true)
    setError('')
    void fetchOperationalProfileForCoach(clientId)
      .then((res) => {
        if (active) setData(res)
      })
      .catch((err) => {
        if (active) setError(err instanceof Error ? err.message : 'No se pudo cargar el perfil operativo.')
      })
      .finally(() => {
        if (active) setLoading(false)
      })
    return () => {
      active = false
    }
  }, [clientId])

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') onClose()
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [onClose])

  return (
    <div className="cpv-backdrop" role="presentation" onClick={onClose}>
      <div
        ref={dialogRef}
        tabIndex={-1}
        className="cpv-dialog"
        role="dialog"
        aria-modal="true"
        aria-labelledby="cpv-op-modal-title"
        onClick={(event) => event.stopPropagation()}
      >
        <header className="cpv-dialog-head">
          <div>
            <h2 id="cpv-op-modal-title">{chatProfile ? 'Perfil de cliente' : 'Perfil operativo'}</h2>
            {requestSummary && <p className="cpv-dialog-context">{requestSummary}</p>}
          </div>
          <button
            type="button"
            className="cpv-icon-close"
            aria-label={`Cerrar perfil operativo de ${clientName || 'cliente'}`}
            onClick={onClose}
          >
            <X size={18} aria-hidden="true" />
          </button>
        </header>

        <div className="cpv-dialog-content">
          {loading ? (
            <div className="cpv-loading" role="status">
              <LoaderCircle size={18} className="spin" aria-hidden="true" />
              <span>Cargando perfil operativo…</span>
            </div>
          ) : error && chatProfile ? (
            <div className="chat-client-summary">
              {chatProfile.avatar_url && <img src={chatProfile.avatar_url} alt="" />}
              <h3>{chatProfile.display_name}</h3>
              <p>{error}</p>
            </div>
          ) : error ? (
            <div className="cpv-error" role="alert">
              <AlertTriangle size={16} aria-hidden="true" />
              <span>{error}</span>
            </div>
          ) : data ? (
            <OperationalProfileContent data={data} />
          ) : null}
        </div>

        <footer className="cpv-dialog-foot">
          {canDecide && onAccept && onReject && data ? (
            <>
              <button type="button" className="cpv-btn-primary" onClick={() => { onClose(); onAccept() }}>
                <Check size={15} aria-hidden="true" /> Aceptar solicitud
              </button>
              <button type="button" className="cpv-btn-danger" onClick={() => { onClose(); onReject() }}>
                Rechazar
              </button>
            </>
          ) : (
            <button type="button" className="cpv-btn-secondary" onClick={onClose}>
              Cerrar
            </button>
          )}
        </footer>
      </div>
    </div>
  )
}

const HIDDEN_METRIC_LABELS: Record<string, string> = {
  sessions: 'sesiones',
  hours: 'horas',
  disciplines: 'disciplinas',
  consistency: 'constancia',
  achievements: 'logros',
}

export function SocialProfileContent({
  data,
  onOpenGroup,
}: {
  data: SocialProfileData
  onOpenGroup?: (groupId: string) => void
}) {
  const safeShared = data.shared_metrics ?? FALLBACK_PRIVACY
  const [chartMetric, setChartMetric] = useState<'sessions' | 'hours'>(
    safeShared.share_sessions ? 'sessions' : 'hours',
  )

  const effectiveChartMetric: 'sessions' | 'hours' =
    chartMetric === 'sessions' && !safeShared.share_sessions && safeShared.share_hours
      ? 'hours'
      : chartMetric === 'hours' && !safeShared.share_hours && safeShared.share_sessions
        ? 'sessions'
        : safeShared.share_sessions
          ? chartMetric
          : 'hours'

  const connectedDate = formatMonthYear(data.connected_at)
  const metaText = data.is_self_preview
    ? undefined
    : connectedDate
      ? `Amigos desde ${connectedDate}`
      : 'Conexión aceptada'

  const hiddenList = (data.hidden_metrics ?? []).map((k) => HIDDEN_METRIC_LABELS[k] || k)
  const hasAnyVisibleStats =
    data.sessions !== null ||
    data.hours !== null ||
    (data.disciplines !== null && data.disciplines.length > 0) ||
    data.consistency !== null ||
    (data.achievements !== null && data.achievements.length > 0)

  const bothChartMetrics = safeShared.share_sessions && safeShared.share_hours
  const activitySeries = data.activity_series ?? []
  const sharedGroups = data.shared_groups ?? []

  return (
    <div className="cpv-body">
      <ClientIdentityHeader name={data.display_name} avatarUrl={data.avatar_url} meta={metaText} />

      {data.stats_locked ? (
        <LockedFeaturePreview
          title="Actividad compartida"
          requirement="Conector (1 invitación)"
          remainingLabel="Consigue 1 invitación completada para ver la actividad que comparten tus amigos."
          highlights={[
            'Sesiones, horas y disciplinas autorizadas',
            'Gráficas mensuales y constancia semanal',
            'Comparativas entre amigos y grupos privados',
          ]}
          actionTo="/cuenta/recompensas"
          actionLabel="Ver invitaciones"
        />
      ) : (
        <>
          {(data.sessions || data.hours || data.consistency) && (
            <dl className="cpv-social-kpis" aria-label="Actividad deportiva compartida">
              {data.sessions && (
                <div className="cpv-metric-item is-primary">
                  <dt>
                    <Activity size={14} aria-hidden="true" /> Sesiones
                  </dt>
                  <dd>{data.sessions.total}</dd>
                  <small>{data.sessions.last_30_days} en los últimos 30 días</small>
                </div>
              )}
              {data.hours && (
                <div className={`cpv-metric-item${!data.sessions ? ' is-primary' : ''}`}>
                  <dt>
                    <Clock size={14} aria-hidden="true" /> Horas entrenadas
                  </dt>
                  <dd>{formatNumberEs(data.hours.total)} h</dd>
                  {data.hours.avg_session_minutes ? (
                    <small>{data.hours.avg_session_minutes} min de media</small>
                  ) : null}
                </div>
              )}
              {data.consistency && (
                <div className={`cpv-metric-item${!data.sessions && !data.hours ? ' is-primary' : ''}`}>
                  <dt>
                    <Flame size={14} aria-hidden="true" /> Constancia
                  </dt>
                  <dd>
                    {data.consistency.current_weeks}{' '}
                    {data.consistency.current_weeks === 1 ? 'semana' : 'semanas'}
                  </dd>
                  <small>Mejor racha: {data.consistency.best_weeks} sem.</small>
                </div>
              )}
            </dl>
          )}

          {activitySeries.length > 0 && (
            <MonthlyTrendChart
              title="Últimos 6 meses"
              data={activitySeries}
              seriesKey={effectiveChartMetric}
              seriesLabel={effectiveChartMetric === 'sessions' ? 'Sesiones' : 'Horas'}
              variant="bar"
              valueFormatter={(v) => (effectiveChartMetric === 'hours' ? `${formatNumberEs(v)} h` : String(v))}
              controls={
                bothChartMetrics ? (
                  <>
                    <button
                      type="button"
                      aria-pressed={effectiveChartMetric === 'sessions'}
                      className={effectiveChartMetric === 'sessions' ? 'is-active' : ''}
                      onClick={() => setChartMetric('sessions')}
                    >
                      Sesiones
                    </button>
                    <button
                      type="button"
                      aria-pressed={effectiveChartMetric === 'hours'}
                      className={effectiveChartMetric === 'hours' ? 'is-active' : ''}
                      onClick={() => setChartMetric('hours')}
                    >
                      Horas
                    </button>
                  </>
                ) : undefined
              }
              emptyCopy="Sin sesiones registradas en estos 6 meses."
            />
          )}

          {data.disciplines && (
            <DonutBreakdownCard
              title="Disciplinas"
              slices={data.disciplines.map((d) => ({
                key: d.name,
                label: d.name,
                value: d.sessions ?? d.share_percent,
                valueLabel:
                  d.sessions != null
                    ? `${d.sessions} ${d.sessions === 1 ? 'sesión' : 'sesiones'}`
                    : `${d.share_percent} %`,
                meta: d.hours != null ? `${formatNumberEs(d.hours)} h` : undefined,
              }))}
              centerValue={String(data.disciplines.length)}
              centerLabel={data.disciplines.length === 1 ? 'disciplina' : 'disciplinas'}
              emptyCopy="Todavía no ha registrado sesiones en ninguna disciplina."
            />
          )}

          {data.consistency && (
            <section className="cpv-section" aria-label="Ritmo de las últimas 12 semanas">
              <div className="cpv-section-head">
                <h4>Últimas 12 semanas</h4>
                <span className="cpv-subtle">
                  {data.consistency.weekly_activity.filter((w) => w.active).length} de 12 activas
                </span>
              </div>
              <div className="cpv-weeks-strip" role="list">
                {data.consistency.weekly_activity.map((wk) => (
                  <div
                    key={wk.week_start}
                    role="listitem"
                    className={`cpv-week-cell${wk.active ? ' is-active' : ''}`}
                    title={`${wk.week_label}: ${wk.active ? 'semana activa' : 'sin sesiones'}`}
                  >
                    <span className="cpv-week-dot" aria-hidden="true">
                      {wk.sessions != null && wk.sessions > 0 ? wk.sessions : wk.active ? <Check size={12} /> : ''}
                    </span>
                    <small>{wk.week_label}</small>
                  </div>
                ))}
              </div>
            </section>
          )}

          {data.achievements && data.achievements.length > 0 && (
            <section className="cpv-section" aria-label="Reconocimientos">
              <div className="cpv-section-head">
                <h4>Reconocimientos</h4>
              </div>
              <ul className="cpv-badge-list">
                {data.achievements.map((ach) => (
                  <li key={ach.code} className="cpv-achievement-pill">
                    <Award size={14} aria-hidden="true" />
                    <span>{ach.label}</span>
                  </li>
                ))}
              </ul>
            </section>
          )}

          {sharedGroups.length > 0 && (
            <section className="cpv-section" aria-label="Grupos en común">
              <div className="cpv-section-head">
                <h4>En común</h4>
              </div>
              <ul className="cpv-shared-groups">
                {sharedGroups.map((grp) => (
                  <li key={grp.id}>
                    <div>
                      <strong>{grp.name}</strong>
                      {grp.active_challenges.length > 0 && (
                        <small>
                          {grp.active_challenges.length}{' '}
                          {grp.active_challenges.length === 1 ? 'reto activo' : 'retos activos'}
                        </small>
                      )}
                    </div>
                    {onOpenGroup && (
                      <button
                        type="button"
                        className="cpv-text-link"
                        onClick={() => onOpenGroup(grp.id)}
                      >
                        Abrir grupo
                      </button>
                    )}
                  </li>
                ))}
              </ul>
            </section>
          )}

          {!hasAnyVisibleStats && (
            <div className="cpv-empty-private" role="status">
              <EyeOff size={16} aria-hidden="true" />
              <span>
                {data.is_self_preview
                  ? 'No compartes ninguna estadística con tus amigos.'
                  : 'Esta persona no comparte estadísticas en este momento.'}
              </span>
            </div>
          )}

          {hiddenList.length > 0 && hasAnyVisibleStats && (
            <p className="cpv-privacy-footnote">
              <EyeOff size={13} aria-hidden="true" />
              Oculto por privacidad: {hiddenList.join(', ')}.
            </p>
          )}
        </>
      )}
    </div>
  )
}

export function FriendSocialProfileModal({
  friendUserId,
  friendshipId,
  friendName,
  onRemoveFriend,
  onOpenGroup,
  onClose,
}: {
  friendUserId: string
  friendshipId?: string
  friendName?: string
  onRemoveFriend?: (friendshipId: string) => Promise<void>
  onOpenGroup?: (groupId: string) => void
  onClose: () => void
}) {
  const [data, setData] = useState<SocialProfileData | null>(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [confirmRemove, setConfirmRemove] = useState(false)
  const [removing, setRemoving] = useState(false)
  const dialogRef = useRef<HTMLDivElement>(null)

  useEffect(() => {
    dialogRef.current?.focus()
  }, [])

  useEffect(() => {
    let active = true
    setLoading(true)
    setError('')
    void fetchFriendSocialProfile(friendUserId)
      .then((res) => {
        if (active) setData(res)
      })
      .catch((err) => {
        if (active) setError(err instanceof Error ? err.message : 'No se pudo cargar este perfil.')
      })
      .finally(() => {
        if (active) setLoading(false)
      })
    return () => {
      active = false
    }
  }, [friendUserId])

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') onClose()
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [onClose])

  const handleConfirmRemove = async () => {
    if (!friendshipId || !onRemoveFriend) return
    setRemoving(true)
    try {
      await onRemoveFriend(friendshipId)
      onClose()
    } finally {
      setRemoving(false)
    }
  }

  return (
    <div className="cpv-backdrop" role="presentation" onClick={onClose}>
      <div
        ref={dialogRef}
        tabIndex={-1}
        className="cpv-dialog cpv-dialog-wide"
        role="dialog"
        aria-modal="true"
        aria-labelledby="cpv-social-modal-title"
        onClick={(event) => event.stopPropagation()}
      >
        <header className="cpv-dialog-head">
          <h2 id="cpv-social-modal-title">Perfil en Together</h2>
          <button
            type="button"
            className="cpv-icon-close"
            aria-label={`Cerrar perfil de ${friendName || 'amigo'}`}
            onClick={onClose}
          >
            <X size={18} aria-hidden="true" />
          </button>
        </header>

        <div className="cpv-dialog-content">
          {loading ? (
            <div className="cpv-loading" role="status">
              <LoaderCircle size={18} className="spin" aria-hidden="true" />
              <span>Cargando perfil…</span>
            </div>
          ) : error ? (
            <div className="cpv-error" role="alert">
              <AlertTriangle size={16} aria-hidden="true" />
              <span>{error}</span>
            </div>
          ) : data ? (
            <SocialProfileContent
              data={data}
              onOpenGroup={
                onOpenGroup
                  ? (gid) => {
                      onClose()
                      onOpenGroup(gid)
                    }
                  : undefined
              }
            />
          ) : null}
        </div>

        <footer className="cpv-dialog-foot">
          {friendshipId && onRemoveFriend && !confirmRemove && (
            <button
              type="button"
              className="cpv-btn-ghost-danger"
              onClick={() => setConfirmRemove(true)}
            >
              <UserMinus size={15} aria-hidden="true" /> Eliminar conexión
            </button>
          )}
          {confirmRemove && (
            <div className="cpv-inline-confirm">
              <span>Dejaréis de ver vuestra actividad.</span>
              <button
                type="button"
                className="cpv-btn-danger"
                disabled={removing}
                onClick={() => void handleConfirmRemove()}
              >
                {removing ? 'Eliminando…' : 'Confirmar'}
              </button>
              <button
                type="button"
                className="cpv-btn-secondary"
                disabled={removing}
                onClick={() => setConfirmRemove(false)}
              >
                Cancelar
              </button>
            </div>
          )}
          {!confirmRemove && (
            <button type="button" className="cpv-btn-secondary" onClick={onClose}>
              Cerrar
            </button>
          )}
        </footer>
      </div>
    </div>
  )
}

export const PRIVACY_SWITCH_ITEMS: Array<{
  key: keyof TogetherPrivacySettings
  label: string
  shortLabel: string
}> = [
  { key: 'share_sessions', label: 'Sesiones completadas', shortLabel: 'Sesiones' },
  { key: 'share_hours', label: 'Horas entrenadas', shortLabel: 'Horas' },
  { key: 'share_disciplines', label: 'Disciplinas practicadas', shortLabel: 'Disciplinas' },
  { key: 'share_consistency', label: 'Constancia y rachas', shortLabel: 'Constancia' },
  { key: 'share_achievements', label: 'Logros y reconocimientos', shortLabel: 'Logros' },
]

const FALLBACK_PRIVACY: TogetherPrivacySettings = {
  share_sessions: true,
  share_hours: true,
  share_disciplines: true,
  share_consistency: true,
  share_achievements: true,
}

export function TogetherPrivacyControls({
  privacy,
  busyKey,
  onToggle,
}: {
  privacy?: TogetherPrivacySettings | null
  busyKey: keyof TogetherPrivacySettings | null
  onToggle: (key: keyof TogetherPrivacySettings) => void
}) {
  const safePrivacy = privacy ?? FALLBACK_PRIVACY
  return (
    <ul className="cpv-privacy-list" aria-label="Métricas que compartes en Together">
      {PRIVACY_SWITCH_ITEMS.map((item) => {
        const enabled = Boolean(safePrivacy[item.key])
        const busy = busyKey === item.key
        return (
          <li key={item.key} className="cpv-privacy-row">
            <span className="cpv-privacy-label">
              {enabled ? (
                <Eye size={15} className="is-on" aria-hidden="true" />
              ) : (
                <EyeOff size={15} className="is-off" aria-hidden="true" />
              )}
              <span>{item.label}</span>
            </span>
            <button
              type="button"
              role="switch"
              aria-checked={enabled}
              aria-label={`${item.label}: ${enabled ? 'visible' : 'oculto'}`}
              disabled={busy}
              className={`cpv-switch${enabled ? ' is-on' : ''}`}
              onClick={() => onToggle(item.key)}
            >
              <span className="cpv-switch-thumb" aria-hidden="true" />
            </button>
          </li>
        )
      })}
    </ul>
  )
}

export function AccountProfileVisibilityCard({ userId }: { userId: string }) {
  const [activeView, setActiveView] = useState<'friends' | 'coaches'>('friends')
  const [socialData, setSocialData] = useState<SocialProfileData | null>(() => getCachedSelfSocialPreview(userId))
  const [opData, setOpData] = useState<OperationalProfileData | null>(() => getCachedOwnOperationalPreview(userId))
  const [socialLoading, setSocialLoading] = useState(() => !getCachedSelfSocialPreview(userId))
  const [opLoading, setOpLoading] = useState(() => !getCachedOwnOperationalPreview(userId))
  const [error, setError] = useState('')
  const saveSeqRef = useRef(0)

  useEffect(() => {
    let active = true
    const cachedSocial = getCachedSelfSocialPreview(userId)
    const cachedOp = getCachedOwnOperationalPreview(userId)
    if (cachedSocial) {
      setSocialData(cachedSocial)
      setSocialLoading(false)
    } else {
      setSocialLoading(true)
    }
    if (cachedOp) {
      setOpData(cachedOp)
      setOpLoading(false)
    } else {
      setOpLoading(true)
    }
    setError('')

    void prefetchSelfSocialPreview(userId)
      .then((social) => {
        if (!active) return
        setSocialData(social && social.shared_metrics ? social : null)
      })
      .catch(() => {
        if (active && !cachedSocial) setError('No se pudo cargar la vista previa de tu perfil.')
      })
      .finally(() => {
        if (active) setSocialLoading(false)
      })

    void prefetchOwnOperationalPreview(userId)
      .then((operational) => {
        if (!active) return
        setOpData(operational && operational.history_state ? operational : null)
      })
      .catch(() => {
        if (active && !cachedOp) setOpData(null)
      })
      .finally(() => {
        if (active) setOpLoading(false)
      })

    return () => {
      active = false
    }
  }, [userId])

  const handleToggle = (key: keyof TogetherPrivacySettings) => {
    if (!socialData) return
    const previous = socialData
    const nextPrivacy: TogetherPrivacySettings = {
      ...socialData.shared_metrics,
      [key]: !socialData.shared_metrics[key],
    }
    const { projected, needsServerRefresh } = projectSocialSelfPreview(socialData, nextPrivacy)
    setError('')
    setSocialData(projected)
    setCachedSelfSocialPreview(userId, projected)

    const seq = ++saveSeqRef.current
    void saveTogetherPrivacy(nextPrivacy)
      .then(async () => {
        if (seq !== saveSeqRef.current) return
        if (needsServerRefresh) {
          const refreshed = await fetchSelfSocialPreview()
          if (seq === saveSeqRef.current) {
            setSocialData(refreshed)
            setCachedSelfSocialPreview(userId, refreshed)
          }
        }
      })
      .catch(() => {
        if (seq !== saveSeqRef.current) return
        setSocialData(previous)
        setCachedSelfSocialPreview(userId, previous)
        setError('No se pudo guardar el ajuste de privacidad.')
      })
  }

  const activeLoading = activeView === 'friends' ? socialLoading && !socialData : opLoading && !opData

  return (
    <section className="cpv-account-card" aria-labelledby="cpv-visibility-title">
      <header className="cpv-account-head">
        <div>
          <h3 id="cpv-visibility-title">Qué ven los demás</h3>
        </div>
        <div className="cpv-view-tabs" role="tablist" aria-label="Elegir vista del perfil">
          <button
            type="button"
            role="tab"
            aria-selected={activeView === 'friends'}
            className={activeView === 'friends' ? 'is-active' : ''}
            onClick={() => setActiveView('friends')}
          >
            <Users size={14} aria-hidden="true" /> Amigos
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={activeView === 'coaches'}
            className={activeView === 'coaches' ? 'is-active' : ''}
            onClick={() => setActiveView('coaches')}
          >
            <UserCheck size={14} aria-hidden="true" /> Entrenadores
          </button>
        </div>
      </header>

      {activeLoading ? (
        <div className="cpv-loading" role="status">
          <LoaderCircle size={18} className="spin" aria-hidden="true" />
          <span>Cargando vista previa…</span>
        </div>
      ) : error ? (
        <div className="cpv-error" role="alert">
          <AlertTriangle size={16} aria-hidden="true" />
          <span>{error}</span>
        </div>
      ) : activeView === 'friends' && socialData ? (
        <div className="cpv-visibility-split">
          <div className="cpv-controls-pane">
            <div className="cpv-pane-head">
              <h4>Qué compartes en Together</h4>
              <Link className="cpv-text-link" to="/cuenta/together">
                Abrir Together
              </Link>
            </div>
            <TogetherPrivacyControls
              privacy={socialData.shared_metrics}
              busyKey={null}
              onToggle={handleToggle}
            />
            <p className="cpv-scope-note">
              Se aplica también a comparativas, retos y Wrapped colectivo.
            </p>
          </div>
          <div className="cpv-preview-pane">
            <SocialProfileContent data={socialData} />
          </div>
        </div>
      ) : activeView === 'coaches' && opData ? (
        <div className="cpv-coach-preview-wrap">
          <p className="cpv-scope-note">
            Visible solo para entrenadores con una solicitud pendiente, una reserva activa o una sesión completada en los últimos 30 días. Nunca incluye tus amigos, grupos ni saldo.
          </p>
          <div className="cpv-preview-pane">
            <OperationalProfileContent data={opData} compact />
          </div>
        </div>
      ) : null}
    </section>
  )
}
