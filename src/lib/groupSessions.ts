import { api } from './api'

export type GroupSessionStatus =
  | 'open'
  | 'awaiting_coach_decision'
  | 'confirmed'
  | 'confirmed_reduced'
  | 'completed'
  | 'cancelled_min_not_met'
  | 'cancelled_by_coach'

export type GroupSessionSettings = {
  id: number
  default_min_check_hours: number
  default_final_confirm_hours: number
  min_allowed_min_check_hours: number
  max_allowed_min_check_hours: number
  min_allowed_final_confirm_hours: number
  max_allowed_final_confirm_hours: number
  stripe_fee_percent_bps: number
  stripe_fee_fixed_cents: number
  updated_at?: string | null
}

export type GroupSessionAttendee = {
  booking_id: string
  consumer_id: string
  display_name: string
  avatar_url?: string | null
  status: string
  accept_reduced_group: boolean
  amount_cents: number
  outcome_status?: string | null
}

export type GroupSessionItem = {
  id: string
  service_id: string
  coach_id: string
  schedule_id?: string | null
  starts_at: string
  ends_at: string
  min_participants: number
  max_participants: number
  price_cents: number
  min_check_at: string
  final_confirm_at: string
  status: GroupSessionStatus
  coach_decision?: 'proceed_reduced' | 'cancel' | null
  coach_decided_at?: string | null
  meeting_provider: 'meet' | 'zoom' | 'custom'
  notes?: string
  video_url?: string | null
  confirmed_count: number
  pending_count: number
  seats_taken: number
  seats_remaining: number
  min_met: boolean
  share_path: string
  my_booking_id?: string | null
  my_booking_status?: string | null
  my_accept_reduced_group?: boolean
  service_name?: string
  service_mode?: 'online' | 'presencial' | 'hibrido'
  duration_minutes?: number
  public_area_label?: string | null
  week_closed?: boolean
  reduced_opt_in_count?: number
  attendees?: GroupSessionAttendee[]
}

export type GroupScheduleItem = {
  id: string
  service_id: string
  coach_id: string
  weekday: number
  starts_at: string
  timezone: string
  horizon_weeks: number
  active: boolean
}

export type CoachGroupSessionsPayload = {
  sessions: GroupSessionItem[]
  schedules: GroupScheduleItem[]
  services: Array<{
    id: string
    name: string
    mode: 'online' | 'presencial' | 'hibrido'
    duration_minutes: number
    price_cents: number
    min_participants: number
    max_participants: number
    public_area_label?: string | null
    group_min_check_hours?: number | null
    group_final_confirm_hours?: number | null
  }>
  settings: GroupSessionSettings
}

export type AdminGroupAnalytics = {
  settings: GroupSessionSettings
  metrics: {
    total_group_sessions: number
    active_group_sessions: number
    confirmed_group_sessions: number
    cancelled_min_not_met_count: number
    cancelled_by_coach_count: number
    group_gross_paid_cents: number
    group_platform_fee_cents: number
    group_refunded_cents: number
    pending_coach_transfer_cents: number
    stripe_fee_loss_total_cents: number
    stripe_fee_loss_min_not_met_cents: number
    stripe_fee_loss_opt_out_cents: number
    stripe_fee_loss_coach_cancel_cents: number
    net_group_margin_cents: number
  }
  recent_refunds: Array<{
    payment_id: string
    booking_id?: string | null
    amount_cents: number
    stripe_fee_loss_cents: number
    refund_reason: string
    updated_at: string
  }>
}

export const DEFAULT_GROUP_SESSION_SETTINGS: GroupSessionSettings = {
  id: 1,
  default_min_check_hours: 24,
  default_final_confirm_hours: 12,
  min_allowed_min_check_hours: 12,
  max_allowed_min_check_hours: 72,
  min_allowed_final_confirm_hours: 12,
  max_allowed_final_confirm_hours: 48,
  stripe_fee_percent_bps: 150,
  stripe_fee_fixed_cents: 25,
}

const WEEKDAY_LABELS = ['Lun', 'Mar', 'Mié', 'Jue', 'Vie', 'Sáb', 'Dom']

export function formatGroupWeekday(weekday: number): string {
  return WEEKDAY_LABELS[weekday] || ''
}

