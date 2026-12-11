import { useEffect, useState, type FormEvent } from 'react'
import { Coins, ShieldCheck, Users, Wallet } from 'lucide-react'
import { euroPrice } from '../data'
import { api } from '../lib/api'
import { Button } from './ui/button'
import './AdminReferrals.css'

type ReferralSettingsConfig = {
  client_to_client_referrer_cents: number
  client_to_client_invited_cents: number
  client_to_coach_referrer_cents: number
  client_to_coach_invited_cents: number
  coach_to_client_referrer_cents: number
  coach_to_client_invited_cents: number
  coach_to_coach_referrer_cents: number
  coach_to_coach_invited_cents: number
  client_milestone_5_cents: number
  client_milestone_25_cents: number
  client_milestone_50_cents: number
  coach_milestone_5_cents: number
  coach_milestone_10_cents: number
  coach_milestone_10_label: string
  coach_milestone_25_cents: number
  coach_milestone_50_cents: number
  coach_milestone_50_label: string
  coach_qualifying_min_sessions: number
  coach_qualifying_min_clients: number
}

type ReferralAdminMetrics = {
  total_attributions: number
  qualified_count: number
  pending_count: number
  blocked_count: number
  revoked_count: number
  client_promo_issued_cents: number
  client_promo_redeemed_cents: number
  coach_credit_issued_cents: number
  coach_credit_used_cents: number
  revoked_rewards_cents: number
  total_active_cost_cents: number
  avg_cost_per_qualified_cents: number
}

type AdminReferralsPayload = {
  settings: ReferralSettingsConfig
  min_fee_floor_bps: number
  metrics: ReferralAdminMetrics
}

const EURO_PAIR_FIELDS: Array<{ key: keyof ReferralSettingsConfig; label: string }> = [
  { key: 'client_to_client_referrer_cents', label: 'Cliente → Cliente · Quien invita (€)' },
  { key: 'client_to_client_invited_cents', label: 'Cliente → Cliente · Quien llega (€)' },
  { key: 'client_to_coach_referrer_cents', label: 'Cliente → Entrenador · Quien invita (€)' },
  { key: 'client_to_coach_invited_cents', label: 'Cliente → Entrenador · Quien llega (€)' },
  { key: 'coach_to_client_referrer_cents', label: 'Entrenador → Cliente · Quien invita (€)' },
  { key: 'coach_to_client_invited_cents', label: 'Entrenador → Cliente · Quien llega (€)' },
  { key: 'coach_to_coach_referrer_cents', label: 'Entrenador → Entrenador · Quien invita (€)' },
  { key: 'coach_to_coach_invited_cents', label: 'Entrenador → Entrenador · Quien llega (€)' },
]

const CLIENT_MILESTONE_FIELDS: Array<{ key: keyof ReferralSettingsConfig; label: string }> = [
  { key: 'client_milestone_5_cents', label: 'Nivel 5 · Promotor (€)' },
  { key: 'client_milestone_25_cents', label: 'Nivel 25 · Conector de élite (€)' },
  { key: 'client_milestone_50_cents', label: 'Nivel 50 · Referente (€)' },
]

const COACH_MILESTONE_FIELDS: Array<{ key: keyof ReferralSettingsConfig; label: string }> = [
  { key: 'coach_milestone_5_cents', label: 'Nivel 5 · Impulsor profesional (€)' },
  { key: 'coach_milestone_10_cents', label: 'Nivel 10 · Catalizador (€)' },
  { key: 'coach_milestone_25_cents', label: 'Nivel 25 · Constructor de comunidad (€)' },
  { key: 'coach_milestone_50_cents', label: 'Nivel 50 · Referente de crecimiento (€)' },
]

