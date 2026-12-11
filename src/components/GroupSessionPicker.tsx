import { CalendarDays, Check, Clock3, ShieldCheck, Users } from 'lucide-react'
import { Link } from 'react-router-dom'
import {
  formatCentsEur,
  formatGroupDateRange,
  formatShortDateTime,
  groupStatusMeta,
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
      <div className="group-picker-list" role="radiogroup" aria-label="Próximas sesiones grupales">
        {sessions.map((item) => {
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