export function formatGroupDateRange(startsAt: string, endsAt: string): { day: string; time: string } {
  const start = new Date(startsAt)
  const end = new Date(endsAt)
  const day = start.toLocaleDateString('es-ES', {
    weekday: 'short',
    day: 'numeric',
    month: 'short',
  })
  const startTime = start.toLocaleTimeString('es-ES', { hour: '2-digit', minute: '2-digit' })
  const endTime = end.toLocaleTimeString('es-ES', { hour: '2-digit', minute: '2-digit' })
  return {
    day: day.charAt(0).toUpperCase() + day.slice(1),
    time: `${startTime}–${endTime}`,
  }
}

export function formatShortDateTime(iso: string): string {
  const dt = new Date(iso)
  const text = dt.toLocaleString('es-ES', {
    weekday: 'short',
    day: 'numeric',
    month: 'short',
    hour: '2-digit',
    minute: '2-digit',
  })
  return text.charAt(0).toUpperCase() + text.slice(1)
}

export function formatCentsEur(cents: number): string {
  return (cents / 100).toLocaleString('es-ES', {
    style: 'currency',
    currency: 'EUR',
    minimumFractionDigits: cents % 100 === 0 ? 0 : 2,
    maximumFractionDigits: 2,
  })
}

export function toLocalDateInput(date: Date): string {
  const year = date.getFullYear()
  const month = String(date.getMonth() + 1).padStart(2, '0')
  const day = String(date.getDate()).padStart(2, '0')
  return `${year}-${month}-${day}`
}

export function addDaysToDateInput(isoDate: string, days: number): string {
  const [y, m, d] = isoDate.split('-').map(Number)
  const base = new Date(y, (m || 1) - 1, d || 1)
  base.setDate(base.getDate() + days)
  return toLocalDateInput(base)
}

export function addMonthsToDateInput(isoDate: string, months: number): string {
  const [y, m, d] = isoDate.split('-').map(Number)
  const base = new Date(y, (m || 1) - 1, d || 1)
  base.setMonth(base.getMonth() + months)
  return toLocalDateInput(base)
}

export function formatShortDateOnly(isoDate: string): string {
  const [y, m, d] = isoDate.split('-').map(Number)
  if (!y || !m || !d) return isoDate
  return new Date(y, m - 1, d).toLocaleDateString('es-ES', { day: 'numeric', month: 'short' })
}

export function countOccurrencesInRange(weekdays: number[], startDate: string, endDate: string): number {
  if (!weekdays.length || !startDate || !endDate || endDate < startDate) return 0
  const [sy, sm, sd] = startDate.split('-').map(Number)
  const [ey, em, ed] = endDate.split('-').map(Number)
  const cursor = new Date(sy, (sm || 1) - 1, sd || 1)
  const last = new Date(ey, (em || 1) - 1, ed || 1)
  const set = new Set(weekdays)
  let count = 0
  let guard = 0
  while (cursor <= last && guard < 732) {
    const monBased = (cursor.getDay() + 6) % 7
    if (set.has(monBased)) count += 1
    cursor.setDate(cursor.getDate() + 1)
    guard += 1
  }
  return count
}

export function groupStatusMeta(session: Pick<GroupSessionItem, 'status' | 'confirmed_count' | 'min_participants' | 'seats_remaining'>): {
  label: string
  tone: 'success' | 'warning' | 'danger' | 'neutral' | 'info'
} {
  if (session.status === 'confirmed') {
    return { label: 'Confirmada', tone: 'success' }
  }
  if (session.status === 'confirmed_reduced') {
    return { label: 'Grupo reducido', tone: 'info' }
  }
  if (session.status === 'awaiting_coach_decision') {
    return { label: 'Decisión pendiente', tone: 'warning' }
  }
  if (session.status === 'completed') {
    return { label: 'Completada', tone: 'neutral' }
  }
  if (session.status === 'cancelled_min_not_met') {
    return { label: 'Sin mínimo', tone: 'danger' }
  }
  if (session.status === 'cancelled_by_coach') {
    return { label: 'Cancelada', tone: 'danger' }
  }
  const missing = Math.max(0, session.min_participants - session.confirmed_count)
  if (missing === 0) {
    return { label: 'Confirmada', tone: 'success' }
  }
  return {
    label: missing === 1 ? 'Falta 1 para confirmar' : `Faltan ${missing} para confirmar`,
    tone: 'neutral',
  }
}

