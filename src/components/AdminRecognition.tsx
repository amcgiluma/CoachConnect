import { useEffect, useMemo, useState, type FormEvent } from 'react'
import { AlertTriangle, Archive, Award, CheckCircle2, Plus, RefreshCw, RotateCcw, Trash2 } from 'lucide-react'
import { euroPrice } from '../data'
import { api } from '../lib/api'
import { getCatalogIcon } from './icons/iconCatalog'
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

export type DistinctionType = {
  code: string
  label: string
  description: string
  icon_key: string
  custom_fees_enabled: boolean
  base_fee_bps: number | null
  destacado_s_fee_bps: number | null
  destacado_ss_fee_bps: number | null
  destacado_sss_fee_bps: number | null
  custom_progression_enabled: boolean
  ss_consecutive_months: number | null
  sss_consecutive_months: number | null
  active: boolean
  sort_order: number
  holders_count?: number
}

export type AdminCoachDistinction = {
  id: string
  coach_id: string
  code: string
  label: string
  description: string
  icon_key: string
  granted_at: string
  coach_effective_fee_bps?: number
  coach_tier?: CoachRankTier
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
  active_program_label?: string | null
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
    distinction_types_count?: number
  }
  distinction_types?: DistinctionType[]
  coaches: AdminCoachRecognitionRow[]
}

type AdminRecognitionTab = 'coaches' | 'distinctions' | 'rules'

type DistinctionDraft = {
  code: string
  label: string
  description: string
  icon_key: string
  custom_fees_enabled: boolean
  base_fee_bps: number
  destacado_s_fee_bps: number
  destacado_ss_fee_bps: number
  destacado_sss_fee_bps: number
  custom_progression_enabled: boolean
  ss_consecutive_months: number
  sss_consecutive_months: number
  active: boolean
  sort_order: number
}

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

function formatPct(bps: number) {
  return `${(bps / 100).toFixed(1).replace(/\.0$/, '')} %`
}

function formatDistinctionSummary(dtype: DistinctionType) {
  const parts: string[] = []
  if (
    dtype.custom_fees_enabled &&
    dtype.base_fee_bps != null &&
    dtype.destacado_s_fee_bps != null &&
    dtype.destacado_ss_fee_bps != null &&
    dtype.destacado_sss_fee_bps != null
  ) {
    const vals = [
      dtype.base_fee_bps,
      dtype.destacado_s_fee_bps,
      dtype.destacado_ss_fee_bps,
      dtype.destacado_sss_fee_bps,
    ].map((v) => (v / 100).toFixed(1).replace(/\.0$/, ''))
    parts.push(`${vals.join(' / ')} %`)
  }
  if (dtype.custom_progression_enabled && dtype.ss_consecutive_months != null && dtype.sss_consecutive_months != null) {
    parts.push(`SS ${dtype.ss_consecutive_months}m · SSS ${dtype.sss_consecutive_months}m`)
  }
  return parts.length > 0 ? parts.join(' · ') : 'Solo insignia'
}

function makeEmptyDraft(settings?: RecognitionSettings | null): DistinctionDraft {
  return {
    code: '',
    label: '',
    description: '',
    icon_key: 'award',
    custom_fees_enabled: false,
    base_fee_bps: settings?.base_fee_bps ?? 1500,
    destacado_s_fee_bps: settings?.destacado_s_fee_bps ?? 1300,
    destacado_ss_fee_bps: settings?.destacado_ss_fee_bps ?? 1200,
    destacado_sss_fee_bps: settings?.destacado_sss_fee_bps ?? 1000,
    custom_progression_enabled: false,
    ss_consecutive_months: Math.max(1, (settings?.ss_consecutive_months ?? 3) - 1),
    sss_consecutive_months: Math.max(2, (settings?.sss_consecutive_months ?? 6) - 2),
    active: true,
    sort_order: 100,
  }
}

