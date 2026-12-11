import { useEffect, useState, type FormEvent } from 'react'
import { Clock3, LoaderCircle, ReceiptEuro, Save, Users } from 'lucide-react'
import { toast } from 'sonner'
import {
  DEFAULT_GROUP_SESSION_SETTINGS,
  fetchAdminGroupAnalytics,
  formatCentsEur,
  formatShortDateTime,
  saveAdminGroupSettings,
  type AdminGroupAnalytics,
  type GroupSessionSettings,
} from '../lib/groupSessions'
import { Button } from './ui/button'
import './AdminGroupSettings.css'

const REFUND_REASON_LABELS: Record<string, string> = {
  group_min_not_met: 'Sin mínimo',
  group_reduced_opt_out: 'No aceptó reducido',
  group_coach_cancelled: 'Cancelada por entrenador',
  client_cancelled: 'Baja individual',
}

export function AdminGroupSettings() {
  const [data, setData] = useState<AdminGroupAnalytics | null>(null)
  const [form, setForm] = useState<Omit<GroupSessionSettings, 'id' | 'updated_at'>>({
    default_min_check_hours: DEFAULT_GROUP_SESSION_SETTINGS.default_min_check_hours,
    default_final_confirm_hours: DEFAULT_GROUP_SESSION_SETTINGS.default_final_confirm_hours,
    min_allowed_min_check_hours: DEFAULT_GROUP_SESSION_SETTINGS.min_allowed_min_check_hours,
    max_allowed_min_check_hours: DEFAULT_GROUP_SESSION_SETTINGS.max_allowed_min_check_hours,
    min_allowed_final_confirm_hours: DEFAULT_GROUP_SESSION_SETTINGS.min_allowed_final_confirm_hours,
    max_allowed_final_confirm_hours: DEFAULT_GROUP_SESSION_SETTINGS.max_allowed_final_confirm_hours,
    stripe_fee_percent_bps: DEFAULT_GROUP_SESSION_SETTINGS.stripe_fee_percent_bps,
    stripe_fee_fixed_cents: DEFAULT_GROUP_SESSION_SETTINGS.stripe_fee_fixed_cents,
  })
  const [loading, setLoading] = useState(true)
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState('')

  useEffect(() => {
    let cancelled = false
    fetchAdminGroupAnalytics()
      .then((payload) => {
        if (cancelled) return
        setData(payload)
        const s = payload.settings
        setForm({
          default_min_check_hours: s.default_min_check_hours,
          default_final_confirm_hours: s.default_final_confirm_hours,
          min_allowed_min_check_hours: s.min_allowed_min_check_hours,
          max_allowed_min_check_hours: s.max_allowed_min_check_hours,
          min_allowed_final_confirm_hours: s.min_allowed_final_confirm_hours,
          max_allowed_final_confirm_hours: s.max_allowed_final_confirm_hours,
          stripe_fee_percent_bps: s.stripe_fee_percent_bps,
          stripe_fee_fixed_cents: s.stripe_fee_fixed_cents,
        })
      })
      .catch((err) => {
        if (!cancelled) setError(err instanceof Error ? err.message : 'No pudimos cargar los datos de grupales.')
      })
      .finally(() => {
        if (!cancelled) setLoading(false)
      })
    return () => {
      cancelled = true
    }
  }, [])

  const updateField = (key: keyof typeof form, raw: string) => {
    setForm((current) => ({ ...current, [key]: Number(raw) }))
  }

  const handleSubmit = async (event: FormEvent) => {
    event.preventDefault()
    if (form.min_allowed_final_confirm_hours < 12) {
      toast.error('La confirmación definitiva nunca puede bajar de 12 horas.')
      return
    }
    setSaving(true)
    try {
      const updated = await saveAdminGroupSettings(form)
      setData(updated)
      toast.success('Plazos de sesiones grupales guardados')
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'No se pudo guardar la configuración')
    } finally {
      setSaving(false)
    }
  }

  if (loading) {
    return <p className="admin-group-loading" role="status">Cargando sesiones grupales…</p>
  }

  if (error) {
    return <p className="form-error" role="alert">{error}</p>
  }

  const metrics = data?.metrics

  return (
    <div className="admin-group-stack">
      {metrics && (
        <section className="admin-group-card" aria-label="Rentabilidad de sesiones grupales">
          <div className="admin-group-card-head">
            <ReceiptEuro aria-hidden="true" />
            <h2>Rentabilidad y costes en grupales</h2>
          </div>

          <div className="admin-group-finance-layout">
            <div className={`admin-group-hero-kpi${metrics.net_group_margin_cents < 0 ? ' is-negative' : ''}`}>
              <span>Margen neto grupal</span>
              <strong>{formatCentsEur(metrics.net_group_margin_cents)}</strong>
              <small>
                Comisiones {formatCentsEur(metrics.group_platform_fee_cents)} menos {formatCentsEur(metrics.stripe_fee_loss_total_cents)} de coste Stripe en reembolsos
              </small>
            </div>

            <dl className="admin-group-secondary-metrics">
              <div>
                <dt>Volumen cobrado</dt>
                <dd>{formatCentsEur(metrics.group_gross_paid_cents)}</dd>
              </div>
              <div>
                <dt>Pendiente de transferir</dt>
                <dd>{formatCentsEur(metrics.pending_coach_transfer_cents)}</dd>
              </div>
              <div>
                <dt>Total reembolsado</dt>
                <dd>{formatCentsEur(metrics.group_refunded_cents)}</dd>
              </div>
              <div>
                <dt>Coste Stripe (sin mínimo)</dt>
                <dd>{formatCentsEur(metrics.stripe_fee_loss_min_not_met_cents)}</dd>
              </div>
              <div>
                <dt>Coste Stripe (no reducido)</dt>
                <dd>{formatCentsEur(metrics.stripe_fee_loss_opt_out_cents)}</dd>
              </div>
              <div>
                <dt>Sesiones grupales</dt>
                <dd>
                  <Users aria-hidden="true" />
                  {metrics.active_group_sessions} activas · {metrics.cancelled_min_not_met_count} sin mínimo
                </dd>
              </div>
            </dl>
          </div>

          {data && data.recent_refunds.length > 0 && (
            <div className="admin-group-refunds-table-wrap">
              <table className="admin-group-refunds-table">
                <thead>
                  <tr>
                    <th>Fecha</th>
                    <th>Motivo</th>
                    <th>Reembolso</th>
                    <th>Coste Stripe</th>
                  </tr>
                </thead>
                <tbody>
                  {data.recent_refunds.map((item) => (
                    <tr key={item.payment_id}>
                      <td>{formatShortDateTime(item.updated_at)}</td>
                      <td>{REFUND_REASON_LABELS[item.refund_reason] || item.refund_reason}</td>
                      <td>{formatCentsEur(item.amount_cents)}</td>
                      <td>{formatCentsEur(item.stripe_fee_loss_cents)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </section>
      )}

      <section className="admin-group-card" aria-label="Plazos de sesiones grupales">
        <div className="admin-group-card-head">
          <Clock3 aria-hidden="true" />
          <h2>Plazos de sesiones grupales</h2>
        </div>

        <form className="admin-group-form" onSubmit={handleSubmit}>
          <div className="admin-group-form-grid">
            <fieldset>
              <legend>Aviso si faltan inscritos (horas antes)</legend>
              <div className="admin-group-triple">
                <label>
                  <span>Por defecto</span>
                  <input
                    type="number"
                    min={12}
                    max={168}
                    value={form.default_min_check_hours}
                    onChange={(event) => updateField('default_min_check_hours', event.target.value)}
                  />
                </label>
                <label>
                  <span>Mínimo</span>
                  <input
                    type="number"
                    min={12}
                    max={168}
                    value={form.min_allowed_min_check_hours}
                    onChange={(event) => updateField('min_allowed_min_check_hours', event.target.value)}
                  />
                </label>
                <label>
                  <span>Máximo</span>
                  <input
                    type="number"
                    min={12}
                    max={168}
                    value={form.max_allowed_min_check_hours}
                    onChange={(event) => updateField('max_allowed_min_check_hours', event.target.value)}
                  />
                </label>
              </div>
            </fieldset>

            <fieldset>
              <legend>Límite para decidir (mínimo 12 h antes)</legend>
              <div className="admin-group-triple">
                <label>
                  <span>Por defecto</span>
                  <input
                    type="number"
                    min={12}
                    max={168}
                    value={form.default_final_confirm_hours}
                    onChange={(event) => updateField('default_final_confirm_hours', event.target.value)}
                  />
                </label>
                <label>
                  <span>Mínimo</span>
                  <input
                    type="number"
                    min={12}
                    max={168}
                    value={form.min_allowed_final_confirm_hours}
                    onChange={(event) => updateField('min_allowed_final_confirm_hours', event.target.value)}
                  />
                </label>
                <label>
                  <span>Máximo</span>
                  <input
                    type="number"
                    min={12}
                    max={168}
                    value={form.max_allowed_final_confirm_hours}
                    onChange={(event) => updateField('max_allowed_final_confirm_hours', event.target.value)}
                  />
                </label>
              </div>
            </fieldset>

            <fieldset>
              <legend>Tarifa de referencia Stripe</legend>
              <div className="admin-group-double">
                <label>
                  <span>Variable (bps, 150 = 1,5 %)</span>
                  <input
                    type="number"
                    min={0}
                    max={1000}
                    value={form.stripe_fee_percent_bps}
                    onChange={(event) => updateField('stripe_fee_percent_bps', event.target.value)}
                  />
                </label>
                <label>
                  <span>Fijo (céntimos)</span>
                  <input
                    type="number"
                    min={0}
                    max={500}
                    value={form.stripe_fee_fixed_cents}
                    onChange={(event) => updateField('stripe_fee_fixed_cents', event.target.value)}
                  />
                </label>
              </div>
            </fieldset>
          </div>

          <div className="admin-group-form-actions">
            <Button type="submit" disabled={saving}>
              {saving ? <LoaderCircle className="spin" aria-hidden="true" /> : <Save aria-hidden="true" />}
              Guardar plazos
            </Button>
          </div>
        </form>
      </section>
    </div>
  )
}
