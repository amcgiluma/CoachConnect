import { useEffect, useRef, useState } from 'react'
import {
  AlertTriangle,
  Award,
  Ban,
  Briefcase,
  Check,
  ChevronLeft,
  ChevronRight,
  Clock3,
  Lock,
  ShieldCheck,
  UserRound,
} from 'lucide-react'
import { euroPrice } from '../data'
import type { ReferralInvitationItem, ReferralMilestoneItem, ReferralProgram } from '../lib/referrals'
import { getCatalogIcon } from './icons/iconCatalog'

function formatShortDate(iso?: string | null) {
  if (!iso) return ''
  const date = new Date(iso)
  return Number.isNaN(date.getTime())
    ? ''
    : date.toLocaleDateString('es-ES', { day: 'numeric', month: 'short' })
}

export function ReferralMilestoneRail({
  program,
  totalQualified,
  clientsInvited,
  coachesInvited,
  milestones,
  hideHeaderCounter = false,
}: {
  program: ReferralProgram
  totalQualified: number
  clientsInvited: number
  coachesInvited: number
  milestones: ReferralMilestoneItem[]
  hideHeaderCounter?: boolean
}) {
  const [picked, setPicked] = useState<number | null>(null)
  const detailRef = useRef<HTMLDivElement>(null)
  const next = milestones.find((step) => !step.reached)
  const selected = picked ?? next?.threshold ?? milestones.at(-1)?.threshold
  const detailId = `referral-${program}-detail`
  const walletSuffix = program === 'coach' ? 'en comisiones' : 'de saldo'

  useEffect(() => {
    if (picked !== null) detailRef.current?.scrollIntoView?.({ block: 'nearest' })
  }, [picked])

  const upperIndex = milestones.findIndex((step) => step.threshold > totalQualified)
  let progress = 100
  if (upperIndex === 0) {
    progress = 0
  } else if (upperIndex > 0) {
    const lower = milestones[upperIndex - 1].threshold
    const fraction = (totalQualified - lower) / (milestones[upperIndex].threshold - lower)
    progress = ((upperIndex - 1 + fraction) / Math.max(1, milestones.length - 1)) * 100
  }

  return (
    <section
      className="rec-timeline-block reward-track reward-track-referrals"
      aria-labelledby={`referral-${program}-rail-title`}
    >
      <header className="reward-track-heading">
        <h3 id={`referral-${program}-rail-title`}>Niveles por invitaciones</h3>
        {!hideHeaderCounter && (
          <div className="ref-counters-bar" aria-label="Invitaciones completadas">
            <span className="reward-track-pill">
              {totalQualified} {totalQualified === 1 ? 'completada' : 'completadas'}
            </span>
            {(clientsInvited > 0 || coachesInvited > 0) && (
              <span className="ref-counter-split">
                <span title="Clientes invitados">
                  <UserRound size={13} aria-hidden="true" /> {clientsInvited}
                </span>
                <span title="Entrenadores invitados">
                  <Briefcase size={13} aria-hidden="true" /> {coachesInvited}
                </span>
              </span>
            )}
          </div>
        )}
      </header>

      <div className="rec-timeline-track-wrap">
        <div className="rec-timeline-rail" aria-hidden="true">
          <span className="rec-timeline-fill" style={{ width: `${progress}%` }} />
        </div>
        <ol className="rec-timeline-nodes reward-track-nodes" role="list">
          {milestones.map((step) => {
            const Icon = getCatalogIcon(step.icon_key, Award)
            const isNext = step === next
            const active = step.threshold === selected
            const amount = step.credit_cents > 0 ? euroPrice.format(step.credit_cents / 100) : null
            const left = step.threshold - totalQualified
            const status = step.reached ? 'Alcanzado' : isNext ? 'Siguiente' : 'Pendiente'
            const goal = `${step.threshold} ${step.threshold === 1 ? 'invitación' : 'invitaciones'}`

            return (
              <li key={step.threshold} role="listitem" className={`reward-step${step.reached ? ' is-reached' : ''}`}>
                <button
                  type="button"
                  className={`rec-node reward-node${isNext ? ' is-current' : ''}${step.reached ? ' is-reached' : ''}${active ? ' is-inspected' : ''}`}
                  aria-label={`${step.label}, ${goal}, ${status}${amount ? `, ${amount}` : ''}`}
                  aria-pressed={active}
                  aria-describedby={active ? detailId : undefined}
                  onClick={() => setPicked(step.threshold)}
                >
                  <span className="rec-node-crest reward-node-crest" aria-hidden="true">
                    <Icon />
                    {step.reached && <Check className="reward-reached-check" />}
                  </span>
                  <span className="reward-node-copy">
                    <span className="rec-node-label">{step.threshold}</span>
                    <span className="reward-node-name ref-node-name">{step.label}</span>
                    {amount && <span className="rec-node-fee">+{amount}</span>}
                  </span>
                </button>
                {active && (
                  <div id={detailId} ref={detailRef} className="rec-timeline-inspector reward-inspector">
                    <div className="reward-inspector-copy">
                      <strong>{step.label}</strong>
                      {amount && <span className="reward-credit">+{amount} {walletSuffix}</span>}
                      {step.benefit && <span>{step.benefit}</span>}
                    </div>
                    <div className="reward-inspector-actions">
                      <span className={`reward-step-status${step.reached || isNext ? ' is-emphasized' : ''}`}>
                        {step.reached ? <Check aria-hidden="true" /> : <Lock aria-hidden="true" />}
                        {step.reached || !isNext || left <= 0
                          ? status
                          : `${left === 1 ? 'Falta' : 'Faltan'} ${left} ${left === 1 ? 'invitación' : 'invitaciones'}`}
                      </span>
                    </div>
                  </div>
                )}
              </li>
            )
          })}
        </ol>
      </div>
    </section>
  )
}

