import { useMemo, useState } from 'react'
import { CalendarDays, Check, ChevronLeft, ChevronRight, Clock3, ShieldCheck, Users } from 'lucide-react'
import { Link } from 'react-router-dom'
import {
  formatCentsEur,
  formatGroupDateRange,
  formatShortDateTime,
  groupStatusMeta,
  toLocalDateInput,
  type GroupSessionItem,
} from '../lib/groupSessions'
import { ShareReferralButton } from './ShareReferralButton'
import './GroupSessionPicker.css'

type GroupSessionPickerProps = {
  sessions: GroupSessionItem[]
  loading: boolean
  failed: boolean
  selectedId: string
  acceptReducedGroup: boolean
  disabled?: boolean
  onSelect: (sessionId: string) => void
  onToggleReduced: (accepted: boolean) => void
  onRetry: () => void
}

export function GroupSessionPicker({
  sessions,
  loading,
  failed,
  selectedId,
  acceptReducedGroup,
  disabled = false,
  onSelect,
  onToggleReduced,
  onRetry,
}: GroupSessionPickerProps) {
  const selected = sessions.find((item) => item.id === selectedId) || null
  const useCalendarNav = sessions.length > 5

  const [monthAnchor, setMonthAnchor] = useState<Date | null>(null)
  const [selectedDayKey, setSelectedDayKey] = useState('')

  const sessionsByDay = useMemo(() => {
    const map = new Map<string, GroupSessionItem[]>()
    for (const item of sessions) {
      const dt = new Date(item.starts_at)
      if (Number.isNaN(dt.getTime())) continue
      const key = toLocalDateInput(dt)
      const list = map.get(key) || []
      list.push(item)
      map.set(key, list)
    }
    return map
  }, [sessions])

  const effectiveAnchor = useMemo(() => {
    if (monthAnchor) return monthAnchor
    const base = selected || sessions[0]
    if (base) {
      const dt = new Date(base.starts_at)
      return new Date(dt.getFullYear(), dt.getMonth(), 1)
    }
    const today = new Date()
    return new Date(today.getFullYear(), today.getMonth(), 1)
  }, [monthAnchor, selected, sessions])

  const effectiveDayKey = useMemo(() => {
    if (selectedDayKey && sessionsByDay.has(selectedDayKey)) return selectedDayKey
    if (selected) return toLocalDateInput(new Date(selected.starts_at))
    const year = effectiveAnchor.getFullYear()
    const month = effectiveAnchor.getMonth()
    const firstInMonth = sessions.find((item) => {
      const dt = new Date(item.starts_at)
      return dt.getFullYear() === year && dt.getMonth() === month
    })
    if (firstInMonth) return toLocalDateInput(new Date(firstInMonth.starts_at))
    return sessions[0] ? toLocalDateInput(new Date(sessions[0].starts_at)) : ''
  }, [selectedDayKey, sessionsByDay, selected, effectiveAnchor, sessions])

  const monthCells = useMemo(() => {
    if (!useCalendarNav) return []
    const year = effectiveAnchor.getFullYear()
    const month = effectiveAnchor.getMonth()
    const firstOfMonth = new Date(year, month, 1)
    const daysInMonth = new Date(year, month + 1, 0).getDate()
    const leadingBlanks = (firstOfMonth.getDay() + 6) % 7
    const cells: Array<{ key: string; dayNum: number; items: GroupSessionItem[] } | null> = []
    for (let i = 0; i < leadingBlanks; i += 1) cells.push(null)
    for (let dayNum = 1; dayNum <= daysInMonth; dayNum += 1) {
      const key = toLocalDateInput(new Date(year, month, dayNum))
      cells.push({ key, dayNum, items: sessionsByDay.get(key) || [] })
    }
    return cells
  }, [useCalendarNav, effectiveAnchor, sessionsByDay])

  const monthLabel = useMemo(() => {
    const raw = effectiveAnchor.toLocaleDateString('es-ES', { month: 'long', year: 'numeric' })
    return raw.charAt(0).toUpperCase() + raw.slice(1)
  }, [effectiveAnchor])

  const visibleSessions = useMemo(() => {
    if (!useCalendarNav) return sessions
    return effectiveDayKey ? sessionsByDay.get(effectiveDayKey) || [] : []
  }, [useCalendarNav, sessions, effectiveDayKey, sessionsByDay])

  const moveMonth = (delta: number) => {
    const next = new Date(effectiveAnchor.getFullYear(), effectiveAnchor.getMonth() + delta, 1)
    setMonthAnchor(next)
    const firstInNext = sessions.find((item) => {
      const dt = new Date(item.starts_at)
      return dt.getFullYear() === next.getFullYear() && dt.getMonth() === next.getMonth()
    })
    if (firstInNext) {
      setSelectedDayKey(toLocalDateInput(new Date(firstInNext.starts_at)))
      if (firstInNext.seats_remaining > 0 || firstInNext.my_booking_id) {
        onSelect(firstInNext.id)
      }
    }
  }

  if (loading) {
    return (
      <div className="group-picker-state" role="status">
        <CalendarDays aria-hidden="true" />
        <span>Cargando próximas sesiones…</span>
      </div>
    )
  }

  if (failed) {
    return (
      <div className="group-picker-state is-error" role="alert">
        <span>No pudimos cargar las sesiones grupales.</span>
        <button type="button" className="group-picker-retry" onClick={onRetry}>
          Reintentar
        </button>
      </div>
    )
  }

  if (!sessions.length) {
    return (
      <div className="group-picker-state">
        <CalendarDays aria-hidden="true" />
        <span>Sin próximas fechas publicadas todavía.</span>
      </div>
    )
  }

  return (
    <div className="group-picker">
      {useCalendarNav && (
        <div className="group-picker-calendar">
          <div className="group-picker-month-nav">
            <button type="button" aria-label="Mes anterior" onClick={() => moveMonth(-1)}>
              <ChevronLeft aria-hidden="true" />
            </button>
            <strong>{monthLabel}</strong>
            <button type="button" aria-label="Mes siguiente" onClick={() => moveMonth(1)}>
              <ChevronRight aria-hidden="true" />
            </button>
          </div>
          <div className="group-picker-weekdays" aria-hidden="true">
            {['L', 'M', 'X', 'J', 'V', 'S', 'D'].map((d) => <span key={d}>{d}</span>)}
          </div>
          <div className="group-picker-days">
            {monthCells.map((cell, index) => {
              if (!cell) return <span key={`b-${index}`} />
              const hasItems = cell.items.length > 0
              const allFull = hasItems && cell.items.every((item) => item.seats_remaining <= 0 && !item.my_booking_id)
              const isSelected = cell.key === effectiveDayKey
              return (
                <button
                  key={cell.key}
                  type="button"
                  disabled={!hasItems}
                  aria-pressed={isSelected}
                  className={[
                    'group-picker-day',
                    hasItems ? 'has-sessions' : '',
                    allFull ? 'is-full' : '',
                    isSelected ? 'is-selected' : '',
                  ].filter(Boolean).join(' ')}
                  onClick={() => {
                    setSelectedDayKey(cell.key)
                    const firstAvailable = cell.items.find((item) => item.seats_remaining > 0 || item.my_booking_id) || cell.items[0]
                    if (firstAvailable && (firstAvailable.seats_remaining > 0 || firstAvailable.my_booking_id)) {
                      onSelect(firstAvailable.id)
                    }
                  }}
                >
                  {cell.dayNum}
                </button>
              )
            })}
          </div>
        </div>
      )}

      <div className="group-picker-list" role="radiogroup" aria-label="Próximas sesiones grupales">
        {visibleSessions.map((item) => {
          const { day, time } = formatGroupDateRange(item.starts_at, item.ends_at)
          const isSelected = item.id === selectedId
          const isFull = item.seats_remaining <= 0 && !item.my_booking_id
          const hasMySeat = Boolean(item.my_booking_id)
          const status = hasMySeat
            ? { label: 'Tu plaza', tone: 'success' as const }
            : isFull
              ? { label: 'Completa', tone: 'danger' as const }
              : groupStatusMeta(item)
          const fillPercent = Math.min(100, Math.round((item.seats_taken / Math.max(1, item.max_participants)) * 100))
          const minPercent = Math.min(100, Math.round((item.min_participants / Math.max(1, item.max_participants)) * 100))

          return (
            <div
              key={item.id}
              className={`group-slot-card${isSelected ? ' is-selected' : ''}${isFull ? ' is-full' : ''}${hasMySeat ? ' is-mine' : ''}`}
            >
              <button
                type="button"
                role="radio"
                aria-checked={isSelected}
                disabled={disabled || isFull}
                className="group-slot-select"
                onClick={() => onSelect(item.id)}
              >
                <div className="group-slot-top">
                  <div className="group-slot-when">
                    <strong>{day}</strong>
                    <span>{time}</span>
                  </div>
                  <span className={`group-status-pill tone-${status.tone}`}>
                    {status.label}
                  </span>
                </div>

                <div className="group-capacity-meter" aria-label={`${item.seats_taken} de ${item.max_participants} plazas ocupadas, mínimo ${item.min_participants}`}>
                  <div className="group-capacity-track">
                    <span className="group-capacity-fill" style={{ width: `${fillPercent}%` }} />
                    <span
                      className="group-capacity-min-mark"
                      style={{ left: `${minPercent}%` }}
                      title={`Mínimo: ${item.min_participants}`}
                    />
                  </div>
                  <div className="group-capacity-numbers">
                    <span>
                      <Users aria-hidden="true" />
                      {item.seats_taken}/{item.max_participants} plazas
                    </span>
                    <small>Mín. {item.min_participants}</small>
                  </div>
                </div>
              </button>

              <ShareReferralButton
                path={item.share_path}
                title={item.service_name ? `${item.service_name} · ${day}` : `Sesión grupal · ${day}`}
                ariaLabel={`Compartir sesión del ${day} ${time}`}
                compact
                stopPropagation
                className="group-slot-share"
              />
            </div>
          )
        })}
      </div>

      {selected && (
        <div className="group-selected-panel">
          {selected.my_booking_id ? (
            <div className="group-my-seat-box">
              <Check aria-hidden="true" />
              <span>Ya tienes plaza en esta sesión.</span>
              <Link to="/reservas">Ver reserva</Link>
            </div>
          ) : (
            <>
              <div className="group-deadlines-strip">
                <span>
                  <Clock3 aria-hidden="true" />
                  Cierre: {formatShortDateTime(selected.min_check_at)}
                </span>
                <span>
                  <ShieldCheck aria-hidden="true" />
                  Reembolso íntegro si no llega a {selected.min_participants}
                </span>
              </div>

              <label className="group-reduced-optin">
                <input
                  type="checkbox"
                  checked={acceptReducedGroup}
                  disabled={disabled}
                  onChange={(event) => onToggleReduced(event.target.checked)}
                />
                <span>
                  Acepto entrenar con menos de {selected.min_participants} personas manteniendo el precio ({formatCentsEur(selected.price_cents)})
                </span>
              </label>
            </>
          )}
        </div>
      )}
    </div>
  )
}