function draftFromDistinction(dtype: DistinctionType, settings?: RecognitionSettings | null): DistinctionDraft {
  return {
    code: dtype.code,
    label: dtype.label,
    description: dtype.description,
    icon_key: dtype.icon_key || 'compass',
    custom_fees_enabled: dtype.custom_fees_enabled,
    base_fee_bps: dtype.base_fee_bps ?? settings?.base_fee_bps ?? 1500,
    destacado_s_fee_bps: dtype.destacado_s_fee_bps ?? settings?.destacado_s_fee_bps ?? 1300,
    destacado_ss_fee_bps: dtype.destacado_ss_fee_bps ?? settings?.destacado_ss_fee_bps ?? 1200,
    destacado_sss_fee_bps: dtype.destacado_sss_fee_bps ?? settings?.destacado_sss_fee_bps ?? 1000,
    custom_progression_enabled: dtype.custom_progression_enabled,
    ss_consecutive_months: dtype.ss_consecutive_months ?? settings?.ss_consecutive_months ?? 3,
    sss_consecutive_months: dtype.sss_consecutive_months ?? settings?.sss_consecutive_months ?? 6,
    active: dtype.active,
    sort_order: dtype.sort_order ?? 100,
  }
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
  const [assignBusyCoachId, setAssignBusyCoachId] = useState<string | null>(null)

  const [editingCode, setEditingCode] = useState<string | null>(null)
  const [draft, setDraft] = useState<DistinctionDraft>(() => makeEmptyDraft(null))
  const [typeBusy, setTypeBusy] = useState(false)
  const [typeError, setTypeError] = useState('')
  const [typeNotice, setTypeNotice] = useState('')

  const loadOverview = async (silent = false) => {
    if (!silent) setLoading(true)
    try {
      const data = await api<AdminRecognitionOverview>('/api/v1/admin/recognition', { cache: 'no-store' })
      setOverview(data)
      setForm(data.settings)
      const types = data.distinction_types || []
      setEditingCode((current) => {
        if (current && types.some((t) => t.code === current)) {
          const found = types.find((t) => t.code === current)
          if (found) setDraft(draftFromDistinction(found, data.settings))
          return current
        }
        if (types.length > 0 && !silent) {
          setDraft(draftFromDistinction(types[0], data.settings))
          return types[0].code
        }
        if (!silent) setDraft(makeEmptyDraft(data.settings))
        return current
      })
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'No se pudo cargar reconocimiento.')
    } finally {
      if (!silent) setLoading(false)
    }
  }

  useEffect(() => {
    void loadOverview(false)
  }, [])

  const distinctionTypes = useMemo(() => overview?.distinction_types || [], [overview])
  const activeDistinctionTypes = useMemo(
    () => distinctionTypes.filter((item) => item.active),
    [distinctionTypes],
  )

  const filteredCoaches = useMemo(() => {
    const coaches = overview?.coaches || []
    const q = coachQuery.trim().toLocaleLowerCase('es')
    if (!q) return coaches
    return coaches.filter(
      (item) =>
        item.display_name.toLocaleLowerCase('es').includes(q) ||
        item.city.toLocaleLowerCase('es').includes(q) ||
        item.tier_label.toLocaleLowerCase('es').includes(q) ||
        (item.active_program_label || '').toLocaleLowerCase('es').includes(q),
    )
  }, [coachQuery, overview])

  const featuredTotal = useMemo(() => {
    if (!overview) return 0
    const counts = overview.summary.tier_counts
    return counts.destacado_s + counts.destacado_ss + counts.destacado_sss
  }, [overview])

  const updatePctField = (
    key: 'base_fee_bps' | 'destacado_s_fee_bps' | 'destacado_ss_fee_bps' | 'destacado_sss_fee_bps' | 'min_fee_floor_bps',
    pctValue: string,
  ) => {
    const parsed = Number(pctValue)
    if (Number.isNaN(parsed)) return
    setForm((current) => (current ? { ...current, [key]: Math.round(parsed * 100) } : current))
  }

  const updateDraftPctField = (
    key: 'base_fee_bps' | 'destacado_s_fee_bps' | 'destacado_ss_fee_bps' | 'destacado_sss_fee_bps',
    pctValue: string,
  ) => {
    const parsed = Number(pctValue)
    if (Number.isNaN(parsed)) return
    setDraft((current) => ({ ...current, [key]: Math.round(parsed * 100) }))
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
      setNotice('Reglas generales guardadas.')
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

  const quickGrantDistinction = async (coachId: string, code: string) => {
    if (!code || assignBusyCoachId) return
    const dtype = distinctionTypes.find((item) => item.code === code)
    if (!dtype) return
    setAssignBusyCoachId(coachId)
    setError('')
    setNotice('')
    try {
      const created = await api<AdminCoachDistinction>(`/api/v1/admin/coaches/${coachId}/distinctions`, {
        method: 'POST',
        body: JSON.stringify({ code: dtype.code }),
      })
      setOverview((current) => {
        if (!current) return current
        const nextTypes = (current.distinction_types || []).map((t) =>
          t.code === dtype.code ? { ...t, holders_count: (t.holders_count || 0) + 1 } : t,
        )
        return {
          ...current,
          summary: {
            ...current.summary,
            active_distinctions_count: current.summary.active_distinctions_count + 1,
          },
          distinction_types: nextTypes,
          coaches: current.coaches.map((coach) => {
            if (coach.coach_id !== coachId) return coach
            const nextDists = [created, ...coach.distinctions]
            const nextProgram =
              dtype.custom_fees_enabled || dtype.custom_progression_enabled
                ? coach.active_program_label
                  ? `${coach.active_program_label} · ${dtype.label}`
                  : dtype.label
                : coach.active_program_label
            return {
              ...coach,
              distinctions: nextDists,
              effective_fee_bps: created.coach_effective_fee_bps ?? coach.effective_fee_bps,
              tier: created.coach_tier ?? coach.tier,
              active_program_label: nextProgram,
            }
          }),
        }
      })
      setNotice(`«${created.label}» asignada.`)
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'No se pudo asignar la distinción.')
    } finally {
      setAssignBusyCoachId(null)
    }
  }

  const revokeDistinction = async (coachId: string, distinctionId: string, code: string) => {
    setError('')
    setNotice('')
    try {
      const revoked = await api<AdminCoachDistinction>(`/api/v1/admin/coaches/${coachId}/distinctions/${distinctionId}`, {
        method: 'DELETE',
      })
      setOverview((current) => {
        if (!current) return current
        const typesByCode = new Map((current.distinction_types || []).map((t) => [t.code, t]))
        const nextTypes = (current.distinction_types || []).map((t) =>
          t.code === code ? { ...t, holders_count: Math.max(0, (t.holders_count || 0) - 1) } : t,
        )
        return {
          ...current,
          summary: {
            ...current.summary,
            active_distinctions_count: Math.max(0, current.summary.active_distinctions_count - 1),
          },
          distinction_types: nextTypes,
          coaches: current.coaches.map((coach) => {
            if (coach.coach_id !== coachId) return coach
            const remaining = coach.distinctions.filter((item) => item.id !== distinctionId)
            const customLabels = remaining
              .map((d) => typesByCode.get(d.code))
              .filter((t): t is DistinctionType => Boolean(t && t.active && (t.custom_fees_enabled || t.custom_progression_enabled)))
              .map((t) => t.label)
            return {
              ...coach,
              distinctions: remaining,
              effective_fee_bps: revoked.coach_effective_fee_bps ?? coach.effective_fee_bps,
              tier: revoked.coach_tier ?? coach.tier,
              active_program_label: customLabels.length > 0 ? customLabels.join(' · ') : null,
            }
          }),
        }
      })
      setNotice('Distinción retirada.')
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'No se pudo retirar la distinción.')
    }
  }

  const startCreateDistinctionType = () => {
    setEditingCode(null)
    setDraft(makeEmptyDraft(form))
    setTypeError('')
    setTypeNotice('')
  }

  const selectDistinctionType = (dtype: DistinctionType) => {
    setEditingCode(dtype.code)
    setDraft(draftFromDistinction(dtype, form))
    setTypeError('')
    setTypeNotice('')
  }

  const saveDistinctionType = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    if (typeBusy) return
    setTypeError('')
    setTypeNotice('')

    const code = editingCode || draft.code.trim() || slugifyCode(draft.label)
    if (draft.label.trim().length < 2 || !code) {
      setTypeError('Escribe un nombre y código válidos.')
      return
    }
    const floorBps = form?.min_fee_floor_bps ?? 800
    if (draft.custom_fees_enabled) {
      if (draft.destacado_sss_fee_bps < floorBps) {
        setTypeError(`La comisión más baja no puede bajar del suelo global (${formatPct(floorBps)}).`)
        return
      }
      if (
        !(
          draft.destacado_sss_fee_bps <= draft.destacado_ss_fee_bps &&
          draft.destacado_ss_fee_bps <= draft.destacado_s_fee_bps &&
          draft.destacado_s_fee_bps <= draft.base_fee_bps
        )
      ) {
        setTypeError('Orden requerido: SSS ≤ SS ≤ S ≤ Verificado.')
        return
      }
    }
    if (draft.custom_progression_enabled && draft.sss_consecutive_months <= draft.ss_consecutive_months) {
      setTypeError('Los meses para SSS deben superar a los de SS.')
      return
    }

    const body = {
      code,
      label: draft.label.trim(),
      description: draft.description.trim(),
      icon_key: draft.icon_key || 'compass',
      custom_fees_enabled: draft.custom_fees_enabled,
      base_fee_bps: draft.custom_fees_enabled ? draft.base_fee_bps : null,
      destacado_s_fee_bps: draft.custom_fees_enabled ? draft.destacado_s_fee_bps : null,
      destacado_ss_fee_bps: draft.custom_fees_enabled ? draft.destacado_ss_fee_bps : null,
      destacado_sss_fee_bps: draft.custom_fees_enabled ? draft.destacado_sss_fee_bps : null,
      custom_progression_enabled: draft.custom_progression_enabled,
      ss_consecutive_months: draft.custom_progression_enabled ? draft.ss_consecutive_months : null,
      sss_consecutive_months: draft.custom_progression_enabled ? draft.sss_consecutive_months : null,
      active: draft.active,
      sort_order: draft.sort_order,
    }

    setTypeBusy(true)
    try {
      const saved = editingCode
        ? await api<DistinctionType>(`/api/v1/admin/recognition/distinction-types/${editingCode}`, {
            method: 'PUT',
            body: JSON.stringify(body),
          })
        : await api<DistinctionType>('/api/v1/admin/recognition/distinction-types', {
            method: 'POST',
            body: JSON.stringify(body),
          })

      setOverview((current) => {
        if (!current) return current
        const existing = current.distinction_types || []
        const exists = existing.some((item) => item.code === saved.code)
        const nextTypes = exists
          ? existing.map((item) => (item.code === saved.code ? { ...item, ...saved } : item))
          : [...existing, saved]
        return { ...current, distinction_types: nextTypes }
      })
      setEditingCode(saved.code)
      setDraft(draftFromDistinction(saved, form))
      setTypeNotice(editingCode ? `«${saved.label}» actualizada.` : `«${saved.label}» creada.`)
      void loadOverview(true)
    } catch (cause) {
      setTypeError(cause instanceof Error ? cause.message : 'No se pudo guardar la distinción.')
    } finally {
      setTypeBusy(false)
    }
  }

  const toggleDistinctionStatus = async (dtype: DistinctionType) => {
    setTypeError('')
    setTypeNotice('')
    try {
      const updated = await api<DistinctionType>(`/api/v1/admin/recognition/distinction-types/${dtype.code}/status`, {
        method: 'PATCH',
        body: JSON.stringify({ active: !dtype.active }),
      })
      setOverview((current) =>
        current
          ? {
              ...current,
              distinction_types: (current.distinction_types || []).map((item) =>
                item.code === dtype.code ? { ...item, active: updated.active } : item,
              ),
            }
          : current,
      )
      if (editingCode === dtype.code) {
        setDraft((current) => ({ ...current, active: updated.active }))
      }
      setTypeNotice(updated.active ? `«${dtype.label}» reactivada.` : `«${dtype.label}» archivada.`)
      void loadOverview(true)
    } catch (cause) {
      setTypeError(cause instanceof Error ? cause.message : 'No se pudo cambiar el estado.')
    }
  }

  if (loading && !overview) {
    return <p role="status">Cargando reconocimiento…</p>
  }

  return (
    <div className="admin-rec">
      {overview && (
        <div className="admin-rec-summary">
          <div><span>Entrenadores</span><strong>{overview.summary.total_coaches}</strong></div>
          <div><span>Destacados (S/SS/SSS)</span><strong>{featuredTotal}</strong></div>
          <div><span>En gracia</span><strong>{overview.summary.in_grace_count}</strong></div>
          <div><span>Distinciones activas</span><strong>{overview.summary.active_distinctions_count}</strong></div>
        </div>
      )}

      <nav className="rec-subtabs" role="tablist" aria-label="Gestión de reconocimiento">
        <button type="button" role="tab" aria-selected={subTab === 'coaches'} className={subTab === 'coaches' ? 'is-active' : ''} onClick={() => setSubTab('coaches')}>
          Entrenadores <span className="rec-tab-count">{overview?.coaches.length ?? 0}</span>
        </button>
        <button type="button" role="tab" aria-selected={subTab === 'distinctions'} className={subTab === 'distinctions' ? 'is-active' : ''} onClick={() => setSubTab('distinctions')}>
          Distinciones <span className="rec-tab-count">{activeDistinctionTypes.length}</span>
        </button>
        <button type="button" role="tab" aria-selected={subTab === 'rules'} className={subTab === 'rules' ? 'is-active' : ''} onClick={() => setSubTab('rules')}>
          Reglas generales
        </button>
      </nav>

      {error && <p className="form-error" role="alert">{error}</p>}
      {notice && <p className="admin-category-created" role="status"><CheckCircle2 aria-hidden="true" /> {notice}</p>}

      {subTab === 'coaches' && (
        <section className="admin-rec-section" role="tabpanel" aria-label="Entrenadores">
          <div className="admin-rec-toolbar">
            <label className="admin-rec-search">
              <span>Buscar</span>
              <input
                type="search"
                value={coachQuery}
                onChange={(event) => setCoachQuery(event.target.value)}
                placeholder="Nombre, ciudad, rango o distinción…"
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
            {filteredCoaches.map((coach) => {
              const heldCodes = new Set(coach.distinctions.map((d) => d.code))
              const availableToAssign = activeDistinctionTypes.filter((t) => !heldCodes.has(t.code))
              return (
                <article className="admin-rec-row" key={coach.coach_id}>
                  <div className="admin-rec-coach">
                    <strong>{coach.display_name}</strong>
                    <span>{coach.city || 'Online'}</span>
                    <div className="admin-rec-tags">
                      <RankBadge tier={coach.tier} compact />
                      <span className="admin-rec-mono">{formatPct(coach.effective_fee_bps)}</span>
                      {coach.active_program_label && (
                        <span className="admin-rec-program-tag">{coach.active_program_label}</span>
                      )}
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
                          onClick={() => void revokeDistinction(coach.coach_id, dist.id, dist.code)}
                        >
                          <Trash2 aria-hidden="true" />
                        </button>
                      </span>
                    ))}
                    {availableToAssign.length > 0 && (
                      <select
                        className="admin-rec-assign-select"
                        aria-label={`Asignar distinción a ${coach.display_name}`}
                        value=""
                        disabled={assignBusyCoachId === coach.coach_id}
                        onChange={(event) => {
                          if (event.target.value) void quickGrantDistinction(coach.coach_id, event.target.value)
                        }}
                      >
                        <option value="">+ Asignar…</option>
                        {availableToAssign.map((dtype) => (
                          <option value={dtype.code} key={dtype.code}>
                            {dtype.label} ({formatDistinctionSummary(dtype)})
                          </option>
                        ))}
                      </select>
                    )}
                  </div>
                </article>
              )
            })}
            {!filteredCoaches.length && <p className="admin-rec-empty">Sin entrenadores en esta vista.</p>}
          </div>
        </section>
      )}

      {subTab === 'distinctions' && (
        <section className="admin-rec-section" role="tabpanel" aria-label="Distinciones">
          {typeError && <p className="form-error" role="alert">{typeError}</p>}
          {typeNotice && <p className="admin-category-created" role="status"><CheckCircle2 aria-hidden="true" /> {typeNotice}</p>}

          <div className="admin-dist-layout">
            <aside className="admin-dist-catalog" aria-label="Catálogo de distinciones">
              <div className="admin-dist-catalog-head">
                <strong>Grupos y distinciones</strong>
                <Button type="button" size="sm" variant="outline" onClick={startCreateDistinctionType}>
                  <Plus aria-hidden="true" /> Nueva
                </Button>
              </div>

              <ul className="admin-dist-list">
                {distinctionTypes.map((dtype) => {
                  const Icon = getCatalogIcon(dtype.icon_key)
                  const isSelected = editingCode === dtype.code
                  return (
                    <li key={dtype.code} className={`admin-dist-item${isSelected ? ' is-selected' : ''}${!dtype.active ? ' is-archived' : ''}`}>
                      <button
                        type="button"
                        className="admin-dist-select-btn"
                        onClick={() => selectDistinctionType(dtype)}
                      >
                        <span className="admin-dist-icon" aria-hidden="true"><Icon /></span>
                        <span className="admin-dist-meta">
                          <strong>
                            {dtype.label}
                            {!dtype.active && <span className="admin-dist-archived-tag">Archivada</span>}
                          </strong>
                          <small>{formatDistinctionSummary(dtype)}</small>
                        </span>
                        <span className="admin-dist-holders">{dtype.holders_count ?? 0}</span>
                      </button>
                      <button
                        type="button"
                        className="admin-dist-status-btn"
                        title={dtype.active ? 'Archivar distinción' : 'Reactivar distinción'}
                        aria-label={dtype.active ? `Archivar ${dtype.label}` : `Reactivar ${dtype.label}`}
                        onClick={() => void toggleDistinctionStatus(dtype)}
                      >
                        {dtype.active ? <Archive aria-hidden="true" /> : <RotateCcw aria-hidden="true" />}
                      </button>
                    </li>
                  )
                })}
                {!distinctionTypes.length && (
                  <li className="admin-rec-empty">Aún no hay distinciones creadas.</li>
                )}
              </ul>
            </aside>

            <form className="admin-rec-form admin-dist-editor" onSubmit={saveDistinctionType}>
              <div className="admin-dist-editor-head">
                <h3>{editingCode ? `Editar «${draft.label || editingCode}»` : 'Nueva distinción'}</h3>
              </div>

              <fieldset disabled={typeBusy}>
                <legend>Identidad</legend>
                <div className="admin-rec-grid">
                  <label>
                    <span>Nombre</span>
                    <input
                      value={draft.label}
                      onChange={(event) => {
                        const nextLabel = event.target.value
                        setDraft((current) => ({
                          ...current,
                          label: nextLabel,
                          code: editingCode ? current.code : slugifyCode(nextLabel),
                        }))
                      }}
                      placeholder="Ej. Pionero, Fundador…"
                      required
                      minLength={2}
                      maxLength={60}
                    />
                  </label>
                  <label>
                    <span>Código interno</span>
                    <input
                      value={draft.code}
                      onChange={(event) => setDraft({ ...draft, code: event.target.value })}
                      pattern="[a-z0-9]+(?:-[a-z0-9]+)*"
                      disabled={Boolean(editingCode)}
                      required
                      maxLength={48}
                    />
                  </label>
                </div>
                <label className="admin-dist-full-field">
                  <span>Descripción breve</span>
                  <input
                    value={draft.description}
                    onChange={(event) => setDraft({ ...draft, description: event.target.value })}
                    placeholder="Qué representa esta distinción en el perfil."
                    maxLength={240}
                  />
                </label>
                <IconPicker
                  label="Icono"
                  value={draft.icon_key}
                  allowAuto={false}
                  allowedGroups={['badges', 'ranks', 'sports', 'disciplines', 'wellness']}
                  onChange={(iconKey) => setDraft({ ...draft, icon_key: iconKey })}
                />
              </fieldset>

              <fieldset disabled={typeBusy}>
                <legend>Condiciones especiales</legend>

                <label className="admin-dist-toggle">
                  <input
                    type="checkbox"
                    checked={draft.custom_fees_enabled}
                    onChange={(event) => setDraft({ ...draft, custom_fees_enabled: event.target.checked })}
                  />
                  <span>Aplicar comisiones propias a este grupo</span>
                </label>

                {draft.custom_fees_enabled && (
                  <>
                    <div className="admin-rec-grid">
                      <label>
                        <span>Verificado (%)</span>
                        <input
                          type="number"
                          step="0.5"
                          min={(form?.min_fee_floor_bps ?? 800) / 100}
                          max="50"
                          value={draft.base_fee_bps / 100}
                          onChange={(e) => updateDraftPctField('base_fee_bps', e.target.value)}
                        />
                      </label>
                      <label>
                        <span>Destacado S (%)</span>
                        <input
                          type="number"
                          step="0.5"
                          min={(form?.min_fee_floor_bps ?? 800) / 100}
                          max="50"
                          value={draft.destacado_s_fee_bps / 100}
                          onChange={(e) => updateDraftPctField('destacado_s_fee_bps', e.target.value)}
                        />
                      </label>
                      <label>
                        <span>Destacado SS (%)</span>
                        <input
                          type="number"
                          step="0.5"
                          min={(form?.min_fee_floor_bps ?? 800) / 100}
                          max="50"
                          value={draft.destacado_ss_fee_bps / 100}
                          onChange={(e) => updateDraftPctField('destacado_ss_fee_bps', e.target.value)}
                        />
                      </label>
                      <label>
                        <span>Destacado SSS (%)</span>
                        <input
                          type="number"
                          step="0.5"
                          min={(form?.min_fee_floor_bps ?? 800) / 100}
                          max="50"
                          value={draft.destacado_sss_fee_bps / 100}
                          onChange={(e) => updateDraftPctField('destacado_sss_fee_bps', e.target.value)}
                        />
                      </label>
                    </div>
                    <p className="admin-dist-hint">
                      Suelo global: {formatPct(form?.min_fee_floor_bps ?? 800)}. Sin acumulación: si un entrenador tiene varias distinciones, se aplica la mejor tarifa.
                    </p>
                  </>
                )}

                <label className="admin-dist-toggle">
                  <input
                    type="checkbox"
                    checked={draft.custom_progression_enabled}
                    onChange={(event) => setDraft({ ...draft, custom_progression_enabled: event.target.checked })}
                  />
                  <span>Acelerar meses necesarios para subir a SS y SSS</span>
                </label>

                {draft.custom_progression_enabled && (
                  <div className="admin-rec-grid">
                    <label>
                      <span>Meses para SS</span>
                      <input
                        type="number"
                        min="1"
                        max="24"
                        value={draft.ss_consecutive_months}
                        onChange={(e) => setDraft({ ...draft, ss_consecutive_months: Number(e.target.value) })}
                      />
                    </label>
                    <label>
                      <span>Meses para SSS</span>
                      <input
                        type="number"
                        min="2"
                        max="36"
                        value={draft.sss_consecutive_months}
                        onChange={(e) => setDraft({ ...draft, sss_consecutive_months: Number(e.target.value) })}
                      />
                    </label>
                  </div>
                )}
              </fieldset>

              <div className="admin-rec-actions">
                <Button type="submit" disabled={typeBusy}>
                  {editingCode ? 'Guardar distinción' : 'Crear distinción'}
                </Button>
              </div>
            </form>
          </div>
        </section>
      )}

      {subTab === 'rules' && form && (
        <section className="admin-rec-section" role="tabpanel" aria-label="Reglas generales">
          <form className="admin-rec-form" onSubmit={saveSettings}>
            <fieldset disabled={saving}>
              <legend>Comisiones estándar (%)</legend>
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
              <legend>Iconos públicos</legend>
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
