import { api } from './api'

export type TogetherPrivacySettings = {
  share_sessions: boolean
  share_hours: boolean
  share_disciplines: boolean
  share_consistency: boolean
  share_achievements: boolean
}

export type OperationalWindowMetrics = {
  history_state: 'no_history' | 'clean' | 'has_incidents'
  completed_sessions: number
  reliability_percent: number | null
  late_cancellations: number
  no_shows: number
  rating_visible: boolean
  star_rating: number | null
  unique_reviewers: number
  review_count: number
  conduct_dimensions: null | {
    punctuality: number | null
    communication: number | null
    respect: number | null
    commitment: number | null
  }
}

export type OperationalProfileData = OperationalWindowMetrics & {
  client_id: string
  display_name: string
  avatar_url: string | null
  member_since: string | null
  window_days?: number
  windows?: {
    last_90_days: OperationalWindowMetrics
    all_time: OperationalWindowMetrics
  }
  access_policy: {
    reason: string | null
    post_completion_days: number
  }
}

export type SocialPreviewSource = {
  sessions: {
    total: number
    last_30_days: number
  }
  hours: {
    total: number
    avg_session_minutes: number | null
  }
  disciplines: Array<{
    name: string
    icon_key: string
    share_percent: number
    sessions: number
    hours: number
  }>
  consistency: {
    current_weeks: number
    best_weeks: number
    active_months_streak: number
    weekly_activity: Array<{
      week_start: string
      week_label: string
      active: boolean
      sessions: number
    }>
  }
  achievements_with_sessions: Array<{
    kind: string
    code: string
    label: string
    category: string
  }>
  achievements_without_sessions: Array<{
    kind: string
    code: string
    label: string
    category: string
  }>
  activity_series: Array<{
    month_key: string
    label: string
    year: number
    sessions: number
    hours: number
  }>
}

export type SocialProfileData = {
  user_id: string
  display_name: string
  avatar_url: string | null
  connected_at: string | null
  is_self_preview: boolean
  stats_locked: boolean
  required_invites: number | null
  shared_metrics: TogetherPrivacySettings
  hidden_metrics: string[]
  sessions: null | {
    total: number
    last_30_days: number
  }
  hours: null | {
    total: number
    avg_session_minutes: number | null
  }
  disciplines: null | Array<{
    name: string
    icon_key: string
    share_percent: number
    sessions: number | null
    hours: number | null
  }>
  consistency: null | {
    current_weeks: number
    best_weeks: number
    active_months_streak: number
    weekly_activity: Array<{
      week_start: string
      week_label: string
      active: boolean
      sessions: number | null
    }>
  }
  achievements: null | Array<{
    kind: string
    code: string
    label: string
    category: string
  }>
  activity_series: Array<{
    month_key: string
    label: string
    year: number
    sessions?: number
    hours?: number
  }>
  shared_groups: Array<{
    id: string
    name: string
    active_challenges: string[]
    wrapped_labels: string[]
  }>
  preview_source?: SocialPreviewSource
}

