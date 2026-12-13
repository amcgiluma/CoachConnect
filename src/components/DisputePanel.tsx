import { useCallback, useEffect, useRef, useState, type FormEvent } from 'react'
import {
  AlertCircle,
  Check,
  CheckCircle2,
  ChevronDown,
  Clock3,
  Handshake,
  LoaderCircle,
  MessageCircle,
  RefreshCw,
  Send,
  ShieldAlert,
  X,
} from 'lucide-react'
import { toast } from 'sonner'
import { euroPrice } from '../data'
import { api } from '../lib/api'
import { hasSupabase, supabase } from '../lib/supabase'
import { Button } from './ui/button'

export type DisputeAgreementType =
  | 'free_makeup_session'
  | 'full_refund'
  | 'partial_refund_50'
  | 'keep_completed'

export type DisputeReportItem = {
  id: string
  author_id: string
  role: 'coach' | 'consumer'
  author_name: string
  outcome: string
  circumstances?: string[]
  note?: string
  created_at: string
}

export type DisputeMessageItem = {
  id: string
  booking_id: string
  sender_id: string
  sender_role: 'coach' | 'consumer'
  sender_name: string
  body: string
  created_at: string
  optimistic?: boolean
}

export type DisputeAgreementItem = {
  id: string
  booking_id: string
  proposed_by: string
  proposed_by_role: 'coach' | 'consumer'
  proposed_by_name: string
  agreement_type: DisputeAgreementType
  label: string
  note?: string
  status: 'pending' | 'accepted' | 'rejected' | 'superseded'
  responded_by?: string | null
  responded_at?: string | null
  created_at: string
}

export type DisputeDetailResponse = {
  booking: {
    id: string
    status: string
    outcome_status?: string | null
    starts_at: string
    ends_at: string
    amount_cents: number
    service_name: string
    consumer_id: string
    coach_id: string
    consumer?: { id: string; display_name?: string } | null
    coach?: { id: string; display_name?: string } | null
    dispute_opened_at?: string | null
    dispute_deadline_at?: string | null
    dispute_ruling?: string | null
    dispute_resolution_type?: string | null
    dispute_resolution_note?: string | null
    dispute_resolved_at?: string | null
    payment?: { id: string; status: string; amount_cents: number } | null
  }
  viewer_role: 'coach' | 'consumer' | 'admin'
  both_reported: boolean
  awaiting_other_party: boolean
  hours_remaining: number
  window_open: boolean
  reports: DisputeReportItem[]
  messages: DisputeMessageItem[]
  agreements: DisputeAgreementItem[]
}

export const DISPUTE_OUTCOME_LABELS: Record<string, string> = {
  attended: 'Realizada sin incidencias',
  attended_with_issues: 'Realizada con incidencias',
  client_no_show: 'No asistió el cliente',
  coach_no_show: 'No asistió el entrenador',
  mutually_rescheduled: 'Reprogramada de mutuo acuerdo',
  technical_failure: 'Fallo técnico',
  disputed: 'En disputa',
}

export const DISPUTE_CIRCUMSTANCE_LABELS: Record<string, string> = {
  late_start: 'Empezó tarde',
  short_session: 'Duración menor',
  connection_issue: 'Problemas de conexión',
  location_issue: 'Problema con la ubicación',
  communication_issue: 'Problema de comunicación',
  safety_issue: 'Incidencia de seguridad',
  other: 'Otro motivo',
}

const AGREEMENT_OPTIONS: Array<{
  type: DisputeAgreementType
  title: string
  detail: string
}> = [
  {
    type: 'free_makeup_session',
    title: 'Repetir la sesión gratis más adelante',
    detail: 'El cliente recibe 1 sesión gratuita con el entrenador.',
  },
  {
    type: 'full_refund',
    title: 'Reembolso íntegro al cliente',
    detail: 'Se devuelve el importe pagado o se restaura el crédito.',
  },
  {
    type: 'partial_refund_50',
    title: 'Reembolso parcial del 50 %',
    detail: 'Se devuelve la mitad del importe al cliente.',
  },
  {
    type: 'keep_completed',
    title: 'Dar la sesión por realizada',
    detail: 'Se cierra la incidencia sin reembolso ni reposición.',
  },
]

