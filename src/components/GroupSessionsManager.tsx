import { useCallback, useEffect, useMemo, useState, type FormEvent } from 'react'
import {
  AlertCircle,
  CalendarDays,
  Check,
  ChevronDown,
  Clock3,
  LoaderCircle,
  Plus,
  Repeat,
  Trash2,
  Users,
  X,
} from 'lucide-react'
import { toast } from 'sonner'
import {
  createCoachGroupSchedule,
  createCoachGroupSession,
  decideCoachGroupSession,
  deleteCoachGroupSchedule,
  fetchCoachGroupSessions,
  formatCentsEur,
  formatGroupDateRange,
  formatGroupWeekday,
  formatShortDateTime,
  groupStatusMeta,
  type CoachGroupSessionsPayload,
  type GroupSessionItem,
} from '../lib/groupSessions'
import { ShareReferralButton } from './ShareReferralButton'
import { Button } from './ui/button'
import './GroupSessionsManager.css'

const WEEKDAYS = [
  { idx: 0, short: 'L', name: 'Lunes' },
  { idx: 1, short: 'M', name: 'Martes' },
  { idx: 2, short: 'X', name: 'Miércoles' },
  { idx: 3, short: 'J', name: 'Jueves' },
  { idx: 4, short: 'V', name: 'Viernes' },
  { idx: 5, short: 'S', name: 'Sábado' },
  { idx: 6, short: 'D', name: 'Domingo' },
]

const HOURS_24 = Array.from({ length: 24 }, (_, idx) => String(idx).padStart(2, '0'))
const MINUTES_STEP = ['00', '15', '30', '45']

function defaultDateInput(): string {
  const dt = new Date(Date.now() + 48 * 3600 * 1000)
  const year = dt.getFullYear()
  const month = String(dt.getMonth() + 1).padStart(2, '0')
  const day = String(dt.getDate()).padStart(2, '0')
  return `${year}-${month}-${day}`
}

function GroupTime24Select({
  value,
  onChange,
  label,
}: {
  value: string
  onChange: (next: string) => void
  label: string
}) {
  const [hour = '19', minute = '00'] = value.slice(0, 5).split(':')
  const minuteOptions = MINUTES_STEP.includes(minute) ? MINUTES_STEP : [...MINUTES_STEP, minute].sort()
  return (
    <span className="group-time-24" role="group" aria-label={label}>
      <select
        aria-label={`${label}: hora`}
        value={hour}
        onChange={(event) => onChange(`${event.target.value}:${minute}`)}
      >
        {HOURS_24.map((h) => (
          <option key={h} value={h}>{h}</option>
        ))}
      </select>
      <span aria-hidden="true">:</span>
      <select
        aria-label={`${label}: minutos`}
        value={minute}
        onChange={(event) => onChange(`${hour}:${event.target.value}`)}
      >
        {minuteOptions.map((m) => (
          <option key={m} value={m}>{m}</option>
        ))}
      </select>
    </span>
  )
}

