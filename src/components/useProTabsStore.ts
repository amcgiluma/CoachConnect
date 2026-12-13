import { useCallback, useEffect, useMemo, useRef, useState, type Dispatch, type SetStateAction } from 'react'
import { categories as fallbackCategories } from '../data'
import { api } from '../lib/api'
import { prefetchPromoStudioState } from '../lib/promoStudio'
import { prefetchMyReferralState } from '../lib/referrals'
import { hasSupabase, supabase } from '../lib/supabase'
import type { CoachRecognitionDashboard } from './CoachRecognitionPanel'
import {
  buildServiceCategoryGroups,
  type RawCatalogCategory,
  type ServiceCategoryGroup,
} from './ServiceSpecialtyPicker'

export type ProIntegrationStatus = {
  stripe: boolean
  stripe_status?: 'not_connected' | 'pending' | 'active' | 'unavailable'
  stripe_requirements_due?: number
  providers: string[]
  connections?: Array<{
    provider: 'google' | 'zoom'
    provider_email?: string | null
    calendar_enabled?: boolean
    calendar_id?: string | null
  }>
  custom_video_url?: string
}

export type ProCredentialStatus = {
  verification_status: string
  verification_note?: string | null
  video_path?: string | null
  video_status: string
  video_review_note?: string | null
  updated_at: string
  credential?: {
    id: string
    title: string
    status: string
    review_note?: string | null
    created_at: string
    reviewed_at?: string | null
  } | null
}

export type ProTabKey =
  | 'overview'
  | 'history'
  | 'requests'
  | 'reviews'
  | 'recognition'
  | 'referrals'
  | 'promo'
  | 'stats'
  | 'profile'
  | 'socials'
  | 'incidents'
  | 'services'
  | 'availability'
  | 'validation'
  | 'video'
  | 'integrations'
  | 'payments_income'
  | 'payments_commissions'
  | 'payments_credit'

export type ProTabsStore = {
  requests: any[]
  setRequests: Dispatch<SetStateAction<any[]>>
  requestsReady: boolean
  requestsError: string
  loadRequests: (options?: { force?: boolean }) => Promise<void>
  reviewsData: { summary: any; items: any[] }
  pendingCoachFeedback: any[]
  reviewsReady: boolean
  loadReviews: (options?: { force?: boolean }) => Promise<void>
  recognitionData: CoachRecognitionDashboard | null
  recognitionReady: boolean
  recognitionError: string
  loadRecognition: (options?: { force?: boolean }) => Promise<void>
  catalogGroups: ServiceCategoryGroup[]
  catalogReady: boolean
  catalogError: string
  loadCatalog: (options?: { force?: boolean }) => Promise<void>
  availability: { rules: any[]; exceptions: any[] }
  setAvailability: Dispatch<SetStateAction<{ rules: any[]; exceptions: any[] }>>
  availabilityReady: boolean
  loadAvailability: (options?: { force?: boolean }) => Promise<void>
  calendarCache: Record<string, { bookings: any[]; exceptions: any[] }>
  loadCalendarRange: (
    rangeKey: string,
    fromISO: string,
    toISO: string,
    options?: { force?: boolean },
  ) => Promise<{ bookings: any[]; exceptions: any[] } | undefined>
  patchCalendarExceptions: (updater: (exceptions: any[]) => any[]) => void
  credentials: ProCredentialStatus | null
  credentialsReady: boolean
  credentialsError: string
  loadCredentials: (options?: { force?: boolean }) => Promise<void>
  integrations: ProIntegrationStatus
  setIntegrations: Dispatch<SetStateAction<ProIntegrationStatus>>
  integrationsReady: boolean
  loadIntegrations: (options?: { force?: boolean }) => Promise<void>
  prefetchTab: (tab: ProTabKey) => void
  warmAllTabs: (hasCoachProfile?: boolean) => void
}

const DEFAULT_INTEGRATIONS: ProIntegrationStatus = {
  stripe: false,
  stripe_status: 'not_connected',
  providers: [],
}

