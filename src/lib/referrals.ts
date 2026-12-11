import { api, ApiError } from './api'

export type ReferralLandingKind =
  | 'coach_profile'
  | 'training'
  | 'group_training'
  | 'search'
  | 'discipline'
  | 'generic'

export type ReferralProgram = 'client' | 'coach'

export const REFERRAL_CODE_PREFIX: Record<ReferralProgram, string> = {
  client: 'CLI-',
  coach: 'COA-',
}

export function stripReferralPrefix(code: string, program: ReferralProgram): string {
  const upper = (code || '').trim().toUpperCase()
  const prefix = REFERRAL_CODE_PREFIX[program]
  return upper.startsWith(prefix) ? upper.slice(prefix.length) : upper
}

export function normalizeReferralCodeForProgram(
  raw: string | null | undefined,
  program: ReferralProgram,
): string | null {
  const cleaned = (raw ?? '').trim().toUpperCase()
  if (!cleaned) return null
  const prefix = REFERRAL_CODE_PREFIX[program]
  const otherPrefix = program === 'client' ? REFERRAL_CODE_PREFIX.coach : REFERRAL_CODE_PREFIX.client
  if (cleaned.startsWith(otherPrefix)) return null
  const suffix = cleaned.startsWith(prefix) ? cleaned.slice(prefix.length) : cleaned
  if (!/^[A-Z0-9][A-Z0-9_-]{0,18}[A-Z0-9]$/.test(suffix)) return null
  return `${prefix}${suffix}`
}

export function formatCoachQualificationCopy(minSessions: number, minClients: number): string {
  if (minSessions <= 1 && minClients <= 1) {
    return 'Cuando verifique su perfil y complete su primera sesión pagada.'
  }
  if (minClients <= 1) {
    return `Cuando verifique su perfil y complete ${minSessions} sesiones pagadas.`
  }
  return `Cuando verifique su perfil e imparta ${minSessions} sesiones a ${minClients} clientes distintos.`
}

export type StoredReferral = {
  code: string
  source: 'manual' | 'link' | 'metadata'
  capturedAt: string
  landingPath: string
  landingKind: ReferralLandingKind
  referrerProgram?: ReferralProgram
}

export type ReferralAttributionRecord = {
  id: string
  referrer_user_id: string
  invited_user_id: string
  referral_code_used: string
  attribution_source: 'manual' | 'link' | 'metadata'
  referrer_program: ReferralProgram
  invited_role: ReferralProgram
  landing_path: string
  landing_kind: ReferralLandingKind
  status: 'attributed' | 'qualified' | 'reward_blocked' | 'revoked'
  blocked_reason?: string | null
  blocked_notice?: string | null
  revoked_reason?: string | null
  created_at: string
}

export type ReferralMilestoneItem = {
  threshold: number
  code: string
  label: string
  icon_key: string
  reached: boolean
  credit_cents: number
  configured_credit_cents: number
  benefit?: string | null
  permanent?: boolean
}

export type ReferralInvitationItem = {
  id: string
  label: string
  invited_role: ReferralProgram
  status: 'attributed' | 'qualified' | 'reward_blocked' | 'revoked'
  reward_cents: number
  expected_reward_cents: number
  blocked_notice?: string | null
  revoked_reason?: string | null
  qualified_at?: string | null
  created_at: string
  coach_progress?: {
    verified: boolean
    valid_sessions: number
    min_sessions: number
    distinct_clients: number
    min_clients: number
  } | null
}

export type ReferralProgramSummary = {
  total_invited: number
  clients_invited: number
  coaches_invited: number
  total_qualified: number
  pending_count: number
  blocked_or_revoked_count: number
  current_level: {
    threshold: number
    code: string
    label: string
    icon_key: string
  } | null
  milestones: ReferralMilestoneItem[]
  invitations: ReferralInvitationItem[]
}

