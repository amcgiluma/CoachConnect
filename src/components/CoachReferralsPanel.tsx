import { useEffect, useState, type FormEvent } from 'react'
import { Link, useInRouterContext } from 'react-router-dom'
import {
  Award,
  Check,
  ChevronDown,
  Copy,
  LoaderCircle,
  Pencil,
  ReceiptText,
  RefreshCw,
  Wallet,
  X,
} from 'lucide-react'
import { IconGift, IconShare2 } from '@tabler/icons-react'
import { toast } from 'sonner'
import { euroPrice } from '../data'
import {
  buildShareUrl,
  clearReferralCache,
  formatCoachQualificationCopy,
  getCachedReferralState,
  normalizeReferralCodeForProgram,
  prefetchMyReferralState,
  REFERRAL_CODE_PREFIX,
  stripReferralPrefix,
  updateCoachCommissionCreditToggle,
  updateMyReferralCode,
  type MyReferralState,
} from '../lib/referrals'
import { getCatalogIcon } from './icons/iconCatalog'
import { PaginationBar } from './PaginationBar'
import { ReferralInvitationsList, ReferralMilestoneRail } from './ReferralProgramTrack'
import './CoachRecognitionPanel.css'
import './ClientRewards.css'
import './ReferralCodeCard.css'
import './CoachReferralsPanel.css'

function formatShortDate(iso?: string | null) {
  if (!iso) return ''
  const date = new Date(iso)
  return Number.isNaN(date.getTime())
    ? ''
    : date.toLocaleDateString('es-ES', { day: 'numeric', month: 'short' })
}