function buildFallbackCatalogGroups(): ServiceCategoryGroup[] {
  return fallbackCategories.map((category) => ({
    id: category.id,
    slug: category.id,
    name: category.label,
    iconKey: category.iconKey ?? null,
    subcategories: category.examples.map((example, idx) => ({
      id: `${category.id}-${idx}`,
      slug: example.toLowerCase().replace(/\s+/g, '-'),
      name: example,
      iconKey: category.subcategoryIcons?.[idx] ?? null,
      parentId: category.id,
      parentSlug: category.id,
      parentName: category.label,
      parentIconKey: category.iconKey,
    })),
  }))
}

function currentWeekRange() {
  const now = new Date()
  now.setHours(0, 0, 0, 0)
  const day = (now.getDay() + 6) % 7
  const start = new Date(now)
  start.setDate(start.getDate() - day)
  const end = new Date(start)
  end.setDate(end.getDate() + 7)
  const key = `week:${start.toISOString()}`
  return { key, fromISO: start.toISOString(), toISO: end.toISOString() }
}

export function useProTabsStore(userId: string | null): ProTabsStore {
  const [requests, setRequests] = useState<any[]>([])
  const [requestsLoadedFor, setRequestsLoadedFor] = useState<string | null>(null)
  const [requestsError, setRequestsError] = useState('')

  const [reviewsData, setReviewsData] = useState<{ summary: any; items: any[] }>({ summary: null, items: [] })
  const [pendingCoachFeedback, setPendingCoachFeedback] = useState<any[]>([])
  const [reviewsLoadedFor, setReviewsLoadedFor] = useState<string | null>(null)

  const [recognitionData, setRecognitionData] = useState<CoachRecognitionDashboard | null>(null)
  const [recognitionLoadedFor, setRecognitionLoadedFor] = useState<string | null>(null)
  const [recognitionError, setRecognitionError] = useState('')

  const [catalogGroups, setCatalogGroups] = useState<ServiceCategoryGroup[]>(() =>
    hasSupabase ? [] : buildFallbackCatalogGroups(),
  )
  const [catalogLoadedFor, setCatalogLoadedFor] = useState<string | null>(null)
  const [catalogError, setCatalogError] = useState('')

  const [availability, setAvailability] = useState<{ rules: any[]; exceptions: any[] }>({
    rules: [],
    exceptions: [],
  })
  const [availabilityLoadedFor, setAvailabilityLoadedFor] = useState<string | null>(null)
  const [calendarCache, setCalendarCache] = useState<Record<string, { bookings: any[]; exceptions: any[] }>>({})

  const [credentials, setCredentials] = useState<ProCredentialStatus | null>(null)
  const [credentialsLoadedFor, setCredentialsLoadedFor] = useState<string | null>(null)
  const [credentialsError, setCredentialsError] = useState('')

  const [integrations, setIntegrations] = useState<ProIntegrationStatus>(DEFAULT_INTEGRATIONS)
  const [integrationsLoadedFor, setIntegrationsLoadedFor] = useState<string | null>(null)

  const activeUserRef = useRef<string | null>(userId)
  const inFlightRef = useRef<Record<string, Promise<unknown> | undefined>>({})
  const fetchedAtRef = useRef<Record<string, number>>({})
  activeUserRef.current = userId

  const runDeduplicated = useCallback(
    <T,>(
      key: string,
      task: () => Promise<T>,
      options?: { force?: boolean; staleMs?: number },
    ): Promise<T | undefined> => {
      const existing = inFlightRef.current[key] as Promise<T> | undefined
      if (existing) return existing
      const staleMs = options?.staleMs ?? 20000
      const lastFetched = fetchedAtRef.current[key]
      if (!options?.force && lastFetched && Date.now() - lastFetched < staleMs) {
        return Promise.resolve(undefined)
      }
      const promise = task()
        .then((result) => {
          fetchedAtRef.current[key] = Date.now()
          return result
        })
        .finally(() => {
          if (inFlightRef.current[key] === promise) delete inFlightRef.current[key]
        })
      inFlightRef.current[key] = promise
      return promise
    },
    [],
  )

  useEffect(() => {
    inFlightRef.current = {}
    fetchedAtRef.current = {}
    setRequests([])
    setRequestsLoadedFor(null)
    setRequestsError('')
    setReviewsData({ summary: null, items: [] })
    setPendingCoachFeedback([])
    setReviewsLoadedFor(null)
    setRecognitionData(null)
    setRecognitionLoadedFor(null)
    setRecognitionError('')
    setCatalogGroups(hasSupabase ? [] : buildFallbackCatalogGroups())
    setCatalogLoadedFor(null)
    setCatalogError('')
    setAvailability({ rules: [], exceptions: [] })
    setAvailabilityLoadedFor(null)
    setCalendarCache({})
    setCredentials(null)
    setCredentialsLoadedFor(null)
    setCredentialsError('')
    setIntegrations(DEFAULT_INTEGRATIONS)
    setIntegrationsLoadedFor(null)
  }, [userId])

  const loadRequests = useCallback(
    async (options?: { force?: boolean }) => {
      if (!userId) return
      await runDeduplicated(
        `pro-requests:${userId}`,
        async () => {
          try {
            const rows = await api<any[]>('/api/v1/coach/booking-requests')
            if (activeUserRef.current !== userId) return
            setRequests(Array.isArray(rows) ? rows : [])
            setRequestsError('')
          } catch (error) {
            if (activeUserRef.current !== userId) return
            setRequestsError(error instanceof Error ? error.message : 'No se pudieron cargar las solicitudes')
          } finally {
            if (activeUserRef.current === userId) setRequestsLoadedFor(userId)
          }
        },
        options,
      )
    },
    [userId, runDeduplicated],
  )

  const loadReviews = useCallback(
    async (options?: { force?: boolean }) => {
      if (!userId) return
      await runDeduplicated(
        `pro-reviews:${userId}`,
        async () => {
          const [reviews, feedback] = await Promise.all([
            api<{ summary: any; items: any[] }>('/api/v1/coach/reviews').catch(() => ({ summary: null, items: [] })),
            api<{ items?: any[] }>('/api/v1/feedback/pending?perspective=coach').catch(() => ({ items: [] })),
          ])
          if (activeUserRef.current !== userId) return
          const normalizedReviews =
            reviews && typeof reviews === 'object' && !Array.isArray(reviews)
              ? { summary: reviews.summary ?? null, items: Array.isArray(reviews.items) ? reviews.items : [] }
              : { summary: null, items: [] }
          const normalizedPending =
            feedback && typeof feedback === 'object' && !Array.isArray(feedback) && Array.isArray(feedback.items)
              ? feedback.items
              : []
          setReviewsData(normalizedReviews)
          setPendingCoachFeedback(normalizedPending)
          setReviewsLoadedFor(userId)
        },
        options,
      )
    },
    [userId, runDeduplicated],
  )

  const loadCatalog = useCallback(
    async (options?: { force?: boolean }) => {
      if (!userId) return
      await runDeduplicated(
        `pro-catalog:${userId}`,
        async () => {
          if (!hasSupabase) {
            setCatalogGroups(buildFallbackCatalogGroups())
            setCatalogError('')
            setCatalogLoadedFor(userId)
            return
          }
          try {
            const primary = await supabase
              .from('categories')
              .select('id,slug,name_es,name_en,parent_id,sort_order,active,icon_key')
              .eq('active', true)
              .order('sort_order', { ascending: true })
              .order('name_es', { ascending: true })

            let rows = primary.data as RawCatalogCategory[] | null
            let queryError = primary.error

            if (queryError && /icon_key/i.test(queryError.message || '')) {
              const fallback = await supabase
                .from('categories')
                .select('id,slug,name_es,name_en,parent_id,sort_order,active')
                .eq('active', true)
                .order('sort_order', { ascending: true })
                .order('name_es', { ascending: true })
              rows = fallback.data as RawCatalogCategory[] | null
              queryError = fallback.error
            }

            if (activeUserRef.current !== userId) return
            if (queryError) {
              setCatalogError(queryError.message)
            } else {
              setCatalogGroups(buildServiceCategoryGroups(rows || []))
              setCatalogError('')
            }
          } catch (error) {
            if (activeUserRef.current !== userId) return
            setCatalogError(error instanceof Error ? error.message : 'No pudimos cargar las especialidades')
          } finally {
            if (activeUserRef.current === userId) setCatalogLoadedFor(userId)
          }
        },
        { staleMs: 60000, ...options },
      )
    },
    [userId, runDeduplicated],
  )

  const loadAvailability = useCallback(
    async (options?: { force?: boolean }) => {
      if (!userId) return
      await runDeduplicated(
        `pro-availability:${userId}`,
        async () => {
          try {
            const data = await api<{ rules?: any[]; exceptions?: any[] }>('/api/v1/coach/availability')
            if (activeUserRef.current !== userId) return
            if (data && typeof data === 'object' && !Array.isArray(data)) {
              setAvailability({
                rules: Array.isArray(data.rules) ? data.rules : [],
                exceptions: Array.isArray(data.exceptions) ? data.exceptions : [],
              })
            }
          } catch {
            // Keep existing state on transient errors
          } finally {
            if (activeUserRef.current === userId) setAvailabilityLoadedFor(userId)
          }
        },
        options,
      )
    },
    [userId, runDeduplicated],
  )

  const loadCalendarRange = useCallback(
    async (
      rangeKey: string,
      fromISO: string,
      toISO: string,
      options?: { force?: boolean },
    ): Promise<{ bookings: any[]; exceptions: any[] } | undefined> => {
      if (!userId) return undefined
      return runDeduplicated(
        `pro-calendar:${userId}:${rangeKey}`,
        async () => {
          const data = await api<{ bookings?: any[]; exceptions?: any[] }>(
            `/api/v1/coach/calendar?from=${encodeURIComponent(fromISO)}&to=${encodeURIComponent(toISO)}`,
          )
          const normalized = {
            bookings: data && !Array.isArray(data) && Array.isArray(data.bookings) ? data.bookings : [],
            exceptions: data && !Array.isArray(data) && Array.isArray(data.exceptions) ? data.exceptions : [],
          }
          if (activeUserRef.current === userId) {
            setCalendarCache((current) => ({ ...current, [rangeKey]: normalized }))
          }
          return normalized
        },
        options,
      )
    },
    [userId, runDeduplicated],
  )

  const patchCalendarExceptions = useCallback((updater: (exceptions: any[]) => any[]) => {
    setCalendarCache((current) => {
      const next: Record<string, { bookings: any[]; exceptions: any[] }> = {}
      for (const [key, entry] of Object.entries(current)) {
        next[key] = { ...entry, exceptions: updater(entry.exceptions) }
      }
      return next
    })
  }, [])

  const loadCredentials = useCallback(
    async (options?: { force?: boolean }) => {
      if (!userId) return
      await runDeduplicated(
        `pro-credentials:${userId}`,
        async () => {
          try {
            const nextStatus = await api<ProCredentialStatus>('/api/v1/coach/credentials/status')
            if (activeUserRef.current !== userId) return
            if (nextStatus && typeof nextStatus === 'object' && !Array.isArray(nextStatus)) {
              setCredentials(nextStatus)
              setCredentialsError('')
            }
          } catch (error) {
            if (activeUserRef.current !== userId) return
            setCredentialsError(error instanceof Error ? error.message : 'No pudimos consultar la validación')
          } finally {
            if (activeUserRef.current === userId) setCredentialsLoadedFor(userId)
          }
        },
        options,
      )
    },
    [userId, runDeduplicated],
  )

  const loadIntegrations = useCallback(
    async (options?: { force?: boolean }) => {
      if (!userId) return
      await runDeduplicated(
        `pro-integrations:${userId}`,
        async () => {
          try {
            const nextStatus = await api<ProIntegrationStatus>('/api/v1/coach/integrations')
            if (activeUserRef.current !== userId) return
            if (nextStatus && typeof nextStatus === 'object' && !Array.isArray(nextStatus)) {
              setIntegrations({
                ...DEFAULT_INTEGRATIONS,
                ...nextStatus,
                providers: Array.isArray(nextStatus.providers) ? nextStatus.providers : [],
              })
            }
          } catch {
            // Keep default integrations on transient error
          } finally {
            if (activeUserRef.current === userId) setIntegrationsLoadedFor(userId)
          }
        },
        options,
      )
    },
    [userId, runDeduplicated],
  )

  const loadRecognition = useCallback(
    async (options?: { force?: boolean }) => {
      if (!userId) return
      await runDeduplicated(
        `recognition:${userId}`,
        async () => {
          try {
            const data = await api<CoachRecognitionDashboard>('/api/v1/coach/recognition')
            if (activeUserRef.current === userId) {
              setRecognitionData(data && typeof data === 'object' && 'tier' in data ? data : null)
              setRecognitionError('')
            }
          } catch (error) {
            if (activeUserRef.current === userId) {
              setRecognitionError(error instanceof Error ? error.message : 'No se pudo cargar tu reconocimiento')
            }
          } finally {
            if (activeUserRef.current === userId) setRecognitionLoadedFor(userId)
          }
        },
        options,
      )
    },
    [userId, runDeduplicated],
  )

  const prefetchTab = useCallback(
    (tab: ProTabKey) => {
      if (!userId) return
      if (tab === 'requests') void loadRequests()
      else if (tab === 'reviews') void loadReviews()
      else if (tab === 'recognition') void loadRecognition()
      else if (tab === 'referrals') void prefetchMyReferralState(userId).catch(() => undefined)
      else if (tab === 'promo') void prefetchPromoStudioState(userId).catch(() => undefined)
      else if (tab === 'services') void loadCatalog()
      else if (tab === 'availability') {
        void loadAvailability()
        const week = currentWeekRange()
        void loadCalendarRange(week.key, week.fromISO, week.toISO).catch(() => undefined)
      } else if (tab === 'validation' || tab === 'video') {
        void loadCredentials()
        if (tab === 'video') void loadIntegrations()
      } else if (tab === 'integrations' || tab === 'payments_income' || tab === 'payments_commissions' || tab === 'payments_credit') {
        void loadIntegrations()
        if (tab === 'payments_credit' || tab === 'payments_commissions') {
          void prefetchMyReferralState(userId).catch(() => undefined)
        }
      }
    },
    [
      userId,
      loadRequests,
      loadReviews,
      loadRecognition,
      loadCatalog,
      loadAvailability,
      loadCalendarRange,
      loadCredentials,
      loadIntegrations,
    ],
  )

  const warmAllTabs = useCallback((hasCoachProfile = false) => {
    if (!userId) return
    void loadRequests()
    void loadReviews()
    void loadCatalog()
    void loadAvailability()
    void loadIntegrations()
    if (hasCoachProfile) {
      void loadRecognition()
      void loadCredentials()
      void prefetchMyReferralState(userId).catch(() => undefined)
      void prefetchPromoStudioState(userId).catch(() => undefined)
    }
    const week = currentWeekRange()
    void loadCalendarRange(week.key, week.fromISO, week.toISO).catch(() => undefined)
  }, [
    userId,
    loadRequests,
    loadReviews,
    loadRecognition,
    loadCatalog,
    loadAvailability,
    loadCredentials,
    loadIntegrations,
    loadCalendarRange,
  ])

  return useMemo(
    () => ({
      requests,
      setRequests,
      requestsReady: Boolean(userId && requestsLoadedFor === userId),
      requestsError,
      loadRequests,
      reviewsData,
      pendingCoachFeedback,
      reviewsReady: Boolean(userId && reviewsLoadedFor === userId),
      loadReviews,
      recognitionData,
      recognitionReady: Boolean(userId && recognitionLoadedFor === userId),
      recognitionError,
      loadRecognition,
      catalogGroups,
      catalogReady: Boolean(userId && (!hasSupabase || catalogLoadedFor === userId)),
      catalogError,
      loadCatalog,
      availability,
      setAvailability,
      availabilityReady: Boolean(userId && availabilityLoadedFor === userId),
      loadAvailability,
      calendarCache,
      loadCalendarRange,
      patchCalendarExceptions,
      credentials,
      credentialsReady: Boolean(userId && credentialsLoadedFor === userId),
      credentialsError,
      loadCredentials,
      integrations,
      setIntegrations,
      integrationsReady: Boolean(userId && integrationsLoadedFor === userId),
      loadIntegrations,
      prefetchTab,
      warmAllTabs,
    }),
    [
      requests,
      userId,
      requestsLoadedFor,
      requestsError,
      loadRequests,
      reviewsData,
      pendingCoachFeedback,
      reviewsLoadedFor,
      loadReviews,
      recognitionData,
      recognitionLoadedFor,
      recognitionError,
      loadRecognition,
      catalogGroups,
      catalogLoadedFor,
      catalogError,
      loadCatalog,
      availability,
      availabilityLoadedFor,
      loadAvailability,
      calendarCache,
      loadCalendarRange,
      patchCalendarExceptions,
      credentials,
      credentialsLoadedFor,
      credentialsError,
      loadCredentials,
      integrations,
      integrationsLoadedFor,
      loadIntegrations,
      prefetchTab,
      warmAllTabs,
    ],
  )
}
