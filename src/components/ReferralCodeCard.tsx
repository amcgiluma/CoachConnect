import { useEffect, useState, type FormEvent } from 'react'
import { AlertTriangle, Briefcase, Check, Copy, LoaderCircle, Pencil, Users, X } from 'lucide-react'
import { IconGift, IconShare2 } from '@tabler/icons-react'
import { toast } from 'sonner'
import { euroPrice } from '../data'
import {
  buildShareUrl,
  claimReferralCode,
  emitReferralClaimed,
  getCachedReferralState,
  normalizeReferralCodeInput,
  prefetchMyReferralState,
  updateMyReferralCode,
  type MyReferralState,
} from '../lib/referrals'
import { ReferralInvitationsList, ReferralMilestoneRail } from './ReferralProgramTrack'
import './ReferralCodeCard.css'

export function ReferralCodeCard({ userId }: { userId: string }) {
  const initialCached = getCachedReferralState(userId)
  const [state, setState] = useState<MyReferralState | null>(() => initialCached)
  const [settled, setSettled] = useState(() => Boolean(initialCached))
  const [editing, setEditing] = useState(false)
  const [codeDraft, setCodeDraft] = useState(() => initialCached?.code ?? '')
  const [savingCode, setSavingCode] = useState(false)
  const [copiedCode, setCopiedCode] = useState(false)
  const [copiedLink, setCopiedLink] = useState(false)
  const [manualOpen, setManualOpen] = useState(false)
  const [manualCode, setManualCode] = useState('')
  const [applyingManual, setApplyingManual] = useState(false)

  useEffect(() => {
    let active = true
    void prefetchMyReferralState(userId)
      .then((next) => {
        if (!active) return
        setState(next)
        setCodeDraft(next?.code ?? '')
        setSettled(true)
      })
      .catch(() => {
        if (active) setSettled(true)
      })
    return () => { active = false }
  }, [userId])

  if (!state || typeof state.code !== 'string') {
    if (settled) return null
    return (
      <section className="referral-card is-loading" aria-busy="true" aria-label="Cargando tu código de invitación">
        <div className="referral-card-main">
          <div className="referral-card-title">
            <span className="referral-card-icon" aria-hidden="true">
              <IconGift size={18} stroke={1.9} />
            </span>
            <div>
              <h3>Tu código de invitación</h3>
            </div>
          </div>
          <div className="referral-code-controls" aria-hidden="true">
            <span className="referral-skeleton-pill" />
            <span className="referral-skeleton-cta" />
          </div>
        </div>
      </section>
    )
  }

  const clientProgram = state.client_program
  const totalInvited = clientProgram ? clientProgram.total_invited : (state.summary?.total_invited ?? 0)
  const qualifiedCount = clientProgram ? clientProgram.total_qualified : (state.summary?.qualified_count ?? 0)
  const config = state.config

  const copyCode = async () => {
    try {
      await navigator.clipboard.writeText(state.code)
      setCopiedCode(true)
      toast.success('Código copiado')
      window.setTimeout(() => setCopiedCode(false), 1800)
    } catch {
      toast.error('No se pudo copiar el código.')
    }
  }

  const copyInviteLink = async () => {
    try {
      const link = buildShareUrl('/', state.code, undefined, 'client')
      await navigator.clipboard.writeText(link)
      setCopiedLink(true)
      toast.success('Enlace de invitación copiado')
      window.setTimeout(() => setCopiedLink(false), 1800)
    } catch {
      toast.error('No se pudo copiar el enlace.')
    }
  }

  const saveCustomCode = async (event: FormEvent) => {
    event.preventDefault()
    const normalized = normalizeReferralCodeInput(codeDraft)
    if (!normalized) {
      return toast.error('Usa entre 4 y 24 letras o números.')
    }
    setSavingCode(true)
    try {
      const updated = await updateMyReferralCode(userId, normalized)
      setState((prev) => (prev ? { ...prev, code: updated.code, is_custom: updated.is_custom } : prev))
      setCodeDraft(updated.code)
      setEditing(false)
      toast.success('Código actualizado')
    } catch (error) {
      toast.error(error instanceof Error ? error.message : 'No se pudo guardar el código.')
    } finally {
      setSavingCode(false)
    }
  }

  const submitManualCode = async (event: FormEvent) => {
    event.preventDefault()
    const normalized = normalizeReferralCodeInput(manualCode)
    if (!normalized) {
      return toast.error('Introduce un código válido.')
    }
    setApplyingManual(true)
    try {
      const result = await claimReferralCode(
        {
          code: normalized,
          source: 'manual',
          capturedAt: new Date().toISOString(),
          landingPath: '/cuenta/recompensas',
          landingKind: 'generic',
        },
        { postSignupManual: true },
      )
      setState((prev) => (prev ? { ...prev, attribution: result.attribution, can_apply_manual_code: false } : prev))
      setManualOpen(false)
      setManualCode('')
      if (!result.already_attributed && result.attribution?.referral_code_used) {
        emitReferralClaimed(result.attribution.referral_code_used)
      } else {
        toast.success(`Código ${result.attribution.referral_code_used} aplicado`)
      }
    } catch (error) {
      toast.error(error instanceof Error ? error.message : 'No se pudo aplicar el código.')
    } finally {
      setApplyingManual(false)
    }
  }

  return (
    <section className="referral-card" aria-labelledby="referral-card-title">
      <div className="referral-card-main">
        <div className="referral-card-title">
          <span className="referral-card-icon" aria-hidden="true">
            <IconGift size={18} stroke={1.9} />
          </span>
          <div>
            <h3 id="referral-card-title">Tu código de invitación</h3>
            {totalInvited > 0 && (
              <span className="referral-card-count">
                {qualifiedCount} {qualifiedCount === 1 ? 'invitación completada' : 'invitaciones completadas'}
              </span>
            )}
          </div>
        </div>

        {!editing ? (
          <div className="referral-code-controls">
            <code className="referral-code-pill">{state.code}</code>
            <button
              type="button"
              className="referral-icon-btn"
              onClick={copyCode}
              aria-label="Copiar código"
              title="Copiar código"
            >
              {copiedCode ? <Check size={15} aria-hidden="true" /> : <Copy size={15} aria-hidden="true" />}
            </button>
            <button
              type="button"
              className="referral-icon-btn"
              onClick={() => { setCodeDraft(state.code); setEditing(true) }}
              aria-label="Personalizar código"
              title="Personalizar código"
            >
              <Pencil size={15} aria-hidden="true" />
            </button>
            <button
              type="button"
              className="referral-share-cta"
              onClick={copyInviteLink}
            >
              {copiedLink ? <Check size={15} aria-hidden="true" /> : <IconShare2 size={15} stroke={1.9} aria-hidden="true" />}
              <span>{copiedLink ? 'Copiado' : 'Compartir enlace'}</span>
            </button>
          </div>
        ) : (
          <form className="referral-edit-form" onSubmit={saveCustomCode}>
            <input
              aria-label="Nuevo código de invitación"
              value={codeDraft}
              onChange={(event) => setCodeDraft(event.target.value.toUpperCase())}
              maxLength={24}
              autoFocus
              placeholder="Ej. ANA-2026"
            />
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
        <div className="ref-offers-strip" aria-label="Recompensas por invitación">
          <div className="ref-offer-chip">
            <span className="ref-offer-icon" aria-hidden="true">
              <Users size={15} />
            </span>
            <div className="ref-offer-copy">
              <strong>
                Invita a un amigo:{' '}
                {config.client_to_client_referrer_cents === config.client_to_client_invited_cents
                  ? `+${euroPrice.format(config.client_to_client_referrer_cents / 100)} de saldo para cada uno`
                  : `+${euroPrice.format(config.client_to_client_referrer_cents / 100)} para ti y +${euroPrice.format(config.client_to_client_invited_cents / 100)} para él`}
              </strong>
              <span>Cuando complete su primera sesión pagada.</span>
            </div>
          </div>

          <div className="ref-offer-chip">
            <span className="ref-offer-icon" aria-hidden="true">
              <Briefcase size={15} />
            </span>
            <div className="ref-offer-copy">
              <strong>
                Invita a un entrenador: +{euroPrice.format(config.client_to_coach_referrer_cents / 100)} de saldo para ti y +{euroPrice.format(config.client_to_coach_invited_cents / 100)} en comisiones para él
              </strong>
              <span>
                Cuando verifique su perfil e imparta {config.coach_qualifying_min_sessions} sesiones a {config.coach_qualifying_min_clients} clientes distintos.
              </span>
            </div>
          </div>
        </div>
      )}

      {state.attribution?.blocked_notice && (
        <div className="referral-notice is-warning" role="status">
          <AlertTriangle size={16} aria-hidden="true" />
          <span>{state.attribution.blocked_notice}</span>
        </div>
      )}

      {!state.attribution?.blocked_notice && state.attribution && (
        <p className="referral-attributed-note">
          Invitado con <strong>{state.attribution.referral_code_used}</strong>
        </p>
      )}

      {state.can_apply_manual_code && (
        <div className="referral-manual-wrap">
          {!manualOpen ? (
            <button type="button" className="referral-manual-trigger" onClick={() => setManualOpen(true)}>
              ¿Te invitó alguien? Añadir código
            </button>
          ) : (
            <form className="referral-manual-form" onSubmit={submitManualCode}>
              <input
                aria-label="Código de quien te invitó"
                value={manualCode}
                onChange={(event) => setManualCode(event.target.value.toUpperCase())}
                maxLength={24}
                placeholder="Ej. ANA-2026"
                autoFocus
              />
              <button type="submit" className="referral-share-cta" disabled={applyingManual}>
                {applyingManual ? <LoaderCircle size={14} className="spin" aria-hidden="true" /> : 'Aplicar'}
              </button>
              <button
                type="button"
                className="referral-icon-btn"
                onClick={() => setManualOpen(false)}
                aria-label="Cerrar"
              >
                <X size={15} aria-hidden="true" />
              </button>
            </form>
          )}
        </div>
      )}

      {clientProgram && clientProgram.milestones.length > 0 && (
        <ReferralMilestoneRail
          program="client"
          totalQualified={clientProgram.total_qualified}
          clientsInvited={clientProgram.clients_invited}
          coachesInvited={clientProgram.coaches_invited}
          milestones={clientProgram.milestones}
        />
      )}

      {clientProgram && (
        <ReferralInvitationsList invitations={clientProgram.invitations} program="client" />
      )}
    </section>
  )
}
