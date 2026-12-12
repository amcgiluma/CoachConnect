import { useCallback, useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import {
  AlertTriangle,
  Award,
  BarChart3,
  CheckCircle2,
  Flag,
  Gift,
  Lock,
  MessageSquarePlus,
  Star,
  Vote,
} from 'lucide-react'
import { euroPrice } from '../data'
import { api } from '../lib/api'
import { prefetchMyReferralState } from '../lib/referrals'
import { ClientRewards, clientTierLabels, prefetchClientRewards, type ClientTier } from './ClientRewards'
import { ClientStatsPanel, prefetchClientStats } from './ClientStatsPanel'
import { CommunityVotingPanel, prefetchCommunityVoting } from './CommunityVotingPanel'
import { ReferralCodeCard } from './ReferralCodeCard'
import { Button } from './ui/button'
import './ClientAccountPanels.css'

export type ProgressSubTab = 'rewards' | 'stats' | 'referrals' | 'voting'

type MyReviewRecord = {
  id: string
  booking_id?: string | null
  target_role?: string | null
  rating: number
  comment: string
  revealed_at?: string | null
  created_at: string
  subject_name: string
  service_name: string
  session_starts_at?: string | null
  reply?: { id: string; body: string; created_at: string } | null
}

type MyProductFeedbackRecord = {
  reply?: string | null
  replied_at?: string | null
  id: number
  kind: 'problem' | 'suggestion'
  message: string
  status: 'new' | 'reviewing' | 'closed'
  linked_poll_id?: string | null
  created_at: string
}

type MyFeedbackResponse = {
  reviews: MyReviewRecord[]
  product_feedback: MyProductFeedbackRecord[]
}

type MyReportRecord = {
  id: string
  reason: string
  details: string
  status: 'open' | 'reviewing' | 'resolved' | 'dismissed'
  created_at: string
  conversation_id?: string | null
  reported_user_name?: string | null
}

type MySessionIncidentRecord = {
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
}

type MyIncidentsResponse = {
  reports: MyReportRecord[]
  session_incidents: MySessionIncidentRecord[]
}

const dateFormatter = new Intl.DateTimeFormat('es-ES', { dateStyle: 'medium' })
const dateTimeFormatter = new Intl.DateTimeFormat('es-ES', { dateStyle: 'medium', timeStyle: 'short' })

let feedbackCache: { userId: string; expiresAt: number; promise: Promise<MyFeedbackResponse>; data?: MyFeedbackResponse } | undefined
let incidentsCache: { userId: string; expiresAt: number; promise: Promise<MyIncidentsResponse>; data?: MyIncidentsResponse } | undefined

export function prefetchMyFeedback(userId: string) {
  if (feedbackCache?.userId === userId && feedbackCache.expiresAt > Date.now()) return feedbackCache.promise
  const promise = api<MyFeedbackResponse>('/api/v1/me/feedback', { cache: 'no-store' }).then((data) => {
    if (feedbackCache?.promise === promise) feedbackCache.data = data
    return data
  }).catch((error) => {
    if (feedbackCache?.promise === promise) feedbackCache = undefined
    throw error
  })
  feedbackCache = { userId, expiresAt: Date.now() + 15_000, promise }
  return promise
}

export function clearMyFeedbackCache() {
  feedbackCache = undefined
}

export function prefetchMyIncidents(userId: string) {
  if (incidentsCache?.userId === userId && incidentsCache.expiresAt > Date.now()) return incidentsCache.promise
  const promise = api<MyIncidentsResponse>('/api/v1/me/incidents', { cache: 'no-store' }).then((data) => {
    if (incidentsCache?.promise === promise) incidentsCache.data = data
    return data
  }).catch((error) => {
    if (incidentsCache?.promise === promise) incidentsCache = undefined
    throw error
  })
  incidentsCache = { userId, expiresAt: Date.now() + 15_000, promise }
  return promise
}

function formatDate(iso?: string | null, withTime = false) {
  if (!iso) return ''
  const parsed = new Date(iso)
  if (Number.isNaN(parsed.getTime())) return ''
  return withTime ? dateTimeFormatter.format(parsed) : dateFormatter.format(parsed)
}

export function ClientProgressHub({
  userId,
  activeTab,
}: {
  userId: string
  activeTab: ProgressSubTab
}) {
  const [summary, setSummary] = useState<{
    tier: ClientTier
    balance_cents: number
    review_milestone: number
  } | null>(null)

  useEffect(() => {
    let active = true
    prefetchClientRewards(userId)
      .then((data) => {
        if (!active) return
        setSummary({
          tier: data.tier,
          balance_cents: data.balance_cents,
          review_milestone: data.review_milestone,
        })
      })
      .catch(() => undefined)
    return () => { active = false }
  }, [userId])

  const prefetchTab = (key: ProgressSubTab) => {
    if (key === 'rewards') void prefetchClientRewards(userId).catch(() => undefined)
    else if (key === 'stats') void prefetchClientStats(userId).catch(() => undefined)
    else if (key === 'referrals') void prefetchMyReferralState(userId).catch(() => undefined)
    else if (key === 'voting') void prefetchCommunityVoting(userId).catch(() => undefined)
  }

  const statsLocked = summary !== null && summary.review_milestone < 1
  const votingLocked = summary !== null && summary.review_milestone < 5

  const tabs: Array<{
    key: ProgressSubTab
    label: string
    to: string
    icon: typeof Award
    locked?: boolean
    hint?: string
  }> = [
    { key: 'rewards', label: 'Recompensas', to: '/cuenta/recompensas', icon: Award },
    {
      key: 'stats',
      label: 'Estadísticas',
      to: '/cuenta/estadisticas',
      icon: BarChart3,
      locked: statsLocked,
      hint: statsLocked ? 'Nivel base · 1 reseña para avanzadas' : undefined,
    },
    { key: 'referrals', label: 'Invitaciones', to: '/cuenta/invitaciones', icon: Gift },
    {
      key: 'voting',
      label: 'Votaciones',
      to: '/cuenta/votaciones',
      icon: Vote,
      locked: votingLocked,
      hint: votingLocked ? 'Modo lectura · 5 reseñas para votar' : undefined,
    },
  ]

  return (
    <div className="account-hub">
      <header className="account-hub-head">
        <div className="account-hub-title">
          <h1>Mi progreso</h1>
          <p>Consulta tu nivel, estadísticas personales, invitaciones y votaciones de la comunidad.</p>
        </div>
        {summary && (
          <div className="account-hub-summary" aria-label="Resumen de fidelización">
            <span className="account-hub-pill">Nivel {clientTierLabels[summary.tier]}</span>
            {summary.balance_cents > 0 && (
              <span className="account-hub-pill is-accent">{euroPrice.format(summary.balance_cents / 100)} saldo</span>
            )}
          </div>
        )}
      </header>
      <nav className="account-subtabs" aria-label="Secciones de mi progreso">
        {tabs.map((item) => {
          const Icon = item.icon
          const current = activeTab === item.key
          return (
            <Link
              key={item.key}
              to={item.to}
              className={`account-subtab${current ? ' active' : ''}${item.locked ? ' is-locked' : ''}`}
              aria-current={current ? 'page' : undefined}
              title={item.hint}
              onMouseEnter={() => prefetchTab(item.key)}
              onFocus={() => prefetchTab(item.key)}
            >
              <Icon aria-hidden="true" />
              <span>{item.label}</span>
              {item.locked && <Lock className="account-subtab-lock" aria-label="Con ventajas por desbloquear" />}
            </Link>
          )
        })}
      </nav>
      <div className="account-hub-body" key={activeTab}>
        {activeTab === 'rewards' && <ClientRewards key={`rewards-${userId}`} userId={userId} />}
        {activeTab === 'stats' && <ClientStatsPanel key={`stats-${userId}`} userId={userId} />}
        {activeTab === 'referrals' && (
          <div className="account-referrals-stage">
            <ReferralCodeCard key={`ref-${userId}`} userId={userId} />
          </div>
        )}
        {activeTab === 'voting' && <CommunityVotingPanel key={`voting-${userId}`} userId={userId} />}
      </div>
    </div>
  )
}

const PRODUCT_FEEDBACK_STATUS_LABELS: Record<MyProductFeedbackRecord['status'], string> = {
  new: 'Recibido',
  reviewing: 'En revisión',
  closed: 'Cerrado',
}

export function AccountFeedbackPanel({
  userId,
  onOpenHelp,
}: {
  userId: string
  onOpenHelp?: () => void
}) {
  const [data, setData] = useState<MyFeedbackResponse | null>(() =>
    feedbackCache?.userId === userId ? feedbackCache.data ?? null : null,
  )
  const [loading, setLoading] = useState(() => !(feedbackCache?.userId === userId && feedbackCache.data))
  const [error, setError] = useState('')

  const load = useCallback(async (force = false) => {
    if (force) clearMyFeedbackCache()
    setLoading(true)
    setError('')
    try {
      const result = await prefetchMyFeedback(userId)
      setData(result)
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'No se pudo cargar tu historial de feedback.')
    } finally {
      setLoading(false)
    }
  }, [userId])

  useEffect(() => {
    void load(false)
    const refresh = () => { void load(true) }
    window.addEventListener('coachconnect:product-feedback-sent', refresh)
    return () => window.removeEventListener('coachconnect:product-feedback-sent', refresh)
  }, [load])

  return (
    <div className="account-records-stack">
      <section className="account-record-section" aria-labelledby="my-reviews-heading">
        <div className="account-record-section-head">
          <div>
            <h3 id="my-reviews-heading">Valoraciones enviadas</h3>
            <p>Reseñas que has dejado tras completar entrenamientos.</p>
          </div>
          <Link className="account-inline-link" to="/reservas">Ir a Mi entrenamiento</Link>
        </div>

        {loading && !data && <p className="account-record-status" role="status">Cargando tu feedback…</p>}
        {error && !loading && (
          <div className="account-record-error" role="alert">
            <p>{error}</p>
            <Button type="button" variant="outline" onClick={() => void load(true)}>Reintentar</Button>
          </div>
        )}
        {data && data.reviews.length === 0 && (
          <div className="account-record-empty">
            <Star aria-hidden="true" />
            <div>
              <strong>Todavía no has enviado ninguna valoración</strong>
              <p>Cuando cierres una sesión en Mi entrenamiento podrás valorar a tu entrenador y ver aquí el historial.</p>
            </div>
          </div>
        )}
        {data && data.reviews.length > 0 && (
          <div className="account-record-list">
            {data.reviews.map((review) => (
              <article key={review.id} className="account-record-card">
                <div className="account-record-top">
                  <div>
                    <strong>{review.subject_name}</strong>
                    <span className="account-record-meta">
                      {review.service_name}
                      {review.session_starts_at ? ` · ${formatDate(review.session_starts_at)}` : ''}
                    </span>
                  </div>
                  <div className="account-record-badges">
                    <span className="account-rating-pill" aria-label={`Valoración de ${review.rating} sobre 5`}>
                      <Star aria-hidden="true" /> {review.rating}/5
                    </span>
                    <span className={`account-state-pill ${review.revealed_at ? 'tone-success' : 'tone-info'}`}>
                      {review.revealed_at ? 'Publicada' : 'Pendiente de publicación'}
                    </span>
                  </div>
                </div>
                {review.comment ? (
                  <p className="account-record-body">{review.comment}</p>
                ) : (
                  <p className="account-record-body is-muted">Sin comentario escrito.</p>
                )}
                {review.reply && (
                  <div className="account-record-reply">
                    <span>Respuesta del entrenador · {formatDate(review.reply.created_at)}</span>
                    <p>{review.reply.body}</p>
                  </div>
                )}
                <footer className="account-record-foot">
                  <time dateTime={review.created_at}>Enviada el {formatDate(review.created_at, true)}</time>
                </footer>
              </article>
            ))}
          </div>
        )}
      </section>

      <section className="account-record-section" aria-labelledby="my-product-feedback-heading">
        <div className="account-record-section-head">
          <div>
            <h3 id="my-product-feedback-heading">Feedback enviado a CoachConnect</h3>
            <p>Sugerencias de mejora y problemas que has comunicado al equipo.</p>
          </div>
          {onOpenHelp && (
            <Button type="button" variant="outline" onClick={onOpenHelp}>
              <MessageSquarePlus aria-hidden="true" /> Enviar sugerencia o problema
            </Button>
          )}
        </div>

        {data && data.product_feedback.length === 0 && (
          <div className="account-record-empty">
            <MessageSquarePlus aria-hidden="true" />
            <div>
              <strong>Aún no has enviado comentarios sobre la app</strong>
              <p>Si nos escribes desde el botón de Ayuda con tu sesión iniciada, podrás consultar aquí el estado.</p>
            </div>
          </div>
        )}
        {data && data.product_feedback.length > 0 && (
          <div className="account-record-list">
            {data.product_feedback.map((item) => (
              <article key={item.id} className="account-record-card">
                <div className="account-record-top">
                  <strong>{item.kind === 'suggestion' ? 'Sugerencia de mejora' : 'Problema comunicado'}</strong>
                  <span className={`account-state-pill ${item.status === 'closed' ? 'tone-success' : item.status === 'reviewing' ? 'tone-info' : 'tone-muted'}`}>
                    {PRODUCT_FEEDBACK_STATUS_LABELS[item.status]}
                  </span>
                </div>
                <p className="account-record-body">{item.message}</p>
                {item.reply && <div className="feedback-response">
                  <strong>Respuesta de CoachConnect</strong>
                  {item.replied_at && <time dateTime={item.replied_at}>{formatDate(item.replied_at, true)}</time>}
                  <p>{item.reply}</p>
                </div>}
                <footer className="account-record-foot">
                  <time dateTime={item.created_at}>{formatDate(item.created_at, true)}</time>
                  {item.linked_poll_id && (
                    <Link className="account-inline-link" to="/cuenta/votaciones">
                      <CheckCircle2 aria-hidden="true" /> Incluida en votaciones
                    </Link>
                  )}
                </footer>
              </article>
            ))}
          </div>
        )}
      </section>
    </div>
  )
}

