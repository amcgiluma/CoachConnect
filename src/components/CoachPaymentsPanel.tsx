import { useEffect, useState } from 'react'
import {
  ArrowRight,
  Check,
  CreditCard,
  Percent,
  ReceiptText,
  RefreshCw,
  Wallet,
} from 'lucide-react'
import { toast } from 'sonner'
import { euroPrice } from '../data'
import { api } from '../lib/api'
import {
  clearReferralCache,
  getCachedReferralState,
  prefetchMyReferralState,
  updateCoachCommissionCreditToggle,
  type MyReferralState,
} from '../lib/referrals'
import { PaginationBar } from './PaginationBar'
import type { ProTabsStore } from './useProTabsStore'

export type CoachPaymentsSubtab = 'income' | 'commissions' | 'credit' | 'payout'

export type PaymentBookingSummary = {
  id: string
  starts_at: string
  status: string
  amount_cents: number
  platform_fee_cents?: number | null
  coach_services?: { name?: string | null } | null
  profiles?: { display_name?: string | null } | null
  payments?: {
    promo_credit_cents?: number | null
    coach_commission_credit_cents?: number | null
    settlement_mode?: string | null
    transfer_status?: string | null
  } | null
}

const BOOKING_STATUS_LABELS: Record<string, string> = {
  confirmed: 'Confirmada',
  completed: 'Completada',
  pending_payment: 'Pago pendiente',
  awaiting_coach: 'Pendiente de aprobación',
  disputed: 'En revisión',
  refunded: 'Reembolsada',
  cancelled: 'Cancelada',
}

const PAGE_SIZE = 5
const STANDARD_FEE_RATE = 0.15

