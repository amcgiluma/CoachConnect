import { useMemo, useState } from 'react'
import {
  AlertCircle,
  Ban,
  CheckCircle2,
  ChevronDown,
  Clock3,
  CreditCard,
  Gavel,
  Handshake,
  LoaderCircle,
  MessageCircle,
  ShieldAlert,
  UserRound,
} from 'lucide-react'
import { toast } from 'sonner'
import { euroPrice } from '../data'
import { api } from '../lib/api'
import {
  DISPUTE_CIRCUMSTANCE_LABELS,
  DISPUTE_OUTCOME_LABELS,
  type DisputeAgreementItem,
  type DisputeMessageItem,
} from './DisputePanel'
import { Button } from './ui/button'

export type AdminSessionDispute = {
  id: string
  status: string
  outcome_status?: string | null
  starts_at: string
  ends_at: string
  amount_cents: number
  consumer_id: string
  coach_id: string
  dispute_opened_at?: string | null
  dispute_deadline_at?: string | null
  dispute_ruling?: string | null
  dispute_resolution_type?: string | null
  dispute_resolution_note?: string | null
  dispute_resolved_at?: string | null
  hours_remaining?: number
  window_open?: boolean
  coach_services?: { name?: string; duration_minutes?: number; mode?: string } | null
  consumer?: { id: string; display_name?: string; avatar_url?: string | null; active_sanctions?: Array<{ id: string; kind: string }> } | null
  coach?: { id: string; display_name?: string; avatar_url?: string | null; active_sanctions?: Array<{ id: string; kind: string }> } | null
  payment?: { id: string; status: string; amount_cents: number; stripe_refund_id?: string | null } | null
  session_reports?: Array<{
    id: string
    author_id: string
    outcome: string
    circumstances?: string[]
    note?: string
    created_at: string
  }>
  dispute_messages?: DisputeMessageItem[]
  dispute_agreements?: DisputeAgreementItem[]
}

type RulingOption = 'client_favor' | 'coach_favor' | 'technical_failure' | 'mutual'
type RefundModeOption = 'none' | 'full' | 'partial_50' | 'free_makeup_session'

const RULING_LABELS: Record<RulingOption, string> = {
  client_favor: 'A favor del cliente',
  coach_favor: 'A favor del entrenador',
  technical_failure: 'Fallo técnico / neutral',
  mutual: 'Acuerdo mutuo',
}

const REFUND_LABELS: Record<RefundModeOption, string> = {
  full: 'Reembolso total',
  partial_50: 'Reembolso parcial (50 %)',
  free_makeup_session: 'Sesión gratuita de reposición',
  none: 'Sin reembolso (mantener pago)',
}

const SANCTION_LABELS: Record<string, string> = {
  messaging: 'Bloquear mensajes',
  training: 'Bloquear entrenamientos',
  account: 'Suspender cuenta',
}

type DraftResolution = {
  ruling: RulingOption
  refundMode: RefundModeOption
  outcome: string
  note: string
  applySanction: boolean
  sanctionTarget: 'consumer' | 'coach'
  sanctionKind: 'messaging' | 'training' | 'account'
  sanctionDuration: number
  sanctionReason: string
}

function defaultDraft(): DraftResolution {
  return {
    ruling: 'client_favor',
    refundMode: 'full',
    outcome: 'coach_no_show',
    note: '',
    applySanction: false,
    sanctionTarget: 'coach',
    sanctionKind: 'training',
    sanctionDuration: 168,
    sanctionReason: '',
  }
}

