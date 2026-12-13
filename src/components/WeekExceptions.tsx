import { useEffect, useMemo, useState } from 'react'
import { CalendarDays, Check, ChevronLeft, ChevronRight, X } from 'lucide-react'
import { addDaysToDateInput, formatShortDateOnly } from '../lib/groupSessions'

const WEEKDAYS = ['L', 'M', 'X', 'J', 'V', 'S', 'D']

function monthKey(iso: string) {
  return iso.slice(0, 7)
}

function addMonths(ym: string, delta: number) {
  const [y, m] = ym.split('-').map(Number)
  const d = new Date(y, m - 1 + delta, 1)
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`
}

function monthLabel(ym: string) {
  const [y, m] = ym.split('-').map(Number)
  const text = new Date(y, m - 1, 1).toLocaleDateString('es-ES', { month: 'long', year: 'numeric' })
  return text.charAt(0).toUpperCase() + text.slice(1)
}

function mondayOf(iso: string) {
  const day = new Date(`${iso}T12:00:00`).getDay()
  return addDaysToDateInput(iso, -((day + 6) % 7))
}

function weeksInMonth(ym: string, start: string, end: string) {
  const [y, m] = ym.split('-').map(Number)
  const firstOfMonth = `${ym}-01`
  const lastDay = new Date(y, m, 0).getDate()
  const lastOfMonth = `${ym}-${String(lastDay).padStart(2, '0')}`
  const rows: Array<{ monday: string; days: string[]; inRange: boolean }> = []
  for (let week = mondayOf(firstOfMonth); week <= lastOfMonth; week = addDaysToDateInput(week, 7)) {
    const sunday = addDaysToDateInput(week, 6)
    const inRange = sunday >= start && week <= end
    const days = Array.from({ length: 7 }, (_, i) => addDaysToDateInput(week, i))
    rows.push({ monday: week, days, inRange })
  }
  return rows
}

export function WeekExceptions({ start, end, excluded, onChange }: {
  start: string; end: string; excluded: string[]; onChange: (weeks: string[]) => void
}) {
  const minMonth = start ? monthKey(start) : ''
  const maxMonth = end ? monthKey(end) : ''
  const [currentMonth, setCurrentMonth] = useState(minMonth)

  useEffect(() => {
    if (!minMonth || !maxMonth) return
    setCurrentMonth((prev) => (!prev || prev < minMonth || prev > maxMonth ? minMonth : prev))
  }, [minMonth, maxMonth])

  const allWeeks = useMemo(() => {
    if (!start || !end || end < start) return []
    const list: string[] = []
    for (let week = mondayOf(start); week <= end && list.length < 106; week = addDaysToDateInput(week, 7)) {
      list.push(week)
    }
    return list
  }, [start, end])

  const excludedInRange = useMemo(
    () => allWeeks.filter((week) => excluded.includes(week)),
    [allWeeks, excluded],
  )

  const monthRows = useMemo(() => {
    if (!currentMonth || !start || !end || end < start) return []
    return weeksInMonth(currentMonth, start, end)
  }, [currentMonth, start, end])

  if (!start || !end || end < start) return null

  const count = excludedInRange.length
  const toggleWeek = (week: string) => {
    if (excluded.includes(week)) {
      onChange(excluded.filter((item) => item !== week))
    } else {
      onChange([...excluded, week].sort())
    }
  }

  return (
    <details className="week-exceptions">
      <summary>
        <CalendarDays aria-hidden="true" />
        <span>
          {count ? (count === 1 ? '1 semana sin reservas' : `${count} semanas sin reservas`) : 'Excluir semanas'}
        </span>
      </summary>
      <div className="week-cal">
        <div className="week-cal-head">
          <div className="week-cal-nav">
            <button
              type="button"
              className="week-cal-nav-btn"
              aria-label="Mes anterior"
              disabled={currentMonth <= minMonth}
              onClick={() => setCurrentMonth((m) => addMonths(m, -1))}
            >
              <ChevronLeft aria-hidden="true" />
            </button>
            <strong>{monthLabel(currentMonth)}</strong>
            <button
              type="button"
              className="week-cal-nav-btn"
              aria-label="Mes siguiente"
              disabled={currentMonth >= maxMonth}
              onClick={() => setCurrentMonth((m) => addMonths(m, 1))}
            >
              <ChevronRight aria-hidden="true" />
            </button>
          </div>
          {count > 0 && (
            <button
              type="button"
              className="week-cal-clear"
              onClick={() => onChange([])}
            >
              Restaurar todas
            </button>
          )}
        </div>

        <p className="week-cal-hint">Pulsa cualquier semana para cerrarla o abrirla. Las reservas ya confirmadas se mantienen.</p>

        <div className="week-cal-grid" role="group" aria-label={`Semanas de ${monthLabel(currentMonth)}`}>
          <div className="week-cal-weekdays" aria-hidden="true">
            {WEEKDAYS.map((day) => <span key={day}>{day}</span>)}
            <span className="week-cal-state-col">Estado</span>
          </div>
          {monthRows.map((row) => {
            if (!row.inRange) {
              return (
                <div key={row.monday} className="week-cal-row is-outside" aria-hidden="true">
                  {row.days.map((iso) => (
                    <span key={iso} className="week-cal-day is-out-bounds">
                      {Number(iso.slice(8, 10))}
                    </span>
                  ))}
                  <span className="week-cal-pill">—</span>
                </div>
              )
            }
            const isExcluded = excluded.includes(row.monday)
            const firstVisible = row.monday < start ? start : row.monday
            const sunday = row.days[6]
            const lastVisible = sunday > end ? end : sunday
            const label = `Semana del ${formatShortDateOnly(firstVisible)} al ${formatShortDateOnly(lastVisible)}`
            return (
              <button
                key={row.monday}
                type="button"
                role="checkbox"
                aria-checked={!isExcluded}
                aria-label={`${label}: ${isExcluded ? 'cerrada' : 'disponible'}`}
                className={`week-cal-row ${isExcluded ? 'is-excluded' : 'is-open'}`}
                onClick={() => toggleWeek(row.monday)}
              >
                {row.days.map((iso) => {
                  const inMonth = monthKey(iso) === currentMonth
                  const inBounds = iso >= start && iso <= end
                  return (
                    <span
                      key={iso}
                      className={`week-cal-day ${!inMonth ? 'is-other-month' : ''} ${!inBounds ? 'is-out-bounds' : ''}`}
                    >
                      {Number(iso.slice(8, 10))}
                    </span>
                  )
                })}
                <span className="week-cal-pill">
                  {isExcluded ? 'Cerrada' : <><Check aria-hidden="true" /> Activa</>}
                </span>
              </button>
            )
          })}
        </div>

        {count > 0 && (
          <div className="week-cal-summary" aria-label="Semanas cerradas">
            {excludedInRange.map((week) => {
              const sunday = addDaysToDateInput(week, 6)
              const firstVisible = week < start ? start : week
              const lastVisible = sunday > end ? end : sunday
              return (
                <button
                  key={week}
                  type="button"
                  className="week-cal-chip"
                  onClick={() => toggleWeek(week)}
                  title="Volver a abrir esta semana"
                >
                  <span>{formatShortDateOnly(firstVisible)} – {formatShortDateOnly(lastVisible)}</span>
                  <X aria-hidden="true" />
                </button>
              )
            })}
          </div>
        )}
      </div>
    </details>
  )
}