export function projectSocialSelfPreview(
  current: SocialProfileData,
  privacy: TogetherPrivacySettings,
): { projected: SocialProfileData; needsServerRefresh: boolean } {
  const hidden_metrics = (
    [
      ['sessions', 'share_sessions'],
      ['hours', 'share_hours'],
      ['disciplines', 'share_disciplines'],
      ['consistency', 'share_consistency'],
      ['achievements', 'share_achievements'],
    ] as const
  )
    .filter(([, key]) => !privacy[key])
    .map(([name]) => name)

  const src = current.preview_source
  if (src) {
    const activity_series =
      privacy.share_sessions || privacy.share_hours
        ? src.activity_series.map((pt) => {
            const nextPt: { month_key: string; label: string; year: number; sessions?: number; hours?: number } = {
              month_key: pt.month_key,
              label: pt.label,
              year: pt.year,
            }
            if (privacy.share_sessions) nextPt.sessions = pt.sessions
            if (privacy.share_hours) nextPt.hours = pt.hours
            return nextPt
          })
        : []

    return {
      needsServerRefresh: false,
      projected: {
        ...current,
        shared_metrics: { ...privacy },
        hidden_metrics,
        sessions: privacy.share_sessions ? src.sessions : null,
        hours: privacy.share_hours
          ? {
              total: src.hours.total,
              avg_session_minutes: privacy.share_sessions ? src.hours.avg_session_minutes : null,
            }
          : null,
        disciplines: privacy.share_disciplines
          ? src.disciplines.map((d) => ({
              name: d.name,
              icon_key: d.icon_key,
              share_percent: d.share_percent,
              sessions: privacy.share_sessions ? d.sessions : null,
              hours: privacy.share_hours ? d.hours : null,
            }))
          : null,
        consistency: privacy.share_consistency
          ? {
              ...src.consistency,
              weekly_activity: src.consistency.weekly_activity.map((w) => ({
                ...w,
                sessions: privacy.share_sessions ? w.sessions : null,
              })),
            }
          : null,
        achievements: privacy.share_achievements
          ? privacy.share_sessions
            ? src.achievements_with_sessions
            : src.achievements_without_sessions
          : null,
        activity_series,
      },
    }
  }

  // Fallback when preview_source is absent (e.g. lightweight test mocks):
  // Immediately hide disabled metrics, and flag server refresh only if an enabled metric lacks data.
  const needsServerRefresh =
    (privacy.share_sessions && current.sessions === null) ||
    (privacy.share_hours && current.hours === null) ||
    (privacy.share_disciplines && current.disciplines === null) ||
    (privacy.share_consistency && current.consistency === null) ||
    (privacy.share_achievements && current.achievements === null)

  const activity_series =
    privacy.share_sessions || privacy.share_hours
      ? (current.activity_series ?? []).map((pt) => {
          const nextPt: { month_key: string; label: string; year: number; sessions?: number; hours?: number } = {
            month_key: pt.month_key,
            label: pt.label,
            year: pt.year,
          }
          if (privacy.share_sessions && pt.sessions !== undefined) nextPt.sessions = pt.sessions
          if (privacy.share_hours && pt.hours !== undefined) nextPt.hours = pt.hours
          return nextPt
        })
      : []

  return {
    needsServerRefresh,
    projected: {
      ...current,
      shared_metrics: { ...privacy },
      hidden_metrics,
      sessions: privacy.share_sessions ? current.sessions : null,
      hours: privacy.share_hours
        ? current.hours
          ? {
              total: current.hours.total,
              avg_session_minutes: privacy.share_sessions ? current.hours.avg_session_minutes : null,
            }
          : null
        : null,
      disciplines: privacy.share_disciplines
        ? current.disciplines
          ? current.disciplines.map((d) => ({
              ...d,
              sessions: privacy.share_sessions ? d.sessions : null,
              hours: privacy.share_hours ? d.hours : null,
            }))
          : null
        : null,
      consistency: privacy.share_consistency
        ? current.consistency
          ? {
              ...current.consistency,
              weekly_activity: current.consistency.weekly_activity.map((w) => ({
                ...w,
                sessions: privacy.share_sessions ? w.sessions : null,
              })),
            }
          : null
        : null,
      achievements: privacy.share_achievements ? current.achievements : null,
      activity_series,
    },
  }
}

export type TogetherComparisonRow = {
  user_id: string
  display_name: string
  avatar_url: string | null
  shared: boolean
  value: number | null
  best_weeks?: number | null
}

