import { useCallback, useEffect, useMemo, useState } from 'react'
import { useSearchParams } from 'react-router-dom'
import {
  AlertTriangle,
  ArrowLeft,
  CheckCircle2,
  Clock3,
  MessageSquare,
  ShieldAlert,
} from 'lucide-react'
import { api } from '../lib/api'
import { DisputePanel } from './DisputePanel'
import { PaginationBar } from './PaginationBar'

type IncidentItem = {
  id: string
  booking_id?: string | null
  outcome: string
  circumstances: string[]
  note: string
  created_at?: string | null
  booking_status: string
  outcome_status?: string | null
  service_name: string
  counterparty_name: string
  session_starts_at?: string | null
  dispute_deadline_at?: string | null
  dispute_resolution_type?: string | null
  dispute_ruling?: string | null
  dispute_resolution_note?: string | null
  dispute_resolved_at?: string | null
  role?: 'coach' | 'consumer'
}

type ReportItem = {
  id: string
  reason: string
  details: string
  status: 'open' | 'reviewing' | 'resolved' | 'dismissed'
  created_at: string
  reported_user_name?: string | null
}

type IncidentsResponse = {
  reports: ReportItem[]
  session_incidents: IncidentItem[]
}

const PAGE_SIZE = 5

const RESOLUTION_LABELS: Record<string, string> = {
  free_makeup: 'Sesión gratuita acordada',
  free_makeup_session: 'Sesión gratuita acordada',
  full_refund: 'Reembolso completo',
  partial_refund: 'Reembolso parcial (50%)',
  partial_refund_50: 'Reembolso parcial (50%)',
  keep_completed: 'Cerrada como completada',
  admin_resolved: 'Resuelta por soporte',
}

const OUTCOME_LABELS: Record<string, string> = {
  attended_with_issues: 'Con incidencias',
  no_show_consumer: 'Ausencia del cliente',
  client_no_show: 'Ausencia del cliente',
  no_show_coach: 'Ausencia del entrenador',
  coach_no_show: 'Ausencia del entrenador',
  cancelled_last_minute: 'Cancelación tardía',
  disputed: 'En disputa',
}

function isActiveSessionIncident(item: IncidentItem): boolean {
  if (item.dispute_resolved_at) return false
  return item.booking_status === 'disputed' || item.outcome_status === 'disputed'
}