export function GroupSessionsManager({
  groupServicesCount,
  refreshToken = 0,
}: {
  groupServicesCount: number
  refreshToken?: number
}) {
  const [data, setData] = useState<CoachGroupSessionsPayload | null>(null)
  const [loading, setLoading] = useState(true)
  const [loadError, setLoadError] = useState('')
  const [composerOpen, setComposerOpen] = useState(false)
  const [mode, setMode] = useState<'recurring' | 'single'>('recurring')
  const [serviceId, setServiceId] = useState('')
  const [dateStr, setDateStr] = useState(defaultDateInput)
  const [timeStr, setTimeStr] = useState('19:00')
  const [selectedWeekdays, setSelectedWeekdays] = useState<number[]>([1, 3])
  const [horizonWeeks, setHorizonWeeks] = useState(8)
  const [saving, setSaving] = useState(false)
  const [busySessionId, setBusySessionId] = useState<string | null>(null)
  const [expandedId, setExpandedId] = useState<string | null>(null)
  const [showPast, setShowPast] = useState(false)

  const load = useCallback(async () => {
    setLoading(true)
    setLoadError('')
    try {
      const payload = await fetchCoachGroupSessions()
      setData(payload)
      setServiceId((current) =>
        current && payload.services.some((s) => s.id === current)
          ? current
          : payload.services[0]?.id || '',
      )
    } catch (error) {
      setLoadError(error instanceof Error ? error.message : 'No pudimos cargar las sesiones grupales.')
    } finally {
      setLoading(false)
    }
  }, [])

  useEffect(() => {
    if (groupServicesCount > 0) {
      void load()
    }
  }, [groupServicesCount, refreshToken, load])

  const servicesById = useMemo(() => {
    const map = new Map<string, CoachGroupSessionsPayload['services'][number]>()
    for (const item of data?.services || []) map.set(item.id, item)
    return map
  }, [data])

  const upcomingSessions = useMemo(() => {
    const now = Date.now()
    return (data?.sessions || []).filter((item) => {
      const isFuture = Date.parse(item.ends_at) > now
      const isActive = ['open', 'awaiting_coach_decision', 'confirmed', 'confirmed_reduced'].includes(item.status)
      return isFuture && isActive
    })
  }, [data])

  const historySessions = useMemo(() => {
    const upcomingIds = new Set(upcomingSessions.map((item) => item.id))
    return (data?.sessions || []).filter((item) => !upcomingIds.has(item.id)).reverse()
  }, [data, upcomingSessions])

  if (groupServicesCount === 0) return null

  const showComposer = composerOpen || (!loading && upcomingSessions.length === 0)

  const toggleWeekday = (dayIdx: number) => {
    setSelectedWeekdays((current) =>
      current.includes(dayIdx)
        ? current.filter((d) => d !== dayIdx)
        : [...current, dayIdx].sort((a, b) => a - b),
    )
  }

  const handleCreate = async (event: FormEvent) => {
    event.preventDefault()
    if (!serviceId) {
      toast.error('Elige primero un entrenamiento grupal.')
      return
    }
    setSaving(true)
    try {
      if (mode === 'single') {
        const localDate = new Date(`${dateStr}T${timeStr}:00`)
        if (Number.isNaN(localDate.getTime())) {
          toast.error('Indica una fecha y hora válidas.')
          return
        }
        await createCoachGroupSession({
          service_id: serviceId,
          starts_at: localDate.toISOString(),
        })
        toast.success('Sesión grupal publicada')
      } else {
        if (!selectedWeekdays.length) {
          toast.error('Elige al menos un día de la semana.')
          return
        }
        const tz = Intl.DateTimeFormat().resolvedOptions().timeZone || 'Europe/Madrid'
        const results = await Promise.allSettled(
          selectedWeekdays.map((day) =>
            createCoachGroupSchedule({
              service_id: serviceId,
              weekday: day,
              starts_at: timeStr,
              timezone: tz,
              horizon_weeks: horizonWeeks,
            }),
          ),
        )
        let createdCount = 0
        let skippedCount = 0
        let failedCount = 0
        for (const res of results) {
          if (res.status === 'fulfilled') {
            createdCount += res.value.created_sessions.length
            skippedCount += res.value.skipped_conflicts.length
          } else {
            failedCount += 1
          }
        }
        if (createdCount === 0 && failedCount > 0) {
          toast.error('Ya existe un horario igual o las fechas solapan con otra sesión.')
          return
        }
        toast.success(
          skippedCount > 0
            ? `${createdCount} sesiones creadas (${skippedCount} omitidas por solapamiento)`
            : `${createdCount} sesiones programadas`,
        )
      }
      setComposerOpen(false)
      await load()
    } catch (error) {
      toast.error(error instanceof Error ? error.message : 'No se pudo programar la sesión')
    } finally {
      setSaving(false)
    }
  }

  const handleDeleteSchedule = async (scheduleId: string) => {
    try {
      await deleteCoachGroupSchedule(scheduleId)
      toast.success('Horario semanal eliminado')
      await load()
    } catch (error) {
      toast.error(error instanceof Error ? error.message : 'No se pudo eliminar el horario')
    }
  }

  const handleDecision = async (session: GroupSessionItem, decision: 'proceed_reduced' | 'cancel') => {
    setBusySessionId(session.id)
    try {
      const result = await decideCoachGroupSession(session.id, { decision })
      if (decision === 'proceed_reduced') {
        toast.success(
          result.refunded_attendees > 0
            ? `Sesión confirmada con ${result.kept_attendees} asistentes (${result.refunded_attendees} reembolsos)`
            : `Sesión confirmada con ${result.kept_attendees} asistentes`,
        )
      } else {
        toast.success(
          result.refunded_attendees > 0
            ? `Sesión cancelada con ${result.refunded_attendees} reembolsos íntegros`
            : 'Sesión cancelada',
        )
      }
      await load()
    } catch (error) {
      toast.error(error instanceof Error ? error.message : 'No se pudo guardar la decisión')
    } finally {
      setBusySessionId(null)
    }
  }

  const hasMultipleServices = (data?.services.length || 0) > 1
  const singleService = data?.services.length === 1 ? data.services[0] : null

  return (
    <section className="group-manager" aria-label="Calendario de sesiones grupales">
      <div className="group-manager-head">
        <div className="group-manager-title">
          <Users aria-hidden="true" />
          <h3>Sesiones grupales</h3>
          {upcomingSessions.length > 0 && (
            <span className="group-count-chip">{upcomingSessions.length} próximas</span>
          )}
        </div>

        {upcomingSessions.length > 0 && (
          <button
            type="button"
            className={`group-add-toggle${showComposer ? ' is-open' : ''}`}
            aria-expanded={showComposer}
            onClick={() => setComposerOpen((current) => !current)}
          >
            {showComposer ? <X aria-hidden="true" /> : <Plus aria-hidden="true" />}
            {showComposer ? 'Cerrar' : 'Añadir fechas'}
          </button>
        )}
      </div>

      {loadError && (
        <div className="group-manager-error" role="alert">
          <AlertCircle aria-hidden="true" />
          <span>{loadError}</span>
          <button type="button" onClick={() => void load()}>Reintentar</button>
        </div>
      )}

      {showComposer && data && data.services.length > 0 && (
        <form className="group-scheduler-card" onSubmit={handleCreate}>
          <div className="group-scheduler-top">
            <div className="group-mode-switch" role="tablist" aria-label="Tipo de horario">
              <button
                type="button"
                role="tab"
                aria-selected={mode === 'recurring'}
                className={mode === 'recurring' ? 'is-active' : ''}
                onClick={() => setMode('recurring')}
              >
                <Repeat aria-hidden="true" /> Cada semana
              </button>
              <button
                type="button"
                role="tab"
                aria-selected={mode === 'single'}
                className={mode === 'single' ? 'is-active' : ''}
                onClick={() => setMode('single')}
              >
                <CalendarDays aria-hidden="true" /> Fecha puntual
              </button>
            </div>
            {singleService && (
              <span className="group-single-service-tag">
                {singleService.name} · {singleService.min_participants}–{singleService.max_participants} plazas
              </span>
            )}
          </div>

          <div
            className={`group-scheduler-grid ${mode === 'single' ? 'is-single' : 'is-recurring'}${
              hasMultipleServices ? ' has-service-select' : ''
            }`}
          >
            {hasMultipleServices && (
              <label className="group-field group-service-field">
                <span>Entrenamiento</span>
                <select value={serviceId} onChange={(event) => setServiceId(event.target.value)}>
                  {data.services.map((svc) => (
                    <option key={svc.id} value={svc.id}>
                      {svc.name} ({svc.min_participants}–{svc.max_participants} pl. · {formatCentsEur(svc.price_cents)})
                    </option>
                  ))}
                </select>
              </label>
            )}

            {mode === 'single' ? (
              <label className="group-field">
                <span>Fecha</span>
                <input
                  type="date"
                  required
                  value={dateStr}
                  onChange={(event) => setDateStr(event.target.value)}
                />
              </label>
            ) : (
              <div className="group-field group-weekday-field">
                <span>Días de la semana</span>
                <div className="group-weekday-pills" role="group" aria-label="Días de la semana">
                  {WEEKDAYS.map((day) => {
                    const active = selectedWeekdays.includes(day.idx)
                    return (
                      <button
                        key={day.idx}
                        type="button"
                        aria-pressed={active}
                        aria-label={day.name}
                        className={active ? 'is-active' : ''}
                        onClick={() => toggleWeekday(day.idx)}
                      >
                        {day.short}
                      </button>
                    )
                  })}
                </div>
              </div>
            )}

            <div className="group-field group-time-field">
              <span>Hora (24 h)</span>
              <GroupTime24Select
                label="Hora de la sesión grupal"
                value={timeStr}
                onChange={setTimeStr}
              />
            </div>

            {mode === 'recurring' && (
              <label className="group-field group-horizon-field">
                <span>Durante</span>
                <select value={horizonWeeks} onChange={(event) => setHorizonWeeks(Number(event.target.value))}>
                  <option value={4}>4 semanas</option>
                  <option value={8}>8 semanas</option>
                  <option value={12}>12 semanas</option>
                  <option value={16}>16 semanas</option>
                </select>
              </label>
            )}

            <Button type="submit" disabled={saving} className="group-scheduler-submit">
              {saving ? <LoaderCircle className="spin" aria-hidden="true" /> : <Plus aria-hidden="true" />}
              {mode === 'single' ? 'Añadir fecha' : 'Crear horario'}
            </Button>
          </div>
        </form>
      )}

      {data && data.schedules.length > 0 && (
        <div className="group-schedules-strip" aria-label="Horarios semanales activos">
          {data.schedules.map((sched) => {
            const svc = servicesById.get(sched.service_id)
            return (
              <span key={sched.id} className="group-schedule-chip">
                <Repeat aria-hidden="true" />
                <strong>{formatGroupWeekday(sched.weekday)} {sched.starts_at.slice(0, 5)}</strong>
                {svc && hasMultipleServices && <span>· {svc.name}</span>}
                <button
                  type="button"
                  aria-label={`Eliminar horario ${formatGroupWeekday(sched.weekday)} ${sched.starts_at.slice(0, 5)}`}
                  onClick={() => void handleDeleteSchedule(sched.id)}
                >
                  <Trash2 aria-hidden="true" />
                </button>
              </span>
            )
          })}
        </div>
      )}

      {loading && !data ? (
        <p className="group-manager-empty" role="status">Cargando sesiones grupales…</p>
      ) : upcomingSessions.length === 0 ? (
        <p className="group-manager-empty">
          Todavía no hay fechas publicadas. Elige días semanales o una fecha puntual arriba.
        </p>
      ) : (
        <div className="group-sessions-list">
          {upcomingSessions.map((session) => {
            const { day, time } = formatGroupDateRange(session.starts_at, session.ends_at)
            const status = groupStatusMeta(session)
            const fillPercent = Math.min(100, Math.round((session.confirmed_count / Math.max(1, session.max_participants)) * 100))
            const minPercent = Math.min(100, Math.round((session.min_participants / Math.max(1, session.max_participants)) * 100))
            const isExpanded = expandedId === session.id
            const optedInCount = session.reduced_opt_in_count || 0
            const needsDecision = session.status === 'awaiting_coach_decision'
            const canProceedReduced =
              (session.status === 'open' || session.status === 'awaiting_coach_decision') &&
              !session.min_met &&
              optedInCount > 0 &&
              Date.now() < Date.parse(session.final_confirm_at)
            const isBusy = busySessionId === session.id

            return (
              <article key={session.id} className={`group-session-row${needsDecision ? ' needs-decision' : ''}`}>
                <div className="group-session-main">
                  <div className="group-session-top">
                    <div className="group-session-date">
                      <strong>{day}</strong>
                      <span>{time}</span>
                      {session.service_name && <small>· {session.service_name}</small>}
                    </div>
                    <div className="group-session-actions-top">
                      <span className={`group-status-pill tone-${status.tone}`}>{status.label}</span>
                      <ShareReferralButton
                        path={session.share_path}
                        title={session.service_name ? `${session.service_name} · ${day}` : `Sesión grupal · ${day}`}
                        ariaLabel={`Compartir sesión del ${day} ${time}`}
                        compact
                      />
                    </div>
                  </div>

                  <div className="group-session-metrics">
                    <div className="group-capacity-meter">
                      <div className="group-capacity-track">
                        <span className="group-capacity-fill" style={{ width: `${fillPercent}%` }} />
                        <span className="group-capacity-min-mark" style={{ left: `${minPercent}%` }} />
                      </div>
                      <div className="group-capacity-numbers">
                        <span>
                          <Users aria-hidden="true" />
                          {session.confirmed_count}/{session.max_participants} confirmadas
                          {session.pending_count > 0 ? ` (+${session.pending_count} en pago)` : ''}
                        </span>
                        <small>Mín. {session.min_participants} · {formatCentsEur(session.price_cents)}/plaza</small>
                      </div>
                    </div>

                    <div className="group-session-deadlines">
                      <span>
                        <Clock3 aria-hidden="true" />
                        Aviso: {formatShortDateTime(session.min_check_at)}
                      </span>
                      <span>
                        Límite: {formatShortDateTime(session.final_confirm_at)}
                      </span>
                    </div>
                  </div>

                  {needsDecision && (
                    <div className="group-decision-banner" role="status">
                      <AlertCircle aria-hidden="true" />
                      <span>
                        {optedInCount} de {session.confirmed_count} aceptan grupo reducido. Decide antes del {formatShortDateTime(session.final_confirm_at)}.
                      </span>
                    </div>
                  )}

                  <div className="group-session-controls">
                    <button
                      type="button"
                      className="group-roster-toggle"
                      aria-expanded={isExpanded}
                      onClick={() => setExpandedId(isExpanded ? null : session.id)}
                    >
                      Asistentes ({session.attendees?.length || 0})
                      <ChevronDown className={isExpanded ? 'is-open' : ''} aria-hidden="true" />
                    </button>

                    <div className="group-decision-buttons">
                      {canProceedReduced && (
                        <button
                          type="button"
                          className="group-btn-proceed"
                          disabled={isBusy}
                          onClick={() => void handleDecision(session, 'proceed_reduced')}
                        >
                          {isBusy ? <LoaderCircle className="spin" aria-hidden="true" /> : <Check aria-hidden="true" />}
                          Impartir con {optedInCount}
                        </button>
                      )}
                      <button
                        type="button"
                        className="group-btn-cancel"
                        disabled={isBusy}
                        onClick={() => void handleDecision(session, 'cancel')}
                      >
                        <X aria-hidden="true" />
                        Cancelar sesión
                      </button>
                    </div>
                  </div>
                </div>

                {isExpanded && (
                  <div className="group-roster-list">
                    {session.attendees && session.attendees.length > 0 ? (
                      session.attendees.map((person) => (
                        <div key={person.booking_id} className="group-roster-item">
                          <span className="group-roster-avatar" aria-hidden="true">
                            {person.display_name.slice(0, 2).toUpperCase()}
                          </span>
                          <strong>{person.display_name}</strong>
                          <span className="group-roster-status">
                            {person.status === 'confirmed' ? 'Pagada' : 'En pago'}
                          </span>
                          {person.accept_reduced_group && (
                            <span className="group-roster-optin">
                              <Check aria-hidden="true" /> Acepta reducido
                            </span>
                          )}
                        </div>
                      ))
                    ) : (
                      <p className="group-roster-empty">Sin inscripciones todavía.</p>
                    )}
                  </div>
                )}
              </article>
            )
          })}
        </div>
      )}

      {historySessions.length > 0 && (
        <div className="group-history-block">
          <button
            type="button"
            className="group-history-toggle"
            aria-expanded={showPast}
            onClick={() => setShowPast((current) => !current)}
          >
            {showPast ? 'Ocultar historial' : `Ver historial (${historySessions.length})`}
            <ChevronDown className={showPast ? 'is-open' : ''} aria-hidden="true" />
          </button>
          {showPast && (
            <div className="group-history-list">
              {historySessions.slice(0, 10).map((session) => {
                const { day, time } = formatGroupDateRange(session.starts_at, session.ends_at)
                const status = groupStatusMeta(session)
                return (
                  <div key={session.id} className="group-history-row">
                    <span><strong>{day}</strong> {time} · {session.service_name}</span>
                    <span>{session.confirmed_count}/{session.max_participants} plazas</span>
                    <span className={`group-status-pill tone-${status.tone}`}>{status.label}</span>
                  </div>
                )
              })}
            </div>
          )}
        </div>
      )}
    </section>
  )
}