export type TogetherComparison = {
  total_members: number
  sessions: {
    sharing_count: number
    total: number
    average: number | null
    rows: TogetherComparisonRow[]
  }
  hours: {
    sharing_count: number
    total: number
    average: number | null
    rows: TogetherComparisonRow[]
  }
  disciplines: {
    sharing_count: number
    items: Array<{
      name: string
      icon_key: string
      members_count: number
      share_percent: number
    }>
  }
  consistency: {
    sharing_count: number
    best_current_weeks: number | null
    rows: TogetherComparisonRow[]
  }
}

export type TogetherUnlocks = {
  qualified_invites: number
  can_compare_friends: boolean
  can_create_groups: boolean
  can_create_challenges: boolean
  can_generate_wrapped: boolean
  thresholds: {
    conector: number
    companero: number
    impulsor: number
  }
}

export type TogetherFriendItem = {
  friendship_id: string
  user_id: string
  display_name: string
  avatar_url: string | null
  connected_at: string | null
  preview: {
    locked: boolean
    sessions: number | null
    hours: number | null
    current_streak_weeks: number | null
    top_discipline: string | null
    shared_count: number
  }
}

export type TogetherPendingRequest = {
  friendship_id: string
  user_id: string
  display_name: string
  avatar_url: string | null
  created_at: string | null
}

export type TogetherGroupSummary = {
  id: string
  name: string
  description: string
  role: 'owner' | 'member'
  member_count: number
  active_challenges_count: number
  wrapped_count: number
  created_at: string | null
}

export type TogetherGroupInvitation = {
  group_id: string
  group_name: string
  description: string
  invited_by_name: string
  created_at: string | null
}

export type TogetherOverview = {
  friend_code: string
  unlocks: TogetherUnlocks
  privacy: TogetherPrivacySettings
  friends: TogetherFriendItem[]
  incoming_requests: TogetherPendingRequest[]
  outgoing_requests: TogetherPendingRequest[]
  invited_suggestions: Array<{
    user_id: string
    display_name: string
    avatar_url: string | null
  }>
  friend_comparison: TogetherComparison | null
  groups: TogetherGroupSummary[]
  group_invitations: TogetherGroupInvitation[]
}

export type TogetherChallengeItem = {
  id: string
  group_id: string
  title: string
  mode: 'team' | 'individual'
  metric: 'sessions' | 'hours' | 'streak_weeks'
  target_value: number
  start_date: string
  end_date: string
  timeline_state: 'upcoming' | 'active' | 'ended'
  created_by: string
  eligible_members_count: number
  sharing_members_count: number
  team_current: number | null
  team_progress_percent: number | null
  participants: Array<{
    user_id: string
    display_name: string
    avatar_url: string | null
    member_status: string
    frozen_at: string | null
    shared: boolean
    value: number | null
    progress_percent: number | null
    completed: boolean
  }>
}

export type CollectiveWrappedEdition = {
  id: string
  group_id: string
  group_name: string
  period_label: string
  period_start: string
  period_end: string
  created_at: string | null
  generated_by: string | null
  generated_by_name: string
  total_members: number
  archetype: string
  headline: string
  sessions_block: {
    sharing_count: number
    total: number | null
    average: number | null
    monthly_series: Array<{ month_key: string; label: string; sessions: number }>
  }
  hours_block: {
    sharing_count: number
    total: number | null
    average: number | null
  }
  disciplines_block: {
    sharing_count: number
    top_discipline: string | null
    items: Array<{
      name: string
      icon_key: string
      members_count: number
      share_percent: number
    }>
  }
  consistency_block: {
    sharing_count: number
    best_streak_weeks: number | null
    active_streaks_count: number | null
  }
  members: Array<{
    user_id: string
    display_name: string
    avatar_url: string | null
    sessions: number | null
    hours: number | null
    disciplines_count: number | null
    best_streak_weeks: number | null
  }>
}

