import { useCallback, useEffect, useMemo, useRef, useState, type FormEvent } from 'react'
import {
  AlertCircle,
  CalendarDays,
  Check,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  Clock3,
  History,
  LoaderCircle,
  Plus,
  Repeat,
  Trash2,
  Users,
  X,
} from 'lucide-react'
import { toast } from 'sonner'
import {
  addDaysToDateInput,
  addMonthsToDateInput,
  countOccurrencesInRange,
  createCoachGroupSchedulesBatch,
  createCoachGroupSession,
  decideCoachGroupSession,
  deleteCoachGroupSchedule,
  fetchCoachGroupSessions,
  formatCentsEur,
  formatGroupDateRange,
  formatGroupWeekday,
  formatShortDateOnly,
  formatShortDateTime,
  groupStatusMeta,
  toLocalDateInput,
  type CoachGroupSessionsPayload,
  type GroupSessionItem,
} from '../lib/groupSessions'
import { ShareReferralButton } from './ShareReferralButton'
import { Button } from './ui/button'
import './GroupSessionsManager.css'

type GroupSessionsManagerProps = {
  groupServicesCount: number
  refreshToken?: number
  focusedServiceId?: string | null
  openTrigger?: number
}

const WEEKDAYS = [
  { idx: 0, short: 'L', full: 'Lunes' },
  { idx: 1, short: 'M', full: 'Martes' },
  { idx: 2, short: 'X', full: 'Miércoles' },
  { idx: 3, short: 'J', full: 'Jueves' },
  { idx: 4, short: 'V', full: 'Viernes' },
  { idx: 5, short: 'S', full: 'Sábado' },
  { idx: 6, short: 'D', full: 'Domingo' },
]

const HOURS_24 = Array.from({ length: 24 }, (_, hour) => String(hour).padStart(2, '0'))
const MINUTES_24 = ['00', '15', '30', '45']

function defaultFutureDate(): string {
  const dt = new Date()
  dt.setDate(dt.getDate() + 2)
  return toLocalDateInput(dt)
}

function dayKeyFromIso(iso: string): string {
  const dt = new Date(iso)
  if (Number.isNaN(dt.getTime())) return ''
  return toLocalDateInput(dt)
}

function formatWeekdaysList(days: number[]): string {
  if (!days.length) return ''
  if (days.length === 7) return 'Todos los días'
  if (days.length === 5 && days.every((d, i) => d === i)) return 'De lunes a viernes'
  return days.map((d) => WEEKDAYS[d]?.full.toLowerCase()).filter(Boolean).join(', ')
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
  const [rawHour = '19', rawMinute = '00'] = value.split(':')
  const hour = HOURS_24.includes(rawHour) ? rawHour : '19'
  const minute = MINUTES_24.includes(rawMinute) ? rawMinute : '00'
  return (
    <div className="group-time-24" role="group" aria-label={label}>
      <select
        aria-label={`${label}: horas`}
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
        {MINUTES_24.map((m) => (
          <option key={m} value={m}>{m}</option>
        ))}
      </select>
    </div>
  )
}