const STATUS_META: Record<
  ReferralInvitationItem['status'],
  { label: string; icon: typeof Check; tone: string }
> = {
  qualified: { label: 'Completada', icon: Check, tone: 'is-qualified' },
  attributed: { label: 'Pendiente', icon: Clock3, tone: 'is-pending' },
  reward_blocked: { label: 'Bloqueada', icon: AlertTriangle, tone: 'is-blocked' },
  revoked: { label: 'Revocada', icon: Ban, tone: 'is-revoked' },
}

const INVITATIONS_PAGE_SIZE = 5

export function ReferralInvitationsList({
  invitations,
  program,
  previewLimit,
}: {
  invitations: ReferralInvitationItem[]
  program: ReferralProgram
  previewLimit?: number
}) {
  const [page, setPage] = useState(1)
  const [showFullHistory, setShowFullHistory] = useState(false)
  const isCompactPreview = Boolean(previewLimit && !showFullHistory && invitations.length > previewLimit)
  const totalPages = Math.max(1, Math.ceil(invitations.length / INVITATIONS_PAGE_SIZE))
  const safePage = Math.min(page, totalPages)

  useEffect(() => {
    if (page > totalPages) setPage(totalPages)
  }, [page, totalPages])

  if (!invitations.length) return null
  const creditLabel = program === 'coach' ? 'comisiones' : 'saldo'
  const start = (safePage - 1) * INVITATIONS_PAGE_SIZE
  const visible = isCompactPreview
    ? invitations.slice(0, previewLimit)
    : invitations.slice(start, start + INVITATIONS_PAGE_SIZE)

  return (
    <div className="ref-history-wrap">
      <div className="ref-history-head">
        <h4>{isCompactPreview ? 'Últimas invitaciones' : 'Historial de invitaciones'}</h4>
        {previewLimit && invitations.length > previewLimit ? (
          <button
            type="button"
            className="ref-history-toggle"
            aria-expanded={!isCompactPreview}
            onClick={() => {
              setShowFullHistory((prev) => !prev)
              setPage(1)
            }}
          >
            {isCompactPreview ? `Ver historial completo (${invitations.length})` : `Ver solo últimas ${previewLimit}`}
          </button>
        ) : (
          <span>{invitations.length}</span>
        )}
      </div>
      <ul className="ref-history-list" aria-label="Invitaciones enviadas">
        {visible.map((item) => {
          const meta = STATUS_META[item.status] || STATUS_META.attributed
          const StatusIcon = meta.icon
          const RoleIcon = item.invited_role === 'coach' ? Briefcase : UserRound
          const dateText = formatShortDate(item.qualified_at || item.created_at)
          const prog = item.coach_progress

          return (
            <li key={item.id} className="ref-history-row">
              <div className="ref-history-person">
                <span className="ref-role-icon" aria-hidden="true">
                  <RoleIcon size={15} />
                </span>
                <div className="ref-history-copy">
                  <strong>{item.label}</strong>
                  <span className="ref-history-meta">
                    {item.invited_role === 'coach' ? 'Entrenador' : 'Cliente'}
                    {dateText ? ` · ${dateText}` : ''}
                  </span>
                  {prog && (
                    <span className="ref-coach-progress">
                      <ShieldCheck size={12} aria-hidden="true" />
                      {prog.min_sessions <= 1 && prog.min_clients <= 1
                        ? `${prog.verified ? 'Perfil verificado' : 'Pendiente de verificar'} · ${prog.valid_sessions} de 1 sesión`
                        : `${prog.verified ? 'Perfil verificado' : 'Pendiente de verificar'} · ${prog.valid_sessions} de ${prog.min_sessions} sesiones · ${prog.distinct_clients} de ${prog.min_clients} clientes`}
                    </span>
                  )}
                  {item.blocked_notice && (
                    <span className="ref-history-reason">{item.blocked_notice}</span>
                  )}
                </div>
              </div>

              <div className="ref-history-right">
                {item.status === 'qualified' && item.reward_cents > 0 && (
                  <strong className="ref-history-amount" title={`+${euroPrice.format(item.reward_cents / 100)} en ${creditLabel}`}>
                    +{euroPrice.format(item.reward_cents / 100)}
                  </strong>
                )}
                <span className={`ref-status-pill ${meta.tone}`}>
                  <StatusIcon size={12} aria-hidden="true" />
                  {meta.label}
                </span>
              </div>
            </li>
          )
        })}
      </ul>
      {!isCompactPreview && totalPages > 1 && (
        <nav className="ref-history-pagination" aria-label="Páginas de invitaciones enviadas">
          <button
            type="button"
            className="ref-page-btn"
            aria-label="Página anterior"
            disabled={safePage <= 1}
            onClick={() => setPage((current) => Math.max(1, current - 1))}
          >
            <ChevronLeft size={14} aria-hidden="true" />
          </button>
          <div className="ref-page-tabs" role="tablist" aria-label="Seleccionar página">
            {Array.from({ length: totalPages }, (_, index) => {
              const pageNum = index + 1
              const active = pageNum === safePage
              return (
                <button
                  key={pageNum}
                  type="button"
                  role="tab"
                  aria-selected={active}
                  aria-current={active ? 'page' : undefined}
                  className={`ref-page-tab${active ? ' is-active' : ''}`}
                  onClick={() => setPage(pageNum)}
                >
                  {pageNum}
                </button>
              )
            })}
          </div>
          <button
            type="button"
            className="ref-page-btn"
            aria-label="Página siguiente"
            disabled={safePage >= totalPages}
            onClick={() => setPage((current) => Math.min(totalPages, current + 1))}
          >
            <ChevronRight size={14} aria-hidden="true" />
          </button>
        </nav>
      )}
    </div>
  )
}