export function CoachReferralsPanel({ userId }: { userId: string }) {
  const inRouter = useInRouterContext()
  const [state, setState] = useState<MyReferralState | null>(() => getCachedReferralState(userId))
  const [failed, setFailed] = useState(false)
  const [attempt, setAttempt] = useState(0)
  const [toggling, setToggling] = useState(false)
  const [editing, setEditing] = useState(false)
  const [codeDraft, setCodeDraft] = useState(() =>
    stripReferralPrefix(
      getCachedReferralState(userId)?.coach_program?.code ?? getCachedReferralState(userId)?.code ?? '',
      'coach',
    ),
  )
  const [savingCode, setSavingCode] = useState(false)
  const [copiedCode, setCopiedCode] = useState(false)
  const [copiedLink, setCopiedLink] = useState(false)
  const [levelsExpanded, setLevelsExpanded] = useState(false)
  const [showAllCreditUses, setShowAllCreditUses] = useState(false)
  const [creditUsesPage, setCreditUsesPage] = useState(1)

  useEffect(() => {
    let active = true
    void prefetchMyReferralState(userId)
      .then((next) => {
        if (!active) return
        setState(next)
        setCodeDraft(stripReferralPrefix(next.coach_program?.code ?? next.code, 'coach'))
        setFailed(false)
      })
      .catch(() => {
        if (active) setFailed(true)
      })
    return () => { active = false }
  }, [attempt, userId])

  const reload = () => {
    clearReferralCache()
    setFailed(false)
    setAttempt((n) => n + 1)
  }

  if (!state) {
    if (failed) {
      return (
        <section className="rec-panel coach-referrals-panel">
          <h2 className="form-title">Invitaciones y comisiones</h2>
          <p className="form-error" role="alert">No se pudo cargar tu saldo de invitaciones.</p>
          <div className="rec-error-actions">
            <button type="button" className="button button-outline button-sm" onClick={reload}>
              <RefreshCw aria-hidden="true" /> Reintentar
            </button>
          </div>
        </section>
      )
    }
    return (
      <div className="rec-loading" role="status">
        <LoaderCircle className="spin" aria-hidden="true" /> Cargando invitaciones…
      </div>
    )
  }

  const coachProgram = state.coach_program
  const config = state.config
  if (!coachProgram) return null
  const activeCoachCode = coachProgram.code ?? state.code
  const qualifiedCount = coachProgram.total_qualified
  const pendingCount = coachProgram.pending_count
  const milestones = coachProgram.milestones ?? []
  const nextMilestone = milestones.find((step) => !step.reached) ?? milestones.at(-1) ?? null
  const allMilestonesReached = milestones.length > 0 && milestones.every((step) => step.reached)
  const NextMilestoneIcon = nextMilestone ? getCatalogIcon(nextMilestone.icon_key, Award) : Award
  const creditUses = coachProgram.recent_credit_uses
  const CREDIT_USES_PAGE_SIZE = 5
  const creditUsesCompact = !showAllCreditUses && creditUses.length > 3
  const safeCreditUsesPage = Math.min(creditUsesPage, Math.max(1, Math.ceil(creditUses.length / CREDIT_USES_PAGE_SIZE)))
  const visibleCreditUses = creditUsesCompact
    ? creditUses.slice(0, 3)
    : creditUses.slice((safeCreditUsesPage - 1) * CREDIT_USES_PAGE_SIZE, safeCreditUsesPage * CREDIT_USES_PAGE_SIZE)

  const LevelIcon = coachProgram.current_level
    ? getCatalogIcon(coachProgram.current_level.icon_key, Award)
    : IconGift

  const handleToggleCredit = async () => {
    const nextValue = !coachProgram.apply_commission_credit
    setToggling(true)
    try {
      const updated = await updateCoachCommissionCreditToggle(userId, nextValue)
      setState((prev) =>
        prev?.coach_program
          ? {
              ...prev,
              coach_program: {
                ...prev.coach_program,
                apply_commission_credit: updated.apply_commission_credit,
              },
            }
          : prev,
      )
      toast.success(
        updated.apply_commission_credit
          ? 'Crédito activado para próximas reservas'
          : 'Crédito pausado en próximas reservas',
      )
    } catch {
      toast.error('No se pudo actualizar esta preferencia.')
    } finally {
      setToggling(false)
    }
  }

  const copyCode = async () => {
    try {
      await navigator.clipboard.writeText(activeCoachCode)
      setCopiedCode(true)
      toast.success('Código copiado')
      window.setTimeout(() => setCopiedCode(false), 1800)
    } catch {
      toast.error('No se pudo copiar el código.')
    }
  }

  const shareCoachInviteLink = async () => {
    const link = buildShareUrl(`/entrenadores/${userId}`, activeCoachCode)
    if (typeof navigator.share === 'function') {
      try {
        await navigator.share({
          title: 'Entrena conmigo en CoachConnect',
          text: `Usa mi código ${activeCoachCode} en CoachConnect`,
          url: link,
        })
        return
      } catch (error) {
        if (error instanceof DOMException && error.name === 'AbortError') return
      }
    }
    try {
      await navigator.clipboard.writeText(link)
      setCopiedLink(true)
      toast.success('Enlace profesional copiado')
      window.setTimeout(() => setCopiedLink(false), 1800)
    } catch {
      toast.error('No se pudo copiar el enlace.')
    }
  }

  const saveCustomCode = async (event: FormEvent) => {
    event.preventDefault()
    const normalized = normalizeReferralCodeForProgram(codeDraft, 'coach')
    if (!normalized) {
      return toast.error(`Tras ${REFERRAL_CODE_PREFIX.coach}, usa entre 2 y 20 letras o números.`)
    }
    setSavingCode(true)
    try {
      const updated = await updateMyReferralCode(userId, normalized, 'coach')
      setState((prev) =>
        prev?.coach_program
          ? {
              ...prev,
              coach_program: {
                ...prev.coach_program,
                code: updated.code,
                is_custom: updated.is_custom,
              },
            }
          : prev,
      )
      setCodeDraft(stripReferralPrefix(updated.code, 'coach'))
      setEditing(false)
      toast.success('Código profesional actualizado')
    } catch (error) {
      toast.error(error instanceof Error ? error.message : 'No se pudo guardar el código.')
    } finally {
      setSavingCode(false)
    }
  }

  return (
    <section className="rec-panel coach-referrals-panel" aria-labelledby="coach-referrals-title">
      <header className="rec-head">
        <h2 id="coach-referrals-title" className="form-title">Invitaciones y comisiones</h2>
        <button
          type="button"
          className="rec-refresh-btn"
          aria-label="Actualizar invitaciones"
          onClick={reload}
        >
          <RefreshCw aria-hidden="true" />
        </button>
      </header>

      <div className="coach-ref-hero">
        <div className="coach-ref-hero-balance">
          <span className="coach-ref-balance-label">
            <Wallet size={15} aria-hidden="true" /> Crédito en comisiones
          </span>
          <strong className="coach-ref-balance-figure">
            {euroPrice.format(coachProgram.commission_credit_balance_cents / 100)}
          </strong>
          <div className="coach-ref-balance-meta">
            <span>Acumulado: {euroPrice.format(coachProgram.commission_credit_earned_cents / 100)}</span>
            {coachProgram.commission_credit_used_cents > 0 && (
              <span>Aplicado: {euroPrice.format(coachProgram.commission_credit_used_cents / 100)}</span>
            )}
          </div>
        </div>

        <div className="coach-ref-hero-side">
          <div className="coach-ref-level-chip">
            <span className="coach-ref-level-icon" aria-hidden="true">
              <LevelIcon size={18} />
            </span>
            <div>
              <strong>{coachProgram.current_level?.label || 'Sin nivel'}</strong>
              <span>
                {coachProgram.total_qualified} {coachProgram.total_qualified === 1 ? 'invitación' : 'invitaciones'}
                {coachProgram.total_qualified > 0
                  ? ` (${coachProgram.clients_invited} clientes, ${coachProgram.coaches_invited} entrenadores)`
                  : ''}
              </span>
            </div>
          </div>

          <div className="coach-ref-toggle-row">
            <span id="coach-credit-toggle-label">Usar en próximas reservas</span>
            <button
              type="button"
              role="switch"
              aria-checked={coachProgram.apply_commission_credit}
              aria-labelledby="coach-credit-toggle-label"
              className={`coach-ref-switch${coachProgram.apply_commission_credit ? ' is-on' : ''}`}
              disabled={toggling}
              onClick={handleToggleCredit}
            >
              <span className="coach-ref-switch-thumb" aria-hidden="true" />
              <span className="coach-ref-switch-text">
                {coachProgram.apply_commission_credit ? 'Activo' : 'En pausa'}
              </span>
            </button>
          </div>
        </div>
      </div>

      <div className="referral-card" aria-labelledby="coach-referral-card-title">
        <div className="referral-card-hero">
          <div className="referral-card-title">
            <span className="referral-card-icon" aria-hidden="true">
              <IconGift size={18} stroke={1.9} />
            </span>
            <div>
              <h3 id="coach-referral-card-title">Código de entrenador</h3>
              <p className="referral-card-explain">
                Acumula crédito para reducir comisiones. Si invitas como cliente, tienes otro código en{' '}
                {inRouter ? (
                  <Link className="referral-cross-link" to="/cuenta/invitaciones">
                    Invitaciones de cliente
                  </Link>
                ) : (
                  <a className="referral-cross-link" href="/cuenta/invitaciones">
                    Invitaciones de cliente
                  </a>
                )}
                .
              </p>
            </div>
          </div>

          <button
            type="button"
            className="referral-primary-share"
            onClick={shareCoachInviteLink}
          >
            {copiedLink ? <Check size={16} aria-hidden="true" /> : <IconShare2 size={16} stroke={1.9} aria-hidden="true" />}
            <span>{copiedLink ? 'Enlace copiado' : 'Compartir enlace'}</span>
          </button>
        </div>

        <div className="referral-code-bar">
          {!editing ? (
            <>
              <div className="referral-code-group">
                <span className="referral-code-label">Tu código</span>
                <code className="referral-code-pill">{activeCoachCode}</code>
                <button
                  type="button"
                  className="referral-icon-btn"
                  onClick={copyCode}
                  aria-label="Copiar código"
                  title="Copiar código"
                >
                  {copiedCode ? <Check size={15} aria-hidden="true" /> : <Copy size={15} aria-hidden="true" />}
                </button>
              </div>
              <button
                type="button"
                className="referral-secondary-edit"
                onClick={() => { setCodeDraft(stripReferralPrefix(activeCoachCode, 'coach')); setEditing(true) }}
              >
                <Pencil size={13} aria-hidden="true" />
                <span>Personalizar código</span>
              </button>
            </>
          ) : (
            <form className="referral-edit-form" onSubmit={saveCustomCode}>
              <span className="referral-prefix-field">
                <span className="referral-prefix-tag" aria-hidden="true">{REFERRAL_CODE_PREFIX.coach}</span>
                <input
                  aria-label="Nuevo código profesional"
                  value={codeDraft}
                  onChange={(event) => setCodeDraft(stripReferralPrefix(event.target.value, 'coach'))}
                  maxLength={20}
                  autoFocus
                  placeholder="MARCOS"
                />
              </span>
              <button type="submit" className="referral-share-cta" disabled={savingCode}>
                {savingCode ? <LoaderCircle size={14} className="spin" aria-hidden="true" /> : <Check size={15} aria-hidden="true" />}
                <span>Guardar</span>
              </button>
              <button
                type="button"
                className="referral-icon-btn"
                onClick={() => setEditing(false)}
                aria-label="Cancelar edición"
              >
                <X size={15} aria-hidden="true" />
              </button>
            </form>
          )}
        </div>

        {config && (
          <div className="ref-figures-grid" aria-label="Recompensas por invitación profesional">
            <div className="ref-figure-card">
              <strong className="ref-figure-value">+{euroPrice.format(config.coach_to_client_referrer_cents / 100)}</strong>
              <span className="ref-figure-title">Por cada cliente</span>
              <p className="ref-figure-copy">
                En comisiones para ti y +{euroPrice.format(config.coach_to_client_invited_cents / 100)} de saldo para él cuando complete su primera sesión pagada.
              </p>
            </div>
            <div className="ref-figure-card">
              <strong className="ref-figure-value">+{euroPrice.format(config.coach_to_coach_referrer_cents / 100)}</strong>
              <span className="ref-figure-title">Por cada entrenador</span>
              <p className="ref-figure-copy">
                {config.coach_to_coach_referrer_cents === config.coach_to_coach_invited_cents
                  ? 'En comisiones para cada uno. '
                  : `En comisiones para ti y +${euroPrice.format(config.coach_to_coach_invited_cents / 100)} para él. `}
                {formatCoachQualificationCopy(config.coach_qualifying_min_sessions, config.coach_qualifying_min_clients)}
              </p>
            </div>
          </div>
        )}

        <dl className="ref-stats-summary" aria-label="Resumen de tus invitaciones profesionales">
          <div>
            <dt>Completadas</dt>
            <dd>{qualifiedCount}</dd>
          </div>
          <div>
            <dt>Pendientes</dt>
            <dd>{pendingCount}</dd>
          </div>
          <div>
            <dt>Crédito ganado</dt>
            <dd>{euroPrice.format(coachProgram.commission_credit_earned_cents / 100)}</dd>
          </div>
        </dl>

        {nextMilestone && (
          <div className="ref-next-milestone-wrap">
            <div className="ref-next-milestone">
              <div className="ref-next-milestone-info">
                <span className="ref-next-milestone-icon" aria-hidden="true">
                  <NextMilestoneIcon size={18} />
                </span>
                <div className="ref-next-milestone-copy">
                  <span className="ref-next-milestone-kicker">
                    {allMilestonesReached ? 'Nivel máximo alcanzado' : 'Próximo hito'}
                  </span>
                  <strong>
                    {nextMilestone.label}
                    {nextMilestone.credit_cents > 0 && ` · +${euroPrice.format(nextMilestone.credit_cents / 100)} en comisiones`}
                  </strong>
                  {nextMilestone.benefit && <p>{nextMilestone.benefit}</p>}
                </div>
              </div>

              <div className="ref-next-milestone-right">
                {!allMilestonesReached && (
                  <span className="ref-next-milestone-progress">
                    {Math.min(qualifiedCount, nextMilestone.threshold)} / {nextMilestone.threshold}{' '}
                    {nextMilestone.threshold === 1 ? 'invitación' : 'invitaciones'}
                  </span>
                )}
                <button
                  type="button"
                  className="ref-levels-toggle"
                  aria-expanded={levelsExpanded}
                  onClick={() => setLevelsExpanded((prev) => !prev)}
                >
                  <span>{levelsExpanded ? 'Ocultar niveles' : `Ver los ${milestones.length} niveles`}</span>
                  <ChevronDown className={levelsExpanded ? 'is-open' : undefined} size={15} aria-hidden="true" />
                </button>
              </div>
            </div>

            {!allMilestonesReached && (
              <div className="ref-next-bar" aria-hidden="true">
                <span style={{ width: `${Math.min(100, Math.round((qualifiedCount / Math.max(1, nextMilestone.threshold)) * 100))}%` }} />
              </div>
            )}

            {levelsExpanded && (
              <ReferralMilestoneRail
                program="coach"
                totalQualified={coachProgram.total_qualified}
                clientsInvited={coachProgram.clients_invited}
                coachesInvited={coachProgram.coaches_invited}
                milestones={coachProgram.milestones}
                hideHeaderCounter
              />
            )}
          </div>
        )}

        <ReferralInvitationsList
          invitations={coachProgram.invitations}
          program="coach"
          previewLimit={3}
        />

        {creditUses.length > 0 && (
          <div className="ref-history-wrap">
            <div className="ref-history-head">
              <h4>{creditUsesCompact ? 'Últimos créditos aplicados' : 'Crédito aplicado en reservas'}</h4>
              {creditUses.length > 3 ? (
                <button
                  type="button"
                  className="ref-history-toggle"
                  aria-expanded={!creditUsesCompact}
                  onClick={() => {
                    setShowAllCreditUses((prev) => !prev)
                    setCreditUsesPage(1)
                  }}
                >
                  {creditUsesCompact ? `Ver historial completo (${creditUses.length})` : 'Ver solo últimas 3'}
                </button>
              ) : (
                <span>{creditUses.length}</span>
              )}
            </div>
            <ul className="ref-history-list" aria-label="Reservas con crédito en comisiones">
              {visibleCreditUses.map((item) => (
                <li key={item.payment_id} className="ref-history-row">
                  <div className="ref-history-person">
                    <span className="ref-role-icon" aria-hidden="true">
                      <ReceiptText size={15} />
                    </span>
                    <div className="ref-history-copy">
                      <strong>{item.package_id ? 'Bono de sesiones' : 'Sesión reservada'}</strong>
                      <span className="ref-history-meta">{formatShortDate(item.created_at)}</span>
                    </div>
                  </div>
                  <strong className="ref-history-amount">
                    -{euroPrice.format(item.credit_cents / 100)} comisión
                  </strong>
                </li>
              ))}
            </ul>
            {!creditUsesCompact && (
              <PaginationBar
                page={safeCreditUsesPage}
                totalItems={creditUses.length}
                pageSize={CREDIT_USES_PAGE_SIZE}
                onPageChange={setCreditUsesPage}
                ariaLabel="Paginación de créditos aplicados"
                itemLabel="movimientos"
              />
            )}
          </div>
        )}
      </div>
    </section>
  )
}