export function AdminReferrals() {
  const [data, setData] = useState<AdminReferralsPayload | null>(null)
  const [error, setError] = useState('')
  const [saving, setSaving] = useState(false)
  const [saved, setSaved] = useState(false)
  const [reload, setReload] = useState(0)

  useEffect(() => {
    const controller = new AbortController()
    setError('')
    api<AdminReferralsPayload>('/api/v1/admin/referrals', { signal: controller.signal, cache: 'no-store' })
      .then((res) => {
        if (!controller.signal.aborted) setData(res)
      })
      .catch(() => {
        if (!controller.signal.aborted) setError('No se pudieron cargar los ajustes de invitaciones.')
      })
    return () => controller.abort()
  }, [reload])

  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const form = new FormData(event.currentTarget)
    const cents = (name: string) => Math.max(0, Math.round(Number(form.get(name) || 0) * 100))
    const payload: ReferralSettingsConfig = {
      client_to_client_referrer_cents: cents('client_to_client_referrer_cents'),
      client_to_client_invited_cents: cents('client_to_client_invited_cents'),
      client_to_coach_referrer_cents: cents('client_to_coach_referrer_cents'),
      client_to_coach_invited_cents: cents('client_to_coach_invited_cents'),
      coach_to_client_referrer_cents: cents('coach_to_client_referrer_cents'),
      coach_to_client_invited_cents: cents('coach_to_client_invited_cents'),
      coach_to_coach_referrer_cents: cents('coach_to_coach_referrer_cents'),
      coach_to_coach_invited_cents: cents('coach_to_coach_invited_cents'),
      client_milestone_5_cents: cents('client_milestone_5_cents'),
      client_milestone_25_cents: cents('client_milestone_25_cents'),
      client_milestone_50_cents: cents('client_milestone_50_cents'),
      coach_milestone_5_cents: cents('coach_milestone_5_cents'),
      coach_milestone_10_cents: cents('coach_milestone_10_cents'),
      coach_milestone_10_label: String(form.get('coach_milestone_10_label') || '').trim(),
      coach_milestone_25_cents: cents('coach_milestone_25_cents'),
      coach_milestone_50_cents: cents('coach_milestone_50_cents'),
      coach_milestone_50_label: String(form.get('coach_milestone_50_label') || '').trim(),
      coach_qualifying_min_sessions: Math.max(1, Math.round(Number(form.get('coach_qualifying_min_sessions') || 3))),
      coach_qualifying_min_clients: Math.max(1, Math.round(Number(form.get('coach_qualifying_min_clients') || 2))),
    }

    setError('')
    setSaving(true)
    setSaved(false)
    try {
      const updated = await api<{ settings: ReferralSettingsConfig }>('/api/v1/admin/referrals', {
        method: 'PUT',
        body: JSON.stringify(payload),
      })
      setData((prev) => (prev ? { ...prev, settings: updated.settings } : prev))
      setSaved(true)
    } catch {
      setError('No se pudieron guardar los ajustes de invitaciones.')
    } finally {
      setSaving(false)
    }
  }

  return (
    <section className="admin-rec-section admin-referrals">
      <h2>Invitaciones y comisiones</h2>
      {error && <p role="alert">{error}</p>}
      {!data ? (
        error ? (
          <Button onClick={() => setReload((n) => n + 1)}>Reintentar</Button>
        ) : (
          <p role="status">Cargando invitaciones…</p>
        )
      ) : (
        <>
          <div className="admin-ref-metrics">
            <div className="admin-ref-metric is-primary">
              <span><Coins size={15} aria-hidden="true" /> Coste activo emitido</span>
              <strong>{euroPrice.format(data.metrics.total_active_cost_cents / 100)}</strong>
              <small>
                {data.metrics.qualified_count > 0
                  ? `${euroPrice.format(data.metrics.avg_cost_per_qualified_cents / 100)} / activación`
                  : 'Sin activaciones aún'}
              </small>
            </div>
            <div className="admin-ref-metric">
              <span><Users size={15} aria-hidden="true" /> Invitaciones</span>
              <strong>{data.metrics.qualified_count}</strong>
              <small>
                {data.metrics.pending_count} pendientes · {data.metrics.blocked_count + data.metrics.revoked_count} incidencias
              </small>
            </div>
            <div className="admin-ref-metric">
              <span><Wallet size={15} aria-hidden="true" /> Saldo clientes</span>
              <strong>{euroPrice.format(data.metrics.client_promo_issued_cents / 100)}</strong>
              <small>Canjeado: {euroPrice.format(data.metrics.client_promo_redeemed_cents / 100)}</small>
            </div>
            <div className="admin-ref-metric">
              <span><ShieldCheck size={15} aria-hidden="true" /> Crédito comisiones</span>
              <strong>{euroPrice.format(data.metrics.coach_credit_issued_cents / 100)}</strong>
              <small>
                Usado: {euroPrice.format(data.metrics.coach_credit_used_cents / 100)} · Suelo {(data.min_fee_floor_bps / 100).toFixed(0)} %
              </small>
            </div>
          </div>

          <form
            className="admin-rec-form"
            onSubmit={save}
            onChange={() => { setSaved(false); setError('') }}
          >
            <fieldset disabled={saving}>
              <legend>Bonificaciones por invitación</legend>
              <div className="admin-rec-grid">
                {EURO_PAIR_FIELDS.map(({ key, label }) => (
                  <label key={key}>
                    {label}
                    <input
                      type="number"
                      required
                      name={key}
                      min={0}
                      max={1000}
                      step="0.01"
                      defaultValue={Number(data.settings[key]) / 100}
                    />
                  </label>
                ))}
              </div>
            </fieldset>

            <fieldset disabled={saving}>
              <legend>Hitos de clientes</legend>
              <div className="admin-rec-grid">
                {CLIENT_MILESTONE_FIELDS.map(({ key, label }) => (
                  <label key={key}>
                    {label}
                    <input
                      type="number"
                      required
                      name={key}
                      min={0}
                      max={2500}
                      step="0.01"
                      defaultValue={Number(data.settings[key]) / 100}
                    />
                  </label>
                ))}
              </div>
            </fieldset>

            <fieldset disabled={saving}>
              <legend>Hitos de entrenadores</legend>
              <div className="admin-rec-grid">
                {COACH_MILESTONE_FIELDS.map(({ key, label }) => (
                  <label key={key}>
                    {label}
                    <input
                      type="number"
                      required
                      name={key}
                      min={0}
                      max={5000}
                      step="0.01"
                      defaultValue={Number(data.settings[key]) / 100}
                    />
                  </label>
                ))}
                <label>
                  Detalle nivel 10 · Catalizador
                  <input
                    type="text"
                    name="coach_milestone_10_label"
                    maxLength={160}
                    placeholder="Opcional"
                    defaultValue={data.settings.coach_milestone_10_label}
                  />
                </label>
                <label>
                  Detalle nivel 50 · Referente de crecimiento
                  <input
                    type="text"
                    name="coach_milestone_50_label"
                    maxLength={160}
                    placeholder="Opcional"
                    defaultValue={data.settings.coach_milestone_50_label}
                  />
                </label>
              </div>
            </fieldset>

            <fieldset disabled={saving}>
              <legend>Activación de entrenador invitado</legend>
              <div className="admin-rec-grid">
                <label>
                  Sesiones completadas mínimas
                  <input
                    type="number"
                    required
                    name="coach_qualifying_min_sessions"
                    min={1}
                    max={50}
                    step="1"
                    defaultValue={data.settings.coach_qualifying_min_sessions}
                  />
                </label>
                <label>
                  Clientes distintos mínimos
                  <input
                    type="number"
                    required
                    name="coach_qualifying_min_clients"
                    min={1}
                    max={50}
                    step="1"
                    defaultValue={data.settings.coach_qualifying_min_clients}
                  />
                </label>
              </div>
            </fieldset>

            <div className="admin-rec-actions">
              <Button type="submit" disabled={saving}>
                {saving ? 'Guardando…' : 'Guardar ajustes'}
              </Button>
            </div>
            {saved && <p role="status">Ajustes guardados.</p>}
          </form>
        </>
      )}
    </section>
  )
}