export function fetchGroupSessionSettings(): Promise<GroupSessionSettings> {
  return api<GroupSessionSettings>('/api/v1/group-sessions/settings', { authenticated: false })
}

export function fetchPublicCoachGroupSessions(
  coachId: string,
  serviceId?: string,
  authenticated = false,
): Promise<{ items: GroupSessionItem[]; settings: GroupSessionSettings }> {
  const query = serviceId ? `?service_id=${encodeURIComponent(serviceId)}` : ''
  return api<{ items: GroupSessionItem[]; settings: GroupSessionSettings }>(
    `/api/v1/coaches/${coachId}/group-sessions${query}`,
    { authenticated },
  )
}

export function createGroupSeatCheckout(
  sessionId: string,
  payload: {
    accept_reduced_group: boolean
    notes?: string
    meeting_provider?: 'meet' | 'zoom' | 'custom'
    credit_cents?: number
    showcase_session?: string
    showcase_kind?: 'featured' | 'rising'
  },
): Promise<{ booking_id: string; checkout_url: string | null; status: string }> {
  return api(`/api/v1/group-sessions/${sessionId}/checkout`, {
    method: 'POST',
    body: JSON.stringify(payload),
  })
}

export function fetchCoachGroupSessions(): Promise<CoachGroupSessionsPayload> {
  return api<CoachGroupSessionsPayload>('/api/v1/coach/group-sessions')
}

export function createCoachGroupSession(payload: {
  service_id: string
  starts_at: string
  notes?: string
  meeting_provider?: 'meet' | 'zoom' | 'custom'
  min_check_hours?: number | null
  final_confirm_hours?: number | null
}): Promise<GroupSessionItem> {
  return api<GroupSessionItem>('/api/v1/coach/group-sessions', {
    method: 'POST',
    body: JSON.stringify(payload),
  })
}

export function createCoachGroupSchedule(payload: {
  service_id: string
  weekday: number
  starts_at: string
  timezone?: string
  horizon_weeks?: number
  start_date?: string
  end_date?: string
}): Promise<{ schedule: GroupScheduleItem; created_sessions: GroupSessionItem[]; skipped_conflicts: string[] }> {
  return api('/api/v1/coach/group-schedules', {
    method: 'POST',
    body: JSON.stringify(payload),
  })
}

export function createCoachGroupSchedulesBatch(payload: {
  service_id: string
  weekdays: number[]
  starts_at: string
  timezone?: string
  horizon_weeks?: number
  start_date?: string
  end_date?: string
}): Promise<{ schedules: GroupScheduleItem[]; created_sessions: GroupSessionItem[]; skipped_conflicts: string[] }> {
  return api('/api/v1/coach/group-schedules/batch', {
    method: 'POST',
    body: JSON.stringify(payload),
  })
}

export function deleteCoachGroupSchedule(scheduleId: string): Promise<{ deleted: boolean; removed_empty_sessions: number }> {
  return api(`/api/v1/coach/group-schedules/${scheduleId}`, { method: 'DELETE' })
}

export function decideCoachGroupSession(
  sessionId: string,
  payload: { decision: 'proceed_reduced' | 'cancel'; reason?: string },
): Promise<{ session: GroupSessionItem; kept_attendees: number; refunded_attendees: number }> {
  return api(`/api/v1/coach/group-sessions/${sessionId}/decision`, {
    method: 'POST',
    body: JSON.stringify(payload),
  })
}

export function fetchAdminGroupAnalytics(): Promise<AdminGroupAnalytics> {
  return api<AdminGroupAnalytics>('/api/v1/admin/group-sessions/settings')
}

export function saveAdminGroupSettings(payload: Omit<GroupSessionSettings, 'id' | 'updated_at'>): Promise<AdminGroupAnalytics> {
  return api<AdminGroupAnalytics>('/api/v1/admin/group-sessions/settings', {
    method: 'PUT',
    body: JSON.stringify(payload),
  })
}