const REPORT_STATUS_LABELS: Record<MyReportRecord['status'], { label: string; tone: string }> = {
  open: { label: 'Abierta', tone: 'tone-warning' },
  reviewing: { label: 'En revisión', tone: 'tone-info' },
  resolved: { label: 'Resuelta', tone: 'tone-success' },
  dismissed: { label: 'Desestimada', tone: 'tone-muted' },
}

const SESSION_OUTCOME_LABELS: Record<string, string> = {
  attended_with_issues: 'Asistida con incidencias',
  client_no_show: 'Ausencia del cliente',
  coach_no_show: 'Ausencia del entrenador',
  mutually_rescheduled: 'Reprogramada de mutuo acuerdo',
  technical_failure: 'Fallo técnico',
  disputed: 'Sesión en disputa',
}

export function AccountIncidentsPanel({ userId }: { userId: string }) {
  const [data, setData] = useState<MyIncidentsResponse | null>(() =>
    incidentsCache?.userId === userId ? incidentsCache.data ?? null : null,
  )
  const [loading, setLoading] = useState(() => !(incidentsCache?.userId === userId && incidentsCache.data))
  const [error, setError] = useState('')

  const load = useCallback(async (force = false) => {
    if (force) incidentsCache = undefined
    setLoading(true)
    setError('')
    try {
      const result = await prefetchMyIncidents(userId)
      setData(result)
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'No se pudieron cargar tus denuncias e incidencias.')
    } finally {
      setLoading(false)
    }
  }, [userId])

  useEffect(() => {
    void load(false)
  }, [load])

  return (
    <div className="account-records-stack">
      <section className="account-record-section" aria-labelledby="my-reports-heading">
        <div className="account-record-section-head">
          <div>
            <h3 id="my-reports-heading">Denuncias enviadas</h3>
            <p>Seguimiento de los avisos de moderación que has enviado desde chats o perfiles.</p>
          </div>
        </div>

        {loading && !data && <p className="account-record-status" role="status">Cargando denuncias e incidencias…</p>}
        {error && !loading && (
          <div className="account-record-error" role="alert">
            <p>{error}</p>
            <Button type="button" variant="outline" onClick={() => void load(true)}>Reintentar</Button>
          </div>
        )}
        {data && data.reports.length === 0 && (
          <div className="account-record-empty">
            <Flag aria-hidden="true" />
            <div>
              <strong>No has registrado ninguna denuncia</strong>
              <p>Si en algún momento reportas un mensaje o comportamiento inapropiado, verás aquí su estado.</p>
            </div>
          </div>
        )}
        {data && data.reports.length > 0 && (
          <div className="account-record-list">
            {data.reports.map((report) => {
              const statusMeta = REPORT_STATUS_LABELS[report.status] ?? { label: report.status, tone: 'tone-muted' }
              return (
                <article key={report.id} className="account-record-card">
                  <div className="account-record-top">
                    <div>
                      <strong>{report.reason}</strong>
                      {report.reported_user_name && (
                        <span className="account-record-meta">Sobre {report.reported_user_name}</span>
                      )}
                    </div>
                    <span className={`account-state-pill ${statusMeta.tone}`}>{statusMeta.label}</span>
                  </div>
                  {report.details && <p className="account-record-body">{report.details}</p>}
                  <footer className="account-record-foot">
                    <time dateTime={report.created_at}>Registrada el {formatDate(report.created_at, true)}</time>
                  </footer>
                </article>
              )
            })}
          </div>
        )}
      </section>

      <section className="account-record-section" aria-labelledby="my-incidents-heading">
        <div className="account-record-section-head">
          <div>
            <h3 id="my-incidents-heading">Incidencias de sesiones</h3>
            <p>Partes de incidencias y sesiones en disputa registradas en tus entrenamientos.</p>
          </div>
        </div>

        {data && data.session_incidents.length === 0 && (
          <div className="account-record-empty">
            <AlertTriangle aria-hidden="true" />
            <div>
              <strong>No tienes incidencias en tus sesiones</strong>
              <p>Cualquier incidencia que comuniques al cerrar una sesión aparecerá aquí con su estado.</p>
            </div>
          </div>
        )}
        {data && data.session_incidents.length > 0 && (
          <div className="account-record-list">
            {data.session_incidents.map((incident) => {
              const isDisputed = incident.booking_status === 'disputed'
              return (
                <article key={incident.id} className="account-record-card">
                  <div className="account-record-top">
                    <div>
                      <strong>{incident.service_name}</strong>
                      <span className="account-record-meta">
                        Con {incident.counterparty_name}
                        {incident.session_starts_at ? ` · ${formatDate(incident.session_starts_at, true)}` : ''}
                      </span>
                    </div>
                    <div className="account-record-badges">
                      <span className={`account-state-pill ${isDisputed ? 'tone-danger' : 'tone-warning'}`}>
                        {SESSION_OUTCOME_LABELS[incident.outcome] ?? incident.outcome}
                      </span>
                    </div>
                  </div>
                  {incident.note && <p className="account-record-body">{incident.note}</p>}
                  <footer className="account-record-foot">
                    {incident.created_at && (
                      <time dateTime={incident.created_at}>Registrada el {formatDate(incident.created_at, true)}</time>
                    )}
                    {incident.booking_id && (
                      <Link className="account-inline-link" to={`/reservas?booking=${incident.booking_id}`}>
                        Ver sesión
                      </Link>
                    )}
                  </footer>
                </article>
              )
            })}
          </div>
        )}
      </section>
    </div>
  )
}