export type TogetherGroupDetail = {
  group: {
    id: string
    name: string
    description: string
    created_by: string
    created_at: string | null
    my_role: 'owner' | 'member'
  }
  unlocks: TogetherUnlocks
  members: Array<{
    user_id: string
    display_name: string
    avatar_url: string | null
    role: 'owner' | 'member'
    status: string
    joined_at: string | null
    left_at: string | null
    is_me: boolean
    is_friend: boolean
    shared_metrics: TogetherPrivacySettings
  }>
  invited_members: Array<{
    user_id: string
    display_name: string
    avatar_url: string | null
    status: string
  }>
  invitable_friends: Array<{
    user_id: string
    display_name: string
    avatar_url: string | null
  }>
  comparison: TogetherComparison
  challenges: TogetherChallengeItem[]
  wrapped_editions: CollectiveWrappedEdition[]
}

let overviewCache:
  | { userId: string; expiresAt: number; promise: Promise<TogetherOverview>; data?: TogetherOverview }
  | undefined

let selfSocialCache:
  | { userId: string; expiresAt: number; promise: Promise<SocialProfileData>; data?: SocialProfileData }
  | undefined

let ownOperationalCache:
  | { userId: string; expiresAt: number; promise: Promise<OperationalProfileData>; data?: OperationalProfileData }
  | undefined

const groupDetailCache = new Map<
  string,
  { expiresAt: number; promise: Promise<TogetherGroupDetail>; data?: TogetherGroupDetail }
>()

const PROFILE_PREVIEW_TTL_MS = 60_000
const GROUP_DETAIL_TTL_MS = 45_000

export function prefetchTogetherOverview(userId: string, options?: { force?: boolean }) {
  if (!options?.force && overviewCache?.userId === userId && overviewCache.expiresAt > Date.now()) {
    return overviewCache.promise
  }
  const promise = api<TogetherOverview>('/api/v1/together/overview', { cache: 'no-store' })
    .then((data) => {
      if (overviewCache?.promise === promise) overviewCache.data = data
      return data
    })
    .catch((err) => {
      if (overviewCache?.promise === promise) overviewCache = undefined
      throw err
    })
  overviewCache = { userId, expiresAt: Date.now() + 20_000, promise }
  return promise
}

export function getCachedTogetherOverview(userId: string): TogetherOverview | null {
  if (overviewCache?.userId === userId && overviewCache.expiresAt > Date.now()) {
    return overviewCache.data ?? null
  }
  return null
}

export function setCachedTogetherOverview(userId: string, data: TogetherOverview) {
  overviewCache = {
    userId,
    expiresAt: Date.now() + 20_000,
    promise: Promise.resolve(data),
    data,
  }
}

export function prefetchSelfSocialPreview(userId: string, options?: { force?: boolean }) {
  if (!options?.force && selfSocialCache?.userId === userId && selfSocialCache.expiresAt > Date.now()) {
    return selfSocialCache.promise
  }
  const promise = api<SocialProfileData>('/api/v1/together/me/social-preview', { cache: 'no-store' })
    .then((data) => {
      if (selfSocialCache?.promise === promise) selfSocialCache.data = data
      return data
    })
    .catch((err) => {
      if (selfSocialCache?.promise === promise) selfSocialCache = undefined
      throw err
    })
  selfSocialCache = { userId, expiresAt: Date.now() + PROFILE_PREVIEW_TTL_MS, promise }
  return promise
}

export function getCachedSelfSocialPreview(userId: string): SocialProfileData | null {
  if (selfSocialCache?.userId === userId && selfSocialCache.expiresAt > Date.now()) {
    return selfSocialCache.data ?? null
  }
  return null
}

export function setCachedSelfSocialPreview(userId: string, data: SocialProfileData) {
  selfSocialCache = {
    userId,
    expiresAt: Date.now() + PROFILE_PREVIEW_TTL_MS,
    promise: Promise.resolve(data),
    data,
  }
}

