import { useEffect, useState } from 'react'
import { KeyRound, LoaderCircle, RefreshCw, ShieldAlert, ShieldCheck, Smartphone, Trash2, X } from 'lucide-react'
import { toast } from 'sonner'
import { api } from '../lib/api'
import { Button } from './ui/button'
import './AdminUserMfaPanel.css'

export type AdminMfaTargetUser = {
  id: string
  display_name: string
  email?: string | null
  admin_enabled?: boolean
  admin_owner?: boolean
  admin_maximum?: boolean
}

type AdminMfaFactor = {
  id: string
  nickname?: string | null
  friendly_name: string
  factor_type: string
  status: string
  created_at?: string | null
}

type AdminUserMfaSummary = {
  user_id: string
  mfa_required: boolean
  can_manage: boolean
  manage_reason?: string | null
  max_factors: number
  factors: AdminMfaFactor[]
  recovery_codes: {
    total: number
    remaining: number
    used: number
    created_at?: string | null
  }
}

export function AdminUserMfaPanel({
  user,
  onClose,
}: {
  user: AdminMfaTargetUser
  onClose: () => void
}) {
  const [summary, setSummary] = useState<AdminUserMfaSummary | null>(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [confirmFactorId, setConfirmFactorId] = useState<string | null>(null)
  const [confirmResetCodes, setConfirmResetCodes] = useState(false)
  const [busyAction, setBusyAction] = useState<string | null>(null)

  async function load() {
    setLoading(true)
    setError('')
    try {
      const data = await api<AdminUserMfaSummary>(`/api/v1/admin/users/${user.id}/mfa`)
      setSummary(data)
    } catch (err) {
      setError(err instanceof Error ? err.message : 'No se pudo cargar el estado MFA de la cuenta.')
    } finally {
      setLoading(false)
    }
  }

  useEffect(() => {
    void load()
  }, [user.id])

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape' && !busyAction) onClose()
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [busyAction, onClose])

  async function resetFactor(factorId: string) {
    setBusyAction(`factor:${factorId}`)
    try {
      const next = await api<AdminUserMfaSummary>(
        `/api/v1/admin/users/${user.id}/mfa/factors/${factorId}`,
        { method: 'DELETE' },
      )
      setSummary(next)
      setConfirmFactorId(null)
      toast.success('Autenticador MFA eliminado de la cuenta.')
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'No se pudo quitar el autenticador.')
    } finally {
      setBusyAction(null)
    }
  }

  async function resetRecoveryCodes() {
    setBusyAction('recovery')
    try {
      const next = await api<AdminUserMfaSummary>(
        `/api/v1/admin/users/${user.id}/mfa/recovery-codes`,
        { method: 'DELETE' },
      )
      setSummary(next)
      setConfirmResetCodes(false)
      toast.success('Códigos de seguridad reseteados correctamente.')
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'No se pudieron resetear los códigos de seguridad.')
    } finally {
      setBusyAction(null)
    }
  }

  const verifiedFactors = (summary?.factors ?? []).filter((factor) => factor.status === 'verified')

  return (
    <div
      className="admin-mfa-backdrop"
      role="presentation"
      onMouseDown={(event) => event.target === event.currentTarget && !busyAction && onClose()}
    >
      <section className="admin-mfa-dialog" role="dialog" aria-modal="true" aria-labelledby="admin-mfa-title">
        <header className="admin-mfa-header">
          <div className="admin-mfa-identity">
            <span className="admin-mfa-avatar" aria-hidden="true">
              {user.display_name.slice(0, 2).toUpperCase()}
            </span>
            <div>
              <p className="admin-mfa-kicker">Gestor de MFA de la cuenta</p>
              <h2 id="admin-mfa-title">{user.display_name}</h2>
              <span className="admin-mfa-email">{user.email || 'Correo no disponible'}</span>
            </div>
          </div>
          <button
            type="button"
            className="admin-mfa-close"
            aria-label="Cerrar gestor de MFA"
            disabled={Boolean(busyAction)}
            onClick={onClose}
          >
            <X aria-hidden="true" />
          </button>
        </header>

        <div className="admin-mfa-body">
          {loading && (
            <p className="mfa-loading" role="status">
              <LoaderCircle aria-hidden="true" className="spin" />
              Cargando autenticadores y códigos de seguridad…
            </p>
          )}

          {!loading && error && (
            <div className="mfa-actions">
              <p className="mfa-error" role="alert">{error}</p>
              <Button type="button" onClick={() => void load()}>Reintentar</Button>
            </div>
          )}

          {!loading && summary && (
            <>
              <div className="admin-mfa-metrics">
                <div className="admin-mfa-metric">
                  <span className="admin-mfa-metric-label">
                    <ShieldCheck aria-hidden="true" />
                    Autenticadores TOTP
                  </span>
                  <strong>{verifiedFactors.length} / {summary.max_factors}</strong>
                  <small>
                    {summary.mfa_required
                      ? verifiedFactors.length > 0
                        ? 'MFA obligatorio · Protegido'
                        : 'MFA obligatorio · Pendiente de activar'
                      : verifiedFactors.length > 0
                        ? 'MFA opcional · Activo'
                        : 'MFA opcional · Sin activar'}
                  </small>
                </div>

                <div className="admin-mfa-metric">
                  <span className="admin-mfa-metric-label">
                    <KeyRound aria-hidden="true" />
                    Códigos de seguridad
                  </span>
                  <strong>
                    {summary.recovery_codes.total > 0
                      ? `${summary.recovery_codes.remaining} / ${summary.recovery_codes.total}`
                      : 'Sin generar'}
                  </strong>
                  <small>
                    {summary.recovery_codes.total > 0
                      ? `${summary.recovery_codes.used} utilizados · ${summary.recovery_codes.created_at ? new Date(summary.recovery_codes.created_at).toLocaleDateString('es-ES') : 'sin fecha'}`
                      : 'Se generan al activar el primer MFA'}
                  </small>
                </div>
              </div>

              {!summary.can_manage && (
                <p className="admin-mfa-readonly" role="note">
                  <ShieldAlert aria-hidden="true" />
                  <span>{summary.manage_reason || 'Solo lectura: no tienes permisos para resetear el MFA de esta cuenta.'}</span>
                </p>
              )}

              <section className="admin-mfa-section" aria-labelledby="admin-mfa-factors-heading">
                <div className="admin-mfa-section-head">
                  <div>
                    <h3 id="admin-mfa-factors-heading">Apps autenticadoras vinculadas</h3>
                    <p>Quita un autenticador concreto si la persona perdió el dispositivo o necesita reconfigurarlo.</p>
                  </div>
                  <span className={`mfa-pill ${verifiedFactors.length > 0 ? 'mfa-pill-active' : summary.mfa_required ? 'mfa-pill-warn' : ''}`}>
                    {verifiedFactors.length > 0 ? `${verifiedFactors.length} activos` : 'Ninguno activo'}
                  </span>
                </div>

                {summary.factors.length === 0 ? (
                  <p className="admin-mfa-empty">Esta cuenta no tiene ningún autenticador MFA registrado.</p>
                ) : (
                  <ul className="admin-mfa-list">
                    {summary.factors.map((factor, index) => {
                      const label = factor.nickname || factor.friendly_name || `App autenticadora ${index + 1}`
                      return (
                        <li className="admin-mfa-item" key={factor.id}>
                          <div className="admin-mfa-item-row">
                            <div className="admin-mfa-item-meta">
                              <span className="mfa-factor-icon" aria-hidden="true">
                                <Smartphone />
                              </span>
                              <div>
                                <div className="admin-mfa-item-title">
                                  <strong>{label}</strong>
                                  {factor.nickname && <span className="mfa-pill mfa-pill-info">Apodo del usuario</span>}
                                </div>
                                <small>
                                  {factor.factor_type.toUpperCase()} · {factor.status === 'verified' ? 'Verificado' : 'Pendiente'}
                                  {factor.created_at ? ` · Añadido el ${new Date(factor.created_at).toLocaleDateString('es-ES')}` : ''}
                                </small>
                              </div>
                            </div>
                            {summary.can_manage && confirmFactorId !== factor.id && (
                              <button
                                type="button"
                                className="admin-mfa-danger-btn"
                                disabled={Boolean(busyAction)}
                                onClick={() => { setConfirmResetCodes(false); setConfirmFactorId(factor.id) }}
                              >
                                <Trash2 aria-hidden="true" />
                                Quitar MFA
                              </button>
                            )}
                          </div>

                          {confirmFactorId === factor.id && (
                            <div className="admin-mfa-confirm">
                              <p>
                                ¿Seguro que quieres quitar <strong>{label}</strong>?
                                {summary.mfa_required && verifiedFactors.length <= 1
                                  ? ' Al ser una cuenta de administración, tendrá que enrolar un nuevo autenticador al iniciar sesión.'
                                  : ' Este dispositivo dejará de servir para verificar la cuenta.'}
                              </p>
                              <div className="mfa-actions">
                                <Button
                                  type="button"
                                  disabled={Boolean(busyAction)}
                                  onClick={() => void resetFactor(factor.id)}
                                >
                                  {busyAction === `factor:${factor.id}` && <LoaderCircle aria-hidden="true" className="spin" />}
                                  Confirmar y quitar MFA
                                </Button>
                                <button
                                  type="button"
                                  className="login-button"
                                  disabled={Boolean(busyAction)}
                                  onClick={() => setConfirmFactorId(null)}
                                >
                                  Cancelar
                                </button>
                              </div>
                            </div>
                          )}
                        </li>
                      )
                    })}
                  </ul>
                )}
              </section>

              <section className="admin-mfa-section" aria-labelledby="admin-mfa-codes-heading">
                <div className="admin-mfa-section-head">
                  <div>
                    <h3 id="admin-mfa-codes-heading">Códigos de seguridad de respaldo</h3>
                    <p>Resetear los códigos borra los actuales e invalida cualquier sesión abierta mediante código de respaldo.</p>
                  </div>
                  {summary.can_manage && summary.recovery_codes.total > 0 && !confirmResetCodes && (
                    <button
                      type="button"
                      className="admin-mfa-danger-btn"
                      disabled={Boolean(busyAction)}
                      onClick={() => { setConfirmFactorId(null); setConfirmResetCodes(true) }}
                    >
                      <RefreshCw aria-hidden="true" />
                      Resetear códigos
                    </button>
                  )}
                </div>

                {summary.recovery_codes.total === 0 ? (
                  <p className="admin-mfa-empty">No hay códigos de seguridad activos para esta cuenta.</p>
                ) : (
                  <div className="mfa-settings-badges">
                    <span className={`mfa-pill ${
                      summary.recovery_codes.remaining >= 4 ? 'mfa-pill-active'
                        : summary.recovery_codes.remaining > 0 ? 'mfa-pill-warn'
                        : 'mfa-pill-danger'
                    }`}>
                      {summary.recovery_codes.remaining} disponibles de {summary.recovery_codes.total}
                    </span>
                    <span className="mfa-pill">{summary.recovery_codes.used} usados</span>
                  </div>
                )}

                {confirmResetCodes && (
                  <div className="admin-mfa-confirm">
                    <p>
                      Se borrarán inmediatamente todos los códigos de seguridad actuales de <strong>{user.display_name}</strong>.
                      La persona podrá generar un lote nuevo desde Mi cuenta.
                    </p>
                    <div className="mfa-actions">
                      <Button
                        type="button"
                        disabled={Boolean(busyAction)}
                        onClick={() => void resetRecoveryCodes()}
                      >
                        {busyAction === 'recovery' && <LoaderCircle aria-hidden="true" className="spin" />}
                        Confirmar reseteo de códigos
                      </Button>
                      <button
                        type="button"
                        className="login-button"
                        disabled={Boolean(busyAction)}
                        onClick={() => setConfirmResetCodes(false)}
                      >
                        Cancelar
                      </button>
                    </div>
                  </div>
                )}
              </section>
            </>
          )}
        </div>
      </section>
    </div>
  )
}