export type ClientReferralProgram = ReferralProgramSummary & {
  code?: string
  is_custom?: boolean
  earned_cents: number
  entitlements: {
    shared_stats: boolean
    private_challenges: boolean
    together_wrapped: boolean
    permanent_referente: boolean
  }
}

export type CoachReferralCreditUse = {
  payment_id: string
  booking_id?: string | null
  package_id?: string | null
  credit_cents: number
  status: string
  created_at: string
}

export type CoachReferralProgram = ReferralProgramSummary & {
  code?: string
  is_custom?: boolean
  commission_credit_balance_cents: number
  commission_credit_earned_cents: number
  commission_credit_used_cents: number
  apply_commission_credit: boolean
  advanced_promo_kit_unlocked: boolean
  recent_credit_uses: CoachReferralCreditUse[]
}

export type ReferralPublicConfig = {
  client_to_client_referrer_cents: number
  client_to_client_invited_cents: number
  client_to_coach_referrer_cents: number
  client_to_coach_invited_cents: number
  coach_to_client_referrer_cents: number
  coach_to_client_invited_cents: number
  coach_to_coach_referrer_cents: number
  coach_to_coach_invited_cents: number
  coach_qualifying_min_sessions: number
  coach_qualifying_min_clients: number
}

export type PublicReferralRecognition = {
  code: string
  label: string
  icon_key: string
  threshold: number
  permanent?: boolean
  achieved_at?: string | null
}

export type MyReferralState = {
  code: string
  is_custom: boolean
  attribution: ReferralAttributionRecord | null
  can_apply_manual_code: boolean
  summary: {
    total_invited: number
    qualified_count: number
    pending_count: number
    blocked_or_revoked_count: number
  }
  config?: ReferralPublicConfig
  client_program?: ClientReferralProgram
  coach_program?: CoachReferralProgram | null
}

const LINK_STORAGE_KEY = 'coachconnect-referral-link-v1'
const MANUAL_STORAGE_KEY = 'coachconnect-referral-manual-v1'
const WELCOME_STORAGE_KEY = 'coachconnect-referral-welcome-v1'
const COOKIE_NAME = 'cc_ref'
const WINDOW_MS = 30 * 24 * 60 * 60 * 1000
const REFERRAL_CODE_RE = /^[A-Z0-9][A-Z0-9_-]{2,22}[A-Z0-9]$/

let referralCache: { userId: string; expiresAt: number; promise: Promise<MyReferralState>; data?: MyReferralState } | undefined
let claimInFlight: { userId: string; promise: Promise<ReferralAttributionRecord | null> } | undefined
const settledClaimUsers = new Set<string>()
let pendingWelcomeMemory: { userId: string; code: string } | null = null

export function normalizeReferralCodeInput(raw?: string | null): string | null {
  const cleaned = (raw ?? '').trim().toUpperCase()
  if (!cleaned || !REFERRAL_CODE_RE.test(cleaned)) return null
  return cleaned
}

export function classifyLanding(pathname: string, search: string): ReferralLandingKind {
  const params = new URLSearchParams(search)
  if (pathname.startsWith('/entrenadores/')) {
    if (params.get('group') === '1' || params.get('kind') === 'group') return 'group_training'
    return params.get('training') ? 'training' : 'coach_profile'
  }
  if (pathname.startsWith('/buscar')) {
    return params.get('subcategory') || params.get('category') ? 'discipline' : 'search'
  }
  return 'generic'
}

function isWithinWindow(capturedAt: string, now = Date.now()): boolean {
  const timestamp = Date.parse(capturedAt)
  if (!Number.isFinite(timestamp)) return false
  const age = now - timestamp
  return age >= 0 && age <= WINDOW_MS
}

function getSafeLocalStorage(): Storage | null {
  if (typeof window === 'undefined') return null
  try {
    const store = window.localStorage
    if (!store || typeof store.getItem !== 'function' || typeof store.setItem !== 'function') return null
    return store
  } catch {
    return null
  }
}