export function prefetchOwnOperationalPreview(userId: string, options?: { force?: boolean }) {
  if (!options?.force && ownOperationalCache?.userId === userId && ownOperationalCache.expiresAt > Date.now()) {
    return ownOperationalCache.promise
  }
  const promise = api<OperationalProfileData>('/api/v1/me/operational-profile-preview', { cache: 'no-store' })
    .then((data) => {
      if (ownOperationalCache?.promise === promise) ownOperationalCache.data = data
      return data
    })
    .catch((err) => {
      if (ownOperationalCache?.promise === promise) ownOperationalCache = undefined
      throw err
    })
  ownOperationalCache = { userId, expiresAt: Date.now() + PROFILE_PREVIEW_TTL_MS, promise }
  return promise
}

export function getCachedOwnOperationalPreview(userId: string): OperationalProfileData | null {
  if (ownOperationalCache?.userId === userId && ownOperationalCache.expiresAt > Date.now()) {
    return ownOperationalCache.data ?? null
  }
  return null
}

export function prefetchTogetherGroupDetail(groupId: string, options?: { force?: boolean }) {
  const existing = groupDetailCache.get(groupId)
  if (!options?.force && existing && existing.expiresAt > Date.now()) {
    return existing.promise
  }
  const promise = api<TogetherGroupDetail>(`/api/v1/together/groups/${groupId}`, { cache: 'no-store' })
    .then((data) => {
      const entry = groupDetailCache.get(groupId)
      if (entry?.promise === promise) entry.data = data
      return data
    })
    .catch((err) => {
      const entry = groupDetailCache.get(groupId)
      if (entry?.promise === promise) groupDetailCache.delete(groupId)
      throw err
    })
  groupDetailCache.set(groupId, { expiresAt: Date.now() + GROUP_DETAIL_TTL_MS, promise })
  return promise
}

export function getCachedTogetherGroupDetail(groupId: string): TogetherGroupDetail | null {
  const entry = groupDetailCache.get(groupId)
  if (entry && entry.expiresAt > Date.now()) {
    return entry.data ?? null
  }
  return null
}

export function setCachedTogetherGroupDetail(groupId: string, data: TogetherGroupDetail) {
  groupDetailCache.set(groupId, {
    expiresAt: Date.now() + GROUP_DETAIL_TTL_MS,
    promise: Promise.resolve(data),
    data,
  })
}

export function invalidateTogetherGroupDetail(groupId?: string) {
  if (groupId) groupDetailCache.delete(groupId)
  else groupDetailCache.clear()
}

export function clearTogetherCache() {
  overviewCache = undefined
  selfSocialCache = undefined
  ownOperationalCache = undefined
  groupDetailCache.clear()
}

export function buildFriendInviteUrl(code: string): string {
  const origin = typeof window !== 'undefined' ? window.location.origin : ''
  return `${origin}/cuenta/together?add=${encodeURIComponent(code)}`
}

export async function fetchOperationalProfileForCoach(clientId: string): Promise<OperationalProfileData> {
  return api<OperationalProfileData>(`/api/v1/clients/${clientId}/operational-profile`, { cache: 'no-store' })
}

export async function fetchOwnOperationalPreview(): Promise<OperationalProfileData> {
  return api<OperationalProfileData>('/api/v1/me/operational-profile-preview', { cache: 'no-store' })
}

export async function fetchSelfSocialPreview(): Promise<SocialProfileData> {
  return api<SocialProfileData>('/api/v1/together/me/social-preview', { cache: 'no-store' })
}

export async function fetchFriendSocialProfile(friendUserId: string): Promise<SocialProfileData> {
  return api<SocialProfileData>(`/api/v1/together/friends/${friendUserId}/profile`, { cache: 'no-store' })
}

export async function saveTogetherPrivacy(
  patch: Partial<TogetherPrivacySettings>,
): Promise<TogetherPrivacySettings> {
  const saved = await api<TogetherPrivacySettings>('/api/v1/together/privacy', {
    method: 'PUT',
    body: JSON.stringify(patch),
  })
  overviewCache = undefined
  groupDetailCache.clear()
  return saved
}

