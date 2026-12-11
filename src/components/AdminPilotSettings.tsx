import { useEffect, useState, type FormEvent } from 'react'
import { api } from '../lib/api'
import { Button } from './ui/button'

type Panel = 'showcases' | 'loyalty'
type Field = { key: string; label: string; min: number; max: number }
const showcaseFields: Field[] = [
  { key: 'featured_count', label: 'Entrenadores destacados', min: 0, max: 12 },
  { key: 'rising_count', label: 'Nuevas promesas', min: 0, max: 12 },
  { key: 'rotation_days', label: 'Rotación (días)', min: 1, max: 90 },
  { key: 'exposure_days', label: 'Historial de impresiones (días)', min: 1, max: 365 },
  { key: 'relevance_percent', label: 'Peso del encaje (%)', min: 0, max: 100 },
]
const loyaltyFields: Field[] = ([[10, 'Bronce'], [25, 'Plata'], [50, 'Oro'], [100, 'Platino']] as const).map(([n, level]) => ({
  key: 'sessions_' + n, label: `${level} · ${n} sesiones (€)`, min: 0, max: 1000,
}))
type Metric = { kind?: string; impressions?: number; visits?: number; bookings?: number; pilot?: boolean; clients?: number; repeat_clients?: number }
type Config = Record<string, number | boolean>

export function AdminPilotSettings({ panel }: { panel: Panel }) {
  const loyalty = panel === 'loyalty'
  const fields = loyalty ? loyaltyFields : showcaseFields
  const path = '/api/v1/admin/' + panel
  const [config, setConfig] = useState<Config | null>(null)
  const [metrics, setMetrics] = useState<Metric[]>([])
  const [error, setError] = useState('')
  const [saving, setSaving] = useState(false)
  const [saved, setSaved] = useState(false)
  const [reload, setReload] = useState(0)
  useEffect(() => {
    const controller = new AbortController()
    setError('')
    api<{ settings: Config; metrics: Metric[] }>(path, { signal: controller.signal, cache: 'no-store' })
      .then(data => { if (!controller.signal.aborted) { setConfig(data.settings); setMetrics(data.metrics) } })
      .catch(() => { if (!controller.signal.aborted) setError('No se pudieron cargar los ajustes.') })
    return () => controller.abort()
  }, [path, reload])

  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const form = new FormData(event.currentTarget)
    const values: Config = Object.fromEntries(fields.map(({ key }) => [key, Math.round(Number(form.get(key)) * (loyalty ? 100 : 1))]))
    if (!loyalty) values.broaden = form.has('broaden')
    setError(''); setSaving(true); setSaved(false)
    try {
      await api(path, { method: 'PUT', body: JSON.stringify(values) })
      setSaved(true)
    } catch { setError('No se pudieron guardar los ajustes.') }
    finally { setSaving(false) }
  }
  return <section className="admin-rec-section">
    <h2>{loyalty ? 'Saldo por asistencia' : 'Escaparates en portada'}</h2>
    {error && <p role="alert">{error}</p>}
    {!config ? (error ? <Button onClick={() => setReload(n => n + 1)}>Reintentar</Button> : <p role="status">Cargando ajustes…</p>) :
      <form className="admin-rec-form" onSubmit={save} onChange={() => { setSaved(false); setError('') }}>
        <fieldset disabled={saving}><legend>{loyalty ? 'Importe por hito' : 'Selección y rotación'}</legend>
          <div className="admin-rec-grid">{fields.map(({ key, label, min, max }) => <label key={key}>{label}
            <input type="number" required name={key} min={min} max={max} step={loyalty ? '0.01' : '1'} defaultValue={Number(config[key]) / (loyalty ? 100 : 1)} />
          </label>)}</div>
          {!loyalty && <label className="loyalty-redeem"><input type="checkbox" name="broaden" defaultChecked={Boolean(config.broaden)} />Ampliar la selección si faltan perfiles afines</label>}
        </fieldset>
        <div className="admin-rec-actions"><Button type="submit" disabled={saving}>{saving ? 'Guardando…' : 'Guardar ajustes'}</Button></div>
        {saved && <p role="status">Ajustes guardados.</p>}
      </form>}
    {config && <details className="loyalty-reviews"><summary>{loyalty ? 'Segunda compra en 30 días' : 'Actividad de los escaparates'}</summary>
      {loyalty ? [false, true].map(pilot => {
        const row = metrics.find(item => item.pilot === pilot)
        return <p key={String(pilot)}><strong>{pilot ? 'Piloto' : 'Antes del piloto'}</strong> · {row?.clients
          ? row.repeat_clients + ' de ' + row.clients + ' clientes repitieron' : 'Sin clientes con 30 días de seguimiento'}</p>
      }) : ['featured', 'rising'].map(kind => {
        const row = metrics.find(item => item.kind === kind)
        return <p key={kind}><strong>{kind === 'featured' ? 'Destacados' : 'Nuevas promesas'}</strong> · {row?.impressions || 0} impresiones · {row?.visits || 0} visitas · {row?.bookings || 0} reservas pagadas</p>
      })}
    </details>}
  </section>
}