export function CoachIncidentsPanel({ userId }: { userId: string }) {
  const [search, setSearch] = useSearchParams()
  const [data, setData] = useState<IncidentsResponse | null>(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [historyFilter, setHistoryFilter] = useState<'all' | 'resolved' | 'other'>('all')
  const [activePage, setActivePage] = useState(1)
  const [historyPage, setHistoryPage] = useState(1)
  const [activeDisputeBookingId, setActiveDisputeBookingId] = useState<string | null>(() => search.get('dispute'))

  useEffect(() => {
    const requested = search.get('dispute')
    if (requested && requested !== activeDisputeBookingId) {
      setActiveDisputeBookingId(requested)
    }
  }, [search, activeDisputeBookingId])

  const openDispute = (bookingId: string) => {
    setActiveDisputeBookingId(bookingId)
    const next = new URLSearchParams(search)
    next.set('dispute', bookingId)
    setSearch(next, { replace: true })
  }

  const closeDispute = () => {
    setActiveDisputeBookingId(null)
    if (search.has('dispute')) {
      const next = new URLSearchParams(search)
      next.delete('dispute')
      setSearch(next, { replace: true })
    }
  }

  const load = useCallback(async () => {
    setLoading(true)
    setError('')
    try {
      const response = await api<IncidentsResponse>('/api/v1/me/incidents', { cache: 'no-store' })
      setData(response)
    } catch (err) {
      setError(err instanceof Error ? err.message : 'No se pudieron cargar tus incidencias.')
    } finally {
      setLoading(false)
    }
  }, [])

  useEffect(() => {
    void load()
  }, [load, userId])

  const coachIncidents = useMemo(() => {
    const items = data?.session_incidents || []
    return items.filter((item) => !item.role || item.role === 'coach')
  }, [data])

  const activeIncidents = useMemo(
    () => coachIncidents.filter(isActiveSessionIncident),
    [coachIncidents],
  )

  const historicalIncidents = useMemo(() => {
    const past = coachIncidents.filter((item) => !isActiveSessionIncident(item))
    if (historyFilter === 'resolved') {
      return past.filter((item) => Boolean(item.dispute_resolution_type || item.dispute_resolved_at))
    }
    if (historyFilter === 'other') {
      return past.filter((item) => !item.dispute_resolution_type && !item.dispute_resolved_at)
    }
    return past
  }, [coachIncidents, historyFilter])

  const activeReports = useMemo(
    () => (data?.reports || []).filter((r) => r.status === 'open' || r.status === 'reviewing'),
    [data],
  )

  const visibleActive = activeIncidents.slice((activePage - 1) * PAGE_SIZE, activePage * PAGE_SIZE)
  const visibleHistory = historicalIncidents.slice((historyPage - 1) * PAGE_SIZE, historyPage * PAGE_SIZE)

  const formatDate = (iso?: string | null) => {
    if (!iso) return '—'
    return new Date(iso).toLocaleDateString('es-ES', { day: 'numeric', month: 'short', year: 'numeric' })
  }

  if (activeDisputeBookingId) {
    return (
      <section className="pro-incidents-panel" aria-label="Detalle de incidencia">
        <div className="dispute-view-nav">
          <button type="button" className="back-link messages-back-btn" onClick={closeDispute}>
            <ArrowLeft aria-hidden="true" /> Volver a incidencias
          </button>
        </div>
        <DisputePanel
          bookingId={activeDisputeBookingId}
          currentUserId={userId}
          onResolved={() => { void load() }}
        />
      </section>
    )
  }

  return (
    <section className="pro-incidents-panel" aria-label="Incidencias del entrenador">
      <header className="pro-history-head">
        <div>
          <h2><ShieldAlert aria-hidden="true" /> Incidencias</h2>
          <p>Gestiona disputas abiertas con clientes y consulta el historial de incidencias cerradas.</p>
        </div>
        {activeIncidents.length > 0 && (
          <span className="booking-state-pill tone-warning">
            <AlertTriangle aria-hidden="true" /> {activeIncidents.length} {activeIncidents.length === 1 ? 'activa' : 'activas'}
          </span>
        )}
      </header>

      {error && <p className="inbox-error" role="alert">{error}</p>}

      {loading ? (
        <p className="pro-sessions-glance-empty">Cargando incidencias…</p>
      ) : (
        <>
          <div className="pro-incidents-block">
            <div className="pro-incidents-block-head">
              <h3>Incidencias activas</h3>
              <span>{activeIncidents.length + activeReports.length}</span>
            </div>

            {!activeIncidents.length && !activeReports.length ? (
              <p className="pro-sessions-glance-empty">No tienes incidencias activas en este momento.</p>
            ) : (
              <div className="pro-incidents-list">
                {visibleActive.map((item) => {
                  const start = item.session_starts_at ? new Date(item.session_starts_at) : null
                  return (
                    <article key={item.id} className="pro-incident-card is-active">
                      <div className="pro-session-glance-date">
                        <strong>{start ? start.toLocaleDateString('es-ES', { day: 'numeric', month: 'short' }) : '—'}</strong>
                        <span>{start ? start.toLocaleTimeString('es-ES', { hour: '2-digit', minute: '2-digit' }) : ''}</span>
                      </div>
                      <div className="pro-incident-copy">
                        <strong>{item.service_name}</strong>
                        <small>
                          Cliente: {item.counterparty_name} · {OUTCOME_LABELS[item.outcome] || 'En revisión'}
                        </small>
                        {item.dispute_deadline_at && (
                          <span className="pro-incident-deadline">
                            <Clock3 aria-hidden="true" /> Plazo hasta {new Date(item.dispute_deadline_at).toLocaleString('es-ES', { dateStyle: 'short', timeStyle: 'short' })}
                          </span>
                        )}
                      </div>
                      <div className="pro-incident-actions">
                        <span className="booking-state-pill tone-warning">
                          <AlertTriangle aria-hidden="true" /> En disputa
                        </span>
                        {item.booking_id && (
                          <button
                            type="button"
                            className="button button-primary button-sm"
                            onClick={() => openDispute(item.booking_id!)}
                          >
                            <MessageSquare aria-hidden="true" /> Abrir disputa
                          </button>
                        )}
                      </div>
                    </article>
                  )
                })}

                {activeReports.map((rep) => (
                  <article key={rep.id} className="pro-incident-card is-active">
                    <div className="pro-session-glance-date">
                      <strong>{new Date(rep.created_at).toLocaleDateString('es-ES', { day: 'numeric', month: 'short' })}</strong>
                      <span>Reporte</span>
                    </div>
                    <div className="pro-incident-copy">
                      <strong>{rep.reason}</strong>
                      <small>{rep.reported_user_name ? `Sobre ${rep.reported_user_name}` : 'Reporte enviado'}{rep.details ? ` · ${rep.details}` : ''}</small>
                    </div>
                    <span className="booking-state-pill tone-warning">
                      <Clock3 aria-hidden="true" /> {rep.status === 'reviewing' ? 'En revisión' : 'Abierto'}
                    </span>
                  </article>
                ))}
              </div>
            )}
            <PaginationBar
              page={activePage}
              totalItems={activeIncidents.length}
              pageSize={PAGE_SIZE}
              onPageChange={setActivePage}
              ariaLabel="Paginación de incidencias activas"
              itemLabel="incidencias activas"
            />
          </div>

          <div className="pro-incidents-block">
            <div className="pro-incidents-block-head">
              <h3>Historial de incidencias</h3>
              <div className="pro-filter-pills" role="group" aria-label="Filtrar historial de incidencias">
                <button
                  type="button"
                  className={historyFilter === 'all' ? 'active' : ''}
                  onClick={() => { setHistoryFilter('all'); setHistoryPage(1) }}
                >
                  Todas
                </button>
                <button
                  type="button"
                  className={historyFilter === 'resolved' ? 'active' : ''}
                  onClick={() => { setHistoryFilter('resolved'); setHistoryPage(1) }}
                >
                  Resueltas
                </button>
                <button
                  type="button"
                  className={historyFilter === 'other' ? 'active' : ''}
                  onClick={() => { setHistoryFilter('other'); setHistoryPage(1) }}
                >
                  Avisos registrados
                </button>
              </div>
            </div>

            {!visibleHistory.length ? (
              <p className="pro-sessions-glance-empty">No hay incidencias en el historial para este filtro.</p>
            ) : (
              <div className="pro-sessions-glance-list">
                {visibleHistory.map((item) => {
                  const start = item.session_starts_at ? new Date(item.session_starts_at) : null
                  const resolutionLabel = item.dispute_resolution_type
                    ? RESOLUTION_LABELS[item.dispute_resolution_type] || 'Resuelta'
                    : OUTCOME_LABELS[item.outcome] || 'Cerrada'
                  return (
                    <button
                      key={item.id}
                      type="button"
                      className="pro-session-glance-row is-past"
                      onClick={() => item.booking_id && openDispute(item.booking_id)}
                      disabled={!item.booking_id}
                    >
                      <div className="pro-session-glance-date">
                        <strong>{start ? start.toLocaleDateString('es-ES', { day: 'numeric', month: 'short' }) : formatDate(item.created_at)}</strong>
                        <span>{start ? start.toLocaleTimeString('es-ES', { hour: '2-digit', minute: '2-digit' }) : ''}</span>
                      </div>
                      <div className="pro-session-glance-copy">
                        <strong>{item.service_name}</strong>
                        <small>
                          {item.counterparty_name}
                          {item.dispute_resolution_note ? ` · ${item.dispute_resolution_note}` : ''}
                        </small>
                      </div>
                      <span className="booking-state-pill tone-neutral">
                        <CheckCircle2 aria-hidden="true" /> {resolutionLabel}
                      </span>
                    </button>
                  )
                })}
              </div>
            )}

            <PaginationBar
              page={historyPage}
              totalItems={historicalIncidents.length}
              pageSize={PAGE_SIZE}
              onPageChange={setHistoryPage}
              ariaLabel="Paginación de incidencias pasadas"
              itemLabel="incidencias"
            />
          </div>
        </>
      )}
    </section>
  )
}
