import { useEffect, useState, type FormEvent } from 'react'
import { api, ApiError } from '../lib/api'
import { Button } from './ui/button'
import './AdminRecognition.css'

const weights = [
  { key: 'fit_weight', label: 'Encaje (%)', min: 51, max: 100 },
  { key: 'quality_weight', label: 'Valoraciones (%)', min: 0, max: 49 },
  { key: 'reliability_weight', label: 'Fiabilidad (%)', min: 0, max: 49 },
  { key: 'response_weight', label: 'Rapidez de respuesta (%)', min: 0, max: 49 },
] as const

const boost = [
  { key: 'boost_points', label: 'Impulso (puntos)', min: 0, max: 10, step: 'any' },
  { key: 'boost_days', label: 'Duración (días)', min: 1, max: 365 },
  { key: 'boost_sessions', label: 'Límite de sesiones completadas', min: 1, max: 1000 },
] as const

const rotation = [
  { key: 'rotation_margin', label: 'Diferencia máxima (puntos)', min: 0, max: 5, step: 'any' },
] as const

const defaults = [
  { key: 'prior_rating', label: 'Valoración inicial (sobre 5)', min: 1, max: 5, step: 'any' },
  { key: 'prior_reviews', label: 'Reseñas de referencia', min: 1, max: 100 },
  { key: 'missing_reliability_percent', label: 'Fiabilidad sin historial (%)', min: 0, max: 100, step: 'any' },
  { key: 'missing_response_percent', label: 'Rapidez sin historial (%)', min: 0, max: 100, step: 'any' },
] as const

const fields = [...weights, ...defaults, ...boost, ...rotation]
type Field = (typeof fields)[number]['key']
type Settings = Record<Field, number>
type Draft = Record<Field, string>

function toDraft(settings: Settings): Draft {
  return Object.fromEntries(fields.map(({ key }) => [key, String(settings[key])])) as Draft
}

const settingsPath = '/api/v1/admin/matching/settings'

export function AdminMatching() {
  const [settings, setSettings] = useState<Settings | null>(null)
  const [draft, setDraft] = useState<Draft | null>(null)
  const [loadError, setLoadError] = useState('')
  const [saveError, setSaveError] = useState('')
  const [saved, setSaved] = useState(false)
  const [saving, setSaving] = useState(false)
  const [retry, setRetry] = useState(0)

  useEffect(() => {
    const controller = new AbortController()
    setLoadError('')
    api<Settings>(settingsPath, { signal: controller.signal, cache: 'no-store' })
      .then((config) => {
        if (controller.signal.aborted) return
        setSettings(config)
        setDraft(toDraft(config))
      })
      .catch(() => {
        if (!controller.signal.aborted) setLoadError('No se pudo cargar la configuración de Matching.')
      })
    return () => controller.abort()
  }, [retry])

  if (!draft || !settings) {
    return loadError ? (
      <div className="admin-rec-section">
        <p className="form-error" role="alert">{loadError}</p>
        <div><Button variant="secondary" onClick={() => setRetry((current) => current + 1)}>Reintentar</Button></div>
      </div>
    ) : <p role="status">Cargando configuración de Matching…</p>
  }

  const total = weights.reduce((sum, { key }) => sum + Number(draft[key]), 0)
  const changed = fields.some(({ key }) => draft[key] !== String(settings[key]))

  function renderField({ key, label, min, max, ...options }: (typeof fields)[number]) {
    return (
      <label key={key}>
        <span>{label}</span>
        <input
          type="number"
          name={key}
          inputMode={'step' in options ? 'decimal' : 'numeric'}
          required
          min={min}
          max={max}
          step={'step' in options ? options.step : 1}
          value={draft?.[key] ?? ''}
          onChange={(event) => {
            const value = event.currentTarget.value
            setDraft((current) => current && { ...current, [key]: value })
            setSaveError('')
            setSaved(false)
          }}
        />
      </label>
    )
  }

  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (!draft || saving || !changed) return
    setSaveError('')
    setSaved(false)
    if (total !== 100) {
      setSaveError('Los pesos deben sumar 100 %.')
      return
    }
    setSaving(true)
    try {
      const updated = await api<Settings>(settingsPath, {
        method: 'PUT',
        body: JSON.stringify(Object.fromEntries(fields.map(({ key }) => [key, Number(draft[key])]))),
      })
      setSettings(updated)
      setDraft(toDraft(updated))
      setSaved(true)
    } catch (error) {
      setSaveError(error instanceof ApiError && error.status === 422
        ? 'Revisa los pesos y los límites de cada campo.'
        : 'No se pudo guardar la configuración de Matching.')
    } finally {
      setSaving(false)
    }
  }

  return (
    <section className="admin-rec-section" aria-labelledby="admin-matching-title">
      <h2 id="admin-matching-title">Configuración de Matching</h2>
      <form className="admin-rec-form" onSubmit={save} aria-busy={saving} autoComplete="off">
        <fieldset disabled={saving} aria-describedby="matching-weights-total">
          <legend>Pesos</legend>
          <div className="admin-rec-grid">{weights.map(renderField)}</div>
          <p className="admin-dist-hint" id="matching-weights-total">Total {total} %. Los pesos deben sumar 100 %.</p>
        </fieldset>
        <fieldset disabled={saving}>
          <legend>Valores de partida</legend>
          <div className="admin-rec-grid">{defaults.map(renderField)}</div>
          <p className="admin-dist-hint">Las reseñas de referencia dan peso a la valoración inicial hasta que se acumulan valoraciones reales.</p>
        </fieldset>
        <fieldset disabled={saving} aria-describedby="matching-boost-hint">
          <legend>Impulso tras la verificación</legend>
          <div className="admin-rec-grid">{boost.map(renderField)}</div>
          <p className="admin-dist-hint" id="matching-boost-hint">El impulso termina al alcanzar el primero de los dos límites.</p>
        </fieldset>
        <fieldset disabled={saving} aria-describedby="matching-rotation-hint">
          <legend>Rotación en empates</legend>
          <div className="admin-rec-grid">{rotation.map(renderField)}</div>
          <p className="admin-dist-hint" id="matching-rotation-hint">Rota entrenamientos con el mismo encaje al iniciar otra búsqueda. Usa 0 para desactivarla.</p>
        </fieldset>
        <div className="admin-rec-actions">
          <Button type="submit" disabled={!changed || saving}>{saving ? 'Guardando…' : 'Guardar configuración'}</Button>
        </div>
        {saveError && <p className="form-error" role="alert">{saveError}</p>}
        {saved && <p role="status">Configuración guardada.</p>}
      </form>
    </section>
  )
}
