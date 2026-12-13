import { useMemo, useState } from 'react'
import {
  AlertCircle,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Clock3,
  History,
  Search,
  XCircle,
} from 'lucide-react'

export type CoachHistoryBooking = {
  id: string
  status: string
  starts_at: string
  ends_at: string
  amount_cents: number
  outcome_status?: string | null
  request_expires_at?: string | null
  profiles?: { display_name?: string | null } | null
  coach_services?: { name?: string | null; mode?: string | null } | null
  private_location?: { locality?: string | null } | null
}

type PeriodFilter = 'all' | 'upcoming' | 'past'
type StatusFilter = 'all' | 'confirmed' | 'completed' | 'disputed' | 'cancelled' | 'pending'

const PAGE_SIZE = 6

const STATUS_LABELS: Record<string, string> = {
  pending_payment: 'Pago pendiente',
  awaiting_coach: 'Pendiente de aprobación',
  confirmed: 'Confirmada',
  completed: 'Completada',
  disputed: 'En revisión',
  cancelled: 'Cancelada',
  refunded: 'Reembolsada',
  no_show: 'No asistida',
}

function getStatusMeta(item: CoachHistoryBooking) {
  const effectiveStatus = item.status === 'pending_payment' && item.request_expires_at ? 'awaiting_coach' : item.status
  const label = STATUS_LABELS[effectiveStatus] || effectiveStatus
  if (effectiveStatus === 'confirmed') return { label, tone: 'success' as const, Icon: CheckCircle2 }
  if (effectiveStatus === 'completed') return { label, tone: 'neutral' as const, Icon: CheckCircle2 }
  if (effectiveStatus === 'pending_payment' || effectiveStatus === 'awaiting_coach') {
    return { label, tone: 'warning' as const, Icon: Clock3 }
  }
  if (effectiveStatus === 'disputed') return { label, tone: 'warning' as const, Icon: AlertCircle }
  return { label, tone: 'danger' as const, Icon: XCircle }
}

function isAbandonedPending(item: CoachHistoryBooking, now: number) {
  return item.status === 'pending_payment' && !item.request_expires_at && Date.parse(item.ends_at) < now
}