export function CoachPaymentsPanel({
  subtab,
  userId,
  bookings,
  store,
  onOpenTab,
}: {
  subtab: CoachPaymentsSubtab
  userId: string
  bookings: PaymentBookingSummary[]
  store: ProTabsStore
  onOpenTab: (tab: string) => void
}) {
  const [referralState, setReferralState] = useState<MyReferralState | null>(() => getCachedReferralState(userId))
  const [toggling, setToggling] = useState(false)
  const [loadingCredit, setLoadingCredit] = useState(false)
  const [incomePage, setIncomePage] = useState(1)
  const [commissionPage, setCommissionPage] = useState(1)
  const [creditPage, setCreditPage] = useState(1)
  const status = store.integrations

  useEffect(() => {
    void store.loadIntegrations()
  }, [store])

  useEffect(() => {
    if (subtab !== 'credit' && subtab !== 'commissions') return
    let active = true
    setLoadingCredit(true)
    void prefetchMyReferralState(userId)
      .then((next) => {
        if (active) setReferralState(next)
      })
      .catch(() => undefined)
      .finally(() => {
        if (active) setLoadingCredit(false)
      })
    return () => { active = false }
  }, [subtab, userId])

  const paidBookings = bookings
    .filter((item) => ['confirmed', 'completed', 'refunded'].includes(item.status) && item.amount_cents > 0)
    .sort((a, b) => new Date(b.starts_at).getTime() - new Date(a.starts_at).getTime())

  const settledBookings = paidBookings.filter((item) => ['confirmed', 'completed'].includes(item.status))
  const grossCents = settledBookings.reduce((sum, item) => sum + item.amount_cents, 0)
  const feesCents = settledBookings.reduce(
    (sum, item) => sum + (item.platform_fee_cents ?? Math.round(item.amount_cents * STANDARD_FEE_RATE)),
    0,
  )
  const creditAppliedCents = settledBookings.reduce(
    (sum, item) => sum + (item.payments?.coach_commission_credit_cents || 0),
    0,
  )
  const tierSavingsCents = settledBookings.reduce((sum, item) => {
    const standardFee = Math.round(item.amount_cents * STANDARD_FEE_RATE)
    const appliedFee = item.platform_fee_cents ?? standardFee
    return sum + Math.max(0, standardFee - appliedFee)
  }, 0)
  const totalCoachSavedCents = creditAppliedCents + tierSavingsCents
  const clientSavedCents = settledBookings.reduce(
    (sum, item) => sum + (item.payments?.promo_credit_cents || 0),
    0,
  )
  const effectiveFeesCents = Math.max(0, feesCents - creditAppliedCents)
  const netCents = Math.max(0, grossCents - effectiveFeesCents)

  const coachProgram = referralState?.coach_program ?? null

  const toggleAutoCredit = async () => {
    if (!coachProgram || toggling) return
    setToggling(true)
    try {
      const updated = await updateCoachCommissionCreditToggle(userId, !coachProgram.apply_commission_credit)
      clearReferralCache()
      setReferralState((current) =>
        current && current.coach_program
          ? {
              ...current,
              coach_program: {
                ...current.coach_program,
                apply_commission_credit: updated.apply_commission_credit,
              },
            }
          : current,
      )
      toast.success(
        updated.apply_commission_credit
          ? 'Tu crédito se aplicará automáticamente a tus comisiones.'
          : 'Has pausado la aplicación automática de tu crédito en comisiones.',
      )
    } catch (error) {
      toast.error(error instanceof Error ? error.message : 'No se pudo actualizar la preferencia')
    } finally {
      setToggling(false)
    }
  }

  const openStripeConnect = async () => {
    try {
      const result = await api<{ url: string }>('/api/v1/stripe/connect', { method: 'POST' })
      window.location.assign(result.url)
    } catch (error) {
      toast.error(error instanceof Error ? error.message : 'No se pudo conectar Stripe')
    }
  }

  if (subtab === 'income') {
    const safeIncomePage = Math.min(incomePage, Math.max(1, Math.ceil(paidBookings.length / PAGE_SIZE)))
    const visibleIncome = paidBookings.slice((safeIncomePage - 1) * PAGE_SIZE, safeIncomePage * PAGE_SIZE)

    return (
      <section className="pro-payments-section">
        <header className="pro-section-intro">
          <h2 className="form-title">Ingresos</h2>
          <p className="form-intro">Resumen de ganancias generadas por tus sesiones confirmadas y completadas.</p>
        </header>
        <div className="pro-kpi-grid">
          <div className="pro-kpi-card">
            <span>Ingresos netos estimados</span>
            <strong>{euroPrice.format(netCents / 100)}</strong>
            <small>Después de comisión y créditos</small>
          </div>
          <div className="pro-kpi-card">
            <span>Volumen bruto</span>
            <strong>{euroPrice.format(grossCents / 100)}</strong>
            <small>{settledBookings.length} {settledBookings.length === 1 ? 'sesión cobrada' : 'sesiones cobradas'}</small>
          </div>
          <div className="pro-kpi-card">
            <span>Comisión de plataforma</span>
            <strong>{euroPrice.format(effectiveFeesCents / 100)}</strong>
            <small>{creditAppliedCents > 0 ? `${euroPrice.format(creditAppliedCents / 100)} cubiertos con crédito` : 'Tarifa aplicada a tus reservas'}</small>
          </div>
        </div>

        <div className="pro-payments-card">
          <div className="pro-payments-card-head">
            <h3>Movimientos recientes</h3>
            <button type="button" className="text-button visible-text-button" onClick={() => onOpenTab('integrations')}>
              Gestionar cuenta de cobro <ArrowRight aria-hidden="true" />
            </button>
          </div>
          {!paidBookings.length ? (
            <p className="pro-payments-empty">Todavía no tienes cobros registrados. Aparecerán aquí cuando se confirmen tus reservas.</p>
          ) : (
            <>
              <ul className="pro-payments-list">
                {visibleIncome.map((item) => {
                  const fee = item.platform_fee_cents ?? Math.round(item.amount_cents * STANDARD_FEE_RATE)
                  const net = Math.max(0, item.amount_cents - fee + (item.payments?.coach_commission_credit_cents || 0))
                  const refunded = item.status === 'refunded'
                  return (
                    <li key={item.id}>
                      <div>
                        <strong>{item.coach_services?.name || 'Entrenamiento'}</strong>
                        <small>
                          {item.profiles?.display_name || 'Cliente'} · {new Date(item.starts_at).toLocaleDateString('es-ES', { day: 'numeric', month: 'short', year: 'numeric' })}
                        </small>
                      </div>
                      <div className="pro-payments-amount">
                        <span className={`booking-state-pill tone-${refunded ? 'danger' : item.status === 'confirmed' ? 'success' : 'neutral'}`}>
                          {BOOKING_STATUS_LABELS[item.status] || item.status}
                        </span>
                        <strong className={refunded ? '' : 'pro-commission-gain'}>
                          {refunded ? `-${euroPrice.format(item.amount_cents / 100)}` : `+${euroPrice.format(net / 100)}`}
                        </strong>
                      </div>
                    </li>
                  )
                })}
              </ul>
              <PaginationBar
                page={safeIncomePage}
                totalItems={paidBookings.length}
                pageSize={PAGE_SIZE}
                onPageChange={setIncomePage}
                ariaLabel="Paginación de ingresos"
                itemLabel="movimientos"
              />
            </>
          )}
        </div>
      </section>
    )
  }

  if (subtab === 'commissions') {
    const safeCommPage = Math.min(commissionPage, Math.max(1, Math.ceil(settledBookings.length / PAGE_SIZE)))
    const visibleCommissions = settledBookings.slice((safeCommPage - 1) * PAGE_SIZE, safeCommPage * PAGE_SIZE)

    return (
      <section className="pro-payments-section">
        <header className="pro-section-intro">
          <h2 className="form-title">Comisiones y ganancias</h2>
          <p className="form-intro">Lo que ganas en cada entrenamiento, la comisión exacta aplicada y lo que ahorráis tú y tus clientes.</p>
        </header>
        <div className="pro-kpi-grid">
          <div className="pro-kpi-card">
            <span>Tu ganancia neta</span>
            <strong className="pro-commission-gain">+{euroPrice.format(netCents / 100)}</strong>
            <small>De {euroPrice.format(grossCents / 100)} facturados en {settledBookings.length} {settledBookings.length === 1 ? 'sesión' : 'sesiones'}</small>
          </div>
          <div className="pro-kpi-card">
            <span>Tu ahorro en comisiones</span>
            <strong>{euroPrice.format(totalCoachSavedCents / 100)}</strong>
            <small>
              {clientSavedCents > 0
                ? `Y tus clientes ahorraron ${euroPrice.format(clientSavedCents / 100)}`
                : 'Entre nivel de reconocimiento y créditos'}
            </small>
          </div>
          <div className="pro-kpi-card">
            <span>Comisión de plataforma</span>
            <strong>{euroPrice.format(effectiveFeesCents / 100)}</strong>
            <small>
              {grossCents > 0
                ? `Media efectiva del ${Math.round((effectiveFeesCents / grossCents) * 100)} %`
                : 'Sin sesiones cobradas aún'}
            </small>
          </div>
        </div>
        <div className="pro-payments-card">
          <div className="pro-payments-card-head">
            <h3><Percent aria-hidden="true" /> Desglose por sesión</h3>
            <button type="button" className="text-button visible-text-button" onClick={() => onOpenTab('payments_credit')}>
              Ver mi crédito <ArrowRight aria-hidden="true" />
            </button>
          </div>
          {!settledBookings.length ? (
            <p className="pro-payments-empty">Aún no hay sesiones cobradas con comisión registrada.</p>
          ) : (
            <>
              <ul className="pro-payments-list">
                {visibleCommissions.map((item) => {
                  const standardFee = Math.round(item.amount_cents * STANDARD_FEE_RATE)
                  const baseFee = item.platform_fee_cents ?? standardFee
                  const creditSaved = item.payments?.coach_commission_credit_cents || 0
                  const effectiveFee = Math.max(0, baseFee - creditSaved)
                  const tierSaved = Math.max(0, standardFee - baseFee)
                  const coachSaved = creditSaved + tierSaved
                  const clientSaved = item.payments?.promo_credit_cents || 0
                  const net = Math.max(0, item.amount_cents - effectiveFee)
                  const feePct = item.amount_cents > 0 ? Math.round((effectiveFee / item.amount_cents) * 100) : 0

                  return (
                    <li key={item.id}>
                      <div className="pro-commission-row-copy">
                        <strong>{item.coach_services?.name || 'Entrenamiento'}</strong>
                        <small>
                          Precio {euroPrice.format(item.amount_cents / 100)} · Comisión {euroPrice.format(effectiveFee / 100)} ({feePct} %) · {new Date(item.starts_at).toLocaleDateString('es-ES', { day: 'numeric', month: 'short' })}
                        </small>
                        {(coachSaved > 0 || clientSaved > 0) && (
                          <div className="pro-commission-savings">
                            {coachSaved > 0 && (
                              <span className="booking-state-pill tone-success">
                                Ahorro tuyo: +{euroPrice.format(coachSaved / 100)}
                              </span>
                            )}
                            {clientSaved > 0 && (
                              <span className="booking-state-pill tone-neutral">
                                Ahorro cliente: {euroPrice.format(clientSaved / 100)}
                              </span>
                            )}
                          </div>
                        )}
                      </div>
                      <div className="pro-payments-amount pro-commission-net-col">
                        <strong className="pro-commission-gain">+{euroPrice.format(net / 100)}</strong>
                        <small>Tu ganancia</small>
                      </div>
                    </li>
                  )
                })}
              </ul>
              <PaginationBar
                page={safeCommPage}
                totalItems={settledBookings.length}
                pageSize={PAGE_SIZE}
                onPageChange={setCommissionPage}
                ariaLabel="Paginación de comisiones"
                itemLabel="sesiones"
              />
            </>
          )}
        </div>
      </section>
    )
  }

  if (subtab === 'credit') {
    const availableCents = coachProgram?.commission_credit_balance_cents ?? 0
    const earnedCents = coachProgram?.commission_credit_earned_cents ?? 0
    const uses = coachProgram?.recent_credit_uses ?? []
    const safeCreditPage = Math.min(creditPage, Math.max(1, Math.ceil(uses.length / PAGE_SIZE)))
    const visibleUses = uses.slice((safeCreditPage - 1) * PAGE_SIZE, safeCreditPage * PAGE_SIZE)

    return (
      <section className="pro-payments-section">
        <header className="pro-section-intro">
          <h2 className="form-title">Crédito en comisiones</h2>
          <p className="form-intro">Saldo acumulado con invitaciones y recompensas para cubrir comisiones de tus futuras reservas.</p>
        </header>
        <div className="pro-kpi-grid">
          <div className="pro-kpi-card">
            <span>Crédito disponible</span>
            <strong>{euroPrice.format(availableCents / 100)}</strong>
            <small>{loadingCredit && !coachProgram ? 'Consultando saldo…' : 'Listo para descontar en comisiones'}</small>
          </div>
          <div className="pro-kpi-card">
            <span>Acumulado histórico</span>
            <strong>{euroPrice.format(earnedCents / 100)}</strong>
            <small>Total ganado en tu cuenta profesional</small>
          </div>
          <div className="pro-kpi-card">
            <span>Aplicación automática</span>
            <strong>{coachProgram?.apply_commission_credit ? 'Activada' : 'Pausada'}</strong>
            <small>Se aplica automáticamente al cobrar cada reserva</small>
          </div>
        </div>
        <div className="pro-payments-card">
          <div className="pro-payments-card-head">
            <h3><Wallet aria-hidden="true" /> Uso del crédito</h3>
            <div className="pro-payments-inline-actions">
              {coachProgram && (
                <button type="button" className="login-button" disabled={toggling} onClick={() => void toggleAutoCredit()}>
                  {toggling ? <RefreshCw className="spin" aria-hidden="true" /> : <Check aria-hidden="true" />}
                  {coachProgram.apply_commission_credit ? 'Pausar aplicación automática' : 'Activar aplicación automática'}
                </button>
              )}
              <button type="button" className="text-button visible-text-button" onClick={() => onOpenTab('referrals')}>
                Ganar más crédito <ArrowRight aria-hidden="true" />
              </button>
            </div>
          </div>
          {!uses.length ? (
            <p className="pro-payments-empty">Todavía no se ha aplicado crédito a ninguna reserva. Puedes conseguir crédito invitando a clientes o entrenadores.</p>
          ) : (
            <>
              <ul className="pro-payments-list">
                {visibleUses.map((entry) => (
                  <li key={entry.payment_id}>
                    <div>
                      <strong><ReceiptText aria-hidden="true" /> Ahorro aplicado en comisión</strong>
                      <small>{new Date(entry.created_at).toLocaleDateString('es-ES', { day: 'numeric', month: 'short', year: 'numeric' })}</small>
                    </div>
                    <div className="pro-payments-amount">
                      <strong className="pro-commission-gain">+{euroPrice.format(Math.abs(entry.credit_cents) / 100)}</strong>
                    </div>
                  </li>
                ))}
              </ul>
              <PaginationBar
                page={safeCreditPage}
                totalItems={uses.length}
                pageSize={PAGE_SIZE}
                onPageChange={setCreditPage}
                ariaLabel="Paginación de uso de crédito"
                itemLabel="movimientos"
              />
            </>
          )}
        </div>
      </section>
    )
  }

  const stripeLabel = status.stripe
    ? 'Cuenta activa · Abrir panel de Stripe'
    : status.stripe_status === 'pending'
      ? `Completa la verificación${status.stripe_requirements_due ? ` (${status.stripe_requirements_due} datos pendientes)` : ''}`
      : status.stripe_status === 'unavailable'
        ? 'No se pudo comprobar el estado'
        : 'Conecta tu cuenta bancaria con Stripe para recibir pagos'

  return (
    <section className="pro-payments-section">
      <header className="pro-section-intro">
        <h2 className="form-title">Cuenta de cobro</h2>
        <p className="form-intro">Gestiona tu cuenta conectada en Stripe para recibir transferencias directas y consultar facturas.</p>
      </header>
      <div className="integration-grid">
        <button type="button" onClick={() => void openStripeConnect()}>
          <CreditCard aria-hidden="true" />
          <span>
            <strong>Stripe Connect</strong>
            <small>{stripeLabel}</small>
          </span>
          {status.stripe ? <Check aria-hidden="true" /> : <ArrowRight aria-hidden="true" />}
        </button>
      </div>
      <div className="pro-payments-card">
        <div className="pro-payments-card-head">
          <h3>Estado de los cobros</h3>
          <span className={`booking-state-pill tone-${status.stripe ? 'success' : 'warning'}`}>
            {status.stripe ? 'Lista para cobrar' : 'Pendiente de completar'}
          </span>
        </div>
        <p className="pro-payments-empty">
          {status.stripe
            ? 'Tu cuenta de Stripe Connect está verificada. Los pagos de tus clientes se transfieren automáticamente según el calendario de Stripe.'
            : 'Completa el alta en Stripe Connect para habilitar el cobro automático de tus reservas y bonos.'}
        </p>
      </div>
    </section>
  )
}
