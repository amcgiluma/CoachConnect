import { useEffect, useMemo, useState, type FormEvent } from 'react'
import { AlertTriangle, Award, CheckCircle2, RefreshCw, ShieldAlert, Trash2 } from 'lucide-react'
import { euroPrice } from '../data'
import { api } from '../lib/api'
import { IconPicker } from './icons/IconPicker'
import { MilestoneBadge, RankBadge, type CoachRankTier } from './icons/RankEmblem'
import { Button } from './ui/button'
import './AdminRecognition.css'

export type RecognitionSettings = {
  base_fee_bps: number
  destacado_s_fee_bps: number
  destacado_ss_fee_bps: number
  destacado_sss_fee_bps: number
  min_fee_floor_bps: number
  evaluation_window_days: number
  grace_period_days: number
  ss_consecutive_months: number
  sss_consecutive_months: number
  min_sessions_90d: number
  min_rating_90d: number
  min_unique_reviewers_90d: number
  min_reliability_percent: number
  max_median_response_minutes: number
  rising_star_window_days: number
  rising_star_max_sessions: number
  rising_star_min_good_sessions: number
  rising_star_min_rating: number
  featured_badge_icon: string
  rising_star_icon: string
  pioneer_icon: string
  rank_s_icon: string
  rank_ss_icon: string
  rank_sss_icon: string
}

export type AdminCoachDistinction = {
  id: string
  coach_id: string
  code: string
  label: string
  description: string
  icon_key: string
  granted_at: string
}

export type AdminCoachRecognitionRow = {
  coach_id: string
  display_name: string
  city: string
  headline: string
  verification_status: string
  tier: CoachRankTier
  tier_label: string
  consecutive_months: number
  effective_fee_bps: number
  in_grace: boolean
  grace_ends_at?: string | null
  rising_star_active: boolean
  sessions_90d: number
  rating_90d: number | null
  unique_reviewers_90d: number
  reliability_90d: number | null
  repeat_rate_90d: number | null
  completed_sessions_total: number
  lifetime_fee_savings_cents: number
  next_review_at?: string | null
  distinctions: AdminCoachDistinction[]
}

export type AdminRecognitionOverview = {
  settings: RecognitionSettings
  summary: {
    total_coaches: number
    tier_counts: Record<CoachRankTier, number>
    in_grace_count: number
    rising_star_count: number
    active_distinctions_count: number
  }
  coaches: AdminCoachRecognitionRow[]
}

const DISTINCTION_PRESETS = [
  { code: 'pionero', label: 'Pionero', icon_key: 'compass', description: 'Uno de los primeros entrenadores en confiar en CoachConnect.' },
  { code: 'embajador', label: 'Embajador', icon_key: 'handshake', description: 'Referente activo de la comunidad de entrenadores.' },
  { code: 'mentor', label: 'Mentor', icon_key: 'lightbulb', description: 'Colabora en la mejora de estándares de calidad.' },
]

function slugifyCode(value: string) {
  return value
    .trim()
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '')
    .slice(0, 48)
}