export function AdminDisputesPanel({
  disputes,
  onResolved,
}: {
  disputes: AdminSessionDispute[]
  onResolved: (bookingId: string, updated: Partial<AdminSessionDispute>) => void
}) {
  const [filter, setFilter] = useState<'active' | 'expired' | 'negotiating' | 'resolved'>('active')
  const [drafts, setDrafts] = useState<Record<string, DraftResolution>>({})
  const [expandedThreads, setExpandedThreads] = useState<Record<string, boolean>>({})
  const [submittingId, setSubmittingId] = useState<string | null>(null)

  const counts = useMemo(() => {
    const active = disputes.filter((d) => d.status === 'disputed')
    const expired = active.filter((d) => !d.window_open)
    const negotiating = active.filter((d) => Boolean(d.window_open))
    const resolved = disputes.filter((d) => d.status !== 'disputed')
    return { active: active.length, expired: expired.length, negotiating: negotiating.length, resolved: resolved.length }
  }, [disputes])

  const visible = useMemo(() => {
    if (filter === 'active') return disputes.filter((d) => d.status === 'disputed')
    if (filter === 'expired') return disputes.filter((d) => d.status === 'disputed' && !d.window_open)
    if (filter === 'negotiating') return disputes.filter((d) => d.status === 'disputed' && Boolean(d.window_open))
    return disputes.filter((d) => d.status !== 'disputed')
  }, [disputes, filter])

  const getDraft = (id: string): DraftResolution => drafts[id] || defaultDraft()

  const patchDraft = (id: string, patch: Partial<DraftResolution>) => {
    setDrafts((current) => ({ ...current, [id]: { ...(current[id] || defaultDraft()), ...patch } }))
  }

  const selectRuling = (id: string, ruling: RulingOption) => {
    if (ruling === 'client_favor') {
      patchDraft(id, { ruling, refundMode: 'full', outcome: 'coach_no_show', sanctionTarget: 'coach' })
    } else if (ruling === 'coach_favor') {
      patchDraft(id, { ruling, refundMode: 'none', outcome: 'attended', sanctionTarget: 'consumer' })
    } else {
      patchDraft(id, { ruling, refundMode: 'free_makeup_session', outcome: 'technical_failure' })
    }
  }

  const submitResolution = async (item: AdminSessionDispute) => {
    const draft = getDraft(item.id)
    if (draft.applySanction && draft.sanctionReason.trim().length < 3) {
      toast.error('Indica una justificación de al menos 3 caracteres para la sanción.')
      return
    }
    setSubmittingId(item.id)
    try {
      const targetUserId = draft.sanctionTarget === 'coach' ? item.coach_id : item.consumer_id
      const response = await api<any>(`/api/v1/admin/session-disputes/${item.id}`, {
        method: 'PATCH',
        body: JSON.stringify({
          outcome: draft.outcome,
          ruling: draft.ruling,
          refund_mode: draft.refundMode,
          note: draft.note.trim() || `${RULING_LABELS[draft.ruling]} · ${REFUND_LABELS[draft.refundMode]}`,
          sanction: draft.applySanction
            ? {
                target_user_id: targetUserId,
                kind: draft.sanctionKind,
                duration_hours: draft.sanctionDuration,
                reason: draft.sanctionReason.trim(),
              }
            : null,
        }),
      })
      onResolved(item.id, {
        ...item,
        status: response.status || 'completed',
        outcome_status: response.outcome_status || draft.outcome,
        dispute_ruling: response.dispute_ruling || draft.ruling,
        dispute_resolution_type: response.dispute_resolution_type || draft.refundMode,
        dispute_resolution_note: response.dispute_resolution_note || draft.note,
        dispute_resolved_at: response.dispute_resolved_at || new Date().toISOString(),
      })
      toast.success(
        draft.applySanction
          ? 'Incidencia resuelta y sanción aplicada correctamente.'
          : 'Incidencia resuelta y partes notificadas.',
      )
    } catch (cause) {
      toast.error(cause instanceof Error ? cause.message : 'No se pudo resolver la incidencia')
    } finally {
      setSubmittingId(null)
    }
  }

  return (
    <div className="admin-disputes-workspace">
      <div className="moderation-summary admin-disputes-summary">
        <div>
          <span><AlertCircle aria-hidden="true" /></span>
          <strong>{counts.active}</strong>
          <small>Disputas activas</small>
        </div>
        <div>
          <span><ShieldAlert aria-hidden="true" /></span>
          <strong>{counts.expired}</strong>
          <small>Listas para resolución</small>
        </div>
        <div>
          <span><Clock3 aria-hidden="true" /></span>
          <strong>{counts.negotiating}</strong>
          <small>En diálogo 48 h</small>
        </div>
        <div>
          <span><CheckCircle2 aria-hidden="true" /></span>
          <strong>{counts.resolved}</strong>
          <small>Resueltas recientes</small>
        </div>
      </div>

      <div className="admin-disputes-filters" role="tablist" aria-label="Filtrar incidencias de sesiones">
        {([
          { key: 'active', label: `Activas (${counts.active})` },
          { key: 'expired', label: `Plazo vencido (${counts.expired})` },
          { key: 'negotiating', label: `En diálogo 48 h (${counts.negotiating})` },
          { key: 'resolved', label: `Resueltas (${counts.resolved})` },
        ] as const).map((tab) => (
          <button
            key={tab.key}
            type="button"
            role="tab"
            aria-selected={filter === tab.key}
            className={filter === tab.key ? 'is-active' : ''}
            onClick={() => setFilter(tab.key)}
          >
            {tab.label}
          </button>
        ))}
      </div>

      {!visible.length ? (
        <div className="empty-state">
          <h2>No hay incidencias en esta vista.</h2>
          <p>Las sesiones con versiones contradictorias entre cliente y entrenador aparecerán aquí.</p>
        </div>
      ) : (
        <div className="admin-disputes-list">
          {visible.map((item) => {
            const draft = getDraft(item.id)
            const isActive = item.status === 'disputed'
            const clientReport = (item.session_reports || []).find((r) => r.author_id === item.consumer_id)
            const coachReport = (item.session_reports || []).find((r) => r.author_id === item.coach_id)
            const messages = item.dispute_messages || []
            const agreements = item.dispute_agreements || []
            const threadOpen = expandedThreads[item.id] ?? messages.length > 0
            const busy = submittingId === item.id

            return (
              <article key={item.id} className={`admin-dispute-card ${isActive ? 'is-open' : 'is-closed'}`}>
                <header className="admin-dispute-head">
                  <div className="admin-dispute-title-group">
                    <div className="admin-dispute-pills">
                      {isActive ? (
                        <span className={`booking-state-pill ${item.window_open ? 'tone-info' : 'tone-danger'}`}>
                          {item.window_open
                            ? <><Clock3 aria-hidden="true" /> Diálogo 48 h · {item.hours_remaining} h restantes</>
                            : <><ShieldAlert aria-hidden="true" /> Plazo vencido · Requiere decisión</>}
                        </span>
                      ) : (
                        <span className="booking-state-pill tone-success">
                          <CheckCircle2 aria-hidden="true" /> Resuelta
                          {item.dispute_ruling ? ` · ${RULING_LABELS[item.dispute_ruling as RulingOption] || item.dispute_ruling}` : ''}
                        </span>
                      )}
                      <span className="booking-state-pill tone-neutral">
                        <CreditCard aria-hidden="true" />
                        {item.amount_cents ? euroPrice.format(item.amount_cents / 100) : 'Bono / plan'}
                        {item.payment?.status ? ` (${item.payment.status})` : ''}
                      </span>
                    </div>
                    <h3>{item.coach_services?.name || 'Sesión de entrenamiento'}</h3>
                    <small>
                      {new Date(item.starts_at).toLocaleString('es-ES', { dateStyle: 'medium', timeStyle: 'short' })}
                    </small>
                  </div>
                  <div className="admin-dispute-parties">
                    <div className="admin-party-chip">
                      <UserRound aria-hidden="true" />
                      <div>
                        <small>Cliente</small>
                        <strong>{item.consumer?.display_name || 'Cliente'}</strong>
                      </div>
                      {Boolean(item.consumer?.active_sanctions?.length) && (
                        <span className="booking-state-pill tone-danger">Sanción activa</span>
                      )}
                    </div>
                    <div className="admin-party-chip">
                      <UserRound aria-hidden="true" />
                      <div>
                        <small>Entrenador</small>
                        <strong>{item.coach?.display_name || 'Entrenador'}</strong>
                      </div>
                      {Boolean(item.coach?.active_sanctions?.length) && (
                        <span className="booking-state-pill tone-danger">Sanción activa</span>
                      )}
                    </div>
                  </div>
                </header>

                <div className="admin-dispute-versions">
                  <div className="admin-version-box">
                    <header>
                      <span>Versión del cliente · {item.consumer?.display_name || 'Cliente'}</span>
                      <span className="booking-state-pill tone-warning">
                        {clientReport ? (DISPUTE_OUTCOME_LABELS[clientReport.outcome] || clientReport.outcome) : 'Sin declarar'}
                      </span>
                    </header>
                    {Boolean(clientReport?.circumstances?.length) && (
                      <div className="dispute-circumstances">
                        {clientReport!.circumstances!.map((c) => (
                          <span key={c}>{DISPUTE_CIRCUMSTANCE_LABELS[c] || c}</span>
                        ))}
                      </div>
                    )}
                    <p>{clientReport?.note?.trim() || 'No añadió explicación adicional.'}</p>
                  </div>

                  <div className="admin-version-box">
                    <header>
                      <span>Versión del entrenador · {item.coach?.display_name || 'Entrenador'}</span>
                      <span className="booking-state-pill tone-warning">
                        {coachReport ? (DISPUTE_OUTCOME_LABELS[coachReport.outcome] || coachReport.outcome) : 'Sin declarar'}
                      </span>
                    </header>
                    {Boolean(coachReport?.circumstances?.length) && (
                      <div className="dispute-circumstances">
                        {coachReport!.circumstances!.map((c) => (
                          <span key={c}>{DISPUTE_CIRCUMSTANCE_LABELS[c] || c}</span>
                        ))}
                      </div>
                    )}
                    <p>{coachReport?.note?.trim() || 'No añadió explicación adicional.'}</p>
                  </div>
                </div>

                {(messages.length > 0 || agreements.length > 0) && (
                  <div className="admin-dispute-history">
                    <button
                      type="button"
                      className="admin-dispute-thread-toggle"
                      aria-expanded={threadOpen}
                      onClick={() => setExpandedThreads((cur) => ({ ...cur, [item.id]: !threadOpen }))}
                    >
                      <MessageCircle aria-hidden="true" />
                      <span>
                        Diálogo bilateral ({messages.length} {messages.length === 1 ? 'mensaje' : 'mensajes'} · {agreements.length} {agreements.length === 1 ? 'propuesta' : 'propuestas'})
                      </span>
                      <ChevronDown className={threadOpen ? 'is-open' : ''} aria-hidden="true" />
                    </button>
                    {threadOpen && (
                      <div className="admin-dispute-thread-body">
                        {agreements.length > 0 && (
                          <div className="admin-agreements-strip">
                            {agreements.map((agr) => (
                              <div key={agr.id} className="admin-agreement-row">
                                <Handshake aria-hidden="true" />
                                <span>
                                  <strong>{agr.proposed_by_name}</strong> propuso <em>{agr.label}</em>
                                  {agr.note ? ` («${agr.note}»)` : ''}
                                </span>
                                <span className={`booking-state-pill tone-${agr.status === 'accepted' ? 'success' : agr.status === 'rejected' ? 'danger' : 'info'}`}>
                                  {agr.status === 'accepted' ? 'Aceptado' : agr.status === 'rejected' ? 'Rechazado' : agr.status === 'superseded' ? 'Sustituido' : 'Pendiente'}
                                </span>
                              </div>
                            ))}
                          </div>
                        )}
                        {messages.map((msg) => (
                          <div key={msg.id} className="admin-thread-msg">
                            <strong>{msg.sender_name}</strong>
                            <time>{new Date(msg.created_at).toLocaleString('es-ES', { dateStyle: 'short', timeStyle: 'short' })}</time>
                            <p>{msg.body}</p>
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                )}

                {isActive ? (
                  <div className="admin-dispute-resolution">
                    <h4><Gavel aria-hidden="true" /> Resolución de Administración</h4>
                    <div className="admin-ruling-grid">
                      <div className="admin-ruling-field">
                        <span>1. Dar la razón a</span>
                        <div className="admin-segmented" role="group" aria-label="Decisión sobre las partes">
                          {(['client_favor', 'coach_favor', 'technical_failure'] as const).map((r) => (
                            <button
                              key={r}
                              type="button"
                              className={draft.ruling === r ? 'is-active' : ''}
                              onClick={() => selectRuling(item.id, r)}
                            >
                              {RULING_LABELS[r]}
                            </button>
                          ))}
                        </div>
                      </div>

                      <label className="admin-ruling-field">
                        <span>2. Acción económica / reembolso</span>
                        <select
                          value={draft.refundMode}
                          onChange={(event) => patchDraft(item.id, { refundMode: event.target.value as RefundModeOption })}
                        >
                          <option value="full">Reembolso total al cliente</option>
                          <option value="partial_50">Reembolso parcial (50 %)</option>
                          <option value="free_makeup_session">Conceder sesión gratuita de reposición</option>
                          <option value="none">Sin reembolso (mantener pago al entrenador)</option>
                        </select>
                      </label>

                      <label className="admin-ruling-field">
                        <span>3. Resultado oficial de la sesión</span>
                        <select
                          value={draft.outcome}
                          onChange={(event) => patchDraft(item.id, { outcome: event.target.value })}
                        >
                          <option value="coach_no_show">No asistió el entrenador</option>
                          <option value="client_no_show">No asistió el cliente</option>
                          <option value="attended">Realizada sin incidencias</option>
                          <option value="attended_with_issues">Realizada con incidencias</option>
                          <option value="mutually_rescheduled">Reprogramada / repuesta</option>
                          <option value="technical_failure">Fallo técnico</option>
                        </select>
                      </label>
                    </div>

                    <div className="admin-sanction-toggle-box">
                      <label className="admin-sanction-check">
                        <input
                          type="checkbox"
                          checked={draft.applySanction}
                          onChange={(event) => patchDraft(item.id, { applySanction: event.target.checked })}
                        />
                        <span><Ban aria-hidden="true" /> Aplicar sanción temporal a una de las partes</span>
                      </label>
                      {draft.applySanction && (
                        <div className="admin-sanction-fields">
                          <label>
                            <span>Parte sancionada</span>
                            <select
                              value={draft.sanctionTarget}
                              onChange={(event) => patchDraft(item.id, { sanctionTarget: event.target.value as 'consumer' | 'coach' })}
                            >
                              <option value="coach">Entrenador ({item.coach?.display_name || 'Entrenador'})</option>
                              <option value="consumer">Cliente ({item.consumer?.display_name || 'Cliente'})</option>
                            </select>
                          </label>
                          <label>
                            <span>Medida</span>
                            <select
                              value={draft.sanctionKind}
                              onChange={(event) => patchDraft(item.id, { sanctionKind: event.target.value as 'messaging' | 'training' | 'account' })}
                            >
                              {Object.entries(SANCTION_LABELS).map(([k, label]) => (
                                <option key={k} value={k}>{label}</option>
                              ))}
                            </select>
                          </label>
                          <label>
                            <span>Duración</span>
                            <select
                              value={draft.sanctionDuration}
                              onChange={(event) => patchDraft(item.id, { sanctionDuration: Number(event.target.value) })}
                            >
                              <option value={24}>24 horas</option>
                              <option value={72}>3 días</option>
                              <option value={168}>7 días</option>
                              <option value={720}>30 días</option>
                              <option value={2160}>90 días</option>
                            </select>
                          </label>
                          <label className="wide">
                            <span>Motivo de la sanción</span>
                            <input
                              value={draft.sanctionReason}
                              onChange={(event) => patchDraft(item.id, { sanctionReason: event.target.value })}
                              placeholder="Ej. Ausencia injustificada reiterada en sesión confirmada"
                              maxLength={500}
                            />
                          </label>
                        </div>
                      )}
                    </div>

                    <label className="admin-ruling-note">
                      <span>Nota de resolución (se registra en el expediente)</span>
                      <textarea
                        rows={2}
                        maxLength={1200}
                        value={draft.note}
                        onChange={(event) => patchDraft(item.id, { note: event.target.value })}
                        placeholder="Explica brevemente el criterio aplicado, las pruebas revisadas y el acuerdo final…"
                      />
                    </label>

                    <div className="admin-ruling-footer">
                      <Button type="button" disabled={busy} onClick={() => void submitResolution(item)}>
                        {busy ? <><LoaderCircle className="spin" aria-hidden="true" /> Resolviendo…</> : <><Gavel aria-hidden="true" /> Resolver incidencia</>}
                      </Button>
                    </div>
                  </div>
                ) : (
                  <footer className="admin-dispute-closed-note">
                    <strong>Resolución registrada</strong>
                    <p>{item.dispute_resolution_note || 'Caso resuelto y cerrado.'}</p>
                    {item.dispute_resolved_at && (
                      <time>Cerrada el {new Date(item.dispute_resolved_at).toLocaleString('es-ES')}</time>
                    )}
                  </footer>
                )}
              </article>
            )
          })}
        </div>
      )}
    </div>
  )
}