export function CoachTrainingHistory<T extends CoachHistoryBooking>({
  bookings,
  onSelectBooking,
  initialPeriod = 'all',
}: {
  bookings: T[]
  onSelectBooking: (booking: T) => void
  initialPeriod?: PeriodFilter
}) {
  const [period, setPeriod] = useState<PeriodFilter>(initialPeriod)
  const [statusFilter, setStatusFilter] = useState<StatusFilter>('all')
  const [query, setQuery] = useState('')
  const [page, setPage] = useState(1)

  const now = Date.now()

  const cleaned = useMemo(
    () => bookings.filter((item) => !isAbandonedPending(item, now)),
    [bookings, now],
  )

  const counts = useMemo(() => {
    let upcoming = 0
    let past = 0
    for (const item of cleaned) {
      const endMs = Date.parse(item.ends_at)
      if (endMs >= now && ['pending_payment', 'awaiting_coach', 'confirmed'].includes(item.status)) {
        upcoming += 1
      } else {
        past += 1
      }
    }
    return { all: cleaned.length, upcoming, past }
  }, [cleaned, now])

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase()
    return cleaned
      .filter((item) => {
        const endMs = Date.parse(item.ends_at)
        const isUpcoming = endMs >= now && ['pending_payment', 'awaiting_coach', 'confirmed'].includes(item.status)
        if (period === 'upcoming' && !isUpcoming) return false
        if (period === 'past' && isUpcoming) return false

        if (statusFilter !== 'all') {
          if (statusFilter === 'pending') {
            if (!['pending_payment', 'awaiting_coach'].includes(item.status)) return false
          } else if (statusFilter === 'cancelled') {
            if (!['cancelled', 'refunded', 'no_show'].includes(item.status)) return false
          } else if (item.status !== statusFilter) {
            return false
          }
        }

        if (q) {
          const serviceName = (item.coach_services?.name || '').toLowerCase()
          const clientName = (item.profiles?.display_name || '').toLowerCase()
          const locality = (item.private_location?.locality || '').toLowerCase()
          if (!serviceName.includes(q) && !clientName.includes(q) && !locality.includes(q)) return false
        }
        return true
      })
      .sort((a, b) => {
        if (period === 'upcoming') {
          return Date.parse(a.starts_at) - Date.parse(b.starts_at)
        }
        return Date.parse(b.starts_at) - Date.parse(a.starts_at)
      })
  }, [cleaned, now, period, query, statusFilter])

  const totalPages = Math.max(1, Math.ceil(filtered.length / PAGE_SIZE))
  const safePage = Math.min(page, totalPages)
  const startIdx = (safePage - 1) * PAGE_SIZE
  const pageItems = filtered.slice(startIdx, startIdx + PAGE_SIZE)

  const handlePeriodChange = (next: PeriodFilter) => {
    setPeriod(next)
    setPage(1)
  }

  const handleStatusChange = (next: StatusFilter) => {
    setStatusFilter(next)
    setPage(1)
  }

  return (
    <section className="pro-history-panel" aria-label="Historial de entrenamientos">
      <header className="pro-history-head">
        <div>
          <h2><History aria-hidden="true" /> Historial de entrenamientos</h2>
          <p>Filtra tus sesiones próximas y pasadas, revisa su estado y abre cada detalle al instante.</p>
        </div>
        <span className="pro-history-total">{filtered.length} {filtered.length === 1 ? 'sesión' : 'sesiones'}</span>
      </header>

      <div className="pro-history-toolbar">
        <div className="pro-filter-pills" role="group" aria-label="Filtrar por periodo">
          <button type="button" className={period === 'all' ? 'active' : ''} onClick={() => handlePeriodChange('all')}>
            Todos ({counts.all})
          </button>
          <button type="button" className={period === 'upcoming' ? 'active' : ''} onClick={() => handlePeriodChange('upcoming')}>
            Próximos ({counts.upcoming})
          </button>
          <button type="button" className={period === 'past' ? 'active' : ''} onClick={() => handlePeriodChange('past')}>
            Pasados ({counts.past})
          </button>
        </div>

        <div className="pro-history-controls">
          <label className="pro-history-search">
            <Search aria-hidden="true" />
            <input
              type="search"
              value={query}
              onChange={(event) => {
                setQuery(event.target.value)
                setPage(1)
              }}
              placeholder="Buscar cliente o servicio…"
              aria-label="Buscar por cliente o servicio"
            />
          </label>
          <select
            className="pro-history-select"
            aria-label="Filtrar por estado"
            value={statusFilter}
            onChange={(event) => handleStatusChange(event.target.value as StatusFilter)}
          >
            <option value="all">Todos los estados</option>
            <option value="confirmed">Confirmadas</option>
            <option value="completed">Completadas</option>
            <option value="disputed">En revisión</option>
            <option value="pending">Pendientes</option>
            <option value="cancelled">Canceladas / reembolsadas</option>
          </select>
        </div>
      </div>

      {!pageItems.length ? (
        <div className="pro-history-empty">
          <strong>No hay entrenamientos con estos filtros</strong>
          <p>Prueba cambiando el estado, el periodo o el texto de búsqueda.</p>
        </div>
      ) : (
        <div className="pro-sessions-glance-list">
          {pageItems.map((item) => {
            const meta = getStatusMeta(item)
            const StatusIcon = meta.Icon
            const start = new Date(item.starts_at)
            const isPast = Date.parse(item.ends_at) < now
            return (
              <button
                key={item.id}
                type="button"
                className={`pro-session-glance-row ${isPast ? 'is-past' : ''}`}
                onClick={() => onSelectBooking(item)}
              >
                <div className="pro-session-glance-date">
                  <strong>{start.toLocaleDateString('es-ES', { day: 'numeric', month: 'short' })}</strong>
                  <span>{start.toLocaleTimeString('es-ES', { hour: '2-digit', minute: '2-digit' })}</span>
                </div>
                <div className="pro-session-glance-copy">
                  <strong>{item.coach_services?.name || 'Entrenamiento'}</strong>
                  <small>
                    {item.profiles?.display_name || 'Cliente'}
                    {item.coach_services?.mode === 'online'
                      ? ' · Online'
                      : item.private_location?.locality
                        ? ` · ${item.private_location.locality}`
                        : ''}
                  </small>
                </div>
                <span className={`booking-state-pill tone-${meta.tone}`}>
                  <StatusIcon aria-hidden="true" /> {meta.label}
                </span>
              </button>
            )
          })}
        </div>
      )}

      {filtered.length > PAGE_SIZE && (
        <nav className="pro-pagination" aria-label="Paginación del historial">
          <span className="pro-pagination-info">
            Mostrando {startIdx + 1}–{Math.min(startIdx + PAGE_SIZE, filtered.length)} de {filtered.length}
          </span>
          <div className="pro-pagination-actions">
            <button
              type="button"
              className="pro-page-btn"
              disabled={safePage <= 1}
              onClick={() => setPage((p) => Math.max(1, p - 1))}
              aria-label="Página anterior"
            >
              <ChevronLeft aria-hidden="true" /> Anterior
            </button>
            <span className="pro-page-counter">
              Página {safePage} de {totalPages}
            </span>
            <button
              type="button"
              className="pro-page-btn"
              disabled={safePage >= totalPages}
              onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
              aria-label="Página siguiente"
            >
              Siguiente <ChevronRight aria-hidden="true" />
            </button>
          </div>
        </nav>
      )}
    </section>
  )
}