function readStorage(key: string): StoredReferral | null {
  const store = getSafeLocalStorage()
  if (!store) return null
  try {
    const raw = store.getItem(key)
    if (!raw) return null
    const parsed = JSON.parse(raw) as Partial<StoredReferral>
    const code = normalizeReferralCodeInput(parsed.code)
    if (!code || !parsed.capturedAt || !isWithinWindow(parsed.capturedAt)) {
      store.removeItem(key)
      return null
    }
    return {
      code,
      source: parsed.source === 'manual' ? 'manual' : parsed.source === 'metadata' ? 'metadata' : 'link',
      capturedAt: parsed.capturedAt,
      landingPath: typeof parsed.landingPath === 'string' ? parsed.landingPath : '',
      landingKind: parsed.landingKind || 'generic',
      ...(parsed.referrerProgram === 'client' || parsed.referrerProgram === 'coach'
        ? { referrerProgram: parsed.referrerProgram }
        : {}),
    }
  } catch {
    return null
  }
}

function writeStorage(key: string, value: StoredReferral) {
  const store = getSafeLocalStorage()
  if (!store) return
  try {
    store.setItem(key, JSON.stringify(value))
  } catch {
    // Storage may be unavailable in strict privacy contexts.
  }
}

function readCookie(): StoredReferral | null {
  if (typeof document === 'undefined') return null
  try {
    const match = document.cookie
      .split('; ')
      .find((entry) => entry.startsWith(`${COOKIE_NAME}=`))
    if (!match) return null
    const decoded = decodeURIComponent(match.slice(COOKIE_NAME.length + 1))
    const parsed = JSON.parse(decoded) as Partial<StoredReferral>
    const code = normalizeReferralCodeInput(parsed.code)
    if (!code || !parsed.capturedAt || !isWithinWindow(parsed.capturedAt)) return null
    return {
      code,
      source: parsed.source === 'manual' ? 'manual' : 'link',
      capturedAt: parsed.capturedAt,
      landingPath: typeof parsed.landingPath === 'string' ? parsed.landingPath : '',
      landingKind: parsed.landingKind || 'generic',
      ...(parsed.referrerProgram === 'client' || parsed.referrerProgram === 'coach'
        ? { referrerProgram: parsed.referrerProgram }
        : {}),
    }
  } catch {
    return null
  }
}

function writeCookie(value: StoredReferral) {
  if (typeof document === 'undefined') return
  try {
    const payload = encodeURIComponent(JSON.stringify(value))
    const maxAge = Math.floor(WINDOW_MS / 1000)
    document.cookie = `${COOKIE_NAME}=${payload}; Max-Age=${maxAge}; Path=/; SameSite=Lax`
  } catch {
    // Ignore cookie write errors.
  }
}

function clearCookie() {
  if (typeof document === 'undefined') return
  try {
    document.cookie = `${COOKIE_NAME}=; Max-Age=0; Path=/; SameSite=Lax`
  } catch {
    // Ignore cookie clear errors.
  }
}

export function captureReferralFromLocation(pathname: string, search: string): StoredReferral | null {
  const params = new URLSearchParams(search)
  const raw = params.get('ref')
  const code = normalizeReferralCodeInput(raw)
  if (!code) return null

  const rp = params.get('rp')
  const referrerProgram: ReferralProgram | undefined = rp === 'coach' || rp === 'client' ? rp : undefined

  const cleanParams = new URLSearchParams(params)
  cleanParams.delete('ref')
  cleanParams.delete('rp')
  const cleanSearch = cleanParams.size ? `?${cleanParams}` : ''
  const record: StoredReferral = {
    code,
    source: 'link',
    capturedAt: new Date().toISOString(),
    landingPath: `${pathname}${cleanSearch}`.slice(0, 500),
    landingKind: classifyLanding(pathname, search),
    ...(referrerProgram ? { referrerProgram } : {}),
  }
  writeStorage(LINK_STORAGE_KEY, record)
  writeCookie(record)
  return record
}