function formatRemainingWindow(deadlineIso?: string | null): string {
  if (!deadlineIso) return ''
  const ms = new Date(deadlineIso).getTime() - Date.now()
  if (ms <= 0) return 'Plazo de 48 h vencido'
  const totalMinutes = Math.floor(ms / 60000)
  const hours = Math.floor(totalMinutes / 60)
  const minutes = totalMinutes % 60
  if (hours >= 1) return `${hours} h ${minutes} min restantes`
  return `${Math.max(1, minutes)} min restantes`
}

export function DisputePanel({
  bookingId,
  currentUserId,
  onResolved,
}: {
  bookingId: string
  currentUserId?: string
  onResolved?: () => void
}) {
  const [data, setData] = useState<DisputeDetailResponse | null>(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [messageDraft, setMessageDraft] = useState('')
  const [sendingMsg, setSendingMsg] = useState(false)
  const [agreementOpen, setAgreementOpen] = useState(false)
  const [agreementType, setAgreementType] = useState<DisputeAgreementType>('free_makeup_session')
  const [agreementNote, setAgreementNote] = useState('')
  const [proposing, setProposing] = useState(false)
  const [respondingId, setRespondingId] = useState<string | null>(null)
  const threadRef = useRef<HTMLDivElement | null>(null)

  const load = useCallback(async (silent = false) => {
    if (!silent) setError('')
    try {
      const response = await api<DisputeDetailResponse>(`/api/v1/bookings/${bookingId}/dispute`, { cache: 'no-store' })
      setData(response)
    } catch (cause) {
      if (!silent) setError(cause instanceof Error ? cause.message : 'No se pudo cargar la incidencia.')
    } finally {
      setLoading(false)
    }
  }, [bookingId])

  useEffect(() => {
    void load()
  }, [load])

  // Real-time instant messaging & agreement updates via Supabase Realtime
  useEffect(() => {
    if (!hasSupabase || !bookingId) return
    const channel = supabase
      .channel(`dispute:${bookingId}`)
      .on(
        'postgres_changes',
        {
          event: 'INSERT',
          schema: 'public',
          table: 'dispute_messages',
          filter: `booking_id=eq.${bookingId}`,
        },
        (payload) => {
          const row = payload.new as { id: string; booking_id: string; sender_id: string; body: string; created_at: string }
          if (!row?.id) return
          setData((current) => {
            if (!current) return current
            if (current.messages.some((m) => m.id === row.id)) return current
            const isCoach = row.sender_id === current.booking.coach_id
            const senderName = isCoach
              ? current.booking.coach?.display_name || 'Entrenador'
              : current.booking.consumer?.display_name || 'Cliente'
            const nextMsg: DisputeMessageItem = {
              id: row.id,
              booking_id: row.booking_id,
              sender_id: row.sender_id,
              sender_role: isCoach ? 'coach' : 'consumer',
              sender_name: senderName,
              body: row.body,
              created_at: row.created_at,
            }
            // Replace matching optimistic message if present, otherwise append
            const withoutDupOptimistic = current.messages.filter(
              (m) => !(m.optimistic && m.sender_id === row.sender_id && m.body === row.body),
            )
            return { ...current, messages: [...withoutDupOptimistic, nextMsg] }
          })
        },
      )
      .on(
        'postgres_changes',
        {
          event: '*',
          schema: 'public',
          table: 'dispute_agreements',
          filter: `booking_id=eq.${bookingId}`,
        },
        () => {
          void load(true)
        },
      )
      .subscribe()

    return () => {
      void supabase.removeChannel(channel)
    }
  }, [bookingId, load])

  useEffect(() => {
    const el = threadRef.current
    if (el) el.scrollTop = el.scrollHeight
  }, [data?.messages.length])

  const sendMessage = async (event: FormEvent) => {
    event.preventDefault()
    const body = messageDraft.trim()
    if (!body || sendingMsg || !data) return

    const optimisticId = `opt-${Date.now()}`
    const isCoach = currentUserId === data.booking.coach_id
    const ownName = isCoach
      ? data.booking.coach?.display_name || 'Tú'
      : data.booking.consumer?.display_name || 'Tú'
    const optimisticMsg: DisputeMessageItem = {
      id: optimisticId,
      booking_id: bookingId,
      sender_id: currentUserId || '',
      sender_role: isCoach ? 'coach' : 'consumer',
      sender_name: ownName,
      body,
      created_at: new Date().toISOString(),
      optimistic: true,
    }

    setMessageDraft('')
    setData((current) => (current ? { ...current, messages: [...current.messages, optimisticMsg] } : current))
    setSendingMsg(true)

    try {
      const saved = await api<{ id: string; booking_id: string; sender_id: string; sender_role: 'coach' | 'consumer'; body: string; created_at: string }>(
        `/api/v1/bookings/${bookingId}/dispute/messages`,
        {
          method: 'POST',
          body: JSON.stringify({ body }),
        },
      )
      setData((current) => {
        if (!current) return current
        const alreadyInserted = current.messages.some((m) => m.id === saved.id)
        const nextList = alreadyInserted
          ? current.messages.filter((m) => m.id !== optimisticId)
          : current.messages.map((m) =>
              m.id === optimisticId
                ? { ...saved, sender_name: ownName, optimistic: false }
                : m,
            )
        return { ...current, messages: nextList }
      })
    } catch (cause) {
      setData((current) => (current ? { ...current, messages: current.messages.filter((m) => m.id !== optimisticId) } : current))
      setMessageDraft(body)
      toast.error(cause instanceof Error ? cause.message : 'No se pudo enviar el mensaje')
    } finally {
      setSendingMsg(false)
    }
  }

  const submitAgreement = async (event: FormEvent) => {
    event.preventDefault()
    if (proposing) return
    setProposing(true)
    try {
      await api(`/api/v1/bookings/${bookingId}/dispute/agreement`, {
        method: 'POST',
        body: JSON.stringify({ agreement_type: agreementType, note: agreementNote.trim() }),
      })
      setAgreementNote('')
      setAgreementOpen(false)
      toast.success('Propuesta enviada a la otra parte')
      await load(true)
    } catch (cause) {
      toast.error(cause instanceof Error ? cause.message : 'No se pudo enviar la propuesta')
    } finally {
      setProposing(false)
    }
  }

  const respondAgreement = async (agreementId: string, decision: 'accept' | 'reject') => {
    if (respondingId) return
    setRespondingId(agreementId)
    try {
      await api(`/api/v1/bookings/${bookingId}/dispute/agreement/${agreementId}/respond`, {
        method: 'POST',
        body: JSON.stringify({ decision }),
      })
      toast.success(
        decision === 'accept'
          ? 'Acuerdo confirmado. La incidencia ha quedado resuelta.'
          : 'Propuesta rechazada.',
      )
      await load(true)
      if (decision === 'accept') onResolved?.()
    } catch (cause) {
      toast.error(cause instanceof Error ? cause.message : 'No se pudo responder a la propuesta')
    } finally {
      setRespondingId(null)
    }
  }

  if (loading && !data) {
    return (
      <div className="dispute-panel-loading" role="status">
        <LoaderCircle className="spin" aria-hidden="true" /> Cargando incidencia…
      </div>
    )
  }

  if (error && !data) {
    return (
      <div className="dispute-panel-error" role="alert">
        <p>{error}</p>
        <Button type="button" size="sm" variant="outline" onClick={() => void load()}>
          <RefreshCw aria-hidden="true" /> Reintentar
        </Button>
      </div>
    )
  }

  if (!data) return null

  const { booking, reports, messages, agreements, both_reported, awaiting_other_party, window_open } = data
  const isDisputed = booking.status === 'disputed'
  const isResolved = Boolean(booking.dispute_resolved_at) || (!isDisputed && Boolean(booking.dispute_resolution_type))
  const pendingAgreement = agreements.find((item) => item.status === 'pending') || null
  const isOwnProposal = Boolean(pendingAgreement && currentUserId && pendingAgreement.proposed_by === currentUserId)

  return (
    <div className="dispute-workspace">
      <header className="dispute-header-bar">
        <div className="dispute-header-title">
          <h3>{booking.service_name}</h3>
          <span>
            {new Date(booking.starts_at).toLocaleString('es-ES', { dateStyle: 'medium', timeStyle: 'short' })}
            {booking.amount_cents ? ` · ${euroPrice.format(booking.amount_cents / 100)}` : ''}
          </span>
        </div>
        <div className="dispute-header-meta">
          <span className={`booking-state-pill ${isResolved ? 'tone-success' : isDisputed && window_open ? 'tone-warning' : isDisputed ? 'tone-danger' : 'tone-neutral'}`}>
            {isResolved ? <CheckCircle2 aria-hidden="true" /> : isDisputed ? <Clock3 aria-hidden="true" /> : <AlertCircle aria-hidden="true" />}
            {isResolved
              ? 'Resuelta'
              : isDisputed && window_open
                ? formatRemainingWindow(booking.dispute_deadline_at)
                : isDisputed
                  ? 'En revisión por Administración'
                  : 'Esperando respuesta'}
          </span>
          <button type="button" className="icon-button" aria-label="Actualizar" onClick={() => void load(true)}>
            <RefreshCw aria-hidden="true" />
          </button>
        </div>
      </header>

      {isResolved && booking.dispute_resolution_note && (
        <p className="dispute-resolved-note">
          <CheckCircle2 aria-hidden="true" /> {booking.dispute_resolution_note}
        </p>
      )}

      {isDisputed && !window_open && (
        <p className="dispute-expired-note">
          <ShieldAlert aria-hidden="true" /> El plazo de 48 horas terminó. Administración revisará ambas versiones y el hilo.
        </p>
      )}

      <section className="dispute-card" aria-label="Versiones de las partes">
        <div className="dispute-card-head">
          <h4>{both_reported ? 'Versiones registradas' : 'Tu parte registrado'}</h4>
        </div>
        <div className="dispute-versions-grid">
          {reports.map((report) => (
            <article key={report.id} className="dispute-version-item">
              <div className="dispute-version-top">
                <div>
                  <span className="dispute-role-pill">{report.role === 'coach' ? 'Entrenador' : 'Cliente'}</span>
                  <strong>{report.author_name}</strong>
                </div>
                <span className="dispute-outcome-text">{DISPUTE_OUTCOME_LABELS[report.outcome] || report.outcome}</span>
              </div>
              {Boolean(report.circumstances?.length) && (
                <div className="dispute-circumstances">
                  {report.circumstances!.map((code) => (
                    <span key={code}>{DISPUTE_CIRCUMSTANCE_LABELS[code] || code}</span>
                  ))}
                </div>
              )}
              <p>{report.note?.trim() || 'Sin comentarios adicionales.'}</p>
              <time dateTime={report.created_at}>
                {new Date(report.created_at).toLocaleString('es-ES', { dateStyle: 'short', timeStyle: 'short' })}
              </time>
            </article>
          ))}
          {awaiting_other_party && (
            <article className="dispute-version-item is-pending">
              <Clock3 aria-hidden="true" />
              <strong>Esperando la otra versión</strong>
              <p>En cuanto la otra parte responda, podréis ver ambas versiones y abrir el diálogo.</p>
            </article>
          )}
        </div>
      </section>

      {(isDisputed || messages.length > 0) && (
        <section className="dispute-card" aria-label="Hilo de la incidencia">
          <div className="dispute-card-head">
            <h4><MessageCircle aria-hidden="true" /> Chat de la incidencia</h4>
            <span>{messages.length} {messages.length === 1 ? 'mensaje' : 'mensajes'}</span>
          </div>
          <div className="dispute-chat-log" ref={threadRef} role="log" aria-live="polite">
            {!messages.length ? (
              <p className="dispute-chat-empty">
                Aún no hay mensajes. Escribe aquí para aclarar lo ocurrido y acordar una solución.
              </p>
            ) : (
              messages.map((msg) => {
                const mine = currentUserId === msg.sender_id
                return (
                  <div key={msg.id} className={`dispute-bubble ${mine ? 'is-mine' : 'is-other'} ${msg.optimistic ? 'is-sending' : ''}`}>
                    <div className="dispute-bubble-head">
                      <strong>{msg.sender_name}</strong>
                      <time dateTime={msg.created_at}>
                        {new Date(msg.created_at).toLocaleTimeString('es-ES', { hour: '2-digit', minute: '2-digit' })}
                      </time>
                    </div>
                    <p>{msg.body}</p>
                  </div>
                )
              })
            )}
          </div>
          {isDisputed && window_open && (
            <form className="dispute-chat-form" onSubmit={sendMessage}>
              <input
                value={messageDraft}
                onChange={(event) => setMessageDraft(event.target.value)}
                placeholder="Escribe un mensaje…"
                maxLength={2000}
              />
              <Button type="submit" size="sm" disabled={!messageDraft.trim()}>
                <Send aria-hidden="true" /> Enviar
              </Button>
            </form>
          )}
        </section>
      )}

      {(isDisputed || pendingAgreement) && (
        <section className="dispute-card" aria-label="Acuerdo definitivo">
          {pendingAgreement && (
            <div className={`dispute-proposal-banner ${isOwnProposal ? 'is-own' : 'is-incoming'}`}>
              <div>
                <small>{isOwnProposal ? 'Tu propuesta pendiente' : `Propuesta de ${pendingAgreement.proposed_by_name}`}</small>
                <strong>{pendingAgreement.label}</strong>
                {pendingAgreement.note && <p>{pendingAgreement.note}</p>}
              </div>
              {!isOwnProposal && isDisputed ? (
                <div className="dispute-proposal-actions">
                  <Button
                    type="button"
                    size="sm"
                    disabled={Boolean(respondingId)}
                    onClick={() => void respondAgreement(pendingAgreement.id, 'accept')}
                  >
                    {respondingId === pendingAgreement.id ? <LoaderCircle className="spin" aria-hidden="true" /> : <Check aria-hidden="true" />}
                    Aceptar
                  </Button>
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    disabled={Boolean(respondingId)}
                    onClick={() => void respondAgreement(pendingAgreement.id, 'reject')}
                  >
                    <X aria-hidden="true" /> Rechazar
                  </Button>
                </div>
              ) : (
                <span className="dispute-waiting-tag">Esperando respuesta</span>
              )}
            </div>
          )}

          {isDisputed && window_open && (
            <div className="dispute-agreement-collapsible">
              <button
                type="button"
                className="dispute-agreement-toggle"
                aria-expanded={agreementOpen}
                onClick={() => setAgreementOpen((open) => !open)}
              >
                <span>
                  <Handshake aria-hidden="true" />
                  {pendingAgreement ? 'Proponer una alternativa distinta' : 'Proponer acuerdo definitivo'}
                </span>
                <ChevronDown className={agreementOpen ? 'is-open' : ''} aria-hidden="true" />
              </button>

              {agreementOpen && (
                <form className="dispute-agreement-drawer" onSubmit={submitAgreement}>
                  <div className="dispute-agreement-list" role="radiogroup" aria-label="Opciones de acuerdo">
                    {AGREEMENT_OPTIONS.map((option) => {
                      const selected = agreementType === option.type
                      return (
                        <button
                          key={option.type}
                          type="button"
                          role="radio"
                          aria-checked={selected}
                          className={`dispute-option-row ${selected ? 'is-selected' : ''}`}
                          onClick={() => setAgreementType(option.type)}
                        >
                          <span className="dispute-option-dot" aria-hidden="true">{selected && <Check />}</span>
                          <span>
                            <strong>{option.title}</strong>
                            <small>{option.detail}</small>
                          </span>
                        </button>
                      )
                    })}
                  </div>
                  <div className="dispute-agreement-footer">
                    <input
                      value={agreementNote}
                      onChange={(event) => setAgreementNote(event.target.value)}
                      maxLength={800}
                      placeholder="Nota opcional (ej. repetimos el jueves a las 18:00)"
                      aria-label="Detalle del acuerdo"
                    />
                    <Button type="submit" size="sm" disabled={proposing}>
                      {proposing ? <LoaderCircle className="spin" aria-hidden="true" /> : <Handshake aria-hidden="true" />}
                      Enviar propuesta
                    </Button>
                  </div>
                </form>
              )}
            </div>
          )}
        </section>
      )}
    </div>
  )
}
