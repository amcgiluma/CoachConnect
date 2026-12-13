import { api } from './api'

type CacheEntry<T> = {
  value: T
  expiresAt: number
}

class TimedCache<T> {
  private entries = new Map<string, CacheEntry<T>>()
  private inFlight = new Map<string, Promise<T>>()
  private readonly ttlMs: number

  constructor(ttlMs: number) {
    this.ttlMs = ttlMs
  }

  get(key: string): T | undefined {
    const entry = this.entries.get(key)
    if (!entry) return undefined
    if (Date.now() >= entry.expiresAt) {
      this.entries.delete(key)
      return undefined
    }
    return entry.value
  }

  fetch(key: string, loader: () => Promise<T>, options: { force?: boolean } = {}): Promise<T> {
    if (!options.force) {
      const cached = this.get(key)
      if (cached !== undefined) return Promise.resolve(cached)
      const pending = this.inFlight.get(key)
      if (pending) return pending
    }
    const promise = loader()
      .then((value) => {
        this.entries.set(key, { value, expiresAt: Date.now() + this.ttlMs })
        return value
      })
      .finally(() => {
        if (this.inFlight.get(key) === promise) this.inFlight.delete(key)
      })
    this.inFlight.set(key, promise)
    return promise
  }

  delete(key: string) {
    this.entries.delete(key)
    this.inFlight.delete(key)
  }

  deletePrefix(prefix: string) {
    for (const key of this.entries.keys()) {
      if (key.startsWith(prefix)) this.entries.delete(key)
    }
    for (const key of this.inFlight.keys()) {
      if (key.startsWith(prefix)) this.inFlight.delete(key)
    }
  }

  clear() {
    this.entries.clear()
    this.inFlight.clear()
  }
}

export type SearchPayload = {
  category: string
  subcategory?: string | null
  city?: string | null
  radius_km?: number
  near?: { latitude: number; longitude: number }
  mode?: string
  format?: 'individual' | 'group'
  min_price?: number
  max_price?: number
  languages: string[]
  search_session_id?: string
}

const searchCache = new TimedCache<unknown>(45_000)
const profileCache = new TimedCache<unknown>(45_000)
const reviewsCache = new TimedCache<unknown>(45_000)
const slotsCache = new TimedCache<unknown>(30_000)

export function searchCacheKey(payload: SearchPayload) {
  return JSON.stringify({
    category: payload.category,
    subcategory: payload.subcategory || null,
    city: payload.city || null,
    near: payload.near ?? null,
    radius_km: payload.radius_km ?? null,
    min_price: payload.min_price ?? null,
    mode: payload.mode || null,
    format: payload.format || null,
    max_price: payload.max_price ?? null,
    languages: payload.languages,
    search_session_id: payload.search_session_id ?? null,
  })
}

export function getCachedSearch<T>(payload: SearchPayload): T | undefined {
  return searchCache.get(searchCacheKey(payload)) as T | undefined
}

export function fetchSearchCached<T>(payload: SearchPayload, options: { force?: boolean } = {}): Promise<T> {
  const key = searchCacheKey(payload)
  return searchCache.fetch(
    key,
    () =>
      api<T>('/api/v1/matching/search', {
        method: 'POST',
        authenticated: false,
        body: JSON.stringify(payload),
      }),
    options,
  ) as Promise<T>
}

export function prefetchSearch(payload: SearchPayload) {
  fetchSearchCached(payload).catch(() => undefined)
}

export function getCachedCoachProfile<T>(coachId: string): T | undefined {
  return profileCache.get(coachId) as T | undefined
}

export function fetchCoachProfileCached<T>(coachId: string, options: { force?: boolean } = {}): Promise<T> {
  return profileCache.fetch(
    coachId,
    () => api<T>(`/api/v1/coaches/${coachId}`, { authenticated: false }),
    options,
  ) as Promise<T>
}

export function getCachedCoachReviews<T>(coachId: string): T | undefined {
  return reviewsCache.get(coachId) as T | undefined
}

export function fetchCoachReviewsCached<T>(coachId: string, options: { force?: boolean } = {}): Promise<T> {
  return reviewsCache.fetch(
    coachId,
    () => api<T>(`/api/v1/coaches/${coachId}/reviews`, { authenticated: false }),
    options,
  ) as Promise<T>
}

function slotKey(coachId: string, serviceId: string) {
  return `${coachId}/${serviceId}`
}

export function getCachedCoachSlots<T>(coachId: string, serviceId: string): T | undefined {
  return slotsCache.get(slotKey(coachId, serviceId)) as T | undefined
}

export function fetchCoachSlotsCached<T>(
  coachId: string,
  serviceId: string,
  options: { force?: boolean } = {},
): Promise<T> {
  const key = slotKey(coachId, serviceId)
  return slotsCache.fetch(
    key,
    () =>
      api<T>(`/api/v1/coaches/${coachId}/slots?service_id=${encodeURIComponent(serviceId)}`, {
        authenticated: false,
      }),
    options,
  ) as Promise<T>
}

export function prefetchCoachProfile(coachId: string, serviceId?: string, options: { skipSlots?: boolean } = {}) {
  fetchCoachProfileCached(coachId).catch(() => undefined)
  fetchCoachReviewsCached(coachId).catch(() => undefined)
  if (serviceId && !options.skipSlots) {
    fetchCoachSlotsCached(coachId, serviceId).catch(() => undefined)
  }
}

export function invalidateCoachSlots(coachId: string, serviceId?: string) {
  if (serviceId) slotsCache.delete(slotKey(coachId, serviceId))
  else slotsCache.deletePrefix(`${coachId}/`)
}

export function clearPublicCache() {
  searchCache.clear()
  profileCache.clear()
  reviewsCache.clear()
  slotsCache.clear()
}