export function saveManualReferralCode(raw: string, landingPath = ''): StoredReferral | null {
  const code = normalizeReferralCodeInput(raw)
  if (!code) {
    clearManualReferralCode()
    return null
  }
  const existingLink = readStoredLinkReferral()
  const record: StoredReferral = {
    code,
    source: 'manual',
    capturedAt: new Date().toISOString(),
    landingPath: landingPath || existingLink?.landingPath || '',
    landingKind: existingLink?.landingKind || 'generic',
  }
  writeStorage(MANUAL_STORAGE_KEY, record)
  writeCookie(record)
  return record
}

export function clearManualReferralCode() {
  const store = getSafeLocalStorage()
  if (!store) return
  try {
    store.removeItem(MANUAL_STORAGE_KEY)
  } catch {
    // Ignore.
  }
}

export function readStoredLinkReferral(): StoredReferral | null {
  const fromStorage = readStorage(LINK_STORAGE_KEY)
  if (fromStorage) return fromStorage
  const fromCookie = readCookie()
  if (fromCookie && fromCookie.source === 'link') return fromCookie
  return null
}

export function readStoredManualReferral(): StoredReferral | null {
  const fromStorage = readStorage(MANUAL_STORAGE_KEY)
  if (fromStorage) return fromStorage
  const fromCookie = readCookie()
  if (fromCookie && fromCookie.source === 'manual') return fromCookie
  return null
}

/**
 * Resolve pending referral attribution with COA-50 priority:
 * 1. Explicit manual code entered before/during signup or OAuth
 * 2. Code stored in user_metadata (survives cross-device email confirmation)
 * 3. Last valid referral link visited within the last 30 days
 */
export function getEffectivePendingReferral(userMetadata?: Record<string, unknown> | null): StoredReferral | null {
  const manual = readStoredManualReferral()
  if (manual) return manual

  const metaCode = normalizeReferralCodeInput(
    typeof userMetadata?.referral_code === 'string' ? userMetadata.referral_code : null,
  )
  if (metaCode) {
    const metaSource = userMetadata?.referral_source === 'manual' ? 'manual' : 'metadata'
    const metaPath = typeof userMetadata?.referral_landing_path === 'string' ? userMetadata.referral_landing_path : ''
    const metaKind = (typeof userMetadata?.referral_landing_kind === 'string'
      ? userMetadata.referral_landing_kind
      : 'generic') as ReferralLandingKind
    const rawProgram = userMetadata?.referral_referrer_program
    const referrerProgram: ReferralProgram | undefined =
      rawProgram === 'client' || rawProgram === 'coach' ? rawProgram : undefined
    return {
      code: metaCode,
      source: metaSource,
      capturedAt: new Date().toISOString(),
      landingPath: metaPath,
      landingKind: metaKind,
      ...(referrerProgram ? { referrerProgram } : {}),
    }
  }

  return readStoredLinkReferral()
}

export function clearAllPendingReferrals() {
  const store = getSafeLocalStorage()
  if (store) {
    try {
      store.removeItem(LINK_STORAGE_KEY)
      store.removeItem(MANUAL_STORAGE_KEY)
    } catch {
      // Ignore.
    }
  }
  clearCookie()
}

export function buildShareUrl(
  path: string,
  referralCode?: string | null,
  origin?: string,
  program?: ReferralProgram,
): string {
  const baseOrigin = origin || (typeof window !== 'undefined' ? window.location.origin : 'https://coachconnect.es')
  const url = new URL(path, baseOrigin)
  url.searchParams.delete('sid')
  const code = normalizeReferralCodeInput(referralCode)
  if (code) {
    url.searchParams.set('ref', code)
    if (program) url.searchParams.set('rp', program)
  } else {
    url.searchParams.delete('ref')
    url.searchParams.delete('rp')
  }
  return url.toString()
}