export function GroupSessionsManager({
  groupServicesCount,
  refreshToken = 0,
  focusedServiceId = null,
  openTrigger = 0,
}: GroupSessionsManagerProps) {
  const sectionRef = useRef<HTMLElement | null>(null)
  const [data, setData] = useState<CoachGroupSessionsPayload | null>(null)
  const [loading, setLoading] = useState(false)
  const [loadError, setLoadError] = useState('')
  const [activeTab, setActiveTab] = useState<'calendar' | 'schedules' | 'history'>('calendar')
  const [filterServiceId, setFilterServiceId] = useState<string>('all')

  // Composer state
  const [composerOpen, setComposerOpen] = useState(false)
  const [mode, setMode] = useState<'recurring' | 'single'>('recurring')
  const [serviceId, setServiceId] = useState('')
  const [dateStr, setDateStr] = useState(defaultFutureDate)
  const [timeStr, setTimeStr] = useState('19:00')
  const [selectedWeekdays, setSelectedWeekdays] = useState<number[]>([1, 3])
  const [rangeStart, setRangeStart] = useState(defaultFutureDate)
  const [rangeEnd, setRangeEnd] = useState(() => addMonthsToDateInput(defaultFutureDate(), 1))
  const [saving, setSaving] = useState(false)

  // Calendar selection state
  const [monthAnchor, setMonthAnchor] = useState<Date | null>(null)
  const [selectedDayKey, setSelectedDayKey] = useState('')
  const [selectedSessionId, setSelectedSessionId] = useState('')
  const [expandedRosterIds, setExpandedRosterIds] = useState<Record<string, boolean>>({})
  const [busySessionId, setBusySessionId] = useState<string | null>(null)
  const [deletingScheduleId, setDeletingScheduleId] = useState<string | null>(null)

  const load = useCallback(async () => {
    if (groupServicesCount === 0) return
    setLoading(true)
    setLoadError('')
    try {
      const payload = await fetchCoachGroupSessions()
      setData(payload)
      setServiceId((current) => {
        if (current && payload.services.some((svc) => svc.id === current)) return current
        return payload.services[0]?.id || ''
      })
    } catch (error) {
      setLoadError(error instanceof Error ? error.message : 'No pudimos cargar las sesiones grupales.')
    } finally {
      setLoading(false)
    }
  }, [groupServicesCount])

  useEffect(() => {
    void load()
  }, [load, refreshToken])

  useEffect(() => {
    if (!openTrigger || !focusedServiceId) return
    setFilterServiceId(focusedServiceId)
    setServiceId(focusedServiceId)
    setActiveTab('calendar')
    sectionRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' })
  }, [focusedServiceId, openTrigger])

  const servicesById = useMemo(() => {
    const map = new Map<string, CoachGroupSessionsPayload['services'][number]>()
    for (const svc of data?.services || []) map.set(svc.id, svc)
    return map
  }, [data])

  const hasMultipleServices = (data?.services.length || 0) > 1
  const singleService = data?.services.length === 1 ? data.services[0] : null

  const filteredSessions = useMemo(() => {
    const all = data?.sessions || []
    if (filterServiceId === 'all') return all
    return all.filter((s) => s.service_id === filterServiceId)
  }, [data, filterServiceId])

  const filteredSchedules = useMemo(() => {
    const all = data?.schedules || []
    if (filterServiceId === 'all') return all
    return all.filter((s) => s.service_id === filterServiceId)
  }, [data, filterServiceId])

  const upcomingSessions = useMemo(() => {
    const nowMs = Date.now()
    return filteredSessions.filter(
      (item) =>
        ['open', 'awaiting_coach_decision', 'confirmed', 'confirmed_reduced'].includes(item.status)
        && new Date(item.ends_at).getTime() >= nowMs,
    )
  }, [filteredSessions])

  const urgentSessions = useMemo(
    () => upcomingSessions.filter((item) => item.status === 'awaiting_coach_decision'),
    [upcomingSessions],
  )

  const pastOrCancelledSessions = useMemo(() => {
    const upcomingIds = new Set(upcomingSessions.map((item) => item.id))
    return filteredSessions
      .filter((item) => !upcomingIds.has(item.id))
      .sort((a, b) => new Date(b.starts_at).getTime() - new Date(a.starts_at).getTime())
  }, [filteredSessions, upcomingSessions])

  // Group upcoming sessions by local YYYY-MM-DD for the month grid
  const sessionsByDay = useMemo(() => {
    const map = new Map<string, GroupSessionItem[]>()
    for (const session of upcomingSessions) {
      const key = dayKeyFromIso(session.starts_at)
      if (!key) continue
      const list = map.get(key) || []
      list.push(session)
      map.set(key, list)
    }
    return map
  }, [upcomingSessions])

  // Map each recurring schedule to its actual upcoming session dates so we can display real ranges
  const scheduleCoverage = useMemo(() => {
    const map = new Map<string, { first: string; last: string; count: number }>()
    for (const session of upcomingSessions) {
      if (!session.schedule_id) continue
      const dayKey = dayKeyFromIso(session.starts_at)
      if (!dayKey) continue
      const existing = map.get(session.schedule_id)
      if (!existing) {
        map.set(session.schedule_id, { first: dayKey, last: dayKey, count: 1 })
      } else {
        map.set(session.schedule_id, {
          first: dayKey < existing.first ? dayKey : existing.first,
          last: dayKey > existing.last ? dayKey : existing.last,
          count: existing.count + 1,
        })
      }
    }
    return map
  }, [upcomingSessions])

  const effectiveAnchor = useMemo(() => {
    if (monthAnchor) return monthAnchor
    const firstUpcoming = upcomingSessions[0]
    if (firstUpcoming) {
      const dt = new Date(firstUpcoming.starts_at)
      return new Date(dt.getFullYear(), dt.getMonth(), 1)
    }
    const today = new Date()
    return new Date(today.getFullYear(), today.getMonth(), 1)
  }, [monthAnchor, upcomingSessions])

  const effectiveSelectedDay = useMemo(() => {
    if (selectedDayKey && sessionsByDay.has(selectedDayKey)) return selectedDayKey
    // Default to first session in the currently visible month, or first upcoming session overall
    const year = effectiveAnchor.getFullYear()
    const month = effectiveAnchor.getMonth()
    const inMonth = upcomingSessions.find((s) => {
      const dt = new Date(s.starts_at)
      return dt.getFullYear() === year && dt.getMonth() === month
    })
    if (inMonth) return dayKeyFromIso(inMonth.starts_at)
    return upcomingSessions[0] ? dayKeyFromIso(upcomingSessions[0].starts_at) : ''
  }, [selectedDayKey, sessionsByDay, effectiveAnchor, upcomingSessions])

  const selectedDaySessions = useMemo(
    () => (effectiveSelectedDay ? sessionsByDay.get(effectiveSelectedDay) || [] : []),
    [effectiveSelectedDay, sessionsByDay],
  )

  const activeDaySession = useMemo(() => {
    if (!selectedDaySessions.length) return null
    return selectedDaySessions.find((s) => s.id === selectedSessionId) || selectedDaySessions[0]
  }, [selectedDaySessions, selectedSessionId])

  const showingCombinedServices = hasMultipleServices && filterServiceId === 'all'

  const monthCells = useMemo(() => {
    const year = effectiveAnchor.getFullYear()
    const month = effectiveAnchor.getMonth()
    const firstOfMonth = new Date(year, month, 1)
    const daysInMonth = new Date(year, month + 1, 0).getDate()
    const leadingBlanks = (firstOfMonth.getDay() + 6) % 7
    const cells: Array<{ key: string; dayNum: number; sessions: GroupSessionItem[] } | null> = []
    for (let i = 0; i < leadingBlanks; i += 1) cells.push(null)
    for (let dayNum = 1; dayNum <= daysInMonth; dayNum += 1) {
      const key = toLocalDateInput(new Date(year, month, dayNum))
      cells.push({ key, dayNum, sessions: sessionsByDay.get(key) || [] })
    }
    return cells
  }, [effectiveAnchor, sessionsByDay])

  const monthLabel = useMemo(() => {
    const raw = effectiveAnchor.toLocaleDateString('es-ES', { month: 'long', year: 'numeric' })
    return raw.charAt(0).toUpperCase() + raw.slice(1)
  }, [effectiveAnchor])

  if (groupServicesCount === 0) return null

  const showComposer = composerOpen || (!loading && (data?.sessions.length || 0) === 0 && (data?.services.length || 0) > 0)

  const toggleWeekday = (dayIdx: number) => {
    setSelectedWeekdays((current) =>
      current.includes(dayIdx)
        ? current.filter((d) => d !== dayIdx)
        : [...current, dayIdx].sort((a, b) => a - b),
    )
  }

  const jumpToSession = (session: GroupSessionItem) => {
    const dt = new Date(session.starts_at)
    setMonthAnchor(new Date(dt.getFullYear(), dt.getMonth(), 1))
    setSelectedDayKey(dayKeyFromIso(session.starts_at))
    setSelectedSessionId(session.id)
    setActiveTab('calendar')
  }

  const moveMonth = (delta: number) => {
    const next = new Date(effectiveAnchor.getFullYear(), effectiveAnchor.getMonth() + delta, 1)
    setMonthAnchor(next)
    const firstInNext = upcomingSessions.find((s) => {
      const dt = new Date(s.starts_at)
      return dt.getFullYear() === next.getFullYear() && dt.getMonth() === next.getMonth()
    })
    if (firstInNext) {
      setSelectedDayKey(dayKeyFromIso(firstInNext.starts_at))
    }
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
        const created = await createCoachGroupSession({
          service_id: serviceId,
          starts_at: localDate.toISOString(),
        })
        toast.success('Sesión grupal publicada')
        jumpToSession(created)
      } else {
        if (!selectedWeekdays.length) {
          toast.error('Elige al menos un día de la semana.')
          return
        }
        if (!rangeStart || !rangeEnd || rangeEnd < rangeStart) {
          toast.error('La fecha «Hasta» debe ser igual o posterior a «Desde».')
          return
        }
        if (countOccurrencesInRange(selectedWeekdays, rangeStart, rangeEnd) === 0) {
          toast.error('Ninguno de los días elegidos cae dentro de ese rango de fechas.')
          return
        }
        const tz = Intl.DateTimeFormat().resolvedOptions().timeZone || 'Europe/Madrid'
        const result = await createCoachGroupSchedulesBatch({
          service_id: serviceId,
          weekdays: selectedWeekdays,
          starts_at: timeStr,
          timezone: tz,
          start_date: rangeStart,
          end_date: rangeEnd,
        })
        const createdCount = result.created_sessions.length
        const skippedCount = result.skipped_conflicts.length
        if (createdCount === 0) {
          toast.error('No se pudieron crear nuevas sesiones en ese rango (ya existen o solapan).')
          return
        }
        toast.success(
          skippedCount > 0
            ? `${createdCount} sesiones creadas (${skippedCount} omitidas por solapamiento)`
            : `${createdCount} sesiones programadas`,
        )
        if (result.created_sessions[0]) {
          jumpToSession(result.created_sessions[0])
        }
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
    setDeletingScheduleId(scheduleId)
    try {
      const res = await deleteCoachGroupSchedule(scheduleId)
      toast.success(
        res.removed_empty_sessions > 0
          ? `Horario detenido (${res.removed_empty_sessions} sesiones vacías retiradas)`
          : 'Horario detenido',
      )
      await load()
    } catch (error) {
      toast.error(error instanceof Error ? error.message : 'No se pudo eliminar el horario')
    } finally {
      setDeletingScheduleId(null)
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

  const recurringPreviewCount = countOccurrencesInRange(selectedWeekdays, rangeStart, rangeEnd)

  return (
    <section
      ref={sectionRef}
      className="group-manager"
      aria-label="Calendario de sesiones grupales"
    >
      <div className="group-manager-head">
        <div className="group-manager-title">
          <CalendarDays aria-hidden="true" />
          <div>
            <h3>Calendario grupal</h3>
            {singleService && (
              <span className="group-title-sub">
                {singleService.name} · {singleService.min_participants}–{singleService.max_participants} plazas
              </span>
            )}
          </div>
          {upcomingSessions.length > 0 && (
            <span className="group-count-chip">{upcomingSessions.length} próximas</span>
          )}
        </div>

        <button
          type="button"
          className={`group-add-toggle${showComposer ? ' is-open' : ''}`}
          aria-expanded={showComposer}
          onClick={() => setComposerOpen((current) => !current)}
        >
          {showComposer ? <X aria-hidden="true" /> : <Plus aria-hidden="true" />}
          {showComposer ? 'Cerrar' : 'Añadir fechas'}
        </button>
      </div>

      <div className="group-manager-nav-row">
        <div className="group-view-tabs" role="tablist" aria-label="Vistas de sesiones grupales">
          <button
            type="button"
            role="tab"
            aria-selected={activeTab === 'calendar'}
            className={activeTab === 'calendar' ? 'is-active' : ''}
            onClick={() => setActiveTab('calendar')}
          >
            <CalendarDays aria-hidden="true" /> Calendario
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={activeTab === 'schedules'}
            className={activeTab === 'schedules' ? 'is-active' : ''}
            onClick={() => setActiveTab('schedules')}
          >
            <Repeat aria-hidden="true" /> Repeticiones ({filteredSchedules.length})
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={activeTab === 'history'}
            className={activeTab === 'history' ? 'is-active' : ''}
            onClick={() => setActiveTab('history')}
          >
            <History aria-hidden="true" /> Historial ({pastOrCancelledSessions.length})
          </button>
        </div>

        {hasMultipleServices && data && (
          <div className="group-service-filter-bar" role="group" aria-label="Filtrar por entrenamiento grupal">
            <button
              type="button"
              className={filterServiceId === 'all' ? 'is-active' : ''}
              onClick={() => setFilterServiceId('all')}
            >
              Todos ({data.sessions.filter((s) => ['open', 'awaiting_coach_decision', 'confirmed', 'confirmed_reduced'].includes(s.status) && new Date(s.ends_at).getTime() >= Date.now()).length})
            </button>
            {data.services.map((svc) => (
              <button
                key={svc.id}
                type="button"
                className={filterServiceId === svc.id ? 'is-active' : ''}
                onClick={() => {
                  setFilterServiceId(svc.id)
                  setServiceId(svc.id)
                }}
              >
                {svc.name}
              </button>
            ))}
          </div>
        )}
      </div>

      {urgentSessions.length > 0 && (
        <div className="group-urgent-strip" role="alert">
          <AlertCircle aria-hidden="true" />
          <span>
            {urgentSessions.length === 1
              ? `1 sesión necesita tu decisión antes del ${formatShortDateTime(urgentSessions[0].final_confirm_at)}.`
              : `${urgentSessions.length} sesiones necesitan tu decisión antes de su hora límite.`}
          </span>
          <button type="button" onClick={() => jumpToSession(urgentSessions[0])}>
            Ver sesión
          </button>
        </div>
      )}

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
            <div className="group-mode-switch" role="tablist" aria-label="Tipo de programación">
              <button
                type="button"
                role="tab"
                aria-selected={mode === 'recurring'}
                className={mode === 'recurring' ? 'is-active' : ''}
                onClick={() => setMode('recurring')}
              >
                <Repeat aria-hidden="true" /> Se repite cada semana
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
          </div>

          {hasMultipleServices && (
            <label className="group-field">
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
            <div className="group-scheduler-single-row">
              <label className="group-field">
                <span>Fecha</span>
                <input
                  type="date"
                  required
                  min={toLocalDateInput(new Date())}
                  value={dateStr}
                  onChange={(event) => setDateStr(event.target.value)}
                />
              </label>

              <div className="group-field">
                <span>Hora (24 h)</span>
                <GroupTime24Select
                  label="Hora de la sesión grupal"
                  value={timeStr}
                  onChange={setTimeStr}
                />
              </div>

              <Button type="submit" disabled={saving} className="group-scheduler-submit">
                {saving ? <LoaderCircle className="spin" aria-hidden="true" /> : <Plus aria-hidden="true" />}
                Añadir fecha
              </Button>
            </div>
          ) : (
            <div className="group-scheduler-recurring-stack">
              <div className="group-scheduler-row-top">
                <div className="group-field">
                  <span>Días de la semana</span>
                  <div className="group-weekday-pills" role="group" aria-label="Días de la semana">
                    {WEEKDAYS.map((day) => {
                      const active = selectedWeekdays.includes(day.idx)
                      return (
                        <button
                          key={day.idx}
                          type="button"
                          aria-pressed={active}
                          aria-label={day.full}
                          className={active ? 'is-active' : ''}
                          onClick={() => toggleWeekday(day.idx)}
                        >
                          {day.short}
                        </button>
                      )
                    })}
                  </div>
                </div>

                <div className="group-field">
                  <span>Hora (24 h)</span>
                  <GroupTime24Select
                    label="Hora de inicio"
                    value={timeStr}
                    onChange={setTimeStr}
                  />
                </div>
              </div>

              <div className="group-scheduler-range-row">
                <label className="group-field">
                  <span>Desde</span>
                  <input
                    type="date"
                    required
                    min={toLocalDateInput(new Date())}
                    value={rangeStart}
                    onChange={(event) => {
                      const next = event.target.value
                      setRangeStart(next)
                      if (next && rangeEnd && rangeEnd < next) {
                        setRangeEnd(addMonthsToDateInput(next, 1))
                      }
                    }}
                  />
                </label>

                <label className="group-field">
                  <span>Hasta</span>
                  <input
                    type="date"
                    required
                    min={rangeStart || toLocalDateInput(new Date())}
                    max={rangeStart ? addDaysToDateInput(rangeStart, 731) : undefined}
                    value={rangeEnd}
                    onChange={(event) => setRangeEnd(event.target.value)}
                  />
                </label>

                <Button type="submit" disabled={saving || recurringPreviewCount === 0} className="group-scheduler-submit">
                  {saving ? <LoaderCircle className="spin" aria-hidden="true" /> : <Plus aria-hidden="true" />}
                  Programar{recurringPreviewCount > 0 ? ` (${recurringPreviewCount})` : ''}
                </Button>
              </div>

              <div className="group-range-footer">
                <div className="group-range-presets" role="group" aria-label="Atajos de rango">
                  <span>Atajos:</span>
                  {[
                    { label: '2 semanas', end: addDaysToDateInput(rangeStart, 14) },
                    { label: '1 mes', end: addMonthsToDateInput(rangeStart, 1) },
                    { label: '2 meses', end: addMonthsToDateInput(rangeStart, 2) },
                    { label: '3 meses', end: addMonthsToDateInput(rangeStart, 3) },
                    { label: '1 año', end: addMonthsToDateInput(rangeStart, 12) },
                    { label: '2 años', end: addMonthsToDateInput(rangeStart, 24) },
                  ].map((preset) => (
                    <button
                      key={preset.label}
                      type="button"
                      className={rangeEnd === preset.end ? 'is-active' : ''}
                      onClick={() => setRangeEnd(preset.end)}
                    >
                      {preset.label}
                    </button>
                  ))}
                </div>
                {selectedWeekdays.length > 0 && rangeStart && rangeEnd >= rangeStart && (
                  <span className="group-range-summary">
                    {formatWeekdaysList(selectedWeekdays)} · {timeStr} · {formatShortDateOnly(rangeStart)} – {formatShortDateOnly(rangeEnd)}
                  </span>
                )}
              </div>
            </div>
          )}
        </form>
      )}

      {loading && !data ? (
        <div className="group-manager-loading" role="status">
          <LoaderCircle className="spin" aria-hidden="true" />
          <span>Cargando calendario grupal…</span>
        </div>
      ) : activeTab === 'calendar' ? (
        upcomingSessions.length === 0 ? (
          <p className="group-manager-empty">
            No hay sesiones futuras programadas. Pulsa «Añadir fechas» para abrir plazas en el calendario.
          </p>
        ) : (
          <div className="group-calendar-split">
            <div className="group-month-panel">
              <div className="group-month-nav">
                <button
                  type="button"
                  aria-label="Mes anterior"
                  onClick={() => moveMonth(-1)}
                >
                  <ChevronLeft aria-hidden="true" />
                </button>
                <strong>{monthLabel}</strong>
                <button
                  type="button"
                  aria-label="Mes siguiente"
                  onClick={() => moveMonth(1)}
                >
                  <ChevronRight aria-hidden="true" />
                </button>
              </div>

              <div className="group-month-weekdays" aria-hidden="true">
                {WEEKDAYS.map((day) => (
                  <span key={day.idx}>{day.short}</span>
                ))}
              </div>

              <div className="group-month-grid" role="grid" aria-label={monthLabel}>
                {monthCells.map((cell, index) => {
                  if (!cell) return <span key={`blank-${index}`} className="group-month-blank" />
                  const hasSessions = cell.sessions.length > 0
                  const isSelected = cell.key === effectiveSelectedDay
                  const hasUrgent = cell.sessions.some((s) => s.status === 'awaiting_coach_decision')
                  const hasConfirmed = cell.sessions.some((s) => s.status === 'confirmed' || s.status === 'confirmed_reduced')
                  const totalTaken = cell.sessions.reduce((sum, s) => sum + s.seats_taken, 0)
                  const totalMax = cell.sessions.reduce((sum, s) => sum + s.max_participants, 0)
                  return (
                    <button
                      key={cell.key}
                      type="button"
                      disabled={!hasSessions}
                      aria-pressed={isSelected}
                      aria-label={
                        hasSessions
                          ? `${cell.dayNum} de ${monthLabel}: ${cell.sessions.length} ${cell.sessions.length === 1 ? 'sesión' : 'sesiones'}, ${totalTaken} de ${totalMax} plazas`
                          : `${cell.dayNum} de ${monthLabel}, sin sesiones`
                      }
                      className={[
                        'group-month-day',
                        hasSessions ? 'has-sessions' : '',
                        isSelected ? 'is-selected' : '',
                        hasUrgent ? 'is-urgent' : '',
                        hasConfirmed ? 'is-confirmed' : '',
                      ].filter(Boolean).join(' ')}
                      onClick={() => {
                        setSelectedDayKey(cell.key)
                        setSelectedSessionId(cell.sessions[0]?.id || '')
                      }}
                    >
                      <span className="group-day-num">{cell.dayNum}</span>
                      {hasSessions && (
                        showingCombinedServices ? (
                          <span className="group-day-dots" aria-hidden="true">
                            {cell.sessions.slice(0, 3).map((s) => (
                              <span
                                key={s.id}
                                className={`group-day-dot${
                                  s.status === 'awaiting_coach_decision'
                                    ? ' is-urgent'
                                    : s.status === 'confirmed' || s.status === 'confirmed_reduced'
                                      ? ' is-confirmed'
                                      : ''
                                }`}
                              />
                            ))}
                            {cell.sessions.length > 3 && <small>+{cell.sessions.length - 3}</small>}
                          </span>
                        ) : (
                          <span className="group-day-badge">
                            {totalTaken}/{totalMax}
                          </span>
                        )
                      )}
                    </button>
                  )
                })}
              </div>
            </div>

            <div className="group-day-detail">
              {!activeDaySession ? (
                <div className="group-day-empty">
                  <p>Sin sesiones en este día.</p>
                  {upcomingSessions[0] && (
                    <button type="button" onClick={() => jumpToSession(upcomingSessions[0])}>
                      Ir a la próxima ({formatShortDateOnly(dayKeyFromIso(upcomingSessions[0].starts_at))})
                    </button>
                  )}
                </div>
              ) : (
                <>
                  {selectedDaySessions.length > 1 && (
                    <div className="group-day-switcher" role="tablist" aria-label="Sesiones del día">
                      {selectedDaySessions.map((item) => {
                        const { time: itemTime } = formatGroupDateRange(item.starts_at, item.ends_at)
                        const itemSvc = servicesById.get(item.service_id)
                        const isActive = item.id === activeDaySession.id
                        return (
                          <button
                            key={item.id}
                            type="button"
                            role="tab"
                            aria-selected={isActive}
                            className={isActive ? 'is-active' : ''}
                            onClick={() => setSelectedSessionId(item.id)}
                          >
                            <strong>{itemTime.split('–')[0]}</strong>
                            <span>{item.service_name || itemSvc?.name || 'Grupal'}</span>
                            <small>{item.confirmed_count}/{item.max_participants}</small>
                          </button>
                        )
                      })}
                    </div>
                  )}

                  {(() => {
                    const session = activeDaySession
                    const { day, time } = formatGroupDateRange(session.starts_at, session.ends_at)
                    const status = groupStatusMeta(session)
                    const svc = servicesById.get(session.service_id)
                    const fillPercent = Math.min(100, Math.round((session.seats_taken / Math.max(1, session.max_participants)) * 100))
                    const minPercent = Math.min(100, Math.round((session.min_participants / Math.max(1, session.max_participants)) * 100))
                    const rosterOpen = Boolean(expandedRosterIds[session.id])
                    const attendees = session.attendees || []
                    const optInCount = session.reduced_opt_in_count || 0
                    const isBusy = busySessionId === session.id
                    const needsDecision = session.status === 'awaiting_coach_decision'

                    return (
                      <article
                        key={session.id}
                        className={`group-session-row${needsDecision ? ' needs-decision' : ''}`}
                      >
                        <div className="group-session-main">
                          <div className="group-session-top">
                            <div className="group-session-heading">
                              {hasMultipleServices && (
                                <span className="group-session-service-eyebrow">
                                  {session.service_name || svc?.name || 'Sesión grupal'}
                                </span>
                              )}
                              <div className="group-session-date">
                                <strong>{day}</strong>
                                <span>{time}</span>
                              </div>
                            </div>
                            <div className="group-session-actions-top">
                              <span className={`group-status-pill tone-${status.tone}`}>{status.label}</span>
                              {session.week_closed ? <span>Semana cerrada a nuevas reservas</span> : <ShareReferralButton
                                path={session.share_path}
                                title={`${session.service_name || svc?.name || 'Sesión grupal'} · ${day}`}
                                ariaLabel={`Compartir sesión del ${day} ${time}`}
                                compact
                              />}
                            </div>
                          </div>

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

                          {needsDecision && (
                            <div className="group-decision-banner" role="status">
                              <AlertCircle aria-hidden="true" />
                              <span>
                                No se alcanzó el mínimo ({session.confirmed_count}/{session.min_participants}).{' '}
                                {optInCount > 0
                                  ? `${optInCount} ${optInCount === 1 ? 'persona acepta' : 'personas aceptan'} entrenar con menos gente.`
                                  : 'Ningún inscrito marcó grupo reducido.'}
                              </span>
                            </div>
                          )}

                          <div className="group-session-controls">
                            <button
                              type="button"
                              className="group-roster-toggle"
                              aria-expanded={rosterOpen}
                              onClick={() =>
                                setExpandedRosterIds((current) => ({ ...current, [session.id]: !current[session.id] }))
                              }
                            >
                              Asistentes ({attendees.length})
                              <ChevronDown className={rosterOpen ? 'is-open' : ''} aria-hidden="true" />
                            </button>

                            <div className="group-decision-buttons">
                              {['open', 'awaiting_coach_decision'].includes(session.status) && optInCount > 0 && !session.min_met && (
                                <button
                                  type="button"
                                  className="group-btn-proceed"
                                  disabled={isBusy}
                                  onClick={() => void handleDecision(session, 'proceed_reduced')}
                                >
                                  <Check aria-hidden="true" /> Impartir con {optInCount}
                                </button>
                              )}
                              <button
                                type="button"
                                className="group-btn-cancel"
                                disabled={isBusy}
                                onClick={() => void handleDecision(session, 'cancel')}
                              >
                                <X aria-hidden="true" /> Cancelar sesión
                              </button>
                            </div>
                          </div>
                        </div>

                        {rosterOpen && (
                          <div className="group-roster-list">
                            {attendees.length === 0 ? (
                              <p className="group-roster-empty">Sin inscripciones todavía.</p>
                            ) : (
                              attendees.map((att) => (
                                <div key={att.booking_id} className="group-roster-item">
                                  <span className="group-roster-avatar" aria-hidden="true">
                                    {att.display_name.slice(0, 2).toUpperCase()}
                                  </span>
                                  <strong>{att.display_name}</strong>
                                  <span className="group-roster-status">
                                    {att.status === 'confirmed' ? 'Confirmada' : att.status === 'pending_payment' ? 'Pago en curso' : att.status}
                                  </span>
                                  {att.accept_reduced_group && (
                                    <span className="group-roster-optin">
                                      <Check aria-hidden="true" /> Acepta grupo reducido
                                    </span>
                                  )}
                                </div>
                              ))
                            )}
                          </div>
                        )}
                      </article>
                    )
                  })()}
                </>
              )}
            </div>
          </div>
        )
      ) : activeTab === 'schedules' ? (
        filteredSchedules.length === 0 ? (
          <p className="group-manager-empty">
            No tienes repeticiones semanales activas. Puedes crear una desde «Añadir fechas».
          </p>
        ) : (
          <div className="group-schedules-table">
            {filteredSchedules.map((sched) => {
              const svc = servicesById.get(sched.service_id)
              const coverage = scheduleCoverage.get(sched.id)
              const weekdayFull = WEEKDAYS[sched.weekday]?.full || formatGroupWeekday(sched.weekday)
              const isDeleting = deletingScheduleId === sched.id
              return (
                <div key={sched.id} className="group-schedule-row">
                  <div className="group-schedule-info">
                    <span className="group-schedule-icon" aria-hidden="true">
                      <Repeat />
                    </span>
                    <div>
                      <strong>
                        Todos los {weekdayFull.toLowerCase()} · {sched.starts_at.slice(0, 5)}
                        {hasMultipleServices && svc ? ` · ${svc.name}` : ''}
                      </strong>
                      <small>
                        {coverage
                          ? `Del ${formatShortDateOnly(coverage.first)} al ${formatShortDateOnly(coverage.last)} · ${coverage.count} ${coverage.count === 1 ? 'sesión' : 'sesiones'}`
                          : 'Sin sesiones futuras activas'}
                      </small>
                    </div>
                  </div>
                  <button
                    type="button"
                    className="group-schedule-remove"
                    disabled={isDeleting}
                    onClick={() => void handleDeleteSchedule(sched.id)}
                  >
                    {isDeleting ? <LoaderCircle className="spin" aria-hidden="true" /> : <Trash2 aria-hidden="true" />}
                    Quitar los {weekdayFull.toLowerCase()}
                  </button>
                </div>
              )
            })}
            <p className="group-schedules-note">
              Al quitar un día repetitivo se retiran solo sus sesiones futuras sin inscritos; las que ya tengan plazas reservadas se conservan.
            </p>
          </div>
        )
      ) : pastOrCancelledSessions.length === 0 ? (
        <p className="group-manager-empty">Sin sesiones pasadas ni canceladas.</p>
      ) : (
        <div className="group-history-list">
          {pastOrCancelledSessions.map((session) => {
            const { day, time } = formatGroupDateRange(session.starts_at, session.ends_at)
            const status = groupStatusMeta(session)
            return (
              <div key={session.id} className="group-history-row">
                <span>
                  <strong>{day}</strong> {time}
                  {hasMultipleServices && session.service_name ? ` · ${session.service_name}` : ''}
                </span>
                <span>{session.confirmed_count}/{session.max_participants} plazas</span>
                <span className={`group-status-pill tone-${status.tone}`}>{status.label}</span>
              </div>
            )
          })}
        </div>
      )}
    </section>
  )
}