export async function sendFriendRequestApi(payload: { code_or_link?: string; target_user_id?: string }) {
  const res = await api('/api/v1/together/friend-requests', {
    method: 'POST',
    body: JSON.stringify(payload),
  })
  overviewCache = undefined
  groupDetailCache.clear()
  return res
}

export async function respondFriendRequestApi(friendshipId: string, action: 'accept' | 'reject' | 'cancel') {
  const res = await api(`/api/v1/together/friend-requests/${friendshipId}/respond`, {
    method: 'POST',
    body: JSON.stringify({ action }),
  })
  overviewCache = undefined
  groupDetailCache.clear()
  return res
}

export async function revokeFriendshipApi(friendshipId: string) {
  const res = await api(`/api/v1/together/friends/${friendshipId}`, { method: 'DELETE' })
  overviewCache = undefined
  groupDetailCache.clear()
  return res
}

export async function createTogetherGroupApi(payload: {
  name: string
  description?: string
  friend_ids?: string[]
}) {
  const res = await api<{
    id: string
    name: string
    description?: string
    created_at?: string | null
    detail?: TogetherGroupDetail
  }>('/api/v1/together/groups', {
    method: 'POST',
    body: JSON.stringify(payload),
  })
  overviewCache = undefined
  if (res.detail) {
    setCachedTogetherGroupDetail(res.id, res.detail)
  }
  return res
}

export async function fetchTogetherGroupDetail(groupId: string): Promise<TogetherGroupDetail> {
  return prefetchTogetherGroupDetail(groupId, { force: true })
}

export async function inviteTogetherGroupFriendsApi(groupId: string, friendIds: string[]) {
  const res = await api(`/api/v1/together/groups/${groupId}/invite`, {
    method: 'POST',
    body: JSON.stringify({ friend_ids: friendIds }),
  })
  overviewCache = undefined
  invalidateTogetherGroupDetail(groupId)
  return res
}

export async function respondGroupInvitationApi(groupId: string, action: 'accept' | 'decline') {
  const res = await api(`/api/v1/together/groups/${groupId}/invitation/respond`, {
    method: 'POST',
    body: JSON.stringify({ action }),
  })
  overviewCache = undefined
  invalidateTogetherGroupDetail(groupId)
  return res
}

export async function leaveTogetherGroupApi(groupId: string) {
  const res = await api(`/api/v1/together/groups/${groupId}/leave`, { method: 'POST' })
  overviewCache = undefined
  invalidateTogetherGroupDetail(groupId)
  return res
}

export async function createTogetherChallengeApi(
  groupId: string,
  payload: {
    title: string
    mode: 'team' | 'individual'
    metric: 'sessions' | 'hours' | 'streak_weeks'
    target_value: number
    start_date: string
    end_date: string
  },
) {
  const res = await api(`/api/v1/together/groups/${groupId}/challenges`, {
    method: 'POST',
    body: JSON.stringify(payload),
  })
  overviewCache = undefined
  invalidateTogetherGroupDetail(groupId)
  return res
}

export async function archiveTogetherChallengeApi(groupId: string, challengeId: string) {
  const res = await api(`/api/v1/together/groups/${groupId}/challenges/${challengeId}`, {
    method: 'DELETE',
  })
  overviewCache = undefined
  invalidateTogetherGroupDetail(groupId)
  return res
}

export async function generateGroupWrappedApi(
  groupId: string,
  payload: { period_label: string; period_start: string; period_end: string },
): Promise<CollectiveWrappedEdition> {
  const res = await api<CollectiveWrappedEdition>(`/api/v1/together/groups/${groupId}/wrapped`, {
    method: 'POST',
    body: JSON.stringify(payload),
  })
  overviewCache = undefined
  invalidateTogetherGroupDetail(groupId)
  return res
}