export function prefetchMyReferralState(userId: string): Promise<MyReferralState> {
  if (referralCache?.userId === userId && referralCache.expiresAt > Date.now()) {
    return referralCache.promise
  }
  const promise = api<MyReferralState>('/api/v1/referrals/me', { cache: 'no-store' })
    .then((data) => {
      if (referralCache?.promise === promise) referralCache.data = data
      return data
    })
    .catch((error) => {
      if (referralCache?.promise === promise) referralCache = undefined
      throw error
    })
  referralCache = { userId, expiresAt: Date.now() + 60_000, promise }
  return promise
}

export function getCachedReferralState(userId?: string | null): MyReferralState | null {
  if (!userId || referralCache?.userId !== userId || referralCache.expiresAt <= Date.now()) return null
  return referralCache.data ?? null
}

export function getCachedReferralCode(
  userId?: string | null,
  program: ReferralProgram = 'client',
): string | null {
  if (!userId || referralCache?.userId !== userId || !referralCache.data) return null
  if (program === 'coach') {
    return referralCache.data.coach_program?.code ?? referralCache.data.code ?? null
  }
  return referralCache.data.client_program?.code ?? referralCache.data.code ?? null
}

function getSafeSessionStorage(): Storage | null {
  if (typeof window === 'undefined') return null
  try {
    const store = window.sessionStorage
    if (!store || typeof store.getItem !== 'function' || typeof store.setItem !== 'function') return null
    return store
  } catch {
    return null
  }
}

export function savePendingReferralWelcome(userId: string, code: string) {
  const normalized = normalizeReferralCodeInput(code)
  if (!userId || !normalized) return
  pendingWelcomeMemory = { userId, code: normalized }
  const store = getSafeSessionStorage()
  if (!store) return
  try {
    store.setItem(WELCOME_STORAGE_KEY, JSON.stringify({ userId, code: normalized }))
  } catch {
    // Ignore sessionStorage errors.
  }
}

export function readPendingReferralWelcome(userId?: string | null): string | null {
  if (!userId) return null
  if (pendingWelcomeMemory?.userId === userId) return pendingWelcomeMemory.code
  const store = getSafeSessionStorage()
  if (!store) return null
  try {
    const raw = store.getItem(WELCOME_STORAGE_KEY)
    if (!raw) return null
    const parsed = JSON.parse(raw) as { userId?: string; code?: string }
    const normalized = normalizeReferralCodeInput(parsed.code)
    if (parsed.userId === userId && normalized) {
      pendingWelcomeMemory = { userId, code: normalized }
      return normalized
    }
  } catch {
    // Ignore malformed sessionStorage payload.
  }
  return null
}

export function clearPendingReferralWelcome() {
  pendingWelcomeMemory = null
  const store = getSafeSessionStorage()
  if (!store) return
  try {
    store.removeItem(WELCOME_STORAGE_KEY)
  } catch {
    // Ignore.
  }
}

export function resetReferralClaimSession() {
  settledClaimUsers.clear()
  clearPendingReferralWelcome()
}

export function clearReferralCache() {
  referralCache = undefined
}

export async function updateMyReferralCode(
  userId: string,
  code: string,
  program: ReferralProgram = 'client',
): Promise<{ code: string; is_custom: boolean; program?: ReferralProgram }> {
  const updated = await api<{ code: string; is_custom: boolean; program?: ReferralProgram }>('/api/v1/referrals/code', {
    method: 'PATCH',
    body: JSON.stringify({ code, program }),
  })
  if (referralCache?.userId === userId && referralCache.data) {
    if (program === 'coach' && referralCache.data.coach_program) {
      referralCache.data = {
        ...referralCache.data,
        coach_program: {
          ...referralCache.data.coach_program,
          code: updated.code,
          is_custom: updated.is_custom,
        },
      }
    } else {
      referralCache.data = {
        ...referralCache.data,
        code: updated.code,
        is_custom: updated.is_custom,
        ...(referralCache.data.client_program
          ? {
              client_program: {
                ...referralCache.data.client_program,
                code: updated.code,
                is_custom: updated.is_custom,
              },
            }
          : {}),
      }
    }
  }
  return updated
}

