import { useEffect, useMemo, useState, type FormEvent } from 'react'
import { AlertTriangle, Award, CheckCircle2, RefreshCw, Trash2 } from 'lucide-react'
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

type AdminRecognitionTab = 'coaches' | 'distinctions' | 'rules'

const DISTINCTION_PRESETS = [
  { code: 'pionero', label: 'Pionero', icon_key: 'compass', description: 'Uno de los primeros entrenadores en CoachConnect.' },
  { code: 'embajador', label: 'Embajador', icon_key: 'handshake', description: 'Referente de la comunidad.' },
  { code: 'mentor', label: 'Mentor', icon_key: 'lightbulb', description: 'Apoya estándares de calidad.' },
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
  const [subTab, setSubTab] = useState<AdminRecognitionTab>('coaches')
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
  const [distinctionDescription, setDistinctionDescription] = useState('Uno de los primeros entrenadores en CoachConnect.')
  const [distinctionIcon, setDistinctionIcon] = useState('compass')
  const [distinctionBusy, setDistinctionBusy] = useState(false)
  const [distinctionError, setDistinctionError] = useState('')
  const [distinctionNotice, setDistinctionNotice] = useState('')

  useEffect(() => {
    let active = true
    setLoading(true)
    setError('')
    api<AdminRecognitionOverview>('/api/v1/admin/recognition', { cache: 'no-store' })
      .then((data) => {
        if (!active) return
        setOverview(data)
        setForm(data.settings)
        setDistinctionIcon(data.settings.pioneer_icon || 'compass')
        if (data.coaches.length > 0) setSelectedCoachId(data.coaches[0].coach_id)
      })
      .catch((cause) => {
        if (active) setError(cause instanceof Error ? cause.message : 'No se pudo cargar reconocimiento.')
      })
      .finally(() => {
        if (active) setLoading(false)
      })
    return () => {
      active = false
    }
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
      setError('Orden requerido: suelo ≤ SSS ≤ SS ≤ S ≤ base.')
      return
    }
    if (form.sss_consecutive_months <= form.ss_consecutive_months) {
      setError('Los meses para SSS deben superar a los de SS.')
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
      setNotice('Configuración guardada.')
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'No se pudo guardar.')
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
          ? `Revisión mensual aplicada a ${result.evaluated} entrenadores.`
          : `Métricas recalculadas (${result.evaluated} entrenadores).`,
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
      setDistinctionError('Escribe un nombre y código válidos.')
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
      setDistinctionNotice(`«${created.label}» otorgada.`)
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
    return <p role="status">Cargando reconocimiento…</p>
  }

  return (
    <div className="admin-rec">
      {overview && (
        <div className="admin-rec-summary">
          <div><span>Verificados</span><strong>{overview.summary.tier_counts.verified}</strong></div>
          <div><span>S</span><strong>{overview.summary.tier_counts.destacado_s}</strong></div>
          <div><span>SS</span><strong>{overview.summary.tier_counts.destacado_ss}</strong></div>
          <div><span>SSS</span><strong>{overview.summary.tier_counts.destacado_sss}</strong></div>
          <div><span>En gracia</span><strong>{overview.summary.in_grace_count}</strong></div>
          <div><span>Distinciones</span><strong>{overview.summary.active_distinctions_count}</strong></div>
        </div>
      )}

      <nav className="rec-subtabs" role="tablist" aria-label="Gestión de reconocimiento">
        <button type="button" role="tab" aria-selected={subTab === 'coaches'} className={subTab === 'coaches' ? 'is-active' : ''} onClick={() => setSubTab('coaches')}>
          Entrenadores <span className="rec-tab-count">{overview?.coaches.length ?? 0}</span>
        </button>
        <button type="button" role="tab" aria-selected={subTab === 'distinctions'} className={subTab === 'distinctions' ? 'is-active' : ''} onClick={() => setSubTab('distinctions')}>
          Distinciones <span className="rec-tab-count">{overview?.summary.active_distinctions_count ?? 0}</span>
        </button>
        <button type="button" role="tab" aria-selected={subTab === 'rules'} className={subTab === 'rules' ? 'is-active' : ''} onClick={() => setSubTab('rules')}>
          Reglas e iconos
        </button>
      </nav>

      {error && <p className="form-error" role="alert">{error}</p>}
      {notice && <p className="admin-category-created" role="status"><CheckCircle2 aria-hidden="true" /> {notice}</p>}
      {distinctionError && <p className="form-error" role="alert">{distinctionError}</p>}
      {distinctionNotice && <p className="admin-category-created" role="status"><CheckCircle2 aria-hidden="true" /> {distinctionNotice}</p>}

      {subTab === 'coaches' && (
        <section className="admin-rec-section" role="tabpanel" aria-label="Entrenadores">
          <div className="admin-rec-toolbar">
            <label className="admin-rec-search">
              <span>Buscar</span>
              <input
                type="search"
                value={coachQuery}
                onChange={(event) => setCoachQuery(event.target.value)}
                placeholder="Nombre, ciudad o rango…"
              />
            </label>
            <div className="admin-rec-actions">
              <Button type="button" size="sm" variant="outline" disabled={evaluating} onClick={() => void runEvaluation(false)}>
                <RefreshCw aria-hidden="true" /> Recalcular
              </Button>
              <Button type="button" size="sm" variant="outline" disabled={evaluating} onClick={() => void runEvaluation(true)}>
                <Award aria-hidden="true" /> Revisión mensual
              </Button>
            </div>
          </div>

          <div className="admin-rec-list">
            {filteredCoaches.map((coach) => (
              <article className="admin-rec-row" key={coach.coach_id}>
                <div className="admin-rec-coach">
                  <strong>{coach.display_name}</strong>
                  <span>{coach.city || 'Online'}</span>
                  <div className="admin-rec-tags">
                    <RankBadge tier={coach.tier} compact />
                    <span className="admin-rec-mono">{(coach.effective_fee_bps / 100).toFixed(1).replace(/\.0$/, '')} %</span>
                    {coach.in_grace && (
                      <span className="admin-rec-grace">
                        <AlertTriangle aria-hidden="true" /> En gracia
                      </span>
                    )}
                  </div>
                </div>

                <dl className="admin-rec-metrics">
                  <div><dt>90 d</dt><dd>{coach.sessions_90d}</dd></div>
                  <div><dt>Media</dt><dd>{coach.rating_90d != null ? coach.rating_90d.toFixed(2) : '—'}</dd></div>
                  <div><dt>Fiab.</dt><dd>{coach.reliability_90d != null ? `${coach.reliability_90d.toFixed(0)} %` : '—'}</dd></div>
                  <div><dt>Ahorro</dt><dd>{euroPrice.format(coach.lifetime_fee_savings_cents / 100)}</dd></div>
                </dl>

                <div className="admin-rec-distinctions">
                  {coach.distinctions.map((dist) => (
                    <span className="admin-rec-chip" key={dist.id}>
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
                  <button
                    type="button"
                    className="admin-rec-grant-link"
                    onClick={() => {
                      setSelectedCoachId(coach.coach_id)
                      setSubTab('distinctions')
                    }}
                  >
                    + Distinción
                  </button>
                </div>
              </article>
            ))}
            {!filteredCoaches.length && <p className="admin-rec-empty">Sin entrenadores en esta vista.</p>}
          </div>
        </section>
      )}

      {subTab === 'distinctions' && (
        <section className="admin-rec-section" role="tabpanel" aria-label="Distinciones">
          <div className="admin-rec-presets" role="group" aria-label="Plantillas">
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

          <form className="admin-rec-form" onSubmit={grantDistinction}>
            <div className="admin-rec-grid">
              <label>
                <span>Entrenador</span>
                <select required value={selectedCoachId} onChange={(event) => setSelectedCoachId(event.target.value)}>
                  <option value="">Selecciona entrenador</option>
                  {(overview?.coaches || []).map((coach) => (
                    <option value={coach.coach_id} key={coach.coach_id}>
                      {coach.display_name} ({coach.tier_label})
                    </option>
                  ))}
                </select>
              </label>
              <label>
                <span>Nombre</span>
                <input
                  value={distinctionLabel}
                  onChange={(event) => {
                    setDistinctionLabel(event.target.value)
                    setDistinctionCode(slugifyCode(event.target.value))
                  }}
                  required
                  minLength={2}
                  maxLength={60}
                />
              </label>
              <label>
                <span>Código</span>
                <input
                  value={distinctionCode}
                  onChange={(event) => setDistinctionCode(event.target.value)}
                  pattern="[a-z0-9]+(?:-[a-z0-9]+)*"
                  required
                  maxLength={48}
                />
              </label>
              <label>
                <span>Descripción</span>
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

            <div className="admin-rec-actions">
              <Button type="submit" disabled={distinctionBusy || !selectedCoachId}>
                Otorgar distinción
              </Button>
            </div>
          </form>
        </section>
      )}

      {subTab === 'rules' && form && (
        <section className="admin-rec-section" role="tabpanel" aria-label="Reglas e iconos">
          <form className="admin-rec-form" onSubmit={saveSettings}>
            <fieldset disabled={saving}>
              <legend>Comisiones (%)</legend>
              <div className="admin-rec-grid">
                <label>
                  <span>Base Verificado (%)</span>
                  <input type="number" step="0.5" min="1" max="50" value={form.base_fee_bps / 100} onChange={(e) => updatePctField('base_fee_bps', e.target.value)} />
                </label>
                <label>
                  <span>Destacado S (%)</span>
                  <input type="number" step="0.5" min="1" max="50" value={form.destacado_s_fee_bps / 100} onChange={(e) => updatePctField('destacado_s_fee_bps', e.target.value)} />
                </label>
                <label>
                  <span>Destacado SS (%)</span>
                  <input type="number" step="0.5" min="1" max="50" value={form.destacado_ss_fee_bps / 100} onChange={(e) => updatePctField('destacado_ss_fee_bps', e.target.value)} />
                </label>
                <label>
                  <span>Destacado SSS (%)</span>
                  <input type="number" step="0.5" min="1" max="50" value={form.destacado_sss_fee_bps / 100} onChange={(e) => updatePctField('destacado_sss_fee_bps', e.target.value)} />
                </label>
                <label>
                  <span>Suelo mínimo (%)</span>
                  <input type="number" step="0.5" min="1" max="50" value={form.min_fee_floor_bps / 100} onChange={(e) => updatePctField('min_fee_floor_bps', e.target.value)} />
                </label>
              </div>
            </fieldset>

            <fieldset disabled={saving}>
              <legend>Requisitos y periodos</legend>
              <div className="admin-rec-grid">
                <label>
                  <span>Ventana (días)</span>
                  <input type="number" min="30" max="365" value={form.evaluation_window_days} onChange={(e) => setForm({ ...form, evaluation_window_days: Number(e.target.value) })} />
                </label>
                <label>
                  <span>Gracia (días)</span>
                  <input type="number" min="7" max="90" value={form.grace_period_days} onChange={(e) => setForm({ ...form, grace_period_days: Number(e.target.value) })} />
                </label>
                <label>
                  <span>Meses para SS</span>
                  <input type="number" min="2" max="24" value={form.ss_consecutive_months} onChange={(e) => setForm({ ...form, ss_consecutive_months: Number(e.target.value) })} />
                </label>
                <label>
                  <span>Meses para SSS</span>
                  <input type="number" min="3" max="36" value={form.sss_consecutive_months} onChange={(e) => setForm({ ...form, sss_consecutive_months: Number(e.target.value) })} />
                </label>
                <label>
                  <span>Sesiones mínimas</span>
                  <input type="number" min="1" max="200" value={form.min_sessions_90d} onChange={(e) => setForm({ ...form, min_sessions_90d: Number(e.target.value) })} />
                </label>
                <label>
                  <span>Valoración mínima</span>
                  <input type="number" step="0.05" min="3" max="5" value={form.min_rating_90d} onChange={(e) => setForm({ ...form, min_rating_90d: Number(e.target.value) })} />
                </label>
                <label>
                  <span>Reseñas mínimas</span>
                  <input type="number" min="1" max="100" value={form.min_unique_reviewers_90d} onChange={(e) => setForm({ ...form, min_unique_reviewers_90d: Number(e.target.value) })} />
                </label>
                <label>
                  <span>Fiabilidad mínima (%)</span>
                  <input type="number" step="0.5" min="50" max="100" value={form.min_reliability_percent} onChange={(e) => setForm({ ...form, min_reliability_percent: Number(e.target.value) })} />
                </label>
                <label>
                  <span>Gestión máx. de solicitudes (min)</span>
                  <input type="number" min="15" max="2880" value={form.max_median_response_minutes} onChange={(e) => setForm({ ...form, max_median_response_minutes: Number(e.target.value) })} />
                </label>
              </div>
            </fieldset>

            <fieldset disabled={saving}>
              <legend>Nueva promesa</legend>
              <div className="admin-rec-grid">
                <label>
                  <span>Ventana inicial (días)</span>
                  <input type="number" min="14" max="180" value={form.rising_star_window_days} onChange={(e) => setForm({ ...form, rising_star_window_days: Number(e.target.value) })} />
                </label>
                <label>
                  <span>Máx. sesiones</span>
                  <input type="number" min="2" max="50" value={form.rising_star_max_sessions} onChange={(e) => setForm({ ...form, rising_star_max_sessions: Number(e.target.value) })} />
                </label>
                <label>
                  <span>Buenas sesiones mín.</span>
                  <input type="number" min="1" max="10" value={form.rising_star_min_good_sessions} onChange={(e) => setForm({ ...form, rising_star_min_good_sessions: Number(e.target.value) })} />
                </label>
                <label>
                  <span>Valoración mín.</span>
                  <input type="number" step="0.05" min="3" max="5" value={form.rising_star_min_rating} onChange={(e) => setForm({ ...form, rising_star_min_rating: Number(e.target.value) })} />
                </label>
              </div>
            </fieldset>

            <fieldset disabled={saving}>
              <legend>Iconos</legend>
              <div className="admin-rec-icons">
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
                  label="Insignia Pionero"
                  value={form.pioneer_icon}
                  allowAuto={false}
                  allowedGroups={['badges', 'sports']}
                  onChange={(next) => setForm({ ...form, pioneer_icon: next })}
                />
              </div>
            </fieldset>

            <div className="admin-rec-actions">
              <Button type="submit" disabled={saving}>Guardar configuración</Button>
            </div>
          </form>
        </section>
      )}
    </div>
  )
}