export function AdminRecognition() {
  const [overview, setOverview] = useState<AdminRecognitionOverview | null>(null)
  const [form, setForm] = useState<RecognitionSettings | null>(null)
  const [loading, setLoading] = useState(true)
  const [saving, setSaving] = useState(false)
  const [evaluating, setEvaluating] = useState(false)
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')

  const [coachQuery, setCoachQuery] = useState('')
  const [selectedCoachId, setSelectedCoachId] = useState('')
  const [distinctionLabel, setDistinctionLabel] = useState('Pionero')
  const [distinctionCode, setDistinctionCode] = useState('pionero')
  const [distinctionDescription, setDistinctionDescription] = useState('Uno de los primeros entrenadores en confiar en CoachConnect.')
  const [distinctionIcon, setDistinctionIcon] = useState('compass')
  const [distinctionBusy, setDistinctionBusy] = useState(false)
  const [distinctionError, setDistinctionError] = useState('')
  const [distinctionNotice, setDistinctionNotice] = useState('')

  const load = async () => {
    setLoading(true)
    setError('')
    try {
      const data = await api<AdminRecognitionOverview>('/api/v1/admin/recognition', { cache: 'no-store' })
      setOverview(data)
      setForm(data.settings)
      setDistinctionIcon(data.settings.pioneer_icon || 'compass')
      if (!selectedCoachId && data.coaches.length > 0) {
        setSelectedCoachId(data.coaches[0].coach_id)
      }
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'No se pudo cargar la configuración de reconocimiento.')
    } finally {
      setLoading(false)
    }
  }

  useEffect(() => {
    void load()
  }, [])

  const filteredCoaches = useMemo(() => {
    const coaches = overview?.coaches || []
    const q = coachQuery.trim().toLocaleLowerCase('es')
    if (!q) return coaches
    return coaches.filter(
      (item) =>
        item.display_name.toLocaleLowerCase('es').includes(q) ||
        item.city.toLocaleLowerCase('es').includes(q) ||
        item.tier_label.toLocaleLowerCase('es').includes(q),
    )
  }, [coachQuery, overview])

  const updatePctField = (
    key: 'base_fee_bps' | 'destacado_s_fee_bps' | 'destacado_ss_fee_bps' | 'destacado_sss_fee_bps' | 'min_fee_floor_bps',
    pctValue: string,
  ) => {
    const parsed = Number(pctValue)
    if (Number.isNaN(parsed)) return
    setForm((current) => (current ? { ...current, [key]: Math.round(parsed * 100) } : current))
  }

  const saveSettings = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    if (!form || saving) return
    setError('')
    setNotice('')
    if (
      !(
        form.min_fee_floor_bps <= form.destacado_sss_fee_bps &&
        form.destacado_sss_fee_bps <= form.destacado_ss_fee_bps &&
        form.destacado_ss_fee_bps <= form.destacado_s_fee_bps &&
        form.destacado_s_fee_bps <= form.base_fee_bps
      )
    ) {
      setError('Revisa los porcentajes: el suelo mínimo debe ser ≤ SSS ≤ SS ≤ S ≤ comisión base.')
      return
    }
    if (form.sss_consecutive_months <= form.ss_consecutive_months) {
      setError('Los meses consecutivos para Destacado SSS deben superar a los de SS.')
      return
    }
    setSaving(true)
    try {
      const saved = await api<RecognitionSettings>('/api/v1/admin/recognition/settings', {
        method: 'PUT',
        body: JSON.stringify(form),
      })
      setForm(saved)
      setOverview((current) => (current ? { ...current, settings: saved } : current))
      setNotice('Configuración de reconocimiento y comisiones guardada.')
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'No se pudo guardar la configuración.')
    } finally {
      setSaving(false)
    }
  }

  const runEvaluation = async (forceMonthlyCycle: boolean) => {
    if (evaluating) return
    setEvaluating(true)
    setError('')
    setNotice('')
    try {
      const result = await api<{ evaluated: number; overview: AdminRecognitionOverview }>('/api/v1/admin/recognition/evaluate', {
        method: 'POST',
        body: JSON.stringify({ force_monthly_cycle: forceMonthlyCycle }),
      })
      setOverview(result.overview)
      setNotice(
        forceMonthlyCycle
          ? `Revisión mensual ejecutada sobre ${result.evaluated} entrenadores.`
          : `Indicadores recalculados sobre ${result.evaluated} entrenadores.`,
      )
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'No se pudo ejecutar la evaluación.')
    } finally {
      setEvaluating(false)
    }
  }

  const grantDistinction = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    if (!selectedCoachId || distinctionBusy) return
    const code = distinctionCode.trim() || slugifyCode(distinctionLabel)
    setDistinctionError('')
    setDistinctionNotice('')
    if (distinctionLabel.trim().length < 2 || !code) {
      setDistinctionError('Escribe un nombre y un código válidos para la distinción.')
      return
    }
    setDistinctionBusy(true)
    try {
      const created = await api<AdminCoachDistinction>(`/api/v1/admin/coaches/${selectedCoachId}/distinctions`, {
        method: 'POST',
        body: JSON.stringify({
          code,
          label: distinctionLabel.trim(),
          description: distinctionDescription.trim(),
          icon_key: distinctionIcon || 'compass',
        }),
      })
      setOverview((current) =>
        current
          ? {
              ...current,
              summary: {
                ...current.summary,
                active_distinctions_count: current.summary.active_distinctions_count + 1,
              },
              coaches: current.coaches.map((coach) =>
                coach.coach_id === selectedCoachId
                  ? { ...coach, distinctions: [created, ...coach.distinctions] }
                  : coach,
              ),
            }
          : current,
      )
      setDistinctionNotice(`Distinción «${created.label}» otorgada.`)
    } catch (cause) {
      setDistinctionError(cause instanceof Error ? cause.message : 'No se pudo otorgar la distinción.')
    } finally {
      setDistinctionBusy(false)
    }
  }

  const revokeDistinction = async (coachId: string, distinctionId: string) => {
    setDistinctionError('')
    setDistinctionNotice('')
    try {
      await api(`/api/v1/admin/coaches/${coachId}/distinctions/${distinctionId}`, {
        method: 'DELETE',
      })
      setOverview((current) =>
        current
          ? {
              ...current,
              summary: {
                ...current.summary,
                active_distinctions_count: Math.max(0, current.summary.active_distinctions_count - 1),
              },
              coaches: current.coaches.map((coach) =>
                coach.coach_id === coachId
                  ? { ...coach, distinctions: coach.distinctions.filter((item) => item.id !== distinctionId) }
                  : coach,
              ),
            }
          : current,
      )
      setDistinctionNotice('Distinción retirada.')
    } catch (cause) {
      setDistinctionError(cause instanceof Error ? cause.message : 'No se pudo retirar la distinción.')
    }
  }

  if (loading && !overview) {
    return <p role="status">Cargando sistema de reconocimiento…</p>
  }

  return (
    <div className="admin-recognition">
      {overview && (
        <div className="admin-recognition-summary">
          <div>
            <span>Verificados</span>
            <strong>{overview.summary.tier_counts.verified}</strong>
          </div>
          <div>
            <span>Destacado S</span>
            <strong>{overview.summary.tier_counts.destacado_s}</strong>
          </div>
          <div>
            <span>Destacado SS</span>
            <strong>{overview.summary.tier_counts.destacado_ss}</strong>
          </div>
          <div>
            <span>Destacado SSS</span>
            <strong>{overview.summary.tier_counts.destacado_sss}</strong>
          </div>
          <div>
            <span>En periodo de gracia</span>
            <strong>{overview.summary.in_grace_count}</strong>
          </div>
          <div>
            <span>Distinciones manuales</span>
            <strong>{overview.summary.active_distinctions_count}</strong>
          </div>
        </div>
      )}

      {form && (
        <section className="admin-recognition-card" aria-labelledby="admin-recognition-settings-title">
          <div className="admin-recognition-card-head">
            <div>
              <h2 id="admin-recognition-settings-title">Reglas de reconocimiento y comisiones</h2>
              <p>Todos los porcentajes, umbrales, periodos e iconos son editables y se aplican sin acumular descuentos financiados por la plataforma.</p>
            </div>
            <div className="admin-recognition-head-actions">
              <Button type="button" size="sm" variant="outline" disabled={evaluating} onClick={() => void runEvaluation(false)}>
                <RefreshCw aria-hidden="true" /> Recalcular métricas
              </Button>
              <Button type="button" size="sm" variant="outline" disabled={evaluating} onClick={() => void runEvaluation(true)}>
                <Award aria-hidden="true" /> Ejecutar revisión mensual
              </Button>
            </div>
          </div>

          <form className="admin-recognition-form" onSubmit={saveSettings}>
            <fieldset disabled={saving}>
              <legend>Comisiones y suelo mínimo (%)</legend>
              <div className="admin-recognition-grid">
                <label>
                  <span>Comisión base Verificado (%)</span>
                  <input
                    type="number"
                    step="0.5"
                    min="1"
                    max="50"
                    value={form.base_fee_bps / 100}
                    onChange={(event) => updatePctField('base_fee_bps', event.target.value)}
                  />
                </label>
                <label>
                  <span>Destacado S (%)</span>
                  <input
                    type="number"
                    step="0.5"
                    min="1"
                    max="50"
                    value={form.destacado_s_fee_bps / 100}
                    onChange={(event) => updatePctField('destacado_s_fee_bps', event.target.value)}
                  />
                </label>
                <label>
                  <span>Destacado SS (%)</span>
                  <input
                    type="number"
                    step="0.5"
                    min="1"
                    max="50"
                    value={form.destacado_ss_fee_bps / 100}
                    onChange={(event) => updatePctField('destacado_ss_fee_bps', event.target.value)}
                  />
                </label>
                <label>
                  <span>Destacado SSS (%)</span>
                  <input
                    type="number"
                    step="0.5"
                    min="1"
                    max="50"
                    value={form.destacado_sss_fee_bps / 100}
                    onChange={(event) => updatePctField('destacado_sss_fee_bps', event.target.value)}
                  />
                </label>
                <label>
                  <span>Suelo mínimo duro (%)</span>
                  <input
                    type="number"
                    step="0.5"
                    min="1"
                    max="50"
                    value={form.min_fee_floor_bps / 100}
                    onChange={(event) => updatePctField('min_fee_floor_bps', event.target.value)}
                  />
                </label>
              </div>
            </fieldset>

            <fieldset disabled={saving}>
              <legend>Requisitos de calidad y periodos</legend>
              <div className="admin-recognition-grid">
                <label>
                  <span>Ventana de evaluación (días)</span>
                  <input
                    type="number"
                    min="30"
                    max="365"
                    value={form.evaluation_window_days}
                    onChange={(event) => setForm({ ...form, evaluation_window_days: Number(event.target.value) })}
                  />
                </label>
                <label>
                  <span>Días de gracia ante incumplimiento</span>
                  <input
                    type="number"
                    min="7"
                    max="90"
                    value={form.grace_period_days}
                    onChange={(event) => setForm({ ...form, grace_period_days: Number(event.target.value) })}
                  />
                </label>
                <label>
                  <span>Meses consecutivos para SS</span>
                  <input
                    type="number"
                    min="2"
                    max="24"
                    value={form.ss_consecutive_months}
                    onChange={(event) => setForm({ ...form, ss_consecutive_months: Number(event.target.value) })}
                  />
                </label>
                <label>
                  <span>Meses consecutivos para SSS</span>
                  <input
                    type="number"
                    min="3"
                    max="36"
                    value={form.sss_consecutive_months}
                    onChange={(event) => setForm({ ...form, sss_consecutive_months: Number(event.target.value) })}
                  />
                </label>
                <label>
                  <span>Sesiones mínimas en ventana</span>
                  <input
                    type="number"
                    min="1"
                    max="200"
                    value={form.min_sessions_90d}
                    onChange={(event) => setForm({ ...form, min_sessions_90d: Number(event.target.value) })}
                  />
                </label>
                <label>
                  <span>Valoración media mínima</span>
                  <input
                    type="number"
                    step="0.05"
                    min="3"
                    max="5"
                    value={form.min_rating_90d}
                    onChange={(event) => setForm({ ...form, min_rating_90d: Number(event.target.value) })}
                  />
                </label>
                <label>
                  <span>Clientes mínimos con reseña</span>
                  <input
                    type="number"
                    min="1"
                    max="100"
                    value={form.min_unique_reviewers_90d}
                    onChange={(event) => setForm({ ...form, min_unique_reviewers_90d: Number(event.target.value) })}
                  />
                </label>
                <label>
                  <span>Fiabilidad mínima (%)</span>
                  <input
                    type="number"
                    step="0.5"
                    min="50"
                    max="100"
                    value={form.min_reliability_percent}
                    onChange={(event) => setForm({ ...form, min_reliability_percent: Number(event.target.value) })}
                  />
                </label>
                <label>
                  <span>Respuesta mediana máx. (min)</span>
                  <input
                    type="number"
                    min="15"
                    max="2880"
                    value={form.max_median_response_minutes}
                    onChange={(event) => setForm({ ...form, max_median_response_minutes: Number(event.target.value) })}
                  />
                </label>
              </div>
            </fieldset>

            <fieldset disabled={saving}>
              <legend>Criterios de Nueva promesa</legend>
              <div className="admin-recognition-grid">
                <label>
                  <span>Ventana inicial (días desde verificación)</span>
                  <input
                    type="number"
                    min="14"
                    max="180"
                    value={form.rising_star_window_days}
                    onChange={(event) => setForm({ ...form, rising_star_window_days: Number(event.target.value) })}
                  />
                </label>
                <label>
                  <span>Límite máximo de sesiones</span>
                  <input
                    type="number"
                    min="2"
                    max="50"
                    value={form.rising_star_max_sessions}
                    onChange={(event) => setForm({ ...form, rising_star_max_sessions: Number(event.target.value) })}
                  />
                </label>
                <label>
                  <span>Buenas sesiones para activarse</span>
                  <input
                    type="number"
                    min="1"
                    max="10"
                    value={form.rising_star_min_good_sessions}
                    onChange={(event) => setForm({ ...form, rising_star_min_good_sessions: Number(event.target.value) })}
                  />
                </label>
                <label>
                  <span>Valoración mínima Nueva promesa</span>
                  <input
                    type="number"
                    step="0.05"
                    min="3"
                    max="5"
                    value={form.rising_star_min_rating}
                    onChange={(event) => setForm({ ...form, rising_star_min_rating: Number(event.target.value) })}
                  />
                </label>
              </div>
            </fieldset>

            <fieldset disabled={saving}>
              <legend>Iconos de insignias y rangos</legend>
              <div className="admin-recognition-icons">
                <IconPicker
                  label="Insignia pública Destacado"
                  value={form.featured_badge_icon}
                  allowAuto={false}
                  allowedGroups={['badges', 'ranks']}
                  onChange={(next) => setForm({ ...form, featured_badge_icon: next })}
                />
                <IconPicker
                  label="Insignia Nueva promesa"
                  value={form.rising_star_icon}
                  allowAuto={false}
                  allowedGroups={['badges', 'wellness']}
                  onChange={(next) => setForm({ ...form, rising_star_icon: next })}
                />
                <IconPicker
                  label="Insignia Pionero por defecto"
                  value={form.pioneer_icon}
                  allowAuto={false}
                  allowedGroups={['badges', 'sports']}
                  onChange={(next) => setForm({ ...form, pioneer_icon: next })}
                />
              </div>
            </fieldset>

            {error && <p className="form-error" role="alert">{error}</p>}
            {notice && <p className="admin-category-created" role="status"><CheckCircle2 aria-hidden="true" /> {notice}</p>}

            <div className="admin-recognition-actions">
              <Button type="submit" disabled={saving}>Guardar configuración</Button>
            </div>
          </form>
        </section>
      )}

      <section className="admin-recognition-card" aria-labelledby="admin-distinction-title">
        <h2 id="admin-distinction-title">Otorgar distinción manual (Pionero y otras)</h2>
        <p>Asigna hitos permanentes visibles en la ficha del entrenador sin alterar el orden de búsqueda.</p>
        <div className="admin-distinction-presets" role="group" aria-label="Plantillas de distinción">
          {DISTINCTION_PRESETS.map((preset) => (
            <button
              type="button"
              key={preset.code}
              className={distinctionCode === preset.code ? 'is-active' : ''}
              onClick={() => {
                setDistinctionCode(preset.code)
                setDistinctionLabel(preset.label)
                setDistinctionDescription(preset.description)
                setDistinctionIcon(preset.icon_key)
              }}
            >
              {preset.label}
            </button>
          ))}
        </div>

        <form className="admin-recognition-form" onSubmit={grantDistinction}>
          <div className="admin-recognition-grid">
            <label>
              <span>Entrenador</span>
              <select
                required
                value={selectedCoachId}
                onChange={(event) => setSelectedCoachId(event.target.value)}
              >
                <option value="">Selecciona un entrenador</option>
                {(overview?.coaches || []).map((coach) => (
                  <option value={coach.coach_id} key={coach.coach_id}>
                    {coach.display_name} ({coach.tier_label})
                  </option>
                ))}
              </select>
            </label>
            <label>
              <span>Nombre de la distinción</span>
              <input
                value={distinctionLabel}
                onChange={(event) => {
                  const val = event.target.value
                  setDistinctionLabel(val)
                  setDistinctionCode(slugifyCode(val))
                }}
                required
                minLength={2}
                maxLength={60}
              />
            </label>
            <label>
              <span>Código interno</span>
              <input
                value={distinctionCode}
                onChange={(event) => setDistinctionCode(event.target.value)}
                pattern="[a-z0-9]+(?:-[a-z0-9]+)*"
                required
                maxLength={48}
              />
            </label>
            <label>
              <span>Descripción breve</span>
              <input
                value={distinctionDescription}
                onChange={(event) => setDistinctionDescription(event.target.value)}
                maxLength={240}
              />
            </label>
          </div>

          <IconPicker
            label="Icono de la distinción"
            value={distinctionIcon}
            allowAuto={false}
            allowedGroups={['badges', 'ranks', 'sports', 'disciplines', 'wellness']}
            onChange={setDistinctionIcon}
          />

          {distinctionError && <p className="form-error" role="alert">{distinctionError}</p>}
          {distinctionNotice && <p className="admin-category-created" role="status"><CheckCircle2 aria-hidden="true" /> {distinctionNotice}</p>}

          <div className="admin-recognition-actions">
            <Button type="submit" disabled={distinctionBusy || !selectedCoachId}>
              Otorgar distinción
            </Button>
          </div>
        </form>
      </section>

      <section className="admin-recognition-card" aria-labelledby="admin-coaches-rank-title">
        <div className="admin-recognition-card-head">
          <div>
            <h2 id="admin-coaches-rank-title">Estado de entrenadores</h2>
            <p>{filteredCoaches.length} entrenadores registrados</p>
          </div>
          <label className="admin-recognition-search">
            <span>Buscar</span>
            <input
              type="search"
              value={coachQuery}
              onChange={(event) => setCoachQuery(event.target.value)}
              placeholder="Nombre, ciudad o subrango…"
            />
          </label>
        </div>

        <div className="admin-recognition-coach-list">
          {filteredCoaches.map((coach) => (
            <article className="admin-recognition-coach-row" key={coach.coach_id}>
              <div className="admin-recognition-coach-main">
                <strong>{coach.display_name}</strong>
                <span>{coach.city || 'Online'} · {coach.headline || 'Sin titular'}</span>
                <div className="admin-recognition-coach-tags">
                  <RankBadge tier={coach.tier} compact />
                  <span className="admin-recognition-fee-pill">{(coach.effective_fee_bps / 100).toFixed(1).replace(/\.0$/, '')} % comisión</span>
                  {coach.consecutive_months > 0 && (
                    <span className="admin-recognition-meta-pill">{coach.consecutive_months} meses</span>
                  )}
                  {coach.in_grace && (
                    <span className="admin-recognition-grace-pill">
                      <AlertTriangle aria-hidden="true" /> En gracia
                    </span>
                  )}
                  {coach.verification_status !== 'verified' && (
                    <span className="admin-recognition-muted-pill">
                      <ShieldAlert aria-hidden="true" /> {coach.verification_status}
                    </span>
                  )}
                </div>
              </div>

              <dl className="admin-recognition-coach-metrics">
                <div>
                  <dt>90 días</dt>
                  <dd>{coach.sessions_90d} ses.</dd>
                </div>
                <div>
                  <dt>Media</dt>
                  <dd>{coach.rating_90d != null ? coach.rating_90d.toFixed(2) : '—'}</dd>
                </div>
                <div>
                  <dt>Fiabilidad</dt>
                  <dd>{coach.reliability_90d != null ? `${coach.reliability_90d.toFixed(0)} %` : '—'}</dd>
                </div>
                <div>
                  <dt>Repetición</dt>
                  <dd>{coach.repeat_rate_90d != null ? `${coach.repeat_rate_90d.toFixed(0)} %` : '—'}</dd>
                </div>
                <div>
                  <dt>Ahorro</dt>
                  <dd>{euroPrice.format(coach.lifetime_fee_savings_cents / 100)}</dd>
                </div>
              </dl>

              {coach.distinctions.length > 0 && (
                <div className="admin-recognition-coach-distinctions">
                  {coach.distinctions.map((dist) => (
                    <span className="admin-distinction-chip" key={dist.id}>
                      <MilestoneBadge label={dist.label} iconKey={dist.icon_key} detail={dist.description} kind="manual" />
                      <button
                        type="button"
                        aria-label={`Retirar ${dist.label} a ${coach.display_name}`}
                        onClick={() => void revokeDistinction(coach.coach_id, dist.id)}
                      >
                        <Trash2 aria-hidden="true" />
                      </button>
                    </span>
                  ))}
                </div>
              )}
            </article>
          ))}
          {!filteredCoaches.length && <p className="recognition-empty-copy">No hay entrenadores que coincidan con el filtro.</p>}
        </div>
      </section>
    </div>
  )
}