export async function updateCoachCommissionCreditToggle(
  userId: string,
  applyCommissionCredit: boolean,
): Promise<{ apply_commission_credit: boolean }> {
  const updated = await api<{ apply_commission_credit: boolean }>('/api/v1/referrals/coach-credit-toggle', {
    method: 'PATCH',
    body: JSON.stringify({ apply_commission_credit: applyCommissionCredit }),
  })
  if (referralCache?.userId === userId && referralCache.data?.coach_program) {
    referralCache.data = {
      ...referralCache.data,
      coach_program: {
        ...referralCache.data.coach_program,
        apply_commission_credit: updated.apply_commission_credit,
      },
    }
  }
  return updated
}

export async function validateReferralCode(
  raw: string,
): Promise<{ valid: boolean; code: string | null }> {
  const normalized = normalizeReferralCodeInput(raw)
  if (!normalized) return { valid: false, code: null }
  return api<{ valid: boolean; code: string | null }>(
    `/api/v1/referrals/validate?code=${encodeURIComponent(normalized)}`,
    { cache: 'no-store' },
  )
}

export async function claimReferralCode(
  referral: StoredReferral,
  options?: { postSignupManual?: boolean },
): Promise<{ claimed: boolean; already_attributed: boolean; attribution: ReferralAttributionRecord }> {
  const result = await api<{ claimed: boolean; already_attributed: boolean; attribution: ReferralAttributionRecord }>(
    '/api/v1/referrals/claim',
    {
      method: 'POST',
      body: JSON.stringify({
        code: referral.code,
        source: referral.source,
        landing_path: referral.landingPath,
        landing_kind: referral.landingKind,
        ...(referral.referrerProgram ? { referrer_program: referral.referrerProgram } : {}),
        captured_at: referral.capturedAt,
        post_signup_manual: Boolean(options?.postSignupManual),
      }),
    },
  )
  clearAllPendingReferrals()
  clearReferralCache()
  return result
}

export const REFERRAL_CLAIMED_EVENT = 'coachconnect:referral-claimed'

export function emitReferralClaimed(code: string) {
  if (typeof window === 'undefined' || !code) return
  window.dispatchEvent(new CustomEvent<{ code: string }>(REFERRAL_CLAIMED_EVENT, { detail: { code } }))
}

export async function claimPendingReferralOnLogin(
  userMetadata?: Record<string, unknown> | null,
  userId?: string | null,
): Promise<ReferralAttributionRecord | null> {
  const key = userId || '__anonymous__'
  if (claimInFlight?.userId === key) return claimInFlight.promise
  if (userId && settledClaimUsers.has(userId)) return null

  const pending = getEffectivePendingReferral(userMetadata)
  if (!pending) return null

  const promise: Promise<ReferralAttributionRecord | null> = (async () => {
    try {
      const result = await claimReferralCode(pending)
      if (userId) settledClaimUsers.add(userId)
      if (result.claimed && !result.already_attributed && result.attribution?.referral_code_used) {
        const code = result.attribution.referral_code_used
        if (userId) savePendingReferralWelcome(userId, code)
        emitReferralClaimed(code)
        return result.attribution
      }
      return null
    } catch (error) {
      // Clear permanently invalid/self/expired local referrals so we don't retry forever.
      if (error instanceof ApiError && [404, 409, 410, 422].includes(error.status)) {
        if (userId) settledClaimUsers.add(userId)
        clearAllPendingReferrals()
      }
      return null
    }
  })()

  claimInFlight = { userId: key, promise }
  void promise.finally(() => {
    if (claimInFlight?.promise === promise) claimInFlight = undefined
  })
  return promise
}
