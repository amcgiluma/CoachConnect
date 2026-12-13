import { PlaceField, PlaceMap, type Point, type Venue } from './components/PlaceField'
import { TrainingAttachment, TrainingPicker } from './components/TrainingAttachment'
import { COACH_LANGUAGE_OPTIONS, formatPriceRangeLabel, languageCodes, OtherLanguage, parsePriceBounds, SearchFilters } from './components/SearchFilters'
import { CoachPaymentsPanel } from './components/CoachPaymentsPanel'
import { CoachTrainingHistory } from './components/CoachTrainingHistory'
import { CoachIncidentsPanel } from './components/CoachIncidentsPanel'
import { AdminDisputesPanel } from './components/AdminDisputesPanel'
import { PaginationBar } from './components/PaginationBar'
import { ReportHistory, measurePeriod, reportLabels, sanctionLabels, type AdminReport, type ModerationSanction } from './components/ReportHistory'
import { useLocationLookup, readArea, type LocationSuggestion } from './lib/locationLookup'
import { MessageDelivery } from './components/MessageDelivery'
import { mergeHistory, mergeMessage, useMessageReceipts, type ChatMessage } from './lib/chat'
import { createContext, Fragment, lazy, Suspense, useCallback, useContext, useEffect, useMemo, useRef, useState, type Dispatch, type FormEvent, type ReactNode, type SetStateAction } from 'react'
import { createPortal } from 'react-dom'
import { BrowserRouter, Link, NavLink, Navigate, Outlet, Route, Routes, useInRouterContext, useLocation, useNavigate, useParams, useSearchParams } from 'react-router-dom'
import { useTranslation } from 'react-i18next'
import { Toaster, toast } from 'sonner'
import {
  AlertCircle, ArrowLeft, ArrowRight, Award, BadgeCheck, Ban, BarChart3, Bell, Briefcase, CalendarDays, Camera, Check, CheckCircle2, ChevronDown,
  ChevronLeft, ChevronRight, Clock3, CreditCard, Dumbbell, Eye, FileCheck2, Flag, Gift, Globe2, History, Images, Inbox, Languages,
  LayoutGrid, LoaderCircle, Lock, LogOut, MapPin, MessageCircle, MessageSquareOff, Paperclip, Pencil, Percent, Plus, QrCode, Search, Send,
  Settings, Share2, ShieldAlert, ShieldCheck, SlidersHorizontal, Sparkles, Star, SunMoon, Ticket, TrendingUp, Unlock, Upload, UserRound, UserRoundX, Users, Video, Wallet, X, XCircle, Zap,
} from 'lucide-react'
import { AuthProvider, useAuth } from './auth'
import { MfaSessionGate, MfaSettings } from './components/AccountMfa'
import { AdminCatalog, type AdminCategory } from './components/AdminCatalog'
import { AdminGroupSettings } from './components/AdminGroupSettings'
import { AdminMatching } from './components/AdminMatching'
import { AdminWorkspace, getAdminSection } from './components/AdminWorkspace'
import {
  AccountFeedbackPanel,
  AccountIncidentsPanel,
  ClientProgressHub,
  prefetchMyFeedback,
  prefetchMyIncidents,
  type ProgressSubTab,
} from './components/ClientAccountPanels'
import { ClientRewards, clearClientRewardsCache, clientTierLabels, prefetchClientRewards, type ClientTier } from './components/ClientRewards'
import { ClientStatsPanel, clearClientStatsCache, prefetchClientStats } from './components/ClientStatsPanel'
import { CoachStatsPanel } from './components/CoachStatsPanel'
import { CommunityVotingPanel, clearCommunityVotingCache, prefetchCommunityVoting } from './components/CommunityVotingPanel'
import { AdminVoting } from './components/AdminVoting'
import { rememberShowcaseContext } from './components/HomeShowcases'
import { AdminPilotSettings } from './components/AdminPilotSettings'
import { AdminRecognition } from './components/AdminRecognition'
import { AdminReferrals } from './components/AdminReferrals'
import { AdminUserMfaPanel, type AdminMfaTargetUser } from './components/AdminUserMfaPanel'
import { AdminCoachValidation, AdminValidationQueue, verificationLabels } from './components/AdminValidations'
import { AdminServiceCovers } from './components/AdminServiceCovers'
import { AuthModal, type AuthNoticeKind } from './components/AuthModal'
import { AvailabilityCalendar } from './components/AvailabilityCalendar'
import { CategorySelector } from './components/CategorySelector'
import { CoachAvatar } from './components/CoachAvatar'
import { CoachPromoStudio } from './components/CoachPromoStudio'
import { CoachRecognitionPanel, type CoachRecognitionDashboard } from './components/CoachRecognitionPanel'
import { CoachReferralsPanel } from './components/CoachReferralsPanel'
import { CoachSocialLinksBar, SOCIAL_PLATFORM_ICONS } from './components/CoachSocialLinks'
import { ReferralCodeCard } from './components/ReferralCodeCard'
import { ReferralWelcomeModal } from './components/ReferralWelcomeModal'
import { ShareReferralButton } from './components/ShareReferralButton'
import { FeedbackInbox } from './components/FeedbackInbox'
import { HelpDialog } from './components/HelpDialog'
import { MilestoneBadge, PublicFeaturedBadge, RankCrestSvg, RisingStarBadge } from './components/icons/RankEmblem'
import { normalizeSearchText } from './components/ServiceSpecialtyPicker'
import { ServiceWizard, type InitialGroupScheduleDraft } from './components/ServiceWizard'
import { GroupSessionPicker } from './components/GroupSessionPicker'
import { GroupSessionsManager } from './components/GroupSessionsManager'
import { TrainingCoverMedia } from './components/TrainingCoverMedia'
import { useProTabsStore, type ProTabKey, type ProTabsStore } from './components/useProTabsStore'
import { getTrainingIcon } from './components/icons/trainingIcons'
import { Button } from './components/ui/button'
import { api, ApiError } from './lib/api'
import {
  createCoachGroupSchedulesBatch,
  createCoachGroupSession,
  createGroupSeatCheckout,
  fetchPublicCoachGroupSessions,
  formatShortDateTime,
  type GroupSessionItem,
} from './lib/groupSessions'
import { clearAuthReturn, pendingAuthReturn, rememberAuthReturn } from './lib/authReturn'
import { categoryImageSize, getCategoryVisual, getTrainingCoverVisual } from './lib/media'
import type { ServiceCoverDraft } from './lib/serviceCover'
import {
  fetchCoachProfileCached,
  fetchCoachReviewsCached,
  fetchCoachSlotsCached,
  fetchSearchCached,
  getCachedCoachProfile,
  getCachedCoachReviews,
  getCachedCoachSlots,
  getCachedSearch,
  clearPublicCache,
  invalidateCoachSlots,
  prefetchCoachProfile,
  searchCacheKey,
  type SearchPayload,
} from './lib/publicCache'
import { useTheme, type ThemePreference } from './lib/theme'
import { normalizeSocialLink, sanitizePublicSocialLinks, SOCIAL_PLATFORMS, type CoachSocialLinks, type SocialPlatform } from './lib/socialLinks'
import {
  captureReferralFromLocation,
  claimPendingReferralOnLogin,
  clearPendingReferralWelcome,
  clearReferralCache,
  prefetchMyReferralState,
  readPendingReferralWelcome,
  REFERRAL_CLAIMED_EVENT,
  resetReferralClaimSession,
  savePendingReferralWelcome,
  type PublicReferralRecognition,
} from './lib/referrals'
import {
  clearTogetherCache,
  prefetchOwnOperationalPreview,
  prefetchSelfSocialPreview,
  prefetchTogetherOverview,
} from './lib/together'
import {
  AccountProfileVisibilityCard,
  ClientAvatarBadge,
  ClientOperationalProfileModal,
} from './components/ClientProfileViews'
import { ClientTogetherPanel } from './components/ClientTogetherPanel'
import { hasSupabase, supabase } from './lib/supabase'
import { categories, coaches, euroPrice, isRemoteCoach, modeLabels, type Category, type Coach, type CoachService, type Mode, type PublicMilestone } from './data'
import { getQuestionnaireSteps, type QuestionnaireOption } from './questionnaire'
import './i18n'

type MatchApiCoach = {
  id: string
  name: string
  specialty: string
  category: string
  mode: Mode
  city: string
  rating: number
  reviews: number
  price_from: number
  next_slot: string
  responds_now: boolean
  verified: boolean
  featured?: boolean
  featured_icon?: string
  rising_star?: boolean
  rising_star_icon?: string
  public_milestones?: PublicMilestone[]
  languages: string[]
  specialties: string[]
  match_reasons: string[]
  area?: Coach['area']
  distance_km?: number | null
  avatar_url?: string | null
  training?: {
    id: string
    name: string
    discipline?: string | null
    icon_key?: string | null
    duration_minutes?: number | null
    price_cents: number
    package_size: number
    offer_type: CoachService['offerType']
    service_format?: 'individual' | 'group'
    min_participants?: number | null
    max_participants?: number | null
    next_group_session_at?: string | null
    next_group_seats_left?: number | null
    upcoming_group_sessions_count?: number
    recurring_schedule_mode?: CoachService['recurringScheduleMode'] | null
    cadence_weeks?: number | null
    cover_url?: string | null
    cover_thumb_url?: string | null
  } | null
}
const matchingFactors = [
  ['fit', 'Encaje'], ['quality', 'Valoraciones'], ['reliability', 'Fiabilidad'],
  ['response', 'Respuesta'], ['boost', 'Impulso'],
] as const
type MatchBreakdown = Record<(typeof matchingFactors)[number][0], number>
const matchPoints = new Intl.NumberFormat('es-ES', { minimumFractionDigits: 2, maximumFractionDigits: 2 })

type MatchApiResponse = {
  items: MatchApiCoach[]
  relaxed_filter: string | null
  scores?: Record<string, number>
  breakdowns?: Record<string, MatchBreakdown>
}
type LocalBooking = {
  id: string
  coachId: string
  coachName: string
  serviceName: string
  startsAt: string
  amount: number
  status: string
}
export type Profile = {
  id: string
  display_name: string
  role: 'consumer' | 'coach' | 'admin'
  admin_enabled?: boolean
  admin_owner?: boolean
  admin_maximum?: boolean
  admin_maximum_available?: boolean
  email?: string | null
  city?: string | null
  avatar_url?: string | null
  updated_at?: string
  timezone?: string
}
type AvailableSlot = { starts_at: string; ends_at: string; occurrences?: string[] }
const emptySlots: AvailableSlot[] = []
type ConversationRecord = {
  id: string
  consumer_id: string
  coach_id: string
  last_message_at: string
  consumer?: Pick<Profile, 'id' | 'display_name' | 'avatar_url' | 'role'> | null
  coach?: Pick<Profile, 'id' | 'display_name' | 'avatar_url' | 'role'> | null
  blocked_by_me: boolean
  blocked_me: boolean
}
type BlockedUserRecord = {
  blocker_id: string
  blocked_id: string
  created_at: string
  profile?: Pick<Profile, 'id' | 'display_name' | 'avatar_url' | 'role'> | null
}
type CoachServiceRecord = {
  id: string
  category_id: string
  name: string
  description: string
  mode: Mode
  duration_minutes: number
  price_cents: number
  regular_price_cents?: number | null
  package_size: number
  active: boolean
  service_format?: 'individual' | 'group'
  min_participants?: number | null
  max_participants?: number | null
  group_min_check_hours?: number | null
  group_final_confirm_hours?: number | null
  offer_type: 'single' | 'flex_pack' | 'recurring_plan'
  booking_mode: 'instant' | 'request'
  acceptance_window_hours?: number
  request_booking_notice_minutes?: number
  expiry_days?: number | null
  cadence_weeks?: number | null
  recurring_schedule_mode?: 'fixed' | 'flexible'
  booking_window_days?: number
  booking_start_date?: string | null
  booking_end_date?: string | null
  excluded_weeks?: string[]
  public_area?: Point | null
  public_city?: string | null
  available_weekdays?: number[]
  available_start_time?: string
  available_end_time?: string
  categories?: { slug?: string; name_es?: string; icon_key?: string | null } | null
  location_policy?: 'fixed_private' | 'travel' | 'agreed'
  public_area_label?: string | null
  cover_url?: string | null
  cover_thumb_url?: string | null
  cover_updated_at?: string | null
  cover_removed_by_admin_at?: string | null
  cover_removal_reason?: string | null
  private_location?: {
    latitude?: number | null
    longitude?: number | null
    address_line: string
    locality: string
    postal_code?: string
    instructions?: string
  } | null
}
type CoachProfileRecord = {
  public_venue?: Venue | null
  latitude?: number | null
  longitude?: number | null
  user_id: string
  headline: string
  bio: string
  city?: string | null
  mode: Mode
  verification_status: string
  responds_now: boolean
  rating: number
  review_count: number
  years_experience?: number
  languages?: string[]
  preferred_video_provider?: 'meet' | 'zoom' | 'custom'
  presentation_video_url?: string | null
  min_booking_notice_minutes?: number
  social_links?: CoachSocialLinks | null
  profiles?: { display_name?: string; avatar_url?: string | null } | null
  coach_services?: CoachServiceRecord[]
  recognition?: {
    featured?: boolean
    featured_icon?: string
    rising_star?: boolean
    rising_star_icon?: string
    public_milestones?: PublicMilestone[]
  } | null
  referral_recognitions?: PublicReferralRecognition[]
}
type BookingRecord = {
  request_expires_at?: string | null
  service_id?: string
  verifyingPayment?: boolean
  package_id?: string | null
  id: string
  starts_at: string
  ends_at: string
  status: string
  payments?: { promo_credit_cents?: number; coach_commission_credit_cents?: number } | null
  platform_fee_cents?: number
  amount_cents: number
  video_url?: string | null
  notes?: string | null
  meeting_provider?: string | null
  consumer_id?: string
  coach_id?: string
  outcome_status?: string | null
  outcome_finalized_at?: string | null
  group_session_id?: string | null
  accept_reduced_group?: boolean
  group_sessions?: {
    id: string
    status: string
    min_participants: number
    max_participants: number
    min_check_at: string
    final_confirm_at: string
    coach_decision?: string | null
    video_url?: string | null
  } | null
  coach_services?: { cover_url?: string | null; cover_thumb_url?: string | null; name?: string; description?: string; duration_minutes?: number; mode?: Mode; location_policy?: string; public_area_label?: string | null; service_format?: 'individual' | 'group'; min_participants?: number | null; max_participants?: number | null } | null
  profiles?: { display_name?: string } | null
  coach_profiles?: { headline?: string; profiles?: { display_name?: string } | null } | null
  session_reports?: Array<{ id: string; author_id: string; outcome: string }>
  reviews?: Array<{
    id: string
    author_id: string
    revealed_at?: string | null
  }>
  private_location?: {
    latitude?: number | null
    longitude?: number | null
    address_line: string
    locality: string
    postal_code?: string
    instructions?: string
  } | null
  booking_reschedule_requests?: Array<{
    id: string
    proposed_by: string
    proposed_starts_at: string
    proposed_ends_at: string
    reason?: string
    status: 'pending' | 'accepted' | 'rejected' | 'expired' | 'cancelled'
    expires_at: string
  }>
}
type PendingFeedbackItem = {
  booking: BookingRecord
  perspective: 'consumer' | 'coach'
  needs_outcome: boolean
  needs_review: boolean
  review_deadline: string
  action_url: string
}
type PendingFeedbackResponse = { items: PendingFeedbackItem[] }
type ProfessionalOverviewData = {
  coachProfile: (CoachProfileRecord & { availability_rules?: any[]; stripe_account_id?: string | null }) | null
  services: CoachServiceRecord[]
  bookings: BookingRecord[]
}
type CredentialStatus = {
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
type AdminUser = {
  id: string
  display_name: string
  email?: string | null
  role: Profile['role']
  admin_enabled: boolean
  admin_owner: boolean
  admin_maximum: boolean
  account_confirmed: boolean
  created_at?: string | null
  last_sign_in_at?: string | null
  access_enabled: boolean
  coach?: {
    user_id: string
    verification_status: string
    verification_note?: string | null
  } | null
  active_sanctions?: ModerationSanction[]
}
const CoachMap = lazy(() =>
  import('./components/CoachMap').then((module) => ({
    default: module.CoachMap,
  })),
)


const coachFromMatch = (row: MatchApiCoach): Coach => ({
  id: row.id,
  name: row.name,
  initials: row.name
    .split(' ')
    .map((part) => part[0])
    .join('')
    .slice(0, 2)
    .toUpperCase(),
  specialty: row.specialty,
  category: row.category,
  mode: row.mode,
  city: row.city,
  rating: row.rating,
  reviews: row.reviews,
  price: row.price_from,
  response: row.responds_now ? 'Ahora' : '< 2 h',
  nextSlot: row.next_slot,
  verified: row.verified,
  featured: Boolean(row.featured),
  featuredIcon: row.featured_icon || 'award',
  risingStar: Boolean(row.rising_star),
  risingStarIcon: row.rising_star_icon || 'sprout',
  publicMilestones: row.public_milestones || [],
  onlineNow: row.responds_now,
  bio: '',
  avatarUrl: row.avatar_url || undefined,
  tags: [...(row.specialties || []), ...(row.languages || []), row.mode === 'presencial' ? 'Presencial' : 'Online'].filter((tag) => tag !== row.specialty),
  services: coaches.find((coach) => coach.id === row.id)?.services || [],
  training: row.training ? {
    id: row.training.id,
    name: row.training.name,
    detail: '',
    price: row.training.price_cents / 100,
    duration: row.training.duration_minutes ?? undefined,
    packageSize: row.training.package_size,
    offerType: row.training.offer_type,
    serviceFormat: row.training.service_format || 'individual',
    minParticipants: row.training.min_participants ?? null,
    maxParticipants: row.training.max_participants ?? null,
    nextGroupSessionAt: row.training.next_group_session_at ?? null,
    nextGroupSeatsLeft: row.training.next_group_seats_left ?? null,
    upcomingGroupSessionsCount: row.training.upcoming_group_sessions_count ?? 0,
    recurringScheduleMode: row.training.recurring_schedule_mode ?? undefined,
    cadenceWeeks: row.training.cadence_weeks,
    mode: row.mode,
    discipline: row.training.discipline ?? undefined,
    iconKey: row.training.icon_key ?? undefined,
    coverUrl: row.training.cover_url ?? undefined,
    coverThumbUrl: row.training.cover_thumb_url ?? undefined,
  } : undefined,
  matchReasons: row.match_reasons,
  area: row.area,
  distanceKm: row.distance_km,
})

const coachFromProfile = (row: CoachProfileRecord, fallback?: Coach): Coach => {
  const services: CoachService[] = (row.coach_services || [])
    .filter((item) => item.active !== false)
    .map((item) => ({
      id: item.id,
      name: item.name,
      description: item.description,
      mode: item.mode,
      discipline: item.categories?.name_es,
      iconKey: item.categories?.icon_key ?? undefined,
      coverUrl: item.cover_url ?? undefined,
      coverThumbUrl: item.cover_thumb_url ?? undefined,
      detail: `${item.duration_minutes} min · ${modeLabels[item.mode] || modeLabels[row.mode]}`,
      price: item.price_cents / 100,
      regularPrice: item.regular_price_cents ? item.regular_price_cents / 100 : undefined,
      duration: item.duration_minutes,
      packageSize: item.package_size,
      serviceFormat: item.service_format || 'individual',
      minParticipants: item.min_participants ?? null,
      maxParticipants: item.max_participants ?? null,
      groupMinCheckHours: item.group_min_check_hours ?? null,
      groupFinalConfirmHours: item.group_final_confirm_hours ?? null,
      offerType: item.offer_type || (item.package_size > 1 ? 'flex_pack' : 'single'),
      bookingMode: item.booking_mode || 'instant',
      requestBookingNoticeMinutes: item.request_booking_notice_minutes ?? 2160,
      acceptanceWindowHours: item.acceptance_window_hours,
      expiryDays: item.expiry_days,
      cadenceWeeks: item.cadence_weeks,
      recurringScheduleMode: item.recurring_schedule_mode || (item.offer_type === 'recurring_plan' && item.cadence_weeks == null ? 'flexible' : 'fixed'),
      bookingWindowDays: item.booking_window_days || 31,
      bookingEndDate: item.booking_end_date,
      publicAreaLabel: item.public_area_label,
      availableWeekdays: item.available_weekdays || [0, 1, 2, 3, 4, 5, 6],
      availableStartTime: item.available_start_time?.slice(0, 5) || '00:00',
      availableEndTime: item.available_end_time?.slice(0, 5) || '23:59',
    }))
  const displayName = row.profiles?.display_name || fallback?.name || 'Entrenador'
  return {
    id: row.user_id,
    publicVenue: row.public_venue,
    name: displayName,
    initials: displayName
      .split(' ')
      .map((part) => part[0])
      .join('')
      .slice(0, 2)
      .toUpperCase(),
    avatarUrl: row.profiles?.avatar_url || fallback?.avatarUrl,
    avatarAvifUrl: fallback?.avatarAvifUrl,
    specialty: row.headline || services[0]?.name || 'Entrenamiento personalizado',
    category: row.coach_services?.find((item) => item.categories?.slug)?.categories?.slug || fallback?.category || 'fitness',
    mode: row.mode,
    city: row.city || 'Online',
    rating: Number(row.rating || 0),
    reviews: row.review_count || 0,
    price: services.length ? Math.min(...services.map((item) => item.price)) : 0,
    response: '< 2 h',
    nextSlot: 'Consulta la agenda',
    verified: row.verification_status === 'verified',
    featured: Boolean(row.recognition?.featured ?? fallback?.featured),
    featuredIcon: row.recognition?.featured_icon || fallback?.featuredIcon || 'award',
    risingStar: Boolean(row.recognition?.rising_star ?? fallback?.risingStar),
    risingStarIcon: row.recognition?.rising_star_icon || fallback?.risingStarIcon || 'sprout',
    publicMilestones: row.recognition?.public_milestones || fallback?.publicMilestones || [],
    referralRecognitions: row.referral_recognitions || fallback?.referralRecognitions || [],
    onlineNow: row.responds_now,
    bio: row.bio || '',
    tags: [row.headline, ...(row.languages || [])].filter(Boolean),
    services,
    videoProvider: row.preferred_video_provider,
    presentationVideoUrl: row.presentation_video_url || undefined,
    minBookingNoticeMinutes: row.min_booking_notice_minutes ?? 30,
    socialLinks: row.social_links ? sanitizePublicSocialLinks(row.social_links) : fallback?.socialLinks,
  }
}

const weekdayLabels = ['L', 'M', 'X', 'J', 'V', 'S', 'D']
const weekdayNames = ['lunes', 'martes', 'miércoles', 'jueves', 'viernes', 'sábado', 'domingo']

const formatBookingNotice = (minutes = 30) => {
  if (minutes === 0) return 'sin margen mínimo'
  if (minutes < 60) return `${minutes} min de antelación`
  if (minutes % 1440 === 0) return `${minutes / 1440} ${minutes === 1440 ? 'día' : 'días'} de antelación`
  return `${minutes / 60} h de antelación`
}

const formatServiceWeekdays = (days: number[] = []) => {
  if (days.length === 7) return 'Todos los días'
  if (days.length === 5 && days.every((day, index) => day === index)) return 'De lunes a viernes'
  return days.map((day) => weekdayNames[day]).filter(Boolean).join(', ')
}

const formatServiceHours = (startsAt = '00:00', endsAt = '23:59') => {
  const start = startsAt.slice(0, 5)
  const end = endsAt.slice(0, 5)
  return start === '00:00' && end === '23:59' ? 'Según agenda general' : `${start}–${end}`
}

const notifyFeedbackUpdated = () => window.dispatchEvent(new Event('coachconnect:feedback-updated'))

function Time24Field({ value, onChange, label, disabled = false }: { value: string; onChange: (value: string) => void; label: string; disabled?: boolean }) {
  const [hour = '00', minute = '00'] = value.slice(0, 5).split(':')
  const hours = Array.from({ length: 24 }, (_, index) => String(index).padStart(2, '0'))
  const minutes = Array.from({ length: 60 }, (_, index) => String(index).padStart(2, '0'))
  return <span className="time-24-field" role="group" aria-label={label}>
    <select aria-label={`${label}: hora`} value={hour} disabled={disabled} onChange={(event) => onChange(`${event.target.value}:${minute}`)}>
      {hours.map((item) => <option value={item} key={item}>{item}</option>)}
    </select>
    <span aria-hidden="true">:</span>
    <select aria-label={`${label}: minutos`} value={minute} disabled={disabled} onChange={(event) => onChange(`${hour}:${event.target.value}`)}>
      {minutes.map((item) => <option value={item} key={item}>{item}</option>)}
    </select>
  </span>
}

function PortalTo({ target, children, waitForTarget = false }: { target: HTMLElement | null; children: ReactNode; waitForTarget?: boolean }) {
  if (target) return createPortal(children, target)
  return waitForTarget ? null : children
}

const startOfWeek = (value: Date) => {
  const date = new Date(value)
  const day = (date.getDay() + 6) % 7
  date.setHours(0, 0, 0, 0)
  date.setDate(date.getDate() - day)
  return date
}

const addDays = (value: Date, days: number) => {
  const date = new Date(value)
  date.setDate(date.getDate() + days)
  return date
}

const startOfDay = (value: Date) => {
  const date = new Date(value)
  date.setHours(0, 0, 0, 0)
  return date
}

const startOfMonth = (value: Date) => {
  const date = startOfDay(value)
  date.setDate(1)
  return date
}

const addMonths = (value: Date, months: number) => {
  const date = new Date(value)
  date.setDate(1)
  date.setMonth(date.getMonth() + months)
  return date
}

type CalendarView = 'day' | 'week' | 'month'

const calendarDaysFor = (view: CalendarView, anchor: Date) => {
  if (view === 'day') return [startOfDay(anchor)]
  if (view === 'week') return Array.from({ length: 7 }, (_, index) => addDays(startOfWeek(anchor), index))
  const gridStart = startOfWeek(startOfMonth(anchor))
  return Array.from({ length: 42 }, (_, index) => addDays(gridStart, index))
}

function App() {
  const [theme, setTheme] = useTheme()
  return (
    <AuthProvider>
      <BrowserRouter>
        <MfaSessionGate>
          <CoachConnect theme={theme} onThemeChange={setTheme} />
        </MfaSessionGate>
      </BrowserRouter>
    </AuthProvider>
  )
}

function CoachConnect({ theme, onThemeChange }: { theme: ThemePreference; onThemeChange: (next: ThemePreference) => void }) {
  const location = useLocation()
  const navigate = useNavigate()
  const { t } = useTranslation()
  const { user, loading, passwordRecovery, clearPasswordRecovery } = useAuth()
  const [authDialog, setAuthDialog] = useState<'sign-in' | 'forgot' | 'suspended' | null>(null)
  const [authNotice, setAuthNotice] = useState('')
  const [authNoticeKind, setAuthNoticeKind] = useState<AuthNoticeKind>(null)
  const [welcomeReferralCode, setWelcomeReferralCode] = useState<string | null>(null)
  const [helpOpen, setHelpOpen] = useState(false)
  const [authReturn, setAuthReturn] = useState(pendingAuthReturn)
  useEffect(() => {
    captureReferralFromLocation(location.pathname, location.search)
  }, [location.pathname, location.search])
  useEffect(() => {
    const onReferralClaimed = (event: Event) => {
      const code = (event as CustomEvent<{ code?: string }>).detail?.code
      if (!code) return
      if (user?.id) savePendingReferralWelcome(user.id, code)
      setWelcomeReferralCode(code)
    }
    window.addEventListener(REFERRAL_CLAIMED_EVENT, onReferralClaimed)
    return () => window.removeEventListener(REFERRAL_CLAIMED_EVENT, onReferralClaimed)
  }, [user?.id])
  useEffect(() => {
    if (loading) return
    if (!user?.id) {
      resetReferralClaimSession()
      return
    }
    const savedWelcome = readPendingReferralWelcome(user.id)
    if (savedWelcome) {
      setWelcomeReferralCode(savedWelcome)
    }
    let active = true
    void claimPendingReferralOnLogin(user.user_metadata as Record<string, unknown> | undefined, user.id)
      .then((attribution) => {
        if (active && attribution?.referral_code_used) {
          setWelcomeReferralCode(attribution.referral_code_used)
        }
      })
    return () => { active = false }
  }, [loading, user?.id, user?.user_metadata])
  const handleGoHome = useCallback(() => {
    setAuthDialog(null)
    setHelpOpen(false)
    if (window.scrollY > 0) window.scrollTo({ top: 0 })
  }, [])
  useEffect(() => {
    const query = new URLSearchParams(location.search)
    const fragment = new URLSearchParams(location.hash.slice(1))
    const bannedParams = [query, fragment].filter((params) => params.get('error_code') === 'user_banned')
    const expiredParams = [query, fragment].filter((params) => params.get('error_code') === 'otp_expired')
    const authParams = bannedParams.length ? bannedParams : expiredParams
    if (!authParams.length) {
      const hasFlowCleanup = query.has('auth-flow') || query.has('signup-language')
      if (!hasFlowCleanup) return
      query.delete('auth-flow')
      query.delete('signup-language')
      const search = query.size ? `?${query}` : ''
      navigate({ pathname: location.pathname, search, hash: location.hash }, { replace: true, state: location.state })
      return
    }
    if (bannedParams.length) {
      setAuthNotice('')
      setAuthNoticeKind(null)
      setAuthDialog('suspended')
    } else {
      const isRecoveryFlow = [query, fragment].some(
        (params) =>
          params.has('recovery-language') ||
          params.get('auth-flow') === 'recovery' ||
          params.get('type') === 'recovery',
      )
      const isSignupFlow = [query, fragment].some(
        (params) =>
          params.get('auth-flow') === 'signup' ||
          params.has('signup-language') ||
          params.get('type') === 'signup',
      )
      if (isRecoveryFlow) {
        setAuthNotice(t('auth.recoveryExpired'))
        setAuthNoticeKind('recovery-expired')
        setAuthDialog('forgot')
      } else if (isSignupFlow) {
        setAuthNotice(t('auth.confirmationExpired'))
        setAuthNoticeKind('confirmation-expired')
        setAuthDialog('sign-in')
      } else {
        setAuthNotice(t('auth.linkExpired'))
        setAuthNoticeKind('link-expired')
        setAuthDialog('sign-in')
      }
    }
    for (const params of authParams) {
      for (const key of ['error', 'error_code', 'error_description', 'sb', 'auth-flow', 'signup-language', 'recovery-language']) params.delete(key)
    }
    for (const key of ['auth-flow', 'signup-language', 'recovery-language']) query.delete(key)
    const search = query.size ? `?${query}` : ''
    const hash = authParams.includes(fragment) ? (fragment.size ? `#${fragment}` : '') : location.hash
    navigate({ pathname: location.pathname, search, hash }, { replace: true, state: location.state })
  }, [location.search, location.hash, location.pathname, location.state, navigate, t])
  useEffect(() => {
    if (!authReturn || loading) return
    clearAuthReturn()
    setAuthReturn(null)
    if (user && !passwordRecovery) {
      navigate(authReturn.path, { replace: true, state: authReturn.state })
    }
  }, [authReturn, loading, navigate, passwordRecovery, user])
  const openSignIn = () => {
    setAuthNotice('')
    setAuthNoticeKind(null)
    setAuthDialog('sign-in')
  }
  const activeAuthDialog = passwordRecovery && user ? 'reset' : authDialog
  const closeAuthDialog = () => {
    setAuthDialog(null)
    setAuthNotice('')
    setAuthNoticeKind(null)
    if (passwordRecovery) clearPasswordRecovery?.()
  }
  if (authReturn) return <LoadingPage />
  const isHomeRoute = location.pathname === '/'
  return (
    <AccountWorkspaceProvider>
      <div className={`app-shell ${isHomeRoute ? 'home-route' : ''}`}>
        <Header
          onAuth={openSignIn}
          onHelp={() => setHelpOpen(true)}
          onHome={handleGoHome}
          theme={theme}
          onThemeChange={onThemeChange}
        />
        <FeedbackReminderBanner />
        <main>
          <Routes>
            <Route path="/" element={<Home />} />
            <Route path="/buscar" element={<Results />} />
            <Route path="/entrenadores/:coachId" element={<CoachProfile onAuth={openSignIn} />} />
            <Route element={<AccountLayout />}>
              <Route path="/cuenta" element={<Account onAuth={openSignIn} onOpenHelp={() => setHelpOpen(true)} />} />
              <Route path="/cuenta/ajustes" element={<Account onAuth={openSignIn} onOpenHelp={() => setHelpOpen(true)} />} />
              <Route element={<ProgressLayout onAuth={openSignIn} />}>
                <Route path="/cuenta/progreso" element={<Navigate to="/cuenta/recompensas" replace />} />
                <Route path="/cuenta/recompensas" element={<Rewards onAuth={openSignIn} />} />
                <Route path="/cuenta/estadisticas" element={<ClientStatsPage onAuth={openSignIn} />} />
                <Route path="/cuenta/invitaciones" element={<ReferralsPage onAuth={openSignIn} />} />
                <Route path="/cuenta/votaciones" element={<CommunityVotingPage onAuth={openSignIn} />} />
              </Route>
              <Route path="/cuenta/together" element={<TogetherPage onAuth={openSignIn} />} />
              <Route path="/reservas" element={<Trainings onAuth={openSignIn} />} />
              <Route path="/mensajes" element={<Messages onAuth={openSignIn} />} />
              <Route path="/notificaciones" element={<Notifications onAuth={openSignIn} />} />
            </Route>
            <Route path="/profesional" element={<ProPortal onAuth={openSignIn} />} />
            <Route path="/together/unirse/:code" element={<TogetherJoinRedirect />} />
            <Route path="/admin" element={<AdminRoute onAuth={openSignIn} />} />
            <Route path="*" element={<Navigate to="/" replace />} />
          </Routes>
        </main>
        {!isHomeRoute && <Footer onHelp={() => setHelpOpen(true)} />}
        {activeAuthDialog && <AuthModal
          key={`${activeAuthDialog}:${authNoticeKind ?? ''}:${authNotice}`}
          initialMode={activeAuthDialog}
          initialNotice={activeAuthDialog === 'forgot' || activeAuthDialog === 'sign-in' ? authNotice : ''}
          initialNoticeKind={activeAuthDialog === 'forgot' || activeAuthDialog === 'sign-in' ? authNoticeKind : null}
          recoveryEmail={activeAuthDialog === 'reset' ? (user?.email ?? '') : ''}
          onRecoveryComplete={() => clearPasswordRecovery?.()}
          onClose={closeAuthDialog}
          onOAuthStart={() => {
            const { questionnaire, bookingDraft, resumeBooking, resultsPath } = (location.state ?? {}) as AppRouteState
            rememberAuthReturn(`${location.pathname}${location.search}${location.hash}`, { questionnaire, bookingDraft, resumeBooking, resultsPath })
          }}
          onHelp={() => { closeAuthDialog(); setHelpOpen(true) }}
        />}
        {welcomeReferralCode && (
          <ReferralWelcomeModal
            code={welcomeReferralCode}
            onClose={() => {
              clearPendingReferralWelcome()
              setWelcomeReferralCode(null)
            }}
          />
        )}
        {helpOpen && <HelpDialog onClose={() => setHelpOpen(false)} onSignIn={() => { setHelpOpen(false); openSignIn() }} />}
        <Toaster position="bottom-center" theme={theme} richColors closeButton />
      </div>
    </AccountWorkspaceProvider>
  )
}

function FeedbackReminderBanner() {
  const { user } = useAuth()
  const location = useLocation()
  const workspace = useContext(AccountWorkspaceContext)
  const isProRoute = location.pathname.startsWith('/profesional')
  const isClientRoute =
    location.pathname === '/cuenta' ||
    location.pathname.startsWith('/cuenta/') ||
    location.pathname.startsWith('/reservas') ||
    location.pathname.startsWith('/mensajes') ||
    location.pathname.startsWith('/notificaciones')
  const perspective = isProRoute ? 'coach' : isClientRoute ? 'consumer' : null
  const [fetchedItems, setFetchedItems] = useState<PendingFeedbackItem[] | null>(null)
  const load = useCallback(() => {
    if (!user?.id || !perspective) {
      setFetchedItems([])
      return
    }
    api<PendingFeedbackResponse>(`/api/v1/feedback/pending?perspective=${perspective}`)
      .then((data) => setFetchedItems(Array.isArray(data?.items) ? data.items : []))
      .catch(() => undefined)
  }, [user?.id, perspective])
  useEffect(() => {
    load()
  }, [load])
  useEffect(() => {
    window.addEventListener('coachconnect:feedback-updated', load)
    return () => window.removeEventListener('coachconnect:feedback-updated', load)
  }, [load])
  const cachedItems = isProRoute && workspace?.proTabs.reviewsReady
    ? (workspace.proTabs.pendingCoachFeedback as PendingFeedbackItem[])
    : isClientRoute && workspace?.trainingsReady
      ? workspace.pendingFeedback
      : null
  const items = fetchedItems ?? cachedItems ?? []
  if (!user || !perspective || !items.length || (isProRoute && new URLSearchParams(location.search).get('tab') === 'reviews')) return null
  const item = items[0]
  const pendingActions = Number(item.needs_outcome) + Number(item.needs_review)
  const pendingDate = new Date(item.booking.starts_at).toLocaleString('es-ES', { dateStyle: 'medium', timeStyle: 'short' })
  return <aside className="feedback-reminder-banner" aria-live="polite">
    <BadgeCheck aria-hidden="true" />
    <span>
      <strong>{items.length === 1 ? '1 sesión pendiente de cerrar' : `${items.length} sesiones pendientes de cerrar`}</strong>
      <small><time dateTime={item.booking.starts_at}>{pendingDate}</time> · {pendingActions === 2 ? 'confirma el resultado y valora la sesión.' : item.needs_outcome ? 'confirma el resultado.' : 'deja tu valoración.'}</small>
    </span>
    <Link to={item.action_url}>{pendingActions === 2 ? 'Confirmar y valorar' : item.needs_outcome ? 'Confirmar resultado' : 'Valorar sesión'} <ArrowRight aria-hidden="true" /></Link>
  </aside>
}

function Header({ onAuth, onHelp, onHome, theme, onThemeChange }: {
  onAuth: () => void
  onHelp: () => void
  onHome: () => void
  theme: ThemePreference
  onThemeChange: (theme: ThemePreference) => void
}) {
  const { user, signOut } = useAuth()
  const location = useLocation()
  const workspace = useContext(AccountWorkspaceContext)
  const [logoutOpen, setLogoutOpen] = useState(false)
  const [logoutBusy, setLogoutBusy] = useState(false)
  const { t, i18n } = useTranslation()
  const currentLanguage = i18n.resolvedLanguage?.startsWith('en') ? 'en' : 'es'
  const profile = workspace?.profile ?? null
  const userDisplayName = profile?.display_name?.trim() || t('nav.account')
  const isClientWorkspace =
    location.pathname === '/cuenta' ||
    location.pathname.startsWith('/cuenta/') ||
    location.pathname.startsWith('/reservas') ||
    location.pathname.startsWith('/mensajes') ||
    location.pathname.startsWith('/notificaciones')
  const confirmLogout = async () => {
    setLogoutBusy(true)
    try {
      await signOut()
      setLogoutOpen(false)
      toast.success(t('nav.logoutSuccess'))
    } catch {
      toast.error(t('nav.logoutError'))
    } finally {
      setLogoutBusy(false)
    }
  }
  return (
    <>
      <header className="topbar">
        <Link className="brand" to="/" aria-label={t('nav.home')} onClick={() => { setLogoutOpen(false); onHome() }}>
          <span className="brand-mark">
            <span />
          </span>
          <span>
            Coach<span className="brand-link">Connect</span>
          </span>
        </Link>
        <div className="top-preferences">
          <label className="header-select theme-select">
            <SunMoon aria-hidden="true" />
            <select
              aria-label={t('nav.appearance')}
              value={theme}
              onChange={(event) => {
                const value = event.currentTarget.value
                if (value === 'system' || value === 'light' || value === 'dark') onThemeChange(value)
              }}
            >
              <option value="system">{t('nav.themeSystem')}</option>
              <option value="light">{t('nav.themeLight')}</option>
              <option value="dark">{t('nav.themeDark')}</option>
            </select>
          </label>
          <label className="header-select language-select">
            <Globe2 aria-hidden="true" />
            <select
              aria-label={t('nav.language')}
              value={currentLanguage}
              onChange={(event) => void i18n.changeLanguage(event.currentTarget.value)}
            >
              <option value="es" lang="es">Español</option>
              <option value="en" lang="en">English</option>
            </select>
          </label>
        </div>
        <nav className="top-actions" aria-label={t('nav.main')}>
          <button type="button" className="header-help" aria-haspopup="dialog" onClick={onHelp}>
            {t('help.label')}
          </button>
          <NavLink
            className="text-button subtle coach-nav-link"
            to="/profesional"
            onMouseEnter={() => workspace?.prefetchSection('professional')}
            onFocus={() => workspace?.prefetchSection('professional')}
          >
            <Zap aria-hidden="true" />
            <span className="coach-nav-full">{t('nav.coach')}</span>
            <span className="coach-nav-short">{t('nav.coachShort')}</span>
          </NavLink>
          {user && (
            <NavLink
              className="text-button subtle desktop-account"
              to="/mensajes"
              onMouseEnter={() => workspace?.prefetchSection('messages')}
              onFocus={() => workspace?.prefetchSection('messages')}
            >
              {t('nav.messages')}
            </NavLink>
          )}
          {user && (
            <NavLink
              className="icon-button"
              to="/notificaciones"
              aria-label={t('nav.notifications')}
              onMouseEnter={() => workspace?.prefetchSection('notifications')}
              onFocus={() => workspace?.prefetchSection('notifications')}
            >
              <Bell aria-hidden="true" />
            </NavLink>
          )}
          {user ? (
            <div className="user-actions">
              <Link
                className={`login-button header-user-pill${isClientWorkspace ? ' active' : ''}`}
                to="/reservas"
                aria-current={isClientWorkspace ? 'page' : undefined}
                aria-label={userDisplayName}
                onMouseEnter={() => workspace?.prefetchSection('trainings')}
                onFocus={() => workspace?.prefetchSection('trainings')}
              >
                {profile ? (
                  <ProfileAvatar profile={profile} className="header-user-avatar" />
                ) : (
                  <span className="account-avatar header-user-avatar" aria-hidden="true">
                    <UserRound aria-hidden="true" />
                  </span>
                )}
                <span className="header-user-name">{userDisplayName}</span>
              </Link>
              <button type="button" className="icon-button logout-button" onClick={() => setLogoutOpen(true)} aria-label={t('nav.logout')}>
                <LogOut aria-hidden="true" />
              </button>
            </div>
          ) : (
            <button type="button" className="login-button" onClick={onAuth}>
              <UserRound aria-hidden="true" /> {t('nav.login')}
            </button>
          )}
        </nav>
      </header>
      {logoutOpen && <ConfirmDialog title={t('nav.logoutTitle')} copy={t('nav.logoutCopy')} confirmLabel={t('nav.logoutConfirm')} busy={logoutBusy} onCancel={() => setLogoutOpen(false)} onConfirm={confirmLogout} />}
    </>
  )
}

function ConfirmDialog({ title, copy, confirmLabel, confirmClassName, busy, onCancel, onConfirm }: { title: string; copy: string; confirmLabel: string; confirmClassName?: string; busy?: boolean; kind?: 'logout' | 'decision'; onCancel: () => void; onConfirm: () => void }) {
  const { t } = useTranslation()
  useEffect(() => {
    const closeOnEscape = (event: KeyboardEvent) => {
      if (event.key === 'Escape' && !busy) onCancel()
    }
    document.addEventListener('keydown', closeOnEscape)
    return () => document.removeEventListener('keydown', closeOnEscape)
  }, [busy, onCancel])
  return (
    <div
      className="modal-backdrop confirm-backdrop"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget && !busy) onCancel()
      }}
    >
      <section className="confirm-dialog" role="dialog" aria-modal="true" aria-labelledby="confirm-title">
        <h2 id="confirm-title">{title}</h2>
        <p>{copy}</p>
        <div className="confirm-actions">
          <button type="button" onClick={onCancel} disabled={busy}>
            {t('confirmation.cancel')}
          </button>
          <Button className={confirmClassName} onClick={onConfirm} disabled={busy} autoFocus>
            {busy && <LoaderCircle className="spin" aria-hidden="true" />} {confirmLabel}
          </Button>
        </div>
      </section>
    </div>
  )
}

type PublicCategory = {
  id: string; name: string; name_en: string; icon_key?: string | null; subcategories: string[]; subcategories_en?: string[]
  image_url?: string | null; image_hidden?: boolean; subcategory_icons?: (string | null)[]
}

type QuestionnaireDraft = { step: number; category: Category; answers: Record<string, string> }
type BookingDraft = { serviceId?: string; serviceIndex: number; slot: string; recurringSlots: string[] }
type AppRouteState = {
  questionnaire?: QuestionnaireDraft
  bookingDraft?: BookingDraft
  resumeBooking?: boolean
  coach?: Coach
  resultsPath?: string
  conversationId?: string
}

function newSearchSessionId() {
  return Array.from(crypto.getRandomValues(new Uint32Array(4)), (word) => word.toString(16).padStart(8, '0')).join('')
}

function Home() {
  const { user } = useAuth()
  const navigate = useNavigate()
  const location = useLocation()
  const { t, i18n } = useTranslation()
  const [publicCatalog, setPublicCatalog] = useState<PublicCategory[] | null>(null)
  const draft = (location.state as AppRouteState | null)?.questionnaire
  const { step = 0, category, answers = {} } = draft ?? {}
  const saveDraft = (questionnaire: QuestionnaireDraft) => {
    navigate(location, { replace: true, state: { questionnaire } })
  }
  useEffect(() => {
    const controller = new AbortController()
    api<PublicCategory[]>('/api/v1/categories', { authenticated: false, cache: 'no-store', signal: controller.signal })
      .then((rows) => { if (!controller.signal.aborted && Array.isArray(rows)) setPublicCatalog(rows) })
      .catch(() => undefined)
    return () => controller.abort()
  }, [])
  const begin = (item: Category) => {
    saveDraft({ step: 1, category: item, answers: { category: item.id } })
  }
  const finish = (completedAnswers: Record<string, string>) => {
    const { near, ...publicAnswers } = completedAnswers
    rememberShowcaseContext(publicAnswers, user?.id)
    const search = new URLSearchParams(publicAnswers)
    const sid = newSearchSessionId()
    if (near && publicAnswers.mode !== 'Online') {
      try { sessionStorage.setItem('search-area:' + sid, near) } catch { /* City search remains available. */ }
    }
    search.set('sid', sid)
    if (category) {
      try { sessionStorage.setItem('search-category:' + sid, JSON.stringify(category)) } catch { /* Use the local catalog. */ }
    }
    navigate(`/buscar?${search}`)
  }
  const answer = (key: string, value: string, area?: LocationSuggestion) => {
    const completedAnswers: Record<string, string> = { ...answers, [key]: value }
    if (key === 'city' || (key === 'mode' && value === 'Online')) {
      delete completedAnswers.near
      delete completedAnswers.radius
      if (key === 'mode') delete completedAnswers.city
      if (area?.point) completedAnswers.near = JSON.stringify(area)
    }
    const completedSteps = category ? getQuestionnaireSteps(category, completedAnswers) : []
    if (step >= completedSteps.length) finish(completedAnswers)
    else if (category) saveDraft({ step: step + 1, category, answers: completedAnswers })
  }
  const currentCategories = publicCatalog?.map((row, index) => {
    const existing = categories.find((item) => item.id === row.id)
    return {
      id: row.id, label: row.name,
      accent: existing?.accent ?? categories[index % categories.length].accent, examples: row.subcategories,
      iconKey: row.icon_key, imageUrl: row.image_url, imageHidden: row.image_hidden, subcategoryIcons: row.subcategory_icons,
    }
  }) ?? categories
  const isEnglish = i18n.resolvedLanguage?.startsWith('en') ?? false
  const displayCategories = currentCategories.map((item, index) => {
    const row = publicCatalog?.[index]
    return {
      ...item,
      label: row ? (isEnglish ? row.name_en : row.name) : t(`home.categories.${item.id}.label`, { defaultValue: item.label }),
      examples: row
        ? (isEnglish && row.subcategories_en?.length ? row.subcategories_en : row.subcategories)
        : item.examples.map((example, option) => t(`home.categories.${item.id}.examples.${option}`, { defaultValue: example })),
    }
  })
  if (step === 0)
    return displayCategories.length ? (
      <CategorySelector
        categories={displayCategories}
        initialCategoryId={category?.id}
        onSelect={(item) => begin(currentCategories.find((categoryItem) => categoryItem.id === item.id) || item)}
      />
    ) : <p>{t('home.noCategories')}</p>
  if (!category) return null
  const steps = getQuestionnaireSteps(category, answers)
  const current = steps[step - 1]
  return (
    <section className="question-screen" aria-labelledby="question-title">
      <div className="question-progress">
        <span>Afinemos la búsqueda</span>
        <div>
          <i style={{ width: `${Math.min(100, (step / steps.length) * 100)}%` }} />
        </div>
        <b>
          {step}
          <small>/{steps.length}</small>
        </b>
      </div>
      <div className="question-layout">
        <QuestionnaireContext category={category} answers={answers} onChange={() => saveDraft({ step: 0, category, answers })} />
        <div className="question-wrap">
          <button type="button" className="back-link" onClick={() => saveDraft({ step: step - 1, category, answers })}>
            <ArrowLeft aria-hidden="true" /> Atrás
          </button>
          {current?.kind === 'location' ? <LocationQuestion title={current.title} initialValue={answers.city} initialArea={answers.near} onSelect={(value, area) => answer(current.key, value, area)} /> : current ? <Question title={current.title} options={current.options} onSelect={(value) => answer(current.key, value)} /> : null}
          {current?.key === 'language' && <OtherLanguage initial={answers.language} onSelect={value => answer('language', value)} />}
        </div>
      </div>
    </section>
  )
}

function QuestionnaireContext({ category, answers, onChange }: { category: Category; answers: Record<string, string>; onChange: () => void }) {
  const visual = getCategoryVisual(category.id, category.imageUrl, category.imageHidden)
  return (
    <aside className={`question-category-card accent-${category.accent}`} aria-label={`Especialidad elegida: ${category.label}`}>
      {visual && <picture className="question-category-photo" aria-hidden="true">
        {visual.avif && <source srcSet={visual.avif} type="image/avif" />}
        <img src={visual.src} alt="" {...categoryImageSize} decoding="async" style={{ objectPosition: visual.objectPosition }} />
      </picture>}
      <div className="question-category-content">
        <strong>{category.label}</strong>
        {answers.subcategory && <p>{answers.subcategory}</p>}
      </div>
      <div className="question-category-foot">
        <button type="button" onClick={onChange}>
          Cambiar especialidad
        </button>
      </div>
    </aside>
  )
}

function OptionButton({ option, onSelect }: { option: QuestionnaireOption; onSelect: () => void }) {
  const Icon = option.icon
  return (
    <button type="button" className="option-card" onClick={onSelect}>
      <span className="option-icon" aria-hidden="true">
        <Icon />
      </span>
      <strong>{option.label}</strong>
      <ArrowRight aria-hidden="true" />
    </button>
  )
}

function Question({ title, options, onSelect }: { title: string; options: QuestionnaireOption[]; onSelect: (value: string) => void }) {
  return (
    <div className="question-content">
      <h2 id="question-title">{title}</h2>
      <div className="option-list">
        {options.map((option) => (
          <OptionButton key={option.label} option={option} onSelect={() => onSelect(option.label)} />
        ))}
      </div>
    </div>
  )
}

function LocationQuestion({ title, initialValue, initialArea, onSelect }: {
  title: string; initialValue?: string; initialArea?: string; onSelect: (value: string, area?: LocationSuggestion) => void
}) {
  const [selectedLocation, setSelectedLocation] = useState<LocationSuggestion | null>(() => readArea(initialArea) ?? (initialValue
    ? { id: initialValue, label: initialValue, name: initialValue, value: initialValue, detail: '' } : null))
  const [locationValue, setLocationValue] = useState(selectedLocation?.label || initialValue || '')
  const { choose: resolvePlace, suggestions, lookupState, retry, clearSuggestions, setLookupState } = useLocationLookup(locationValue, selectedLocation?.label)

  const chooseLocation = (suggestion: LocationSuggestion) => {
    setLocationValue(suggestion.label)
    setSelectedLocation(suggestion)
    clearSuggestions()
    setLookupState('ready')
  }

  const submit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    if (selectedLocation) onSelect(selectedLocation.value, selectedLocation)
  }
  return <div className="question-content location-question"><h2 id="question-title">{title}</h2>
    <form className="location-form" onSubmit={submit}>
      <label className="sr-only" htmlFor="location-input">Calle, ciudad, municipio, barrio o código postal</label>
      <div className={`location-input-shell ${selectedLocation ? 'is-selected' : ''}`}><MapPin aria-hidden="true" /><input id="location-input" role="combobox" aria-autocomplete="list" aria-expanded={suggestions.length > 0} aria-controls="location-suggestions" value={locationValue} onChange={(event) => { setLocationValue(event.target.value); setSelectedLocation(null); setLookupState('idle') }} placeholder="Calle Larios, Málaga o 29010" autoComplete="off" aria-describedby="location-status" autoFocus /><button type="submit" disabled={!selectedLocation} aria-label="Continuar con esta ubicación">{selectedLocation ? <Check aria-hidden="true" /> : <ArrowRight aria-hidden="true" />}</button></div>
      <div className="location-status" id="location-status" aria-live="polite">
        {lookupState === 'loading' && <span><LoaderCircle className="spin" aria-hidden="true" /> Buscando coincidencias…</span>}
        {lookupState === 'empty' && <span>No encontramos ese lugar. Prueba con el municipio o el código postal.</span>}
        {lookupState === 'error' && <span>No pudimos consultar las ubicaciones. <button type="button" onClick={retry}>Reintentar</button></span>}
        {['error','empty'].includes(lookupState) && locationValue.trim().length >= 2 && <button type="button" onClick={() => onSelect(locationValue.trim())}>Usar «{locationValue.trim()}» como municipio</button>}
        {selectedLocation && <span className="location-confirmed"><Check aria-hidden="true" /> Ubicación seleccionada</span>}
      </div>
      <div className="location-suggestions" id="location-suggestions" role="listbox" aria-label="Coincidencias de ubicación">
        {suggestions.map((suggestion) => <button type="button" role="option" aria-selected="false" key={suggestion.id} onClick={() => void resolvePlace(suggestion, chooseLocation)}><MapPin aria-hidden="true" /><span><strong>{suggestion.name}</strong><small>{suggestion.detail}</small></span><ArrowRight aria-hidden="true" /></button>)}
      </div>
    </form>
    <button type="button" className="location-online" onClick={() => onSelect('Cualquier lugar si es online')}><span className="option-icon" aria-hidden="true"><Globe2 /></span><strong>Cualquier lugar si es online</strong><ArrowRight aria-hidden="true" /></button>
  </div>
}

function CityAutocompleteField({ initialValue = '', professional, onValueChange }: { initialValue?: string; professional?: { latitude?: number | null; longitude?: number | null }; onValueChange?: (value: string) => void }) {
  const [point, setPoint] = useState<SearchPayload['near']>(() => professional?.latitude != null && professional.longitude != null
    ? { latitude: professional.latitude, longitude: professional.longitude } : undefined)
  const [displayValue, setDisplayValue] = useState(initialValue)
  const [cityValue, setCityValue] = useState(initialValue)
  const [acceptedLabel, setAcceptedLabel] = useState(initialValue)
  const { choose: resolvePlace, suggestions, lookupState, retry, clearSuggestions, setLookupState } = useLocationLookup(displayValue, acceptedLabel, !!professional)
  const choose = (suggestion: LocationSuggestion) => {
    setDisplayValue(suggestion.label)
    setAcceptedLabel(suggestion.label)
    setPoint(suggestion.point)
    setCityValue(suggestion.value)
    onValueChange?.(suggestion.value)
    clearSuggestions()
    setLookupState('ready')
  }
  return <div className="pro-location-field wide"><label htmlFor="profile-city">{professional ? 'Ciudad, barrio o calle donde entrenas' : 'Ciudad o municipio'}</label>
    {professional && <>
      <small>Esta zona se muestra de forma aproximada.</small>
      {point && <input type="hidden" name="area" value={JSON.stringify(point)} />}
    </>}<input type="hidden" name="city" value={cityValue} /><div className={`location-input-shell ${cityValue ? 'is-selected' : ''}`}><MapPin aria-hidden="true" /><input id="profile-city" role="combobox" aria-autocomplete="list" aria-expanded={suggestions.length > 0} aria-controls="profile-city-suggestions" value={displayValue} onChange={(event) => { setDisplayValue(event.target.value); setPoint(undefined); setCityValue(''); setAcceptedLabel(''); onValueChange?.(''); setLookupState('idle') }} autoComplete="off" /><span className="location-field-state">{cityValue ? <Check aria-label="Ciudad seleccionada" /> : lookupState === 'loading' ? <LoaderCircle className="spin" aria-label="Buscando ciudad" /> : null}</span></div><div className="location-status" aria-live="polite">{lookupState === 'empty' && <span>No encontramos ese lugar.</span>}{lookupState === 'error' && <span>No pudimos consultar las ubicaciones. <button type="button" onClick={retry}>Reintentar</button></span>}</div><div className="location-suggestions" id="profile-city-suggestions" role="listbox" aria-label="Coincidencias de ciudad">{suggestions.map((suggestion) => <button type="button" role="option" aria-selected="false" key={suggestion.id} onClick={() => void resolvePlace(suggestion, choose)}><span><strong>{suggestion.name}</strong><small>{suggestion.detail}</small></span></button>)}</div></div>
}

function Results() {
  const navigate = useNavigate()
  const { user } = useAuth()
  const workspace = useContext(AccountWorkspaceContext)
  const adminId = workspace?.profileReady && workspace.profile?.admin_enabled && workspace.profile.id === user?.id
    ? user.id
    : undefined
  const [search, setSearch] = useSearchParams()
  const [fallbackSessionId] = useState(newSearchSessionId)
  const sid = search.get('sid')
  const searchSessionId = sid && /^[a-zA-Z0-9_-]{1,64}$/.test(sid) ? sid : fallbackSessionId
  useEffect(() => {
    if (sid !== searchSessionId) {
      const withSession = new URLSearchParams(search)
      withSession.set('sid', searchSessionId)
      setSearch(withSession, { replace: true })
    }
  }, [search, searchSessionId, setSearch, sid])
  const [filtersOpen, setFiltersOpen] = useState(false)
  const [appliedArea, setAppliedArea] = useState<{ sid: string; place: LocationSuggestion | null }>()
  const [catalog, setCatalog] = useState(categories)
  useEffect(() => {
    if (!filtersOpen) return
    const controller = new AbortController()
    api<PublicCategory[]>('/api/v1/categories', { authenticated: false, signal: controller.signal }).then(rows => {
      if (Array.isArray(rows) && rows.length) setCatalog(rows.map((row, i) => ({
        id: row.id, label: row.name, examples: row.subcategories, accent: categories[i % categories.length].accent,
        iconKey: row.icon_key, imageUrl: row.image_url, imageHidden: row.image_hidden, subcategoryIcons: row.subcategory_icons,
      })))
    }).catch(() => undefined)
    return () => controller.abort()
  }, [filtersOpen])
  const area = useMemo(() => {
    if (appliedArea?.sid === searchSessionId) return appliedArea.place
    try { return readArea(sessionStorage.getItem('search-area:' + searchSessionId)) } catch { return null }
  }, [searchSessionId, appliedArea])
  const requestedMode = search.get('mode')
  const mode = requestedMode === 'Online' || (!requestedMode && search.get('city')?.startsWith('Cualquier'))
    ? 'online'
    : requestedMode === 'Presencial' ? 'presencial' : 'all'
  const requestedFormat = search.get('format')
  const formatFilter: 'all' | 'individual' | 'group' = requestedFormat === 'Grupal' || requestedFormat === 'group'
    ? 'group'
    : requestedFormat === 'Individual' || requestedFormat === 'individual'
      ? 'individual'
      : 'all'
  const category = search.get('category') || 'fitness'
  const payload = useMemo<SearchPayload>(() => {
    const priceBounds = parsePriceBounds(search)
    const city = search.get('city')
    const near = mode !== 'online' && area?.value === city ? area?.point : undefined
    const radius = Number(search.get('radius'))
    return {
      category,
      subcategory: search.get('subcategory'),
      radius_km: near && radius > 0 ? Math.min(200, radius) : undefined,
      near,
      city: city?.startsWith('Cualquier') ? undefined : city,
      mode: mode === 'all' ? undefined : mode,
      format: formatFilter === 'all' ? undefined : formatFilter,
      min_price: priceBounds.min,
      max_price: priceBounds.max,
      languages: languageCodes(search.get('language')),
      search_session_id: searchSessionId,
    }
  }, [area, category, formatFilter, mode, search, searchSessionId])
  const currentSearchKey = searchCacheKey(payload)
  const initialSearch = getCachedSearch<MatchApiResponse>(payload)
  const [items, setItems] = useState<Coach[]>(() => (initialSearch ? initialSearch.items.map(coachFromMatch) : []))
  const [matchingScores, setMatchingScores] = useState<{
    adminId: string; searchKey: string; values: Record<string, number>; breakdowns?: Record<string, MatchBreakdown>
  } | null>(null)
  const [loading, setLoading] = useState(!initialSearch)
  const [refreshing, setRefreshing] = useState(false)
  const [loadError, setLoadError] = useState('')
  const [retryKey, setRetryKey] = useState(0)
  const [relaxedFilter, setRelaxedFilter] = useState<string | null>(() => initialSearch?.relaxed_filter ?? null)
  const sort = search.get('sort') || 'match'
  const [mapOpen, setMapOpen] = useState(false)
  const hasItemsRef = useRef(items.length > 0)
  hasItemsRef.current = items.length > 0

  useEffect(() => {
    let cancelled = false
    const controller = new AbortController()
    setMatchingScores(null)
    const prewarmNeighbors = (mapped: Coach[]) => {
      for (const coach of mapped.slice(0, 3)) {
        if (isRemoteCoach(coach.id)) {
          prefetchCoachProfile(coach.id, coach.training?.id, {
            skipSlots: coach.training?.offerType === 'flex_pack',
          })
        }
      }
    }

    if (!adminId && retryKey === 0) {
      const cached = getCachedSearch<MatchApiResponse>(payload)
      if (cached) {
        const mapped = cached.items.map(coachFromMatch)
        setItems(mapped)
        setRelaxedFilter(cached.relaxed_filter)
        setLoadError('')
        setLoading(false)
        setRefreshing(false)
        prewarmNeighbors(mapped)
        return
      }
    }

    setLoadError('')
    if (hasItemsRef.current && retryKey === 0) {
      setRefreshing(true)
      setLoading(false)
    } else {
      setLoading(true)
      setRefreshing(false)
    }

    const fetchPublicResults = () => fetchSearchCached<MatchApiResponse>(payload, { force: retryKey > 0 })
    const request = adminId
      ? api<MatchApiResponse>('/api/v1/admin/matching/search', {
          method: 'POST',
          cache: 'no-store',
          signal: controller.signal,
          body: JSON.stringify(payload),
        }).catch((error) => {
          if (controller.signal.aborted) throw error
          return fetchPublicResults()
        })
      : fetchPublicResults()

    request
      .then((data) => {
        if (cancelled) return
        const mapped = data.items.map(coachFromMatch)
        setItems(mapped)
        setRelaxedFilter(data.relaxed_filter)
        if (adminId && data.scores) {
          setMatchingScores({ adminId, searchKey: currentSearchKey, values: data.scores, breakdowns: data.breakdowns })
        }
        prewarmNeighbors(mapped)
      })
      .catch((error) => {
        if (cancelled) return
        const message = error instanceof Error ? error.message : 'No pudimos consultar los entrenamientos.'
        setItems([])
        setRelaxedFilter(null)
        setLoadError(message)
        toast.error(message)
      })
      .finally(() => {
        if (!cancelled) {
          setLoading(false)
          setRefreshing(false)
        }
      })
    return () => {
      cancelled = true
      controller.abort()
    }
  }, [adminId, payload, currentSearchKey, retryKey])
  const visibleScores = matchingScores?.adminId === adminId && matchingScores?.searchKey === currentSearchKey
    ? matchingScores
    : undefined
  const shown = useMemo(() => {
    if (sort === 'match') return items
    return [...items].sort((a, b) => {
      if (sort === 'price') return a.price - b.price
      if (sort === 'rating') return b.rating - a.rating || b.reviews - a.reviews
      return Number(b.onlineNow) - Number(a.onlineNow)
    })
  }, [items, sort])
  const searchCategory = useMemo(() => {
    try {
      const saved = JSON.parse(sessionStorage.getItem('search-category:' + searchSessionId) || 'null')
      if (saved?.id === category && Array.isArray(saved.examples)) return saved as Category
    } catch { /* Use the local catalog. */ }
    return catalog.find(item => item.id === category)
  }, [category, catalog, searchSessionId, search])
  const answers = Object.fromEntries(search)
  delete answers.sid
  if (area) answers.near = JSON.stringify(area)
  const backState = searchCategory ? { questionnaire: {
    category: searchCategory, answers, step: getQuestionnaireSteps(searchCategory, answers).length,
  } } : undefined
  const label = searchCategory?.label || 'Entrenamientos'
  const discipline = search.get('subcategory')
  const city = search.get('city')
  const rawBudget = search.get('budget')
  const rawLanguage = search.get('language')
  const priceBounds = parsePriceBounds(search)
  const activeCity = city && !city.startsWith('Cualquier') && mode !== 'online' ? city : ''
  const activeBudget =
    priceBounds.min !== undefined || priceBounds.max !== undefined
      ? formatPriceRangeLabel(priceBounds.min, priceBounds.max)
      : rawBudget && rawBudget.startsWith('Hasta')
        ? rawBudget
        : ''
  const activeLanguage = rawLanguage && rawLanguage !== 'Me da igual' ? rawLanguage : ''
  const HeaderIcon = getTrainingIcon(discipline || label, category)
  const resultsParams = new URLSearchParams(search)
  resultsParams.set('sid', searchSessionId)
  const resultsPath = `/buscar?${resultsParams}`
  const trainingPath = (coach: Coach) => {
    if (!coach.training?.id) return `/entrenadores/${coach.id}`
    const groupSuffix = coach.training.serviceFormat === 'group' ? '&group=1' : ''
    return `/entrenadores/${coach.id}?training=${encodeURIComponent(coach.training.id)}${groupSuffix}`
  }
  return (
    <section className="results-screen">
      <div className="results-head">
        <Link className="back-link" to="/" state={backState} replace>
          <ArrowLeft aria-hidden="true" /> Cambiar búsqueda
        </Link>
        <div className="results-title">
          <div className="results-title-main">
            <HeaderIcon className="results-discipline-icon" aria-hidden="true" />
            <h1>{discipline || label}</h1>
          </div>
          {!loading && !loadError && (
            <div className="result-count">
              <strong>{shown.length}</strong>
              <small>{shown.length === 1 ? 'resultado' : 'resultados'}</small>
            </div>
          )}
        </div>
        {(activeCity || activeBudget || activeLanguage) && (
          <div className="results-context-bar" aria-label="Criterios de búsqueda">
            {activeCity && (
              <span className="results-context-item training-search-location">
                <MapPin aria-hidden="true" /> {payload.near && area ? area.name === activeCity ? activeCity : area.name + ', ' + activeCity : activeCity}{payload.radius_km ? ' · ' + payload.radius_km + ' km' : ''}
              </span>
            )}
            {activeBudget && (
              <span className="results-context-item">
                <CreditCard aria-hidden="true" /> {activeBudget}
              </span>
            )}
            {activeLanguage && (
              <span className="results-context-item">
                <Languages aria-hidden="true" /> {activeLanguage}
              </span>
            )}
          </div>
        )}
      </div>
      <div className="results-toolbar">
        <button type="button" className={`login-button results-filters-btn ${filtersOpen ? 'is-open' : ''}`} aria-expanded={filtersOpen} onClick={() => setFiltersOpen(!filtersOpen)}>
          <SlidersHorizontal aria-hidden="true" /> Filtros
        </button>
        <div className="results-active-chips">
          {mode !== 'all' && requestedMode && (
            <span className="results-filter-chip">
              {mode === 'online' ? <Globe2 aria-hidden="true" /> : <MapPin aria-hidden="true" />} {requestedMode}
            </span>
          )}
          {formatFilter !== 'all' && (
            <span className="results-filter-chip">
              <Users aria-hidden="true" /> {formatFilter === 'group' ? 'Grupal' : 'Individual'}
            </span>
          )}
        </div>
        <div className="toolbar-right">
          <label className="select-wrap">
            <span>Ordenar</span>
            <select value={sort} onChange={(event) => setSearch((current) => {
              const next = new URLSearchParams(current)
              if (event.target.value === 'match') next.delete('sort')
              else next.set('sort', event.target.value)
              return next
            }, { replace: true })}>
              <option value="match">{payload.near && items.some(item => item.distanceKm != null) ? 'Más cercanos' : 'Mejor coincidencia'}</option>
              <option value="availability">Respuesta</option>
              <option value="rating">Reputación</option>
              <option value="price">Precio por sesión</option>
            </select>
            <ChevronDown aria-hidden="true" className="select-chevron" />
          </label>
          <button className={`map-toggle ${mapOpen ? 'active' : ''}`} onClick={() => setMapOpen(!mapOpen)}>
            <MapPin aria-hidden="true" /> {mapOpen ? 'Ocultar mapa' : 'Ver mapa'}
          </button>
          <ShareReferralButton
            path={resultsPath}
            title={discipline || label}
            label="Compartir"
            ariaLabel="Compartir búsqueda"
          />
        </div>
      </div>
      {filtersOpen && <SearchFilters search={search} catalog={catalog} area={area} apply={(next, place) => {
        next.set('sid', searchSessionId)
        setAppliedArea({ sid: searchSessionId, place: place?.point ? place : null })
        const selected = catalog.find(item => item.id === next.get('category'))
        try {
          if (selected) sessionStorage.setItem('search-category:' + searchSessionId, JSON.stringify(selected))
          if (place?.point) sessionStorage.setItem('search-area:' + searchSessionId, JSON.stringify(place))
          else sessionStorage.removeItem('search-area:' + searchSessionId)
        } catch { /* Municipality-only search remains available. */ }
        setSearch(next, { replace: true })
        setFiltersOpen(false)
      }} />}
      {!loading && payload.near && !relaxedFilter && shown.length > 0 && !shown.some(item => item.distanceKm != null) && (
        <div className="match-notice"><MapPin aria-hidden="true" />
          <span>Estos entrenadores solo han indicado el municipio. Aún no podemos calcular la distancia a tu zona.</span>
        </div>
      )}
      {!loading && relaxedFilter && (
        <div className="match-notice">
          <SlidersHorizontal aria-hidden="true" />
          <span>
            Alternativas fuera de tu filtro de <strong>{relaxedFilter}</strong>.
          </span>
        </div>
      )}
      <div className={`results-layout ${mapOpen && !loading && shown.length > 0 ? 'with-map' : ''}`}>
        <div className={`coach-list ${refreshing ? 'is-refreshing' : ''}`} aria-busy={loading || refreshing}>
          {loading && <LoadingBlock label="Buscando el mejor encaje" />}
          {!loading && loadError && (
            <div className="empty-state" role="alert">
              <h2>No pudimos cargar los entrenamientos.</h2>
              <p>{loadError} No mostramos perfiles de muestra para evitar confundirlos con datos reales.</p>
              <Button onClick={() => setRetryKey((current) => current + 1)}>Reintentar</Button>
            </div>
          )}
          {!loading && !loadError && shown.map((coach) => (
            <TrainingCard near={Boolean(payload.near)} key={coach.id} coach={coach} to={trainingPath(coach)} resultsPath={resultsPath} score={visibleScores?.values[coach.id]} breakdown={visibleScores?.breakdowns?.[coach.id]} />
          ))}
          {!loading && !loadError && !shown.length && (
            <div className="empty-state">
              <h2>No encontramos entrenamientos para esta búsqueda.</h2>
              <Link className="button button-secondary button-md" to="/" state={backState} replace>
                <ArrowLeft aria-hidden="true" /> Cambiar búsqueda
              </Link>
            </div>
          )}
        </div>
        {mapOpen && !loading && !loadError && shown.length > 0 && (
          <Suspense fallback={<LoadingBlock label="Cargando mapa" />}>
            <CoachMap radius={payload.radius_km} near={payload.near} coaches={shown} onCoach={(coach) => navigate(trainingPath(coach), { state: { coach, resultsPath } })} />
          </Suspense>
        )}
      </div>
    </section>
  )
}

function modeIcon(mode: Mode) {
  if (mode === 'online') return Video
  if (mode === 'presencial') return MapPin
  return Globe2
}

function trainingFormat(training: CoachService) {
  if (training.serviceFormat === 'group') {
    const capacity = training.minParticipants && training.maxParticipants
      ? `${training.minParticipants}–${training.maxParticipants} pers.`
      : 'En grupo'
    const schedule = training.nextGroupSessionAt
      ? `Próxima: ${formatShortDateTime(training.nextGroupSessionAt)}${training.nextGroupSeatsLeft != null ? ` · ${training.nextGroupSeatsLeft === 1 ? '1 plaza libre' : `${training.nextGroupSeatsLeft} plazas libres`}` : ''}`
      : 'Plazas individuales con fechas programadas.'
    return { Icon: Users, label: `Grupal · ${capacity}`, schedule, tone: 'group' as const }
  }
  const count = training.packageSize || 1
  if (training.offerType === 'recurring_plan') {
    const schedule = training.recurringScheduleMode === 'flexible'
      ? 'Elige todas las fechas al reservar.'
      : training.cadenceWeeks
        ? `Elige un horario y repítelo cada ${training.cadenceWeeks === 2 ? 'dos semanas' : 'semana'}.`
        : 'Elige un horario para todo el plan.'
    return { Icon: CalendarDays, label: `Plan de ${count} sesiones`, schedule, tone: 'plan' as const }
  }
  if (training.offerType === 'flex_pack') {
    return { Icon: Ticket, label: `Bono de ${count} sesiones`, schedule: 'Reserva cada clase después de comprar el bono.', tone: 'pack' as const }
  }
  return { Icon: UserRound, label: 'Clase individual', schedule: 'Elige un horario al reservar.', tone: 'single' as const }
}

function OfferLabel({ format }: { format: ReturnType<typeof trainingFormat> }) {
  const { Icon, label, tone } = format
  return <span className={`offer-format tone-${tone}`}><Icon aria-hidden="true" /> {label}</span>
}

function TrainingCard({ near, coach, to, resultsPath, score, breakdown }: { near?: boolean; coach: Coach; to: string; resultsPath: string; score?: number; breakdown?: MatchBreakdown }) {
  const training = coach.training
  const Icon = getTrainingIcon(training?.discipline || coach.specialty, coach.category, training?.iconKey)
  const modeValue = training?.mode || coach.mode
  const ModeIcon = modeIcon(modeValue)
  const sessions = training?.packageSize || 1
  const format = training && trainingFormat(training)
  const showRating = coach.reviews >= 3
  const distance = coach.distanceKm == null ? 'Solo municipio' : coach.distanceKm < 1 ? 'A menos de 1 km aprox.' : `A unos ${coach.distanceKm.toLocaleString('es-ES')} km`
  const locationText = modeValue !== 'online' && coach.city && coach.city !== 'Online' ? coach.city + (near ? ' · ' + distance : '') : ''
  const warmProfile = () => {
    if (!isRemoteCoach(coach.id)) return
    prefetchCoachProfile(coach.id, training?.id, { skipSlots: training?.offerType === 'flex_pack' })
  }
  return (
    <article className="training-card-item">
      <Link
        to={to}
        state={{ coach, resultsPath }}
        className="training-result"
        onMouseEnter={warmProfile}
        onFocus={warmProfile}
        onTouchStart={warmProfile}
      >
        <div className={`training-result-body ${training?.coverThumbUrl || training?.coverUrl ? 'has-cover' : ''}`}>
          {(training?.coverThumbUrl || training?.coverUrl) && (
            <TrainingCoverMedia
              coverUrl={training?.coverUrl}
              coverThumbUrl={training?.coverThumbUrl}
              variant="thumb"
              className="training-card-cover"
            />
          )}
          <div className="training-result-main">
            <div className="training-result-title-row">
              <span className="training-card-icon" aria-hidden="true">
                <Icon />
              </span>
              <h2>{training?.name || coach.specialty}</h2>
            </div>
            <div className="training-result-facts">
              {format && <OfferLabel format={format} />}
              <span>
                <ModeIcon aria-hidden="true" />
                {modeLabels[modeValue]}{locationText ? ` · ${locationText}` : ''}
              </span>
              {training?.duration && (
                <span>
                  <Clock3 aria-hidden="true" />
                  {training.duration} min
                </span>
              )}
            </div>
            {format && <p className="training-result-schedule">{format.schedule}</p>}
          </div>
          <div className="training-result-aside">
            {training && (
              <div className="training-result-price">
                <strong>{euroPrice.format(training.price)}</strong>
                <small>{training.serviceFormat === 'group' ? 'por plaza' : sessions > 1 ? 'total' : 'por sesión'}</small>
                {sessions > 1 && <small className="training-unit-price">{euroPrice.format(coach.price)} por sesión</small>}
              </div>
            )}
            <span className="training-result-arrow" aria-hidden="true">
              <ArrowRight />
            </span>
          </div>
        </div>
        <div className="training-result-footer">
          <div className="training-result-coach">
            <CoachAvatar coach={coach} className="training-avatar" />
            <div className="training-coach-meta">
              <span className="training-coach-name">{coach.name}</span>
              {coach.specialty && coach.specialty !== training?.name && (
                <small>{coach.specialty}</small>
              )}
            </div>
          </div>
          <div className="training-result-signals">
            {coach.reviews > 0 && (
              <span className="training-rating">
                <Star aria-hidden="true" />
                {showRating && <strong>{coach.rating.toLocaleString('es-ES')}</strong>}
                <span>{showRating ? `· ${coach.reviews}` : coach.reviews} {coach.reviews === 1 ? 'reseña' : 'reseñas'}</span>
              </span>
            )}
            {coach.verified && (
              <span className="training-verification">
                <BadgeCheck aria-hidden="true" /> Verificado
              </span>
            )}
            {coach.featured && <PublicFeaturedBadge iconKey={coach.featuredIcon} compact />}
            {!coach.featured && coach.risingStar && <RisingStarBadge iconKey={coach.risingStarIcon} compact />}
          </div>
          {score !== undefined && (
            <div className="training-match-panel">
              <span className="training-match-score">Puntuación de matching <strong>{matchPoints.format(score)}</strong></span>
              {breakdown && <dl className="training-match-breakdown" aria-label="Desglose en puntos">
                {matchingFactors.map(([key, label]) => <div key={key}>
                  <dt>{label}</dt><dd>{matchPoints.format(breakdown[key])}</dd>
                </div>)}
              </dl>}
            </div>
          )}
        </div>
      </Link>
    </article>
  )
}

export type PublicReview = {
  id: string
  rating: number
  comment?: string | null
  revealed_at?: string | null
  created_at?: string | null
  punctuality?: number | null
  communication?: number | null
  respect?: number | null
  quality?: number | null
  personalization?: number | null
  safety?: number | null
  profiles?: { display_name?: string | null; avatar_url?: string | null } | null
  review_replies?: Array<{ id?: string; body: string; created_at?: string | null }> | null
}

const reviewDimensionLabels: Array<{ key: keyof PublicReview; label: string }> = [
  { key: 'quality', label: 'Calidad' },
  { key: 'personalization', label: 'Adaptación' },
  { key: 'punctuality', label: 'Puntualidad' },
  { key: 'communication', label: 'Comunicación' },
  { key: 'safety', label: 'Seguridad' },
  { key: 'respect', label: 'Trato' },
]

const reviewDateFormat = new Intl.DateTimeFormat('es-ES', { day: 'numeric', month: 'short', year: 'numeric' })

function formatReviewDate(iso?: string | null) {
  if (!iso) return ''
  const date = new Date(iso)
  return Number.isNaN(date.getTime()) ? '' : reviewDateFormat.format(date)
}

function reviewerInitials(name?: string | null) {
  const clean = (name || 'Cliente verificado').trim()
  const parts = clean.split(/\s+/).filter(Boolean)
  if (!parts.length) return 'CV'
  return parts.length === 1 ? parts[0].slice(0, 2).toUpperCase() : `${parts[0][0]}${parts[1][0]}`.toUpperCase()
}

export function selectVariedReviews(reviews: PublicReview[], limit = 3): PublicReview[] {
  if (reviews.length <= limit) return reviews
  const richness = (item: PublicReview) => {
    const commentLen = item.comment?.trim().length || 0
    const replyBonus = item.review_replies?.[0]?.body ? 120 : 0
    return (commentLen > 0 ? 1000 : 0) + Math.min(commentLen, 240) + replyBonus
  }

  const picked: PublicReview[] = []
  const used = new Set<string>()
  const take = (candidate?: PublicReview) => {
    if (!candidate || used.has(candidate.id)) return
    used.add(candidate.id)
    picked.push(candidate)
  }

  // 1. Best representative positive review (highest rating, preferring written comment)
  const sortedHigh = [...reviews].sort((a, b) => b.rating - a.rating || richness(b) - richness(a))
  take(sortedHigh[0])

  // 2. Most contrasting rating (lowest rating if spread exists; otherwise richest remaining with reply/detail)
  const remainingAfterFirst = reviews.filter((item) => !used.has(item.id))
  const lowest = [...remainingAfterFirst].sort((a, b) => a.rating - b.rating || richness(b) - richness(a))[0]
  if (lowest && picked[0] && lowest.rating < picked[0].rating) {
    take(lowest)
  } else {
    const withReply = remainingAfterFirst.find((item) => Boolean(item.review_replies?.[0]?.body))
    take(withReply || [...remainingAfterFirst].sort((a, b) => richness(b) - richness(a))[0])
  }

  // 3. Mid-range or distinct remaining review
  while (picked.length < limit) {
    const remaining = reviews.filter((item) => !used.has(item.id))
    if (!remaining.length) break
    const pickedRatings = new Set(picked.map((item) => item.rating))
    const avg = picked.reduce((sum, item) => sum + item.rating, 0) / picked.length
    const distinctRating = remaining
      .filter((item) => !pickedRatings.has(item.rating))
      .sort((a, b) => Math.abs(a.rating - avg) - Math.abs(b.rating - avg) || richness(b) - richness(a))[0]
    take(distinctRating || [...remaining].sort((a, b) => richness(b) - richness(a))[0])
  }

  return picked
}

function CoachProfile({ onAuth }: { onAuth: () => void }) {
  const { coachId = '' } = useParams()
  const [profileSearch] = useSearchParams()
  const packageId = profileSearch.get('package')
  const trainingId = profileSearch.get('training')
  const requestedGroupSessionId = profileSearch.get('session')
  const requestedServiceId = packageId ? profileSearch.get('service') : trainingId
  const location = useLocation()
  const navigate = useNavigate()
  const { user } = useAuth()
  const workspace = useContext(AccountWorkspaceContext)
  const preview = profileSearch.get('preview') === '1' && user?.id === coachId
  const ownProfile = user?.id === coachId
  const origin = location.state as AppRouteState | null
  const bookingDraft = origin?.bookingDraft
  const source = profileSearch.get('source')
  const fromShowcase = source === 'home_featured' || source === 'home_rising'
  const backPath = origin?.conversationId ? '/mensajes?conversation=' + encodeURIComponent(origin.conversationId)
    : preview ? '/profesional' : fromShowcase ? '/' : origin?.resultsPath || '/buscar'
  const backLabel = origin?.conversationId ? 'Volver a la conversación' : preview ? 'Volver al panel' : fromShowcase ? 'Volver al inicio' : 'Volver a resultados'
  const initial = origin?.coach || coaches.find((item) => item.id === coachId)
  const cachedProfileRow = !preview && isRemoteCoach(coachId)
    ? getCachedCoachProfile<CoachProfileRecord>(coachId)
    : undefined
  const hydratedInitial = cachedProfileRow ? coachFromProfile(cachedProfileRow, initial) : initial
  const [coach, setCoach] = useState<Coach | undefined>(hydratedInitial)
  const [profileLoading, setProfileLoading] = useState(isRemoteCoach(coachId) && !cachedProfileRow)
  const [profileError, setProfileError] = useState('')
  const selectionId = bookingDraft?.serviceId ?? requestedServiceId
  const service = selectionId
    ? coach?.services.findIndex((item) => item.id === selectionId) ?? -1
    : bookingDraft?.serviceIndex ?? 0
  const summaryTraining = trainingId && selectionId === trainingId && !packageId && !preview && initial?.training?.id === trainingId
    ? initial.training
    : undefined
  const selectedService = coach?.services[service] ?? (profileLoading ? summaryTraining : undefined)
  const [quoted, setQuoted] = useState<{ serviceId: string; userId: string; cents: number } | null>(null)
  const [useCredit, setUseCredit] = useState(false)
  const [quoteRevision, refreshQuote] = useState(0)
  const quoteServiceId = selectedService?.id
  useEffect(() => {
    const controller = new AbortController()
    setUseCredit(false)
    setQuoted(null)
    if (user?.id && quoteServiceId && !packageId && !preview && !ownProfile && isRemoteCoach(coachId)) {
      api<{ credit_cents: number }>('/api/v1/loyalty/quote/' + quoteServiceId, { signal: controller.signal, cache: 'no-store' })
        .then(data => { if (!controller.signal.aborted) setQuoted({ serviceId: quoteServiceId, userId: user.id, cents: data.credit_cents }) })
        .catch(() => undefined)
    }
    return () => controller.abort()
  }, [user?.id, quoteServiceId, packageId, preview, ownProfile, coachId, quoteRevision])
  const availableCredit = quoted && quoted.serviceId === quoteServiceId && quoted.userId === user?.id ? quoted.cents : 0
  const isGroupService = selectedService?.serviceFormat === 'group' && !packageId
  const slotServiceId = !preview && isRemoteCoach(coachId) && !isGroupService && (packageId || selectedService?.offerType !== 'flex_pack')
    ? selectedService?.id
    : undefined
  const slotRequestKey = slotServiceId && `${coachId}/${slotServiceId}`
  const bookingPanel = useRef<HTMLElement>(null)
  const wantsBooking = profileSearch.get('reserve') === '1'
  useEffect(() => {
    if (wantsBooking && !profileLoading && selectedService) bookingPanel.current?.scrollIntoView?.({ block: 'start' })
  }, [wantsBooking, profileLoading, selectedService?.id])
  const slot = bookingDraft?.slot ?? ''
  const [busy, setBusy] = useState(false)
  const [contactBusy, setContactBusy] = useState(false)
  const [availability, setAvailability] = useState<{ key: string; items: AvailableSlot[]; failed?: boolean } | null>(null)
  const [slotRetry, setSlotRetry] = useState(0)
  const [groupSessionsState, setGroupSessionsState] = useState<{
    key: string
    items: GroupSessionItem[]
    loading: boolean
    failed: boolean
  }>({ key: '', items: [], loading: false, failed: false })
  const [selectedGroupSessionId, setSelectedGroupSessionId] = useState(requestedGroupSessionId || '')
  const [acceptReducedGroup, setAcceptReducedGroup] = useState(false)
  const [groupRetry, setGroupRetry] = useState(0)
  const groupRequestKey = !preview && isRemoteCoach(coachId) && isGroupService && selectedService?.id
    ? `${coachId}/${selectedService.id}/${user?.id || 'anon'}`
    : ''
  useEffect(() => {
    if (!groupRequestKey || !selectedService?.id) return
    let cancelled = false
    setGroupSessionsState({ key: groupRequestKey, items: [], loading: true, failed: false })
    fetchPublicCoachGroupSessions(coachId, selectedService.id, Boolean(user))
      .then((data) => {
        if (cancelled) return
        setGroupSessionsState({ key: groupRequestKey, items: data.items, loading: false, failed: false })
        setSelectedGroupSessionId((current) => {
          if (requestedGroupSessionId && data.items.some((item) => item.id === requestedGroupSessionId)) {
            return requestedGroupSessionId
          }
          if (current && data.items.some((item) => item.id === current)) return current
          const firstOpen = data.items.find((item) => item.seats_remaining > 0 || item.my_booking_id)
          return firstOpen?.id || data.items[0]?.id || ''
        })
      })
      .catch(() => {
        if (!cancelled) setGroupSessionsState({ key: groupRequestKey, items: [], loading: false, failed: true })
      })
    return () => {
      cancelled = true
    }
  }, [coachId, groupRequestKey, groupRetry, requestedGroupSessionId, selectedService?.id, user])
  const groupSessions = groupSessionsState.key === groupRequestKey ? groupSessionsState.items : []
  const groupLoading = Boolean(groupRequestKey && (groupSessionsState.key !== groupRequestKey || groupSessionsState.loading))
  const groupFailed = groupSessionsState.key === groupRequestKey && groupSessionsState.failed
  const selectedGroupSession = groupSessions.find((item) => item.id === selectedGroupSessionId) || null
  const cachedSlots = slotServiceId && slotRequestKey
    ? getCachedCoachSlots<{ items: AvailableSlot[] }>(coachId, slotServiceId)
    : undefined
  const currentAvailability = availability?.key === slotRequestKey
    ? availability
    : cachedSlots && slotRequestKey
      ? { key: slotRequestKey, items: cachedSlots.items }
      : null
  const slots = currentAvailability?.items ?? emptySlots
  const recurringSlots = bookingDraft?.recurringSlots.filter((time) => slots.some((item) => item.starts_at === time)) ?? []
  const slotsLoading = Boolean(slotRequestKey && !currentAvailability)
  const [publicReviews, setPublicReviews] = useState<PublicReview[] | null>(() => {
    if (!isRemoteCoach(coachId)) return []
    return getCachedCoachReviews<{ items: PublicReview[] }>(coachId)?.items ?? null
  })
  const [showAllReviews, setShowAllReviews] = useState(false)
  useEffect(() => {
    if (!isRemoteCoach(coachId)) return
    let cancelled = false
    setProfileError('')
    if (preview) {
      const controller = new AbortController()
      setProfileLoading(true)
      api<CoachProfileRecord>('/api/v1/coach/profile', { authenticated: true, signal: controller.signal })
        .then((row) => {
          if (controller.signal.aborted) return
          const mapped = coachFromProfile(row, initial)
          setCoach(mapped)
        })
        .catch((error) => {
          if (!controller.signal.aborted) setProfileError(error instanceof Error ? error.message : 'No se pudo abrir el perfil')
        })
        .finally(() => {
          if (!controller.signal.aborted) setProfileLoading(false)
        })
      return () => controller.abort()
    }

    const cached = getCachedCoachProfile<CoachProfileRecord>(coachId)
    if (cached) {
      const mapped = coachFromProfile(cached, initial)
      setCoach(mapped)
      setProfileLoading(false)
      return
    }

    setProfileLoading(true)
    fetchCoachProfileCached<CoachProfileRecord>(coachId)
      .then((row) => {
        if (cancelled) return
        const mapped = coachFromProfile(row, initial)
        setCoach(mapped)
      })
      .catch((error) => {
        if (!cancelled) setProfileError(error instanceof Error ? error.message : 'No se pudo abrir el perfil')
      })
      .finally(() => {
        if (!cancelled) setProfileLoading(false)
      })
    return () => {
      cancelled = true
    }
  }, [coachId, initial, preview])
  useEffect(() => {
    setShowAllReviews(false)
    if (!isRemoteCoach(coachId)) {
      setPublicReviews([])
      return
    }
    const cached = getCachedCoachReviews<{ items: PublicReview[] }>(coachId)
    if (cached && !preview) {
      setPublicReviews(cached.items)
      return
    }
    let cancelled = false
    setPublicReviews(null)
    fetchCoachReviewsCached<{ items: PublicReview[] }>(coachId)
      .then((data) => {
        if (cancelled) return
        if (data.items.length > 0 || !preview) {
          setPublicReviews(data.items)
          return
        }
        return api<{ items: PublicReview[] }>('/api/v1/coach/reviews')
          .then((own) => { if (!cancelled) setPublicReviews(own.items || []) })
          .catch(() => { if (!cancelled) setPublicReviews(data.items) })
      })
      .catch(() => {
        if (!cancelled) setPublicReviews([])
      })
    return () => {
      cancelled = true
    }
  }, [coachId, preview])
  useEffect(() => {
    if (!user) return
    const releasePending = async () => {
      const checkoutStatus = profileSearch.get('checkout')
      const urlBookingId = checkoutStatus === 'cancelled' ? profileSearch.get('booking') : null
      const urlPackageId = checkoutStatus === 'cancelled' ? profileSearch.get('package') : null
      let stored: { kind: 'booking' | 'package'; id: string } | null = null
      try {
        const raw = sessionStorage.getItem('cc-pending-checkout')
        if (raw) stored = JSON.parse(raw) as { kind: 'booking' | 'package'; id: string }
      } catch {
        stored = null
      }
      const target = urlBookingId
        ? { kind: 'booking' as const, id: urlBookingId }
        : urlPackageId
          ? { kind: 'package' as const, id: urlPackageId }
          : stored
      if (!target?.id) return
      try { sessionStorage.removeItem('cc-pending-checkout') } catch { /* ignore storage errors */ }
      try {
        const endpoint = target.kind === 'package'
          ? `/api/v1/packages/${encodeURIComponent(target.id)}/abandon-checkout`
          : `/api/v1/bookings/${encodeURIComponent(target.id)}/abandon-checkout`
        const res = await api<{ released?: boolean }>(endpoint, { method: 'POST' })
        if (res?.released) {
          if (slotServiceId) invalidateCoachSlots(coachId, slotServiceId)
          setSlotRetry((n) => n + 1)
          setGroupRetry((n) => n + 1)
          if (checkoutStatus === 'cancelled') {
            toast.info('Pago cancelado. El horario vuelve a estar disponible.')
          }
        }
      } catch {
        // Ignore if already finalized or expired
      }
      if (checkoutStatus === 'cancelled') {
        const cleaned = new URLSearchParams(profileSearch)
        cleaned.delete('checkout')
        cleaned.delete('booking')
        cleaned.delete('package')
        const qs = cleaned.toString()
        navigate(`${location.pathname}${qs ? `?${qs}` : ''}`, { replace: true, state: location.state })
      }
    }
    void releasePending()
    const onPageShow = () => { void releasePending() }
    window.addEventListener('pageshow', onPageShow)
    return () => window.removeEventListener('pageshow', onPageShow)
  }, [user, coachId, slotServiceId, profileSearch, location.pathname, location.state, navigate])
  useEffect(() => {
    if (!slotServiceId || !slotRequestKey) return
    if (slotRetry === 0) {
      const cached = getCachedCoachSlots<{ items: AvailableSlot[] }>(coachId, slotServiceId)
      if (cached) {
        setAvailability({ key: slotRequestKey, items: cached.items })
        return
      }
    }
    let cancelled = false
    fetchCoachSlotsCached<{ items: AvailableSlot[] }>(coachId, slotServiceId, { force: slotRetry > 0 })
      .then(({ items }) => {
        if (!cancelled) setAvailability({ key: slotRequestKey, items })
      })
      .catch(() => {
        if (!cancelled) setAvailability({ key: slotRequestKey, items: [], failed: true })
      })
    return () => {
      cancelled = true
    }
  }, [coachId, slotServiceId, slotRequestKey, slotRetry])
  useEffect(() => {
    if (!user || !origin?.resumeBooking || profileLoading || !bookingPanel.current) return
    bookingPanel.current.focus()
    navigate(location, { replace: true, state: { ...origin, resumeBooking: false } })
  }, [location, navigate, origin, profileLoading, selectedService, user])
  useEffect(() => {
    if (!coach || !selectedService) return
    const coverVisual = getTrainingCoverVisual({
      coverUrl: selectedService.coverUrl,
      coverThumbUrl: selectedService.coverThumbUrl,
      variant: 'cover',
    })
    if (!coverVisual) return
    const ogMeta = document.querySelector<HTMLMetaElement>('meta[property="og:image"]')
    const previousOg = ogMeta?.content ?? null
    const absoluteUrl = new URL(coverVisual.src, window.location.origin).href
    if (ogMeta) ogMeta.content = absoluteUrl
    return () => {
      if (ogMeta && previousOg !== null) ogMeta.content = previousOg
    }
  }, [coach, selectedService])
  if (profileLoading && !coach) return <LoadingPage />
  if (profileError && isRemoteCoach(coachId))
    return (
      <section className="auth-required">
        <h1>No pudimos abrir este perfil.</h1>
        <p>{profileError}</p>
        <Link className="button button-primary button-md" to={backPath}>
          {backLabel}
        </Link>
      </section>
    )
  if (!coach) return <NotFound />
  const selectedSlot = slots.find((item) => item.starts_at === slot)
  const requiresSchedule = Boolean(packageId) || selectedService?.offerType !== 'flex_pack'
  const flexibleRecurring = selectedService?.offerType === 'recurring_plan' && selectedService.recurringScheduleMode === 'flexible'
  const pricePerSession = selectedService?.packageSize && selectedService.packageSize > 1
    ? selectedService.price / selectedService.packageSize
    : selectedService?.price
  const format = selectedService && trainingFormat(selectedService)
  const trainingLead = Boolean(trainingId && !packageId && selectedService)
  const matchedTraining = initial?.training?.id === selectedService?.id ? initial?.training : undefined
  const TrainingIcon = getTrainingIcon(
    selectedService?.discipline || matchedTraining?.discipline || selectedService?.name || '',
    initial?.category || coach.category,
    selectedService?.iconKey || matchedTraining?.iconKey,
  )
  const serviceOptions = coach.services.map((item, index) => ({ item, index }))
    .filter(({ index }) => !trainingLead || index !== service)
  const saveBookingDraft = (index: number, startsAt: string, occurrences: string[]) => {
    navigate(location, { replace: true, state: {
      ...origin,
      bookingDraft: { serviceId: coach.services[index]?.id, serviceIndex: index, slot: startsAt, recurringSlots: occurrences },
    } })
  }
  const chooseService = (index: number) => {
    if (index !== service) {
      setAvailability(null)
      saveBookingDraft(index, '', [])
    }
    const prefersReduced = typeof window !== 'undefined' && window.matchMedia?.('(prefers-reduced-motion: reduce)').matches
    window.scrollTo({ top: 0, behavior: prefersReduced ? 'auto' : 'smooth' })
  }

  const reserve = async () => {
    if (profileLoading) return
    if (!user) {
      navigate(location, { replace: true, state: { ...origin, resumeBooking: true } })
      return onAuth()
    }
    if (ownProfile) return toast.error('No puedes reservar un entrenamiento contigo mismo.')
    const selected = selectedService
    if (!selected) return toast.error('Este entrenador aún no tiene servicios disponibles.')
    if (isRemoteCoach(coach.id) && !selected.id) return toast.error('No pudimos cargar este servicio. Actualiza la página e inténtalo de nuevo.')
    if (isGroupService) {
      if (!selectedGroupSession) return toast.error('Elige primero una sesión grupal.')
      if (selectedGroupSession.my_booking_id) {
        navigate('/reservas')
        return
      }
      if (selectedGroupSession.seats_remaining <= 0) return toast.error('Esta sesión grupal está completa.')
      setBusy(true)
      try {
        const result = await createGroupSeatCheckout(selectedGroupSession.id, {
          accept_reduced_group: acceptReducedGroup,
          meeting_provider: coach.videoProvider || 'meet',
          credit_cents: useCredit ? availableCredit : 0,
          ...(profileSearch.get('source')?.match(/^home_(featured|rising)$/) && profileSearch.get('session') ? {
            showcase_kind: profileSearch.get('source')!.slice(5) as 'featured' | 'rising',
            showcase_session: profileSearch.get('session') || undefined,
          } : {}),
        })
        if (result.checkout_url) {
          try {
            if (result.booking_id) {
              sessionStorage.setItem('cc-pending-checkout', JSON.stringify({ kind: 'booking', id: result.booking_id }))
            }
          } catch { /* ignore storage errors */ }
          window.location.assign(result.checkout_url)
        }
        else {
          toast.success('Plaza reservada. El pago queda pendiente.')
          setGroupRetry((count) => count + 1)
        }
      } catch (error) {
        if (useCredit) refreshQuote(value => value + 1)
        toast.error(error instanceof Error ? error.message : 'No se pudo reservar la plaza')
      } finally {
        setBusy(false)
      }
      return
    }
    if (flexibleRecurring && recurringSlots.length !== selected.packageSize) {
      return toast.error(`Elige las ${selected.packageSize} fechas del plan antes de continuar.`)
    }
    if (!flexibleRecurring && requiresSchedule) {
      if (!selectedSlot) return toast.error('Elige primero un horario.')
    }
    setBusy(true)
    try {
      if (isRemoteCoach(coach.id) && selected.id) {
        if (packageId) {
          await api('/api/v1/packages/book', {
            method: 'POST',
            body: JSON.stringify({
              package_id: packageId,
              starts_at: slot,
              meeting_provider: coach.videoProvider || 'meet',
            }),
          })
          invalidateCoachSlots(coach.id, selected.id)
          toast.success('Sesión reservada con tu bono.')
          navigate('/reservas')
          return
        }
        const endpoint = selected.packageSize && selected.packageSize > 1 ? '/api/v1/packages/checkout' : '/api/v1/checkout'
        const payload =
          selected.packageSize && selected.packageSize > 1
            ? {
                service_id: selected.id,
                starts_at: selected.offerType === 'recurring_plan' ? slot : null,
                occurrences: flexibleRecurring ? recurringSlots : null,
                timezone: Intl.DateTimeFormat().resolvedOptions().timeZone || 'Europe/Madrid',
              }
            : {
                service_id: selected.id,
                starts_at: slot,
                meeting_provider: coach.videoProvider || 'meet',
              }
        const result = await api<{ checkout_url: string | null; booking_id?: string; package_id?: string }>(endpoint, {
          method: 'POST',
          body: JSON.stringify({
            ...payload, credit_cents: useCredit ? availableCredit : 0,
            ...(profileSearch.get('source')?.match(/^home_(featured|rising)$/) && profileSearch.get('session') ? {
              showcase_kind: profileSearch.get('source')!.slice(5), showcase_session: profileSearch.get('session'),
            } : {}),
          }),
        })
        invalidateCoachSlots(coach.id, selected.id)
        if (result.checkout_url) {
          try {
            const pending = result.booking_id
              ? { kind: 'booking', id: result.booking_id }
              : result.package_id
                ? { kind: 'package', id: result.package_id }
                : null
            if (pending) sessionStorage.setItem('cc-pending-checkout', JSON.stringify(pending))
          } catch { /* ignore storage errors */ }
          window.location.assign(result.checkout_url)
        }
        else toast.success(selected.packageSize && selected.packageSize > 1 ? 'Bono creado. El pago queda pendiente.' : 'Reserva creada. El pago queda pendiente.')
      } else {
        const booking: LocalBooking = {
          id: crypto.randomUUID(),
          coachId: coach.id,
          coachName: coach.name,
          serviceName: selected.name,
          startsAt: slot,
          amount: selected.price,
          status: 'confirmed',
        }
        const stored = JSON.parse(localStorage.getItem('coachconnect-demo-bookings') || '[]') as LocalBooking[]
        localStorage.setItem('coachconnect-demo-bookings', JSON.stringify([booking, ...stored]))
        toast.success('Reserva de demostración confirmada.')
        navigate('/reservas')
      }
    } catch (error) {
      if (useCredit) refreshQuote(value => value + 1)
      toast.error(error instanceof Error ? error.message : 'No se pudo reservar')
    } finally {
      setBusy(false)
    }
  }
  const contact = async () => {
    if (!user) return onAuth()
    if (ownProfile) return toast.error('Este es tu propio perfil profesional.')
    if (!isRemoteCoach(coach.id)) return toast.error('Este perfil es de demostración y no admite mensajes. Elige un entrenador publicado.')
    if (contactBusy) return
    setContactBusy(true)
    try {
      const conversation = await api<ConversationRecord>('/api/v1/conversations', {
        method: 'POST',
        body: JSON.stringify({ coach_id: coach.id }),
      })
      if (workspace) {
        workspace.setConversations((current) => {
          const exists = current.some((item) => item.id === conversation.id)
          return exists
            ? current.map((item) => (item.id === conversation.id ? { ...item, ...conversation } : item))
            : [conversation, ...current]
        })
        void workspace.loadMessages()
      }
      const returnTo = `${location.pathname}${location.search}`
      const returnLabel = `Volver a ${coach.name}`
      try {
        sessionStorage.setItem('cc-messages-return', JSON.stringify({ returnTo, returnLabel }))
      } catch { /* ignore storage errors */ }
      navigate(`/mensajes?conversation=${encodeURIComponent(conversation.id)}`, {
        state: { returnTo, returnLabel },
      })
    } catch (error) {
      toast.error(error instanceof Error ? error.message : 'No se pudo abrir la conversación')
    } finally {
      setContactBusy(false)
    }
  }
  const activeMode = selectedService?.mode || coach.mode
  const ActiveModeIcon = modeIcon(activeMode)
  const CoachModeIcon = modeIcon(coach.mode)
  const activeCity = activeMode === 'online' ? '' : selectedService?.publicAreaLabel || (coach.city !== 'Online' ? coach.city : '')
  const visibleReviews = publicReviews
    ? (showAllReviews ? publicReviews : selectVariedReviews(publicReviews, 3))
    : null
  const hiddenReviewsCount = publicReviews && visibleReviews
    ? Math.max(0, publicReviews.length - visibleReviews.length)
    : 0
  const effectiveReviewCount = Math.max(coach.reviews, publicReviews?.length ?? 0)
  const effectiveRating = coach.rating > 0
    ? coach.rating
    : publicReviews && publicReviews.length > 0
      ? Number((publicReviews.reduce((sum, item) => sum + item.rating, 0) / publicReviews.length).toFixed(1))
      : 0

  return (
    <section className={`profile-screen ${preview ? 'is-preview' : ''}`}>
      {preview && (
        <div className="preview-banner">
          <span><Eye aria-hidden="true" /> Así ven tu perfil los clientes</span>
          <small>La reserva y el contacto están desactivados en la previsualización.</small>
          <Link to="/profesional">Volver a editar</Link>
        </div>
      )}
      <div className="profile-top-nav">
        <Link className="back-link" to={backPath}>
          <ArrowLeft aria-hidden="true" /> {backLabel}
        </Link>
        {!preview && (
          <ShareReferralButton
            path={trainingLead && selectedService?.id
              ? `/entrenadores/${coach.id}?training=${encodeURIComponent(selectedService.id)}${isGroupService ? `&group=1${selectedGroupSession ? `&session=${encodeURIComponent(selectedGroupSession.id)}` : ''}` : ''}`
              : `/entrenadores/${coach.id}`}
            title={trainingLead && selectedService ? `${selectedService.name} · ${coach.name}` : coach.name}
            label={trainingLead ? (isGroupService ? 'Compartir sesión grupal' : 'Compartir entrenamiento') : 'Compartir perfil'}
          />
        )}
      </div>
      {!trainingLead && (
        <header className="profile-hero">
          <CoachAvatar coach={coach} className="profile-avatar" eager />
          <div className="profile-title">
            <div className="profile-title-line">
              <h1>{coach.name}</h1>
              {coach.onlineNow && <span className="live-badge">Disponible ahora</span>}
              <CoachSocialLinksBar links={coach.socialLinks} coachName={coach.name} />
            </div>
            <p className="profile-subtitle">
              <CoachModeIcon aria-hidden="true" />
              <span>
                {coach.specialty} · {modeLabels[coach.mode]}
                {coach.mode !== 'online' && coach.city && coach.city !== 'Online' ? ` · ${coach.city}` : ''}
              </span>
            </p>
            {coach.publicVenue && <PublicVenue venue={coach.publicVenue} />}
            <div className="profile-rating">
              <a className="training-rating-link" href="#coach-reviews">
                <Star fill="currentColor" aria-hidden="true" />
                <strong>{effectiveReviewCount >= 3 ? effectiveRating.toLocaleString('es-ES') : effectiveReviewCount > 0 ? effectiveRating.toLocaleString('es-ES') : 'Nuevo'}</strong>
                <span>· {effectiveReviewCount} {effectiveReviewCount === 1 ? 'reseña' : 'reseñas'}</span>
              </a>
              {coach.verified && (
                <span className="training-verification-badge">
                  <BadgeCheck aria-hidden="true" /> Identidad y título verificados
                </span>
              )}
              {coach.featured && <PublicFeaturedBadge iconKey={coach.featuredIcon} />}
              {coach.risingStar && <RisingStarBadge iconKey={coach.risingStarIcon} />}
            </div>
            {(coach.publicMilestones || []).length > 0 && (
              <div className="profile-milestones-strip" aria-label="Hitos y distinciones del entrenador">
                {(coach.publicMilestones || []).map((item) => (
                  <MilestoneBadge
                    key={item.id}
                    label={item.label}
                    iconKey={item.icon_key}
                    detail={item.description}
                    kind={item.kind === 'manual' ? 'manual' : 'milestone'}
                  />
                ))}
              </div>
            )}
            {(coach.referralRecognitions || []).length > 0 && (
              <div className="profile-referral-recognitions" aria-label="Reconocimientos por invitaciones">
                <span className="profile-referral-section-label">Comunidad</span>
                {(coach.referralRecognitions || []).map((item) => (
                  <MilestoneBadge
                    key={item.code}
                    label={item.label}
                    iconKey={item.icon_key}
                    detail={`${item.threshold} ${item.threshold === 1 ? 'invitación completada' : 'invitaciones completadas'}`}
                    kind="milestone"
                  />
                ))}
              </div>
            )}
          </div>
        </header>
      )}
      {trainingId && !selectedService && <p className="training-unavailable" role="status">Este entrenamiento ya no está disponible.</p>}
      <div className={`profile-grid ${trainingLead ? 'is-training-lead' : ''}`}>
        {trainingLead && (
          <header className="training-profile-heading">
            <TrainingCoverMedia
              coverUrl={selectedService?.coverUrl || matchedTraining?.coverUrl}
              coverThumbUrl={selectedService?.coverThumbUrl || matchedTraining?.coverThumbUrl}
              variant="cover"
              eager
              alt={selectedService?.name || ''}
              className="training-profile-cover"
            />
            <div className="training-profile-hero-top">
              <TrainingIcon className="training-hero-icon" aria-hidden="true" />
              <h1>{selectedService?.name}</h1>
            </div>
            <div className="training-profile-facts">
              {format && <OfferLabel format={format} />}
              <span>
                <ActiveModeIcon aria-hidden="true" />
                {modeLabels[activeMode]}{activeCity ? ` · ${activeCity}` : ''}
              </span>
              {selectedService?.duration && (
                <span>
                  <Clock3 aria-hidden="true" />
                  {selectedService.duration} min
                </span>
              )}
              {!profileLoading && (
                <span>
                  {selectedService?.bookingMode === 'request'
                    ? <><ShieldCheck aria-hidden="true" /> Con aprobación</>
                    : <><Check aria-hidden="true" /> Reserva directa</>}
                </span>
              )}
            </div>
            {activeMode !== 'online' && coach.publicVenue && <PublicVenue venue={coach.publicVenue} />}
            {selectedService?.description && (
              <p className="training-profile-description">{selectedService.description}</p>
            )}
            <div className="training-coach-strip">
              <div className="training-coach-identity">
                <CoachAvatar coach={coach} className="training-coach-avatar" eager />
                <div className="training-coach-copy">
                  <strong>Con {coach.name}</strong>
                  {(coach.specialty || (coach.city && coach.city !== 'Online')) && (
                    <span>
                      {coach.specialty}
                      {coach.specialty && coach.city && coach.city !== 'Online' ? ' · ' : ''}
                      {coach.city && coach.city !== 'Online' ? coach.city : ''}
                    </span>
                  )}
                </div>
              </div>
              <div className="training-coach-signals">
                {coach.reviews > 0 && (
                  <a className="training-rating-link" href="#coach-reviews">
                    <Star aria-hidden="true" />
                    {coach.reviews >= 3 && <strong>{coach.rating.toLocaleString('es-ES')}</strong>}
                    <span>{coach.reviews >= 3 ? `· ${coach.reviews}` : coach.reviews} {coach.reviews === 1 ? 'reseña' : 'reseñas'}</span>
                  </a>
                )}
                {coach.verified && (
                  <span className="training-verification-badge">
                    <BadgeCheck aria-hidden="true" /> Identidad y título verificados
                  </span>
                )}
                {coach.featured && <PublicFeaturedBadge iconKey={coach.featuredIcon} compact />}
                {!coach.featured && coach.risingStar && <RisingStarBadge iconKey={coach.risingStarIcon} compact />}
                <CoachSocialLinksBar links={coach.socialLinks} coachName={coach.name} compact />
              </div>
            </div>
            {(coach.publicMilestones || []).length > 0 && (
              <div className="profile-milestones-strip" aria-label="Hitos y distinciones del entrenador">
                {(coach.publicMilestones || []).map((item) => (
                  <MilestoneBadge
                    key={item.id}
                    label={item.label}
                    iconKey={item.icon_key}
                    detail={item.description}
                    kind={item.kind === 'manual' ? 'manual' : 'milestone'}
                  />
                ))}
              </div>
            )}
            {(coach.referralRecognitions || []).length > 0 && (
              <div className="profile-referral-recognitions" aria-label="Reconocimientos por invitaciones">
                <span className="profile-referral-section-label">Comunidad</span>
                {(coach.referralRecognitions || []).map((item) => (
                  <MilestoneBadge
                    key={item.code}
                    label={item.label}
                    iconKey={item.icon_key}
                    detail={`${item.threshold} ${item.threshold === 1 ? 'invitación completada' : 'invitaciones completadas'}`}
                    kind="milestone"
                  />
                ))}
              </div>
            )}
          </header>
        )}
        {selectedService && format && (
          <aside className="booking-card training-booking" ref={bookingPanel} tabIndex={-1} aria-label="Reserva">
            <div className="booking-card-top">
              <h2>{packageId ? 'Sesión incluida en tu bono' : trainingLead ? 'Reserva' : format.label}</h2>
              <div className="booking-price-block">
                {'regularPrice' in selectedService && selectedService.regularPrice && !packageId ? <del>{euroPrice.format(selectedService.regularPrice)}</del> : null}
                <strong>{packageId ? '0 €' : euroPrice.format(selectedService.price - (useCredit ? availableCredit / 100 : 0))}</strong>
                {!packageId && (
                  <span className="price-explanation">
                    {isGroupService
                      ? 'Por plaza'
                      : (selectedService.packageSize || 1) > 1
                        ? `Total · ${euroPrice.format(pricePerSession ?? selectedService.price)} por sesión`
                        : 'Por sesión'}
                  </span>
                )}
              </div>
              {!packageId && <p className="offer-booking-step">{format.schedule}</p>}
              {(!packageId || !profileLoading) && (
                <div className="booking-policies">
                  {!packageId && selectedService.offerType === 'flex_pack' && selectedService.expiryDays && (
                    <span className="booking-policy-item">
                      Caduca a los {selectedService.expiryDays} días.
                    </span>
                  )}
                  {!profileLoading && !isGroupService && (
                    <>
                      <span className="booking-policy-item">
                        {trainingLead ? 'Cancelación hasta 24 h antes' : `${selectedService.name} · cancelación hasta 24 h antes`}
                      </span>
                      {requiresSchedule && (
                        <span className="booking-policy-item public-booking-policy">
                          <Clock3 aria-hidden="true" /> Reserva con {formatBookingNotice(selectedService.bookingMode === 'request' ? selectedService.requestBookingNoticeMinutes : coach.minBookingNoticeMinutes)} · {selectedService.bookingEndDate ? 'hasta el ' + new Date(selectedService.bookingEndDate + 'T12:00').toLocaleDateString('es-ES') : 'fechas hasta ' + (selectedService.bookingWindowDays || 31) + ' días'}
                        </span>
                      )}
                    </>
                  )}
                </div>
              )}
            </div>
            {!preview && isGroupService && (
              <div className="booking-calendar-section">
                <p className="calendar-heading">Próximas sesiones</p>
                <GroupSessionPicker
                  sessions={groupSessions}
                  loading={groupLoading}
                  failed={groupFailed}
                  selectedId={selectedGroupSessionId}
                  acceptReducedGroup={acceptReducedGroup}
                  disabled={busy || ownProfile}
                  onSelect={(nextId) => {
                    setSelectedGroupSessionId(nextId)
                    setAcceptReducedGroup(false)
                  }}
                  onToggleReduced={setAcceptReducedGroup}
                  onRetry={() => setGroupRetry((count) => count + 1)}
                />
              </div>
            )}
            {!preview && !isGroupService && requiresSchedule && (
              <div className="booking-calendar-section">
                <p className="calendar-heading">
                  {flexibleRecurring ? 'Elige todas las fechas del plan' : selectedService?.offerType === 'recurring_plan' ? 'Horarios libres para toda la serie' : 'Horarios disponibles'}
                </p>
                {currentAvailability?.failed ? (
                  <div className="availability-state">
                    <p role="status">No pudimos cargar los horarios.</p>
                    <Button type="button" onClick={() => {
                      setAvailability(null)
                      setSlotRetry((count) => count + 1)
                    }}>Reintentar</Button>
                  </div>
                ) : <AvailabilityCalendar
                  key={slotRequestKey}
                  slots={slots}
                  value={selectedSlot?.starts_at ?? ''}
                  values={flexibleRecurring ? recurringSlots : undefined}
                  selectionLimit={flexibleRecurring ? selectedService?.packageSize : undefined}
                  onChange={(startsAt) => {
                    if (!flexibleRecurring) return saveBookingDraft(service, startsAt, [])
                    if (recurringSlots.includes(startsAt)) {
                      saveBookingDraft(service, '', recurringSlots.filter((item) => item !== startsAt))
                    } else if (recurringSlots.length < (selectedService.packageSize || 0)) {
                      saveBookingDraft(service, '', [...recurringSlots, startsAt].sort())
                    }
                  }}
                  loading={slotsLoading}
                />}
              </div>
            )}
            {!preview && selectedService?.offerType === 'recurring_plan' && !flexibleRecurring && selectedSlot?.occurrences && (
              <div className="series-preview" aria-live="polite">
                <strong>Estas son las {selectedSlot.occurrences.length} sesiones incluidas</strong>
                <p>El primer horario fija toda la serie.</p>
                <ol>
                  {selectedSlot.occurrences.map((occurrence) => (
                    <li key={occurrence}>
                      {new Date(occurrence).toLocaleString('es-ES', {
                        weekday: 'short', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit',
                      })}
                    </li>
                  ))}
                </ol>
              </div>
            )}
            <div className="booking-actions-stack">
              {availableCredit > 0 && <label className="loyalty-redeem"><input type="checkbox" checked={useCredit} disabled={busy}
                onChange={event => setUseCredit(event.target.checked)} />Usar {euroPrice.format(availableCredit / 100)} de mi saldo</label>}
              <Button className="full-button" onClick={reserve} disabled={profileLoading || preview || ownProfile || busy || !coach.verified || (isGroupService ? (groupLoading || !selectedGroupSession || (!selectedGroupSession.my_booking_id && selectedGroupSession.seats_remaining <= 0)) : (requiresSchedule && (slotsLoading || (flexibleRecurring ? !slots.length : !selectedSlot))) || (flexibleRecurring && recurringSlots.length !== selectedService?.packageSize))}>
                {busy && <LoaderCircle className="spin" aria-hidden="true" />}
                {preview ? 'Vista previa' : ownProfile ? 'Este es tu propio servicio' : coach.verified ? (packageId ? 'Reservar con mi bono' : isGroupService ? (selectedGroupSession?.my_booking_id ? 'Ver mi reserva' : 'Reservar plaza y pagar') : selectedService?.bookingMode === 'request' ? 'Solicitar y autorizar pago' : selectedService?.offerType === 'recurring_plan' ? 'Reservar plan y pagar' : selectedService?.offerType === 'flex_pack' ? `Comprar bono de ${selectedService.packageSize}` : 'Reservar clase y pagar') : 'Pendiente de verificación'}
                {!busy && !preview && !ownProfile && coach.verified && <ArrowRight aria-hidden="true" />}
              </Button>
              <button className="chat-cta" onClick={() => void contact()} disabled={profileLoading || preview || ownProfile || contactBusy}>
                {contactBusy ? <LoaderCircle className="spin" aria-hidden="true" /> : <MessageCircle aria-hidden="true" />} Preguntar antes de reservar
              </button>
            </div>
            {!profileLoading && <p className="booking-note">
              <ShieldCheck aria-hidden="true" /> {preview ? 'Completa los pasos de publicación para activar reservas y mensajes.' : selectedService?.bookingMode === 'request' ? `El cargo queda autorizado y solo se captura si el entrenador acepta en ${selectedService?.acceptanceWindowHours ?? 12} horas.` : 'Pago protegido por Stripe. Las direcciones privadas se comparten al confirmar.'}
            </p>}
          </aside>
        )}
        <div className="profile-details">
          <section className="profile-block public-reviews" id="coach-reviews">
            <div className="profile-section-head">
              <h2>Reseñas del entrenador</h2>
              {effectiveReviewCount >= 3 ? (
                <p className="reviews-summary-pill">
                  <Star fill="currentColor" aria-hidden="true" />
                  <strong>{effectiveRating.toLocaleString('es-ES')}</strong> de 5 en {effectiveReviewCount} reseñas
                </p>
              ) : effectiveReviewCount > 0 ? (
                <p className="reviews-summary-pill">
                  <Star fill="currentColor" aria-hidden="true" />
                  <strong>{effectiveRating.toLocaleString('es-ES')}</strong> · {effectiveReviewCount} {effectiveReviewCount === 1 ? 'reseña' : 'reseñas'}
                </p>
              ) : null}
            </div>
            {visibleReviews === null && <p className="reviews-status-card">Cargando reseñas…</p>}
            {visibleReviews?.length === 0 && (
              <p className="reviews-status-card">{effectiveReviewCount > 0 ? 'No hay comentarios públicos.' : 'Todavía no hay reseñas.'}</p>
            )}
            {visibleReviews && visibleReviews.length > 0 && (
              <div className="review-cards-list">
                {visibleReviews.map((item) => {
                  const authorName = item.profiles?.display_name || 'Cliente verificado'
                  const reviewDate = formatReviewDate(item.revealed_at || item.created_at)
                  const dimensions = reviewDimensionLabels
                    .map(({ key, label }) => ({ label, value: item[key] }))
                    .filter((entry): entry is { label: string; value: number } => typeof entry.value === 'number' && entry.value > 0)
                  const commentText = item.comment?.trim()
                  return (
                    <article key={item.id} className="review-card">
                      <header className="review-card-head">
                        <div className="review-author">
                          {item.profiles?.avatar_url ? (
                            <img className="review-author-avatar" src={item.profiles.avatar_url} alt="" width="32" height="32" loading="lazy" />
                          ) : (
                            <span className="review-author-avatar" aria-hidden="true">{reviewerInitials(authorName)}</span>
                          )}
                          <div className="review-author-meta">
                            <strong>{authorName}</strong>
                            {reviewDate && <time>{reviewDate}</time>}
                          </div>
                        </div>
                        <div className="review-score-group" aria-label={`${item.rating} de 5`}>
                          <span className="review-stars" aria-hidden="true">
                            {[1, 2, 3, 4, 5].map((n) => (
                              <Star key={n} className={n <= Math.round(item.rating) ? 'is-filled' : 'is-empty'} />
                            ))}
                          </span>
                          <span className="review-score-value">{item.rating}/5</span>
                        </div>
                      </header>
                      {commentText ? (
                        <p className="review-comment">{commentText}</p>
                      ) : !dimensions.length ? (
                        <p className="review-no-comment">Valoración verificada sin comentario.</p>
                      ) : null}
                      {dimensions.length > 0 && (
                        <dl className="review-dimensions">
                          {dimensions.map((entry) => (
                            <div key={entry.label}>
                              <dt>{entry.label}</dt>
                              <dd>{entry.value}/5</dd>
                            </div>
                          ))}
                        </dl>
                      )}
                      {item.review_replies?.[0]?.body && (
                        <blockquote>
                          <b>Respuesta del entrenador</b>
                          <span>{item.review_replies[0].body}</span>
                        </blockquote>
                      )}
                    </article>
                  )
                })}
              </div>
            )}
            {publicReviews && publicReviews.length > 3 && (
              <button
                type="button"
                className="reviews-toggle-button"
                aria-expanded={showAllReviews}
                onClick={() => setShowAllReviews((current) => !current)}
              >
                {showAllReviews
                  ? 'Ver menos reseñas'
                  : `Ver más reseñas (${hiddenReviewsCount} más)`}
                <ChevronDown className={showAllReviews ? 'is-open' : ''} aria-hidden="true" />
              </button>
            )}
          </section>
          {coach.presentationVideoUrl && (
            <section className="profile-block presentation-video">
              <div className="profile-section-head">
                <h2>Vídeo de presentación</h2>
              </div>
              <div className="presentation-video-frame">
                <video controls preload="metadata" src={coach.presentationVideoUrl}>
                  Tu navegador no puede reproducir este vídeo.
                </video>
              </div>
            </section>
          )}
          {!profileLoading && (
            <section className="profile-block">
              <div className="profile-section-head">
                <h2>Cómo entrena</h2>
              </div>
              <div className="profile-bio-panel">
                <p className="profile-bio">{coach.bio}</p>
                {coach.tags.length > 0 && (
                  <div className="tag-row large">
                    {coach.tags.map((tag) => (
                      <span key={tag}>{tag}</span>
                    ))}
                  </div>
                )}
              </div>
            </section>
          )}
          {!profileLoading && (!trainingLead || serviceOptions.length > 0) && (
            <section className="profile-block">
              <div className="profile-section-head">
                <h2>{trainingLead ? 'Otros entrenamientos' : 'Entrenamientos'}</h2>
              </div>
              <div className="service-list">
                {serviceOptions.map(({ item, index }) => {
                  const ServiceIcon = getTrainingIcon(item.discipline || item.name, coach.category, item.iconKey)
                  const serviceMode = item.mode || coach.mode
                  const ServiceModeIcon = modeIcon(serviceMode)
                  const autoDetail = item.duration
                    ? `${item.duration} min · ${modeLabels[serviceMode]}`.toLowerCase()
                    : ''
                  const extraDetail = item.description?.trim()
                    || (item.detail && item.detail.trim().toLowerCase() !== autoDetail ? item.detail : '')
                  const hasCover = Boolean(item.coverThumbUrl || item.coverUrl)
                  return (
                    <div className="service-row-item" key={item.id || item.name}>
                      <button className={`service-row ${service === index ? 'selected' : ''} ${hasCover ? 'has-cover' : ''}`} aria-pressed={service === index} onClick={() => chooseService(index)}>
                        <span className="service-radio" aria-hidden="true">{service === index && <Check />}</span>
                        {hasCover && (
                          <TrainingCoverMedia
                            coverUrl={item.coverUrl}
                            coverThumbUrl={item.coverThumbUrl}
                            variant="thumb"
                            className="service-row-cover"
                          />
                        )}
                        <span className="service-row-copy">
                          <span className="service-row-title-line">
                            <span className="service-row-icon" aria-hidden="true">
                              <ServiceIcon />
                            </span>
                            <strong>{item.name}</strong>
                          </span>
                          <span className="service-row-meta">
                            <OfferLabel format={trainingFormat(item)} />
                            <span>
                              <ServiceModeIcon aria-hidden="true" />
                              {modeLabels[serviceMode]}
                            </span>
                            {item.duration && (
                              <span>
                                <Clock3 aria-hidden="true" />
                                {item.duration} min
                              </span>
                            )}
                            {item.bookingMode === 'request' && (
                              <span>
                                <ShieldCheck aria-hidden="true" />
                                Requiere aprobación
                              </span>
                            )}
                          </span>
                          {extraDetail && <small className="service-row-detail">{extraDetail}</small>}
                          {item.availableWeekdays && (
                            <small className="service-availability-summary">
                              {formatServiceWeekdays(item.availableWeekdays)} · {formatServiceHours(item.availableStartTime, item.availableEndTime)} · {item.bookingEndDate ? 'hasta el ' + new Date(item.bookingEndDate + 'T12:00').toLocaleDateString('es-ES') : 'agenda abierta ' + (item.bookingWindowDays || 31) + ' días'}
                            </small>
                          )}
                        </span>
                        <b className="service-price">
                          <span>{euroPrice.format(item.price)}</span>
                          <small>
                            {(item.packageSize || 1) > 1 ? 'total' : 'por sesión'}
                          </small>
                        </b>
                      </button>
                      {!preview && item.id && (
                        <ShareReferralButton
                          path={`/entrenadores/${coach.id}?training=${encodeURIComponent(item.id)}${item.serviceFormat === 'group' ? '&group=1' : ''}`}
                          title={`${item.name} · ${coach.name}`}
                          ariaLabel={`Compartir ${item.name}`}
                          compact
                          className="service-row-share"
                        />
                      )}
                    </div>
                  )
                })}
                {!coach.services.length && (
                  <div className="profile-empty">
                    <CalendarDays aria-hidden="true" />
                    <strong>Aún no hay servicios publicados</strong>
                  </div>
                )}
              </div>
            </section>
          )}
        </div>
      </div>
    </section>
  )
}

function ScoreField({ label, value, onChange }: { label: string; value: number; onChange: (value: number) => void }) {
  return (
    <fieldset className="score-field">
      <legend>{label}</legend>
      <div>
        {[1, 2, 3, 4, 5].map((score) => (
          <button type="button" className={score <= value ? 'active' : ''} aria-label={`${label}: ${score} de 5`} onClick={() => onChange(score)} key={score}>
            <Star fill={score <= value ? 'currentColor' : 'none'} />
          </button>
        ))}
      </div>
    </fieldset>
  )
}

function ReviewDialog({ booking, isCoach, onClose, onSaved }: { booking: BookingRecord; isCoach: boolean; onClose: () => void; onSaved: () => void | Promise<void> }) {
  const [scores, setScores] = useState<Record<string, number>>({
    rating: 5,
    punctuality: 5,
    communication: 5,
    respect: 5,
    quality: 5,
    personalization: 5,
    safety: 5,
    commitment: 5,
  })
  const [comment, setComment] = useState('')
  const [busy, setBusy] = useState(false)
  const setScore = (key: string, value: number) => setScores((current) => ({ ...current, [key]: value }))
  const submit = async (event: FormEvent) => {
    event.preventDefault()
    setBusy(true)
    const payload = isCoach
      ? {
          rating: scores.rating,
          punctuality: scores.punctuality,
          communication: scores.communication,
          respect: scores.respect,
          commitment: scores.commitment,
          comment,
        }
      : {
          rating: scores.rating,
          punctuality: scores.punctuality,
          communication: scores.communication,
          respect: scores.respect,
          quality: scores.quality,
          personalization: scores.personalization,
          safety: scores.safety,
          comment,
        }
    try {
      await api(`/api/v1/bookings/${booking.id}/review`, {
        method: 'POST',
        body: JSON.stringify(payload),
      })
      toast.success('Valoración guardada. Se revelará cuando responda la otra parte o venza el plazo.')
      notifyFeedbackUpdated()
      await Promise.resolve(onSaved())
      onClose()
    } catch (error) {
      toast.error(error instanceof Error ? error.message : 'No se pudo guardar la valoración')
    } finally {
      setBusy(false)
    }
  }
  const fields = isCoach
    ? [
        ['rating', 'Valoración global'],
        ['punctuality', 'Puntualidad y asistencia'],
        ['communication', 'Comunicación'],
        ['respect', 'Respeto'],
        ['commitment', 'Compromiso'],
      ]
    : [
        ['rating', 'Valoración global'],
        ['punctuality', 'Puntualidad'],
        ['communication', 'Comunicación'],
        ['respect', 'Trato y respeto'],
        ['quality', 'Calidad'],
        ['personalization', 'Personalización'],
        ['safety', 'Seguridad profesional'],
      ]
  return (
    <div className="modal-backdrop">
      <form className="feedback-dialog" role="dialog" aria-modal="true" aria-labelledby="review-title" onSubmit={submit}>
        <header>
          <h2 id="review-title">¿Cómo fue la sesión?</h2>
          <button type="button" className="icon-button" onClick={onClose} aria-label="Cerrar">
            <X />
          </button>
        </header>
        <p>Nadie verá la valoración contraria hasta que ambas estén listas o termine el plazo de 14 días.</p>
        <div className="score-grid">
          {fields.map(([key, label]) => (
            <ScoreField key={key} label={label} value={scores[key]} onChange={(value) => setScore(key, value)} />
          ))}
        </div>
        <label className="feedback-comment">
          Comentario opcional
          <textarea value={comment} onChange={(event) => setComment(event.target.value)} maxLength={1200} rows={4} placeholder={isCoach ? 'Describe solo conductas relacionadas con la sesión.' : 'Cuenta qué te ayudó y qué podría mejorar.'} />
        </label>
        <Button type="submit" disabled={busy}>
          {busy && <LoaderCircle className="spin" />} Guardar valoración
        </Button>
      </form>
    </div>
  )
}

function OutcomeDialog({ booking, onClose, onSaved }: { booking: BookingRecord; onClose: () => void; onSaved: () => void | Promise<void> }) {
  const [outcome, setOutcome] = useState('attended')
  const [note, setNote] = useState('')
  const [busy, setBusy] = useState(false)
  const options = [
    ['attended', 'Realizada según lo previsto'],
    ['attended_with_issues', 'Realizada con alguna incidencia'],
    ['client_no_show', 'El cliente no asistió'],
    ['coach_no_show', 'El entrenador no asistió'],
    ['mutually_rescheduled', 'Acordamos reprogramarla'],
    ['technical_failure', 'No pudo realizarse por un problema técnico'],
  ]
  const submit = async (event: FormEvent) => {
    event.preventDefault()
    setBusy(true)
    try {
      await api(`/api/v1/bookings/${booking.id}/outcome`, {
        method: 'POST',
        body: JSON.stringify({
          outcome,
          note,
          circumstances: outcome === 'attended_with_issues' ? ['other'] : [],
        }),
      })
      toast.success('Resultado registrado. La otra parte tiene 48 horas para responder.')
      notifyFeedbackUpdated()
      await Promise.resolve(onSaved())
      onClose()
    } catch (error) {
      toast.error(error instanceof Error ? error.message : 'No se pudo registrar el resultado')
    } finally {
      setBusy(false)
    }
  }
  return (
    <div className="modal-backdrop">
      <form className="feedback-dialog outcome-dialog" role="dialog" aria-modal="true" aria-labelledby="outcome-title" onSubmit={submit}>
        <header>
          <h2 id="outcome-title">Confirmar asistencia</h2>
          <button type="button" className="icon-button" onClick={onClose} disabled={busy} aria-label="Cerrar">
            <X />
          </button>
        </header>
        <div className="outcome-options">
          {options.map(([value, label]) => (
            <label className={outcome === value ? 'active' : ''} key={value}>
              <input type="radio" name="outcome" value={value} checked={outcome === value} disabled={busy} onChange={() => setOutcome(value)} />
              <span>{label}</span>
              <Check />
            </label>
          ))}
        </div>
        <label className="feedback-comment">
          Detalle opcional
          <textarea value={note} onChange={(event) => setNote(event.target.value)} disabled={busy} maxLength={1200} rows={3} />
        </label>
        <Button type="submit" disabled={busy}>
          {busy ? <><LoaderCircle className="spin" aria-hidden="true" /> Guardando…</> : 'Confirmar resultado'}
        </Button>
      </form>
    </div>
  )
}

function CancellationDialog({ booking, onClose, onConfirm }: { booking: BookingRecord; onClose: () => void; onConfirm: (reason: string) => Promise<void> }) {
  const [reason, setReason] = useState('schedule_change')
  const [detail, setDetail] = useState('')
  const [busy, setBusy] = useState(false)
  const reasons = [
    ['schedule_change', 'Me ha surgido un cambio de agenda'],
    ['illness', 'Enfermedad o emergencia'],
    ['technical', 'Problema técnico o de desplazamiento'],
    ['other', 'Otro motivo'],
  ]
  const submit = async (event: FormEvent) => {
    event.preventDefault()
    const label = reasons.find(([value]) => value === reason)?.[1] || 'Otro motivo'
    setBusy(true)
    try {
      await onConfirm(`${label}${detail.trim() ? `: ${detail.trim()}` : ''}`)
      onClose()
    } finally {
      setBusy(false)
    }
  }
  return (
    <div className="modal-backdrop">
      <form className="feedback-dialog cancellation-dialog" role="dialog" aria-modal="true" aria-labelledby="cancellation-title" onSubmit={submit}>
        <header>
          <h2 id="cancellation-title">¿Seguro que quieres cancelar?</h2>
          <button type="button" className="icon-button" onClick={onClose} aria-label="Cerrar"><X /></button>
        </header>
        <p>Vas a cancelar la sesión del {new Date(booking.starts_at).toLocaleString('es-ES', { weekday: 'long', day: 'numeric', month: 'long', hour: '2-digit', minute: '2-digit' })}. Esta acción avisa a la otra persona y solo está disponible hasta 24 horas antes.</p>
        <div className="outcome-options">
          {reasons.map(([value, label]) => (
            <label className={reason === value ? 'active' : ''} key={value}>
              <input type="radio" name="cancellation_reason" value={value} checked={reason === value} onChange={() => setReason(value)} />
              <span>{label}</span>
              <Check />
            </label>
          ))}
        </div>
        <label className="feedback-comment">
          Añade contexto si hace falta
          <textarea value={detail} onChange={(event) => setDetail(event.target.value)} maxLength={350} rows={3} placeholder="La otra persona verá este mensaje." />
        </label>
        <div className="dialog-actions">
          <button type="button" className="text-button visible-text-button" onClick={onClose}>Mantener sesión</button>
          <Button type="submit" disabled={busy}>{busy && <LoaderCircle className="spin" />} Confirmar cancelación</Button>
        </div>
      </form>
    </div>
  )
}

function PublicVenue({ venue }: { venue: Venue }) {
  return <div className="public-venue"><strong>Centro de entrenamiento</strong>
    <p>{venue.address}</p>
    {venue.point && <PlaceMap point={venue.point} />}
  </div>
}

type OpenConversationProps = {
  targetUserId?: string | null
  targetRole: 'consumer' | 'coach'
  label?: string
  className?: string
  ariaLabel?: string
  onOpened?: () => void
}

function OpenConversationButtonBody({
  targetUserId,
  targetRole,
  label = 'Mensajes',
  className = 'login-button',
  ariaLabel,
  onOpened,
  goTo,
}: OpenConversationProps & { goTo: (dest: string) => void }) {
  const workspace = useContext(AccountWorkspaceContext)
  const [busy, setBusy] = useState(false)

  if (!targetUserId) return null

  const openChat = async () => {
    if (busy) return
    setBusy(true)
    try {
      const payload = targetRole === 'consumer' ? { consumer_id: targetUserId } : { coach_id: targetUserId }
      const conversation = await api<ConversationRecord>('/api/v1/conversations', {
        method: 'POST',
        body: JSON.stringify(payload),
      })
      if (workspace) {
        workspace.setConversations((current) => {
          const exists = current.some((item) => item.id === conversation.id)
          return exists
            ? current.map((item) => (item.id === conversation.id ? { ...item, ...conversation } : item))
            : [conversation, ...current]
        })
        void workspace.loadMessages()
      }
      const dest = `/mensajes?conversation=${encodeURIComponent(conversation.id)}`
      goTo(dest)
      onOpened?.()
    } catch (error) {
      toast.error(error instanceof Error ? error.message : 'No se pudo abrir la conversación')
    } finally {
      setBusy(false)
    }
  }

  return (
    <button
      type="button"
      className={className}
      disabled={busy}
      aria-label={ariaLabel || label}
      onClick={() => void openChat()}
    >
      {busy ? <LoaderCircle className="spin" aria-hidden="true" /> : <MessageCircle aria-hidden="true" />}
      {label && <span>{label}</span>}
    </button>
  )
}

function OpenConversationButtonInRouter(props: OpenConversationProps) {
  const navigate = useNavigate()
  const location = useLocation()
  return (
    <OpenConversationButtonBody
      {...props}
      goTo={(dest) => {
        const returnTo = `${location.pathname}${location.search}`
        const returnLabel = location.pathname.startsWith('/profesional')
          ? 'Volver al panel profesional'
          : location.pathname.startsWith('/reservas')
            ? 'Volver a mis sesiones'
            : location.pathname.startsWith('/entrenadores/')
              ? 'Volver al perfil'
              : location.pathname.startsWith('/admin')
                ? 'Volver a administración'
                : 'Volver'
        try {
          sessionStorage.setItem('cc-messages-return', JSON.stringify({ returnTo, returnLabel }))
        } catch { /* ignore storage errors */ }
        navigate(dest, { state: { returnTo, returnLabel } })
      }}
    />
  )
}

function OpenConversationButton(props: OpenConversationProps) {
  const inRouter = useInRouterContext()
  if (!props.targetUserId) return null
  if (inRouter) return <OpenConversationButtonInRouter {...props} />
  return <OpenConversationButtonBody {...props} goTo={(dest) => window.location.assign(dest)} />
}

function sessionStatusMeta(item: BookingRecord) {
  const label = sessionStatus(item)
  if (item.status === 'confirmed') return { label, tone: 'success' as const, Icon: CheckCircle2 }
  if (item.status === 'completed') return { label, tone: 'neutral' as const, Icon: CheckCircle2 }
  if (item.status === 'pending_payment' || item.status === 'awaiting_coach') {
    return { label, tone: 'warning' as const, Icon: Clock3 }
  }
  if (item.status === 'disputed') return { label, tone: 'warning' as const, Icon: AlertCircle }
  return { label, tone: 'danger' as const, Icon: XCircle }
}

export function BookingDetailsDialog({ booking, perspective, currentUserId, onClose, onSaved }: { booking: BookingRecord; perspective: 'coach' | 'consumer'; currentUserId?: string; onClose: () => void; onSaved?: () => void }) {
  const [activeOutcome, setActiveOutcome] = useState(false)
  const [activeReview, setActiveReview] = useState(false)
  const [rescheduleOpen, setRescheduleOpen] = useState(false)
  const [locationOpen, setLocationOpen] = useState(false)
  const location = booking.private_location
  const [address, setAddress] = useState(location?.address_line || '')
  const [locality, setLocality] = useState(location?.locality || '')
  const [point, setPoint] = useState<Point | undefined>(() => location?.latitude != null && location.longitude != null
    ? { latitude: location.latitude, longitude: location.longitude } : undefined)
  const [busy, setBusy] = useState(false)
  const startsAt = new Date(booking.starts_at)
  const endsAt = new Date(booking.ends_at)
  const duration = booking.coach_services?.duration_minutes || Math.round((endsAt.getTime() - startsAt.getTime()) / 60000)
  const counterpart = perspective === 'coach'
    ? booking.profiles?.display_name || 'Cliente CoachConnect'
    : booking.coach_profiles?.profiles?.display_name || 'Entrenador CoachConnect'
  const counterpartId = perspective === 'coach' ? booking.consumer_id : booking.coach_id
  const now = Date.now()
  const isPast = now >= endsAt.getTime()
  const isOngoing = !isPast && now >= startsAt.getTime()
  const period = isPast ? 'Sesión pasada' : isOngoing ? 'En curso' : 'Próxima sesión'
  const PeriodIcon = isPast ? History : isOngoing ? Clock3 : CalendarDays
  const periodTone = isPast ? 'neutral' : isOngoing ? 'info' : 'upcoming'
  const statusMeta = sessionStatusMeta(booking)
  const StatusIcon = statusMeta.Icon
  const canEditPlace = perspective === 'coach' && booking.status === 'confirmed' && startsAt.getTime() > now && booking.coach_services?.mode !== 'online'
  const ownReport = currentUserId ? booking.session_reports?.find((report) => report.author_id === currentUserId) : undefined
  const ownReview = currentUserId ? booking.reviews?.find((review) => review.author_id === currentUserId) : undefined
  const attended = ['attended', 'attended_with_issues', 'assumed_attended'].includes(booking.outcome_status || '') || ['attended', 'attended_with_issues'].includes(ownReport?.outcome || '')
  const needsOutcome = Boolean(currentUserId && booking.status === 'completed' && !booking.outcome_finalized_at && !ownReport)
  const canReview = Boolean(currentUserId && booking.status === 'completed' && attended && !ownReview)
  const saved = () => {
    onSaved?.()
    notifyFeedbackUpdated()
  }
  const ownId = perspective === 'coach' ? booking.coach_id : booking.consumer_id
  const pendingReschedule = booking.booking_reschedule_requests?.find((request) => request.status === 'pending')
  const canChange = booking.status === 'confirmed' && startsAt.getTime() - Date.now() >= 86400000
  const decideReschedule = async (decision: 'accept' | 'reject') => {
    if (!pendingReschedule) return
    setBusy(true)
    try {
      await api(`/api/v1/bookings/reschedule-requests/${pendingReschedule.id}/decision`, { method: 'POST', body: JSON.stringify({ decision }) })
      toast.success(decision === 'accept' ? 'Nuevo horario confirmado. Ambos recibiréis los detalles actualizados.' : 'Cambio rechazado. Se mantiene el horario original.')
      onClose()
    } catch (error) { toast.error(error instanceof Error ? error.message : 'No se pudo responder') }
    finally { setBusy(false) }
  }
  const proposeReschedule = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    const form = new FormData(event.currentTarget)
    const value = String(form.get('starts_at') || '')
    if (!value) return
    setBusy(true)
    try {
      await api(`/api/v1/bookings/${booking.id}/reschedule-requests`, { method: 'POST', body: JSON.stringify({ starts_at: new Date(value).toISOString(), reason: form.get('reason') }) })
      toast.success('Propuesta enviada. El horario solo cambiará si la otra persona la acepta.')
      onClose()
    } catch (error) { toast.error(error instanceof Error ? error.message : 'No se pudo proponer el cambio') }
    finally { setBusy(false) }
  }
  const saveLocation = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    const form = new FormData(event.currentTarget)
    setBusy(true)
    try {
      await api(`/api/v1/bookings/${booking.id}/location`, { method: 'PUT', body: JSON.stringify({ ...Object.fromEntries(form), latitude: point?.latitude ?? null, longitude: point?.longitude ?? null }) })
      onSaved?.()
      toast.success('Lugar actualizado. El cliente recibirá la dirección.')
      onClose()
    } catch (error) { toast.error(error instanceof Error ? error.message : 'No se pudo guardar la ubicación') }
    finally { setBusy(false) }
  }
  const calendarStamp = (date: Date) => date.toISOString().replace(/[-:]/g, '').replace(/\.\d{3}/, '')
  const calendarUrl = `https://calendar.google.com/calendar/render?${new URLSearchParams({
    action: 'TEMPLATE', text: booking.coach_services?.name || 'Entrenamiento CoachConnect',
    dates: `${calendarStamp(startsAt)}/${calendarStamp(endsAt)}`,
    details: booking.video_url || `${window.location.origin}/reservas`,
    location: booking.private_location ? `${booking.private_location.address_line}, ${booking.private_location.locality}` : booking.coach_services?.public_area_label || '',
  }).toString()}`
  return <div className="modal-backdrop" onMouseDown={(event) => { if (event.target === event.currentTarget && !activeOutcome && !activeReview) onClose() }}>
    <section className="booking-detail-dialog" role="dialog" aria-modal="true" aria-labelledby="booking-detail-title">
      <header>
        <div>
          <div className="booking-state-badges">
            <span className={`booking-state-pill tone-${periodTone}`}>
              <PeriodIcon aria-hidden="true" /> {period}
            </span>
            <span className={`booking-state-pill tone-${statusMeta.tone}`}>
              <StatusIcon aria-hidden="true" /> {statusMeta.label}
            </span>
          </div>
          <h2 id="booking-detail-title">{booking.coach_services?.name || 'Sesión de entrenamiento'}</h2>
        </div>
        <button type="button" className="icon-button" onClick={onClose} aria-label="Cerrar"><X /></button>
      </header>
      {booking.coach_services?.cover_url && <img className="session-cover" width="640" height="240" src={booking.coach_services.cover_url} alt="" />}
      <div className="booking-detail-lead">
        <CalendarDays aria-hidden="true" />
        <div><strong>{startsAt.toLocaleDateString('es-ES', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' })}</strong><span>{startsAt.toLocaleTimeString('es-ES', { hour: '2-digit', minute: '2-digit' })}–{endsAt.toLocaleTimeString('es-ES', { hour: '2-digit', minute: '2-digit' })}</span></div>
      </div>
      <dl className="booking-detail-grid">
        <div><dt><UserRound aria-hidden="true" /> {perspective === 'coach' ? 'Cliente' : 'Entrenador'}</dt><dd>{counterpart}</dd></div>
        <div><dt><Clock3 aria-hidden="true" /> Duración</dt><dd>{duration} minutos</dd></div>
        <div><dt><CreditCard aria-hidden="true" /> Importe</dt><dd>{booking.amount_cents ? `${(booking.amount_cents / 100).toLocaleString('es-ES', { minimumFractionDigits: 2 })} €` : 'Incluida en bono o plan'}</dd></div>
        {perspective === 'consumer' && Boolean(booking.payments?.promo_credit_cents) && <div><dt>Saldo aplicado</dt><dd>{euroPrice.format((booking.payments?.promo_credit_cents || 0) / 100)}</dd></div>}
        {perspective === 'coach' && Boolean(booking.payments?.coach_commission_credit_cents) && <div><dt>Crédito en comisión</dt><dd>-{euroPrice.format((booking.payments?.coach_commission_credit_cents || 0) / 100)}</dd></div>}
        <div><dt><Video aria-hidden="true" /> Modalidad</dt><dd>{booking.coach_services?.mode || booking.meeting_provider || 'Según el servicio'}</dd></div>
      </dl>
      <div className="booking-training-detail">
        <h3>Detalles del entrenamiento</h3>
        <p>{booking.notes || booking.coach_services?.description || 'No hay indicaciones adicionales para esta sesión.'}</p>
      </div>
      {booking.coach_services?.mode !== 'online' && (
        <div className="booking-training-detail booking-location-detail">
          <div className="booking-location-head">
            <h3>{booking.private_location ? 'Lugar confirmado' : 'Ubicación'}</h3>
            {canEditPlace && !locationOpen && (
              <button type="button" className="login-button booking-location-edit-btn" onClick={() => {
                setLocationOpen(true)
                setRescheduleOpen(false)
              }}><MapPin aria-hidden="true" /> {location ? 'Editar lugar' : 'Confirmar lugar'}</button>
            )}
          </div>
          {booking.private_location ? (
            <>
              <p><MapPin aria-hidden="true" /> <strong>{booking.private_location.address_line}, {booking.private_location.locality}{booking.private_location.postal_code ? `, ${booking.private_location.postal_code}` : ''}</strong></p>
              {booking.private_location.instructions && <small>{booking.private_location.instructions}</small>}
            </>
          ) : (
            <p><MapPin aria-hidden="true" /> {booking.coach_services?.public_area_label || 'La dirección exacta se acordará antes de la sesión.'}</p>
          )}
          {location && !locationOpen && (
            <div className="session-directions">
              {location.latitude != null && location.longitude != null && <PlaceMap point={{ latitude: location.latitude, longitude: location.longitude }} />}
              <a target="_blank" rel="noreferrer" href={'https://www.google.com/maps/search/?api=1&query=' + encodeURIComponent(
                location.latitude != null && location.longitude != null ? location.latitude + ',' + location.longitude : location.address_line + ', ' + location.locality
              )}>Cómo llegar</a>
            </div>
          )}
        </div>
      )}
      {pendingReschedule && <div className="reschedule-status"><CalendarDays aria-hidden="true" /><span><strong>{pendingReschedule.proposed_by === ownId ? 'Esperando respuesta a tu propuesta' : 'Te han propuesto un nuevo horario'}</strong><small>{new Date(pendingReschedule.proposed_starts_at).toLocaleString('es-ES', { weekday: 'long', day: 'numeric', month: 'long', hour: '2-digit', minute: '2-digit' })}{pendingReschedule.reason ? `. ${pendingReschedule.reason}` : ''}</small></span>{pendingReschedule.proposed_by !== ownId && <div><button type="button" className="text-button visible-text-button" disabled={busy} onClick={() => decideReschedule('reject')}>Rechazar</button><Button type="button" disabled={busy} onClick={() => decideReschedule('accept')}>Aceptar</Button></div>}</div>}
      {rescheduleOpen && !pendingReschedule && <form className="inline-booking-form" onSubmit={proposeReschedule}><label>Nueva fecha y hora<input name="starts_at" type="datetime-local" required min={new Date(Date.now() + 86400000).toISOString().slice(0, 16)} /></label><label>Motivo o contexto<input name="reason" maxLength={500} placeholder="Opcional" /></label><div><button type="button" className="text-button visible-text-button" onClick={() => setRescheduleOpen(false)}>Cerrar</button><Button type="submit" disabled={busy}>Enviar propuesta</Button></div></form>}
      {locationOpen && canEditPlace && <form className="inline-booking-form" onSubmit={saveLocation}>
        <PlaceField exact required name="address_line" label="Dirección exacta" value={address} onChange={(value, place) => {
          setAddress(value)
          setPoint(place?.point)
          if (place) setLocality(place.value)
        }} />
        <label>Localidad<input name="locality" required minLength={2} maxLength={120} value={locality} onChange={e => setLocality(e.target.value)} /></label>
        <label>Código postal<input name="postal_code" maxLength={20} defaultValue={location?.postal_code || ''} /></label>
        <label className="wide">Indicaciones<textarea name="instructions" maxLength={1000} rows={2} defaultValue={location?.instructions || ''} /></label>
        {point && <PlaceMap point={point} onChange={setPoint} />}
        <div><button type="button" className="text-button visible-text-button" onClick={() => setLocationOpen(false)}>Cerrar</button>
          <Button type="submit" disabled={busy}>Guardar lugar</Button></div>
      </form>}
      {(booking.status === 'disputed' || Boolean(booking.session_reports?.some((report) => report.outcome !== 'attended'))) && (
        <div className="booking-dispute-banner" role="status">
          <div className="booking-dispute-banner-copy">
            <AlertCircle aria-hidden="true" />
            <span>
              <strong>{booking.status === 'disputed' ? 'Sesión en disputa' : 'Incidencia registrada en esta sesión'}</strong>
              <small>
                {booking.status === 'disputed'
                  ? 'Revisa ambas versiones, habla en el hilo de resolución y acuerda una salida definitiva.'
                  : 'Consulta el estado de la incidencia y la respuesta de la otra parte.'}
              </small>
            </span>
          </div>
          <Link
            className="button button-primary button-sm"
            to={perspective === 'coach'
              ? `/profesional?tab=incidents&dispute=${encodeURIComponent(booking.id)}`
              : `/cuenta/incidencias?dispute=${encodeURIComponent(booking.id)}`}
            onClick={onClose}
          >
            Ir a la disputa <ArrowRight aria-hidden="true" />
          </Link>
        </div>
      )}
      <footer>
        <div>{booking.video_url ? <a className="button button-primary button-md" href={booking.video_url} target="_blank" rel="noreferrer"><Video aria-hidden="true" /> Entrar a la videollamada</a> : booking.coach_services?.mode === 'online' ? <span><ShieldCheck aria-hidden="true" /> El enlace aparecerá aquí cuando esté preparado.</span> : null}</div>
        <div className="booking-detail-actions">
          {(needsOutcome || canReview || ownReview) && <>
            {needsOutcome && <Button size="sm" onClick={() => setActiveOutcome(true)}>Confirmar resultado</Button>}
            {canReview && <Button size="sm" variant="outline" onClick={() => setActiveReview(true)}>Valorar {perspective === 'coach' ? 'al cliente' : 'al entrenador'}</Button>}
            {ownReview && <span className="locked-action"><Check aria-hidden="true" /> Valoración guardada</span>}
          </>}
          <OpenConversationButton
            targetUserId={counterpartId}
            targetRole={perspective === 'coach' ? 'consumer' : 'coach'}
            label="Mensajes"
            onOpened={onClose}
          />
          {perspective === 'coach' && booking.service_id && <Link className="login-button" to={`/profesional?tab=services&edit=${encodeURIComponent(booking.service_id)}`}>
            <Pencil aria-hidden="true" /> Editar entrenamiento
          </Link>}
          <a className="login-button" href={calendarUrl} target="_blank" rel="noreferrer"><CalendarDays aria-hidden="true" /> Añadir a Calendar</a>
          {canChange && !pendingReschedule && <button type="button" className="login-button" onClick={() => { setRescheduleOpen((value) => !value); setLocationOpen(false) }}><Clock3 aria-hidden="true" /> Proponer cambio</button>}
        </div>
      </footer>
      {activeOutcome && <OutcomeDialog booking={booking} onClose={() => setActiveOutcome(false)} onSaved={saved} />}
      {activeReview && <ReviewDialog booking={booking} isCoach={perspective === 'coach'} onClose={() => setActiveReview(false)} onSaved={saved} />}
    </section>
  </div>
}

const sessionTime = (iso: string) => new Date(iso).toLocaleTimeString('es-ES', { hour: '2-digit', minute: '2-digit' })
const sessionStatus = (item: BookingRecord) => {
  if (item.status === 'pending_payment') {
    if (item.request_expires_at) return 'Pendiente de aprobación'
    if (item.verifyingPayment) return 'Verificando el pago'
  }
  return sessionStates[item.status] ?? item.status
}

const sessionStates: Record<string, string> = {
  pending_payment: 'Pago pendiente', awaiting_coach: 'Pendiente de aprobación', confirmed: 'Confirmada',
  completed: 'Completada', cancelled: 'Cancelada', disputed: 'En revisión', refunded: 'Reembolsada', no_show: 'No asistió',
}

export type CalendarExceptionRecord = {
  id: string
  starts_at: string
  ends_at: string
  available: boolean
  label?: string | null
}

type AgendaEntry =
  | { kind: 'booking'; starts_at: string; ends_at: string; booking: BookingRecord }
  | { kind: 'exception'; starts_at: string; ends_at: string; exception: CalendarExceptionRecord }

export function SessionCalendar({
  bookings,
  perspective,
  onSelect,
  exceptions = [],
  view: controlledView,
  onViewChange,
  anchor: controlledAnchor,
  onAnchorChange,
  loading = false,
  error,
}: {
  bookings: BookingRecord[]
  perspective: 'coach' | 'consumer'
  onSelect: (booking: BookingRecord) => void
  exceptions?: CalendarExceptionRecord[]
  view?: CalendarView
  onViewChange?: (view: CalendarView) => void
  anchor?: Date
  onAnchorChange?: (anchor: Date) => void
  loading?: boolean
  error?: string
}) {
  const [internalView, setInternalView] = useState<CalendarView>('week')
  const [internalAnchor, setInternalAnchor] = useState(() => startOfDay(new Date()))
  const view = controlledView ?? internalView
  const anchor = controlledAnchor ?? internalAnchor
  const setView = onViewChange ?? setInternalView
  const setAnchor = onAnchorChange ?? setInternalAnchor
  const days = calendarDaysFor(view, anchor)
  const today = new Date().toDateString()
  const byDay = new Map<string, AgendaEntry[]>()
  const entries: AgendaEntry[] = [
    ...bookings.map((booking): AgendaEntry => ({ kind: 'booking', starts_at: booking.starts_at, ends_at: booking.ends_at, booking })),
    ...exceptions.map((exception): AgendaEntry => ({ kind: 'exception', starts_at: exception.starts_at, ends_at: exception.ends_at, exception })),
  ].sort((a, b) => Date.parse(a.starts_at) - Date.parse(b.starts_at))
  for (const entry of entries) {
    const key = new Date(entry.starts_at).toDateString()
    if (!byDay.has(key)) byDay.set(key, [])
    byDay.get(key)!.push(entry)
  }
  const move = (direction: number) => setAnchor(view === 'month'
    ? addMonths(anchor, direction) : addDays(anchor, direction * (view === 'week' ? 7 : 1)))
  const openDay = (date: Date) => { setAnchor(date); setView('day') }
  const title = view === 'week'
    ? new Intl.DateTimeFormat('es-ES', { day: 'numeric', month: 'short', year: 'numeric' }).formatRange(days[0], days[6])
    : anchor.toLocaleDateString('es-ES', { day: view === 'day' ? 'numeric' : undefined, month: 'long', year: 'numeric' })
  const period = days.map(date => ({ date, items: byDay.get(date.toDateString()) ?? [] }))
  const hasSessions = period.some(day => day.items.length)
  return <section className="session-agenda" aria-label="Calendario de sesiones">
    <header>
      <h3 aria-live="polite">{title}</h3>
      <div className="calendar-controls">
        <button type="button" aria-label="Periodo anterior" onClick={() => move(-1)}><ChevronLeft /></button>
        <button type="button" onClick={() => setAnchor(startOfDay(new Date()))}>Hoy</button>
        <button type="button" aria-label="Periodo siguiente" onClick={() => move(1)}><ChevronRight /></button>
      </div>
      <div className="calendar-view-tabs" role="group" aria-label="Visualización del calendario">
        {([['day', 'Día'], ['week', 'Semana'], ['month', 'Mes']] as const).map(([key, label]) =>
          <button type="button" key={key} className={view === key ? 'active' : ''} aria-pressed={view === key} onClick={() => setView(key)}>{label}</button>)}
      </div>
    </header>
    {error && <p className="form-error agenda-error" role="alert">{error}</p>}
    {loading ? <LoadingBlock label="Cargando el calendario" /> : <>
      <div className={`agenda-grid agenda-${view}${hasSessions ? " populated" : ""}`}>
        {period.map(({ date, items }) => {
          const label = date.toLocaleDateString('es-ES', { weekday: 'long', day: 'numeric', month: 'long' })
          const bookingsCount = items.filter(entry => entry.kind === 'booking').length
          const exceptionsCount = items.length - bookingsCount
          const daySummary = exceptionsCount === 0
            ? (bookingsCount === 1 ? '1 sesión' : `${bookingsCount} sesiones`)
            : bookingsCount === 0
              ? (exceptionsCount === 1 ? '1 excepción' : `${exceptionsCount} excepciones`)
              : `${bookingsCount === 1 ? '1 sesión' : `${bookingsCount} sesiones`}, ${exceptionsCount === 1 ? '1 excepción' : `${exceptionsCount} excepciones`}`
          return <article key={date.getTime()} className={view === 'month' && date.getMonth() !== anchor.getMonth() ? 'adjacent' : ''}>
            <button className="agenda-date" type="button" onClick={() => openDay(date)}
              aria-current={date.toDateString() === today ? 'date' : undefined}
              aria-label={`${label}, ${daySummary}`}>
              <span>{date.toLocaleDateString('es-ES', { weekday: 'short' }).replace('.', '')}</span>
              <strong>{date.getDate()}</strong>
              <i aria-hidden="true">{items.length || ''}</i>
            </button>
            <div className="agenda-events" data-day={label}>
              {items.slice(0, view === 'day' ? undefined : 3).map(entry => {
                const time = sessionTime(entry.starts_at)
                if (entry.kind === 'exception') {
                  const item = entry.exception
                  const titleText = item.label || (item.available ? 'Disponibilidad puntual' : 'Bloqueo')
                  return <div className="agenda-entry agenda-exception" key={`exc-${item.id}`}
                    data-exception={item.available ? 'available' : 'blocked'}>
                    <time dateTime={item.starts_at}>{time}<span> – {sessionTime(item.ends_at)}</span></time>
                    <strong>{titleText}</strong>
                    <small>{item.available ? 'Disponible extra' : 'No disponible'}</small>
                  </div>
                }
                const item = entry.booking
                const name = item.coach_services?.name || 'Sesión'
                const person = perspective === 'coach' ? item.profiles?.display_name || 'Cliente' : item.coach_profiles?.profiles?.display_name || 'Entrenador'
                const status = sessionStatus(item)
                return <button type="button" className="agenda-entry" key={item.id} data-status={item.status} onClick={() => onSelect(item)}
                  aria-label={`Ver detalles de ${name} con ${person}, ${label}, ${time}, ${status}`}>
                  <time dateTime={item.starts_at}>{time}<span> – {sessionTime(item.ends_at)}</span></time>
                  <strong>{name}</strong><span>{person}</span><small>{status}</small>
                </button>
              })}
              {view !== 'day' && items.length > 3 && <button className="agenda-more" type="button" onClick={() => openDay(date)}
                aria-label={`Ver las ${items.length} entradas del ${label}`}>+{items.length - 3} más</button>}
              {!items.length && <span className="sr-only">Sin sesiones</span>}
            </div>
          </article>
        })}
      </div>
      {!hasSessions && <p className="agenda-empty">No tienes sesiones en este periodo.</p>}
    </>}
  </section>
}

function ProfileAvatar({ profile, className = '' }: { profile: Pick<Profile, 'display_name' | 'avatar_url'>; className?: string }) {
  const safeName = (profile.display_name || '').trim()
  const initials = (safeName || 'CC').slice(0, 2).toUpperCase()
  return <span className={`account-avatar ${className}`}>{profile.avatar_url ? <img src={profile.avatar_url} alt={safeName ? `Foto de ${safeName}` : 'Avatar de usuario'} /> : initials}</span>
}

function ReadonlyAccountEmail({ email }: { email?: string | null }) {
  return <div className="profile-readonly-field"><span>Correo de la cuenta</span><strong>{email || 'Correo no disponible'}</strong><small>El correo de acceso no se puede editar desde aquí.</small></div>
}

export type AccountSection =
  | 'profile'
  | 'settings'
  | 'progress'
  | 'rewards'
  | 'stats'
  | 'referrals'
  | 'together'
  | 'voting'
  | 'trainings'
  | 'messages'
  | 'notifications'
  | 'professional'

export type AccountSettingsTab = 'perfil' | 'notificaciones' | 'privacidad' | 'seguridad' | 'feedback' | 'incidencias'

function normalizeAccountSection(active: AccountSection): 'trainings' | 'messages' | 'progress' | 'together' | 'settings' | 'notifications' | 'professional' {
  if (active === 'rewards' || active === 'stats' || active === 'referrals' || active === 'voting') return 'progress'
  if (active === 'profile') return 'settings'
  return active
}

export function AccountNavigation({
  active,
  profile,
  pendingFeedbackCount = 0,
  onPrefetch,
}: {
  active: AccountSection
  profile?: Profile | null
  pendingFeedbackCount?: number
  onPrefetch?: (section: AccountSection) => void
}) {
  const normalized = normalizeAccountSection(active)
  const mainLinks = [
    { key: 'trainings', label: 'Mi entrenamiento', to: '/reservas', icon: Dumbbell, badge: pendingFeedbackCount > 0 ? pendingFeedbackCount : undefined },
    { key: 'messages', label: 'Mis mensajes', to: '/mensajes', icon: MessageCircle },
    { key: 'progress', label: 'Mi progreso', to: '/cuenta/recompensas', icon: Award },
    { key: 'together', label: 'Together', to: '/cuenta/together', icon: Users },
  ] as const

  return (
    <aside className="account-sidebar">
      {profile && (
        <div className="account-sidebar-user">
          <ProfileAvatar profile={profile} className="account-sidebar-avatar" />
          <div>
            <strong>{profile.display_name}</strong>
            <span>{profile.city || 'Espacio personal'}</span>
          </div>
        </div>
      )}
      <nav className={`account-sidebar-nav account-tabs-${normalized}`} aria-label="Secciones de tu cuenta">
        <div className="account-sidebar-group">
          {mainLinks.map((link) => {
            const Icon = link.icon
            const isCurrent = normalized === link.key
            return (
              <Link
                key={link.key}
                className={isCurrent ? 'active' : undefined}
                aria-current={isCurrent ? 'page' : undefined}
                to={link.to}
                onMouseEnter={() => onPrefetch?.(link.key)}
                onFocus={() => onPrefetch?.(link.key)}
              >
                <Icon aria-hidden="true" />
                <span className="account-sidebar-label">{link.label}</span>
                {'badge' in link && link.badge !== undefined && (
                  <small className="account-sidebar-badge is-attention" aria-label={`${link.badge} pendientes`}>
                    {link.badge}
                  </small>
                )}
              </Link>
            )
          })}
        </div>

        <div className="account-sidebar-group account-sidebar-group-separated">
          <p className="account-sidebar-group-label" aria-hidden="true">Cuenta</p>
          <Link
            className={normalized === 'settings' ? 'active' : undefined}
            aria-current={normalized === 'settings' ? 'page' : undefined}
            to="/cuenta"
            onMouseEnter={() => onPrefetch?.('settings')}
            onFocus={() => onPrefetch?.('settings')}
          >
            <Settings aria-hidden="true" />
            <span className="account-sidebar-label">Ajustes de cuenta</span>
          </Link>
        </div>

        <div className="account-sidebar-group account-sidebar-group-separated account-sidebar-switcher">
          <Link
            className="workspace-switch-link"
            to="/profesional"
            onMouseEnter={() => onPrefetch?.('professional')}
            onFocus={() => onPrefetch?.('professional')}
          >
            <Zap aria-hidden="true" />
            <span className="account-sidebar-label">Área profesional</span>
            <ArrowRight className="workspace-switch-arrow" aria-hidden="true" />
          </Link>
          {profile?.admin_enabled && (
            <Link className="workspace-switch-link" to="/admin">
              <ShieldCheck aria-hidden="true" />
              <span className="account-sidebar-label">Administración</span>
              <ArrowRight className="workspace-switch-arrow" aria-hidden="true" />
            </Link>
          )}
        </div>
      </nav>
    </aside>
  )
}

type AccountWorkspaceContextValue = {
  inShell: true
  profile: Profile | null
  profileReady: boolean
  setProfile: Dispatch<SetStateAction<Profile | null>>
  refreshProfile: () => Promise<Profile | null>
  prefetchSection: (section: AccountSection) => void
  warmAllSections: () => void
  pendingFeedback: PendingFeedbackItem[]
  bookings: BookingRecord[]
  setBookings: Dispatch<SetStateAction<BookingRecord[]>>
  packages: any[]
  trainingsReady: boolean
  loadTrainings: (options?: { force?: boolean }) => Promise<void>
  loadFeedbackSummary: (options?: { force?: boolean }) => Promise<void>
  conversations: ConversationRecord[]
  setConversations: Dispatch<SetStateAction<ConversationRecord[]>>
  blockedUsers: BlockedUserRecord[]
  setBlockedUsers: Dispatch<SetStateAction<BlockedUserRecord[]>>
  messagesReady: boolean
  messagesError: string
  setMessagesError: Dispatch<SetStateAction<string>>
  loadMessages: () => Promise<void>
  messagesByConversation: Record<string, ChatMessage[]>
  setMessagesForConversation: (conversationId: string, updater: (current: ChatMessage[]) => ChatMessage[]) => void
  loadConversationMessages: (conversationId: string, options?: { force?: boolean }) => Promise<void>
  notifications: any[]
  setNotifications: Dispatch<SetStateAction<any[]>>
  notificationsReady: boolean
  notificationsError: string
  loadNotifications: () => Promise<void>
  notificationPreferences: NotificationPreference[]
  setNotificationPreferences: Dispatch<SetStateAction<NotificationPreference[]>>
  connectedIntegrations: ConnectedIntegration[]
  setConnectedIntegrations: Dispatch<SetStateAction<ConnectedIntegration[]>>
  loadCommunicationSettings: () => Promise<void>
  proOverview: ProfessionalOverviewData | null
  setProOverview: Dispatch<SetStateAction<ProfessionalOverviewData | null>>
  proReady: boolean
  loadProOverview: () => Promise<void>
  proTabs: ProTabsStore
}

const AccountWorkspaceContext = createContext<AccountWorkspaceContextValue | null>(null)

function accountSectionForPath(pathname: string): AccountSection {
  if (pathname.startsWith('/cuenta/recompensas')) return 'rewards'
  if (pathname.startsWith('/cuenta/estadisticas')) return 'stats'
  if (pathname.startsWith('/cuenta/invitaciones')) return 'referrals'
  if (pathname.startsWith('/cuenta/votaciones')) return 'voting'
  if (pathname.startsWith('/cuenta/progreso')) return 'progress'
  if (pathname.startsWith('/cuenta/together')) return 'together'
  if (pathname.startsWith('/reservas')) return 'trainings'
  if (pathname.startsWith('/mensajes')) return 'messages'
  if (pathname.startsWith('/notificaciones')) return 'notifications'
  if (pathname.startsWith('/profesional')) return 'professional'
  return 'settings'
}

function AccountWorkspaceProvider({ children }: { children: ReactNode }) {
  const { user } = useAuth()
  const userId = user?.id ?? null
  const [profile, setProfile] = useState<Profile | null>(null)
  const [profileLoadedFor, setProfileLoadedFor] = useState<string | null>(null)
  const [pendingFeedback, setPendingFeedback] = useState<PendingFeedbackItem[]>([])
  const [bookings, setBookings] = useState<BookingRecord[]>([])
  const [packages, setPackages] = useState<any[]>([])
  const [trainingsLoadedFor, setTrainingsLoadedFor] = useState<string | null>(null)
  const [conversations, setConversations] = useState<ConversationRecord[]>([])
  const [blockedUsers, setBlockedUsers] = useState<BlockedUserRecord[]>([])
  const [messagesLoadedFor, setMessagesLoadedFor] = useState<string | null>(null)
  const [messagesError, setMessagesError] = useState('')
  const [messagesByConversation, setMessagesByConversation] = useState<Record<string, ChatMessage[]>>({})
  const [notifications, setNotifications] = useState<any[]>([])
  const [notificationsLoadedFor, setNotificationsLoadedFor] = useState<string | null>(null)
  const [notificationsError, setNotificationsError] = useState('')
  const [notificationPreferences, setNotificationPreferences] = useState<NotificationPreference[]>([])
  const [connectedIntegrations, setConnectedIntegrations] = useState<ConnectedIntegration[]>([])
  const [proOverview, setProOverview] = useState<ProfessionalOverviewData | null>(null)
  const [proLoadedFor, setProLoadedFor] = useState<string | null>(null)
  const proTabs = useProTabsStore(userId)
  const activeUserRef = useRef<string | null>(userId)
  const inFlightRef = useRef<Record<string, Promise<unknown> | undefined>>({})
  const fetchedAtRef = useRef<Record<string, number>>({})
  activeUserRef.current = userId

  const runDeduplicated = useCallback(<T,>(key: string, task: () => Promise<T>, options?: { force?: boolean; staleMs?: number }): Promise<T | undefined> => {
    const existing = inFlightRef.current[key] as Promise<T> | undefined
    if (existing) return existing
    const staleMs = options?.staleMs ?? 10000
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
  }, [])

  useEffect(() => {
    clearClientRewardsCache()
    clearClientStatsCache()
    clearCommunityVotingCache()
    clearReferralCache()
    clearTogetherCache()
    inFlightRef.current = {}
    fetchedAtRef.current = {}
    setProfile(null)
    setProfileLoadedFor(null)
    setPendingFeedback([])
    setBookings([])
    setPackages([])
    setTrainingsLoadedFor(null)
    setConversations([])
    setBlockedUsers([])
    setMessagesLoadedFor(null)
    setMessagesError('')
    setMessagesByConversation({})
    setNotifications([])
    setNotificationsLoadedFor(null)
    setNotificationsError('')
    setNotificationPreferences([])
    setConnectedIntegrations([])
    setProOverview(null)
    setProLoadedFor(null)
    if (!userId) return
    let current = true
    void runDeduplicated(
      `profile:${userId}`,
      () => api<Profile>('/api/v1/me', { cache: 'no-store' }).catch(() => null),
      { force: true },
    ).then((nextProfile) => {
      if (!current) return
      setProfile(nextProfile ?? null)
      setProfileLoadedFor(userId)
    })
    return () => { current = false }
  }, [userId, runDeduplicated])

  const refreshProfile = useCallback(async () => {
    if (!userId) return null
    const next = await runDeduplicated(
      `profile:${userId}`,
      async () => {
        const nextProfile = await api<Profile>('/api/v1/me', { cache: 'no-store' }).catch(() => null)
        if (activeUserRef.current !== userId) return null
        setProfile(nextProfile)
        setProfileLoadedFor(userId)
        return nextProfile
      },
      { force: true },
    )
    return next ?? null
  }, [userId, runDeduplicated])

  const loadFeedbackSummary = useCallback(async (options?: { force?: boolean }) => {
    if (!userId) return
    await runDeduplicated(`feedback:${userId}`, async () => {
      try {
        const feedback = await api<PendingFeedbackResponse>('/api/v1/feedback/pending?perspective=consumer')
        if (activeUserRef.current !== userId) return
        setPendingFeedback(feedback.items)
      } catch {
        return
      }
    }, options)
  }, [userId, runDeduplicated])

  const loadTrainings = useCallback(async (options?: { force?: boolean }) => {
    if (!userId) return
    await runDeduplicated(`trainings:${userId}`, async () => {
      const [nextRemote, nextPackages] = await Promise.all([
        api<BookingRecord[]>('/api/v1/bookings?perspective=consumer').catch(() => []),
        api<any[]>('/api/v1/packages').catch(() => []),
      ])
      if (activeUserRef.current !== userId) return
      setBookings(nextRemote)
      setPackages(nextPackages)
      setTrainingsLoadedFor(userId)
      void loadFeedbackSummary(options)
    }, options)
  }, [userId, loadFeedbackSummary, runDeduplicated])

  const setMessagesForConversation = useCallback(
    (conversationId: string, updater: (current: ChatMessage[]) => ChatMessage[]) => {
      setMessagesByConversation((current) => ({
        ...current,
        [conversationId]: updater(current[conversationId] ?? []),
      }))
    },
    [],
  )

  const loadConversationMessages = useCallback(async (conversationId: string, options?: { force?: boolean }) => {
    if (!userId || !conversationId) return
    await runDeduplicated(`conversation-messages:${userId}:${conversationId}`, async () => {
      try {
        const rows = await api<ChatMessage[]>(`/api/v1/conversations/${conversationId}/messages`)
        if (activeUserRef.current !== userId) return
        setMessagesByConversation((current) => ({ ...current, [conversationId]: mergeHistory(current[conversationId] ?? [], rows) }))
        setMessagesError('')
      } catch (error) {
        if (activeUserRef.current !== userId) return
        setMessagesError(error instanceof Error ? error.message : 'No se pudieron cargar los mensajes')
      }
    }, options)
  }, [userId, runDeduplicated])

  const loadMessages = useCallback(async () => {
    if (!userId) return
    await runDeduplicated(`messages:${userId}`, async () => {
      try {
        const [rows, blocks] = await Promise.all([
          api<ConversationRecord[]>('/api/v1/conversations'),
          api<BlockedUserRecord[]>('/api/v1/blocks'),
        ])
        if (activeUserRef.current !== userId) return
        setConversations(rows)
        setBlockedUsers(blocks)
        setMessagesError('')
        if (rows[0]?.id) void loadConversationMessages(rows[0].id)
      } catch (error) {
        if (activeUserRef.current !== userId) return
        setMessagesError(error instanceof Error ? error.message : 'No se pudieron cargar las conversaciones')
      } finally {
        if (activeUserRef.current === userId) setMessagesLoadedFor(userId)
      }
    })
  }, [userId, runDeduplicated, loadConversationMessages])

  const loadNotifications = useCallback(async () => {
    if (!userId) return
    await runDeduplicated(`notifications:${userId}`, async () => {
      try {
        const rows = await api<any[]>('/api/v1/notifications')
        if (activeUserRef.current !== userId) return
        setNotifications(rows)
        setNotificationsError('')
      } catch (error) {
        if (activeUserRef.current !== userId) return
        setNotificationsError(error instanceof Error ? error.message : 'No se pudieron cargar las notificaciones')
      } finally {
        if (activeUserRef.current === userId) setNotificationsLoadedFor(userId)
      }
    })
  }, [userId, runDeduplicated])

  const loadCommunicationSettings = useCallback(async () => {
    if (!userId) return
    await runDeduplicated(`comms:${userId}`, async () => {
      try {
        const [nextPreferences, integrations] = await Promise.all([
          api<NotificationPreference[]>('/api/v1/notification-preferences'),
          api<{ providers: ConnectedIntegration[] }>('/api/v1/integrations'),
        ])
        if (activeUserRef.current !== userId) return
        setNotificationPreferences(nextPreferences)
        setConnectedIntegrations(integrations.providers)
      } catch {
        return
      }
    })
  }, [userId, runDeduplicated])

  const { loadRequests: loadProRequests, loadReviews: loadProReviews, loadRecognition: loadProRecognition } = proTabs
  const loadProOverview = useCallback(async () => {
    if (!userId) return
    await runDeduplicated(`pro:${userId}`, async () => {
      const [coachProfile, services, coachBookings] = await Promise.all([
        api<CoachProfileRecord & { availability_rules?: any[]; stripe_account_id?: string | null }>('/api/v1/coach/profile').catch(() => null),
        api<CoachServiceRecord[]>('/api/v1/coach/services').catch(() => []),
        api<BookingRecord[]>('/api/v1/bookings?perspective=coach').catch(() => []),
      ])
      if (activeUserRef.current !== userId) return
      if (coachProfile?.user_id) {
        await Promise.all([
          loadProRequests(),
          loadProReviews(),
          loadProRecognition(),
          loadNotifications(),
        ])
      }
      if (activeUserRef.current !== userId) return
      setProOverview({ coachProfile, services, bookings: coachBookings })
      setProLoadedFor(userId)
    })
  }, [userId, runDeduplicated, loadProRequests, loadProReviews, loadProRecognition, loadNotifications])

  const prefetchSection = useCallback((section: AccountSection) => {
    if (!userId) return
    if (section === 'profile' || section === 'settings') {
      void prefetchSelfSocialPreview(userId).catch(() => undefined)
      void prefetchOwnOperationalPreview(userId).catch(() => undefined)
      void loadCommunicationSettings()
      void prefetchMyFeedback(userId).catch(() => undefined)
      void prefetchMyIncidents(userId).catch(() => undefined)
    }
    else if (section === 'progress' || section === 'rewards' || section === 'referrals') {
      void prefetchClientRewards(userId).catch(() => undefined)
      void prefetchMyReferralState(userId).catch(() => undefined)
    }
    else if (section === 'stats') void prefetchClientStats(userId).catch(() => undefined)
    else if (section === 'together') {
      void prefetchTogetherOverview(userId).catch(() => undefined)
      void prefetchSelfSocialPreview(userId).catch(() => undefined)
    }
    else if (section === 'voting') void prefetchCommunityVoting(userId).catch(() => undefined)
    else if (section === 'trainings') void loadTrainings()
    else if (section === 'messages') void loadMessages()
    else if (section === 'notifications') {
      void loadNotifications()
      void loadCommunicationSettings()
    } else if (section === 'professional') {
      void loadProOverview()
      proTabs.warmAllTabs()
    }
  }, [userId, loadTrainings, loadMessages, loadNotifications, loadCommunicationSettings, loadProOverview, proTabs])

  const warmAllSections = useCallback(() => {
    if (!userId) return
    void prefetchClientRewards(userId).catch(() => undefined)
    void prefetchMyReferralState(userId).catch(() => undefined)
    void loadFeedbackSummary()
    void loadTrainings()
    void loadMessages()
    void loadNotifications()
    void loadCommunicationSettings()
    void loadProOverview()
  }, [userId, loadFeedbackSummary, loadTrainings, loadMessages, loadNotifications, loadCommunicationSettings, loadProOverview])

  const profileReady = Boolean(userId && profileLoadedFor === userId)

  const value = useMemo<AccountWorkspaceContextValue>(() => ({
    inShell: true,
    profile,
    profileReady,
    setProfile,
    refreshProfile,
    prefetchSection,
    warmAllSections,
    pendingFeedback,
    bookings,
    setBookings,
    packages,
    trainingsReady: Boolean(userId && trainingsLoadedFor === userId),
    loadTrainings,
    loadFeedbackSummary,
    conversations,
    setConversations,
    blockedUsers,
    setBlockedUsers,
    messagesReady: Boolean(userId && messagesLoadedFor === userId),
    messagesError,
    setMessagesError,
    loadMessages,
    messagesByConversation,
    setMessagesForConversation,
    loadConversationMessages,
    notifications,
    setNotifications,
    notificationsReady: Boolean(userId && notificationsLoadedFor === userId),
    notificationsError,
    loadNotifications,
    notificationPreferences,
    setNotificationPreferences,
    connectedIntegrations,
    setConnectedIntegrations,
    loadCommunicationSettings,
    proOverview,
    setProOverview,
    proReady: Boolean(userId && proLoadedFor === userId),
    loadProOverview,
    proTabs,
  }), [
    profile, profileReady, refreshProfile, prefetchSection, warmAllSections, pendingFeedback, bookings, packages, userId, trainingsLoadedFor,
    loadTrainings, loadFeedbackSummary, conversations, blockedUsers, messagesLoadedFor, messagesError,
    loadMessages, messagesByConversation, setMessagesForConversation, loadConversationMessages, notifications, notificationsLoadedFor, notificationsError, loadNotifications,
    notificationPreferences, connectedIntegrations, loadCommunicationSettings, proOverview, proLoadedFor,
    loadProOverview, proTabs,
  ])

  return (
    <AccountWorkspaceContext.Provider value={value}>
      {children}
    </AccountWorkspaceContext.Provider>
  )
}

export function AccountLayout() {
  const { user, loading } = useAuth()
  const location = useLocation()
  const workspace = useContext(AccountWorkspaceContext)
  const userId = user?.id ?? null
  const profile = workspace?.profile ?? null
  const profileReady = workspace?.profileReady ?? false
  const warmAllSections = workspace?.warmAllSections

  useEffect(() => {
    if (!userId || !profileReady || !warmAllSections) return
    const timer = window.setTimeout(() => {
      warmAllSections()
    }, 120)
    return () => window.clearTimeout(timer)
  }, [userId, profileReady, warmAllSections])

  if (loading || (userId && !profileReady)) return <LoadingPage />
  if (!user) return <Outlet />

  const activeSection = accountSectionForPath(location.pathname)
  return (
    <section className="account-shell account-layout">
      <AccountNavigation
        active={activeSection}
        profile={profile}
        pendingFeedbackCount={workspace?.pendingFeedback.length ?? 0}
        onPrefetch={workspace?.prefetchSection}
      />
      <div className="account-shell-panel">
        <div className="account-panel-stage" key={normalizeAccountSection(activeSection)}>
          <Outlet />
        </div>
      </div>
    </section>
  )
}

export function AccountIdentity({ profile, userId, onSaved }: { profile: Profile; userId: string; onSaved: (profile: Profile) => void }) {
  const [editing, setEditing] = useState(false)
  const [busy, setBusy] = useState(false)
  const [avatarBusy, setAvatarBusy] = useState(false)
  const [avatarUrl, setAvatarUrl] = useState(profile.avatar_url || '')
  const [stagedAvatarPath, setStagedAvatarPath] = useState<string | null>(null)
  const nameInputRef = useRef<HTMLInputElement>(null)
  useEffect(() => {
    if (!editing) {
      setAvatarUrl(profile.avatar_url || '')
      return
    }
    const frame = window.requestAnimationFrame(() => {
      const input = nameInputRef.current
      if (!input) return
      input.focus()
      input.setSelectionRange(input.value.length, input.value.length)
    })
    return () => window.cancelAnimationFrame(frame)
  }, [editing, profile.avatar_url])
  const startEditing = () => {
    setAvatarUrl(profile.avatar_url || '')
    setEditing(true)
  }
  const discardChanges = async () => {
    if (busy || avatarBusy) return
    const pathToRemove = stagedAvatarPath
    setStagedAvatarPath(null)
    setAvatarUrl(profile.avatar_url || '')
    setEditing(false)
    if (pathToRemove) {
      const { error } = await supabase.storage.from('avatars').remove([pathToRemove])
      if (error) toast.error('Los cambios se descartaron, pero no se pudo limpiar la foto provisional.')
    }
  }
  const uploadAvatar = async (event: React.ChangeEvent<HTMLInputElement>) => {
    const input = event.currentTarget
    const file = input.files?.[0]
    if (!file) return
    if (!['image/jpeg', 'image/png', 'image/webp', 'image/avif'].includes(file.type) || file.size > 5 * 1024 * 1024) {
      toast.error('Usa una imagen JPG, PNG, WebP o AVIF de hasta 5 MB.')
      input.value = ''
      return
    }
    setAvatarBusy(true)
    const extension = file.name.split('.').pop()?.toLowerCase().replace(/[^a-z0-9]/g, '') || 'jpg'
    const path = `${userId}/${crypto.randomUUID()}.${extension}`
    const { error } = await supabase.storage.from('avatars').upload(path, file)
    if (error) toast.error(error.message)
    else {
      const { data } = supabase.storage.from('avatars').getPublicUrl(path)
      const previousStagedPath = stagedAvatarPath
      setAvatarUrl(data.publicUrl)
      setStagedAvatarPath(path)
      if (previousStagedPath) {
        const { error: cleanupError } = await supabase.storage.from('avatars').remove([previousStagedPath])
        if (cleanupError) toast.error('La foto nueva está lista, pero no se pudo limpiar la anterior.')
      }
      toast.success('Foto preparada. Guarda los cambios para publicarla.')
    }
    setAvatarBusy(false)
    input.value = ''
  }
  const submit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    const form = new FormData(event.currentTarget)
    const city = String(form.get('city') || '').trim()
    if (!city) return toast.error('Selecciona una ciudad de la lista de coincidencias.')
    setBusy(true)
    try {
      const updated = await api<Profile>('/api/v1/me', {
        method: 'PATCH',
        body: JSON.stringify({
          display_name: form.get('display_name'), city, avatar_url: avatarUrl || null,
          timezone: Intl.DateTimeFormat().resolvedOptions().timeZone || profile.timezone || 'Europe/Madrid',
        }),
      })
      onSaved(updated)
      setStagedAvatarPath(null)
      setEditing(false)
      toast.success('Perfil actualizado')
    } catch (error) { toast.error(error instanceof Error ? error.message : 'No se pudo actualizar el perfil') }
    finally { setBusy(false) }
  }
  return <section className="account-identity"><div className="account-identity-summary"><ProfileAvatar profile={{ ...profile, avatar_url: avatarUrl }} /><div><h2>{profile.display_name}</h2><span><MapPin aria-hidden="true" /> {profile.city || 'Ubicación pendiente'}</span><span><Globe2 aria-hidden="true" /> {profile.email || 'Correo no disponible'}</span></div><button type="button" className="login-button" disabled={busy || avatarBusy} onClick={editing ? () => void discardChanges() : startEditing}><Pencil aria-hidden="true" /> {editing ? 'Descartar cambios' : 'Editar datos'}</button></div>{editing && <form className="pro-form account-identity-form" onSubmit={submit}><div className="form-grid"><div className="avatar-editor"><ProfileAvatar profile={{ ...profile, avatar_url: avatarUrl }} /><label className="login-button"><Camera aria-hidden="true" /> {avatarBusy ? 'Subiendo…' : 'Cambiar foto'}<input type="file" accept="image/jpeg,image/png,image/webp,image/avif" onChange={uploadAvatar} disabled={avatarBusy} /></label><small>JPG, PNG, WebP o AVIF, máximo 5 MB</small></div><label>Nombre visible<input ref={nameInputRef} name="display_name" required minLength={2} defaultValue={profile.display_name} /></label><ReadonlyAccountEmail email={profile.email} /><CityAutocompleteField initialValue={profile.city || ''} /></div><div className="form-actions"><Button type="submit" disabled={busy || avatarBusy}>{busy && <LoaderCircle className="spin" aria-hidden="true" />} Guardar cambios</Button><button type="button" className="text-button visible-text-button" disabled={busy || avatarBusy} onClick={() => void discardChanges()}>Descartar cambios</button></div></form>}</section>
}

const ACCOUNT_SETTINGS_TABS: Array<{
  key: AccountSettingsTab
  label: string
  icon: typeof UserRound
}> = [
  { key: 'perfil', label: 'Perfil', icon: UserRound },
  { key: 'notificaciones', label: 'Notificaciones', icon: Bell },
  { key: 'privacidad', label: 'Privacidad', icon: Eye },
  { key: 'seguridad', label: 'Seguridad', icon: Lock },
  { key: 'feedback', label: 'Feedback', icon: Star },
  { key: 'incidencias', label: 'Denuncias e incidencias', icon: Flag },
]

function parseAccountSettingsTab(value: string | null): AccountSettingsTab {
  return ACCOUNT_SETTINGS_TABS.find((item) => item.key === value)?.key ?? 'perfil'
}

export function Account({ onAuth, onOpenHelp }: { onAuth: () => void; onOpenHelp?: () => void }) {
  const { user, loading } = useAuth()
  const location = useLocation()
  const [accountSearch, setAccountSearch] = useSearchParams()
  const workspace = useContext(AccountWorkspaceContext)
  const [localProfile, setLocalProfile] = useState<Profile | null>(null)
  const [localLoadedUserId, setLocalLoadedUserId] = useState<string | null>(null)

  const userId = user?.id ?? null
  const inShell = Boolean(workspace?.inShell)
  const profile = inShell ? workspace!.profile : localProfile
  const setProfile = inShell ? workspace!.setProfile : setLocalProfile
  useEffect(() => {
    if (!userId || inShell) return
    let current = true
    api<Profile>('/api/v1/me', { cache: 'no-store' })
      .catch(() => null)
      .then((nextProfile) => {
        if (!current) return
        setLocalProfile(nextProfile)
        setLocalLoadedUserId(userId)
      })
    return () => { current = false }
  }, [userId, inShell])

  if (accountSearch.get('booking')) {
    return <Navigate to={`/reservas${location.search}`} replace />
  }
  if (location.hash === '#cliente-rewards') return <Navigate to="/cuenta/recompensas" replace />
  if (location.hash === '#cliente-stats') return <Navigate to="/cuenta/estadisticas" replace />
  if (location.hash === '#cliente-voting') return <Navigate to="/cuenta/votaciones" replace />
  if (!inShell && (loading || (user && localLoadedUserId !== user.id))) return <LoadingPage />
  if (!user) return <AuthRequired onAuth={onAuth} title="Inicia sesión para ver tu perfil" />

  const activeTab = parseAccountSettingsTab(accountSearch.get('tab'))
  const selectTab = (nextTab: AccountSettingsTab) => {
    const next = new URLSearchParams(accountSearch)
    if (nextTab === 'perfil') next.delete('tab')
    else next.set('tab', nextTab)
    setAccountSearch(next, { replace: false })
  }
  const prefetchSettingsTab = (tabKey: AccountSettingsTab) => {
    if (!userId) return
    if (tabKey === 'privacidad') {
      void prefetchSelfSocialPreview(userId).catch(() => undefined)
      void prefetchOwnOperationalPreview(userId).catch(() => undefined)
    } else if (tabKey === 'notificaciones') {
      void workspace?.loadCommunicationSettings()
    } else if (tabKey === 'feedback') {
      void prefetchMyFeedback(userId).catch(() => undefined)
    } else if (tabKey === 'incidencias') {
      void prefetchMyIncidents(userId).catch(() => undefined)
    }
  }

  const content = (
    <div className="account-hub">
      <header className="account-hub-head">
        <div className="account-hub-title">
          <h1>Ajustes de cuenta</h1>
          <p>Gestiona tus datos personales, avisos, privacidad, seguridad e historial de actividad.</p>
        </div>
      </header>
      <nav className="account-subtabs" aria-label="Secciones de ajustes de cuenta">
        {ACCOUNT_SETTINGS_TABS.map((item) => {
          const Icon = item.icon
          const isCurrent = activeTab === item.key
          return (
            <button
              key={item.key}
              type="button"
              className={`account-subtab${isCurrent ? ' active' : ''}`}
              aria-current={isCurrent ? 'page' : undefined}
              onMouseEnter={() => prefetchSettingsTab(item.key)}
              onFocus={() => prefetchSettingsTab(item.key)}
              onClick={() => selectTab(item.key)}
            >
              <Icon aria-hidden="true" />
              <span>{item.label}</span>
            </button>
          )
        })}
      </nav>
      <div className="account-hub-body" key={activeTab}>
        {activeTab === 'perfil' && (
          <>
            <div className="account-section-bar">
              <div className="account-section-copy">
                <h2>Mi perfil</h2>
              </div>
            </div>
            {profile && <AccountIdentity profile={profile} userId={user.id} onSaved={setProfile} />}
          </>
        )}
        {activeTab === 'notificaciones' && (
          <>
            <div className="account-section-bar">
              <div className="account-section-copy">
                <h2>Preferencias de notificaciones</h2>
              </div>
              <Link className="account-inline-link" to="/notificaciones">Ver bandeja de avisos</Link>
            </div>
            <CommunicationSettings />
          </>
        )}
        {activeTab === 'privacidad' && (
          <>
            <div className="account-section-bar">
              <div className="account-section-copy">
                <h2>Privacidad y visibilidad</h2>
              </div>
            </div>
            {profile && <AccountProfileVisibilityCard userId={user.id} />}
          </>
        )}
        {activeTab === 'seguridad' && (
          <>
            <div className="account-section-bar">
              <div className="account-section-copy">
                <h2>Seguridad de la cuenta</h2>
              </div>
            </div>
            {profile && <MfaSettings />}
          </>
        )}
        {activeTab === 'feedback' && (
          <>
            <div className="account-section-bar">
              <div className="account-section-copy">
                <h2>Feedback enviado</h2>
              </div>
            </div>
            <AccountFeedbackPanel userId={user.id} onOpenHelp={onOpenHelp} />
          </>
        )}
        {activeTab === 'incidencias' && (
          <>
            <div className="account-section-bar">
              <div className="account-section-copy">
                <h2>Denuncias e incidencias</h2>
              </div>
            </div>
            <AccountIncidentsPanel userId={user.id} />
          </>
        )}
      </div>
    </div>
  )

  if (inShell) return content

  return (
    <section className="account-shell account-layout">
      <AccountNavigation active="settings" profile={profile} />
      <div className="account-shell-panel">{content}</div>
    </section>
  )
}

function progressTabForPath(pathname: string): ProgressSubTab {
  if (pathname.startsWith('/cuenta/estadisticas')) return 'stats'
  if (pathname.startsWith('/cuenta/invitaciones')) return 'referrals'
  if (pathname.startsWith('/cuenta/votaciones')) return 'voting'
  return 'rewards'
}

function ProgressLayout({ onAuth }: { onAuth: () => void }) {
  const { user, loading } = useAuth()
  const location = useLocation()
  if (loading) return <LoadingPage />
  if (!user) return <AuthRequired onAuth={onAuth} title="Inicia sesión para ver tu progreso" />
  return (
    <ClientProgressHub userId={user.id} activeTab={progressTabForPath(location.pathname)}>
      <Outlet />
    </ClientProgressHub>
  )
}

function Rewards({ onAuth }: { onAuth: () => void }) {
  const { user, loading } = useAuth()
  if (loading) return <LoadingPage />
  if (!user) return <AuthRequired onAuth={onAuth} title="Inicia sesión para ver tus recompensas" />
  return <ClientRewards key={`rewards-${user.id}`} userId={user.id} />
}

function ClientStatsPage({ onAuth }: { onAuth: () => void }) {
  const { user, loading } = useAuth()
  if (loading) return <LoadingPage />
  if (!user) return <AuthRequired onAuth={onAuth} title="Inicia sesión para ver tus estadísticas" />
  return <ClientStatsPanel key={`stats-${user.id}`} userId={user.id} />
}

function ReferralsPage({ onAuth }: { onAuth: () => void }) {
  const { user, loading } = useAuth()
  const workspace = useContext(AccountWorkspaceContext)
  if (loading) return <LoadingPage />
  if (!user) return <AuthRequired onAuth={onAuth} title="Inicia sesión para ver tus invitaciones" />
  const hasCoachProfile = Boolean(workspace?.profile?.role === 'coach' || workspace?.proOverview?.coachProfile?.user_id)
  return (
    <div className="account-referrals-stage">
      <ReferralCodeCard key={`ref-${user.id}`} userId={user.id} hasCoachProfile={hasCoachProfile} />
    </div>
  )
}

function TogetherPage({ onAuth }: { onAuth: () => void }) {
  const { user, loading } = useAuth()
  if (loading) return <LoadingPage />
  if (!user) return <AuthRequired onAuth={onAuth} title="Inicia sesión para acceder a Together" />
  return <ClientTogetherPanel key={user.id} userId={user.id} />
}

function TogetherJoinRedirect() {
  const { code } = useParams()
  const safeCode = (code || '').trim()
  return <Navigate to={safeCode ? `/cuenta/together?add=${encodeURIComponent(safeCode)}` : '/cuenta/together'} replace />
}

function CommunityVotingPage({ onAuth }: { onAuth: () => void }) {
  const { user, loading } = useAuth()
  if (loading) return <LoadingPage />
  if (!user) return <AuthRequired onAuth={onAuth} title="Inicia sesión para ver las votaciones de la comunidad" />
  return <CommunityVotingPanel key={`voting-${user.id}`} userId={user.id} />
}

export function Trainings({ onAuth }: { onAuth: () => void }) {
  const { user, loading } = useAuth()
  const [accountSearch] = useSearchParams()
  const workspace = useContext(AccountWorkspaceContext)
  const [localProfile, setLocalProfile] = useState<Profile | null>(null)
  const [localRemote, setLocalRemote] = useState<BookingRecord[]>([])
  const [localPackages, setLocalPackages] = useState<any[]>([])
  const [localPendingFeedback, setLocalPendingFeedback] = useState<PendingFeedbackItem[]>([])
  const [localLoadedUserId, setLocalLoadedUserId] = useState<string | null>(null)
  const [activeReview, setActiveReview] = useState<BookingRecord | null>(null)
  const [activeOutcome, setActiveOutcome] = useState<BookingRecord | null>(null)
  const [activeCancellation, setActiveCancellation] = useState<BookingRecord | null>(null)
  const [activeBookingDetails, setActiveBookingDetails] = useState<BookingRecord | null>(null)
  const openedBookingRef = useRef<string | null>(null)
  const [filterPeriod, setFilterPeriod] = useState<'all' | 'week' | 'month'>('all')
  const [periodDate, setPeriodDate] = useState(() => startOfDay(new Date()))
  const [displayCount, setDisplayCount] = useState(3)
  const [feedbackExpanded, setFeedbackExpanded] = useState(false)
  const [listView, setListView] = useState<'upcoming' | 'past' | null>(null)
  const [clock, setClock] = useState(() => Date.now())
  const local = useMemo(() => JSON.parse(localStorage.getItem('coachconnect-demo-bookings') || '[]') as LocalBooking[], [])

  const userId = user?.id ?? null
  const inShell = Boolean(workspace?.inShell)
  const profile = inShell ? workspace!.profile : localProfile
  const records = inShell ? workspace!.bookings : localRemote
  const checkout = accountSearch.get('checkout') === 'success'
  useEffect(() => {
    if (checkout) {
      try { sessionStorage.removeItem('cc-pending-checkout') } catch { /* ignore storage errors */ }
    }
  }, [checkout])
  const returnId = checkout ? accountSearch.get('booking') : null
  const returnPackage = checkout ? accountSearch.get('package') : null
  const [verificationExpired, setVerificationExpired] = useState(false)
  const remote = useMemo(() => records.map(item => item.status === 'pending_payment' &&
    ((returnId && item.id === returnId) || (returnPackage && item.package_id === returnPackage)) && !verificationExpired
      ? { ...item, verifyingPayment: true } : item), [records, returnId, returnPackage, verificationExpired])
  const setRemote = inShell ? workspace!.setBookings : setLocalRemote
  const packages = inShell ? workspace!.packages : localPackages
  const pendingFeedback = inShell ? workspace!.pendingFeedback : localPendingFeedback
  const trainingsReady = inShell ? workspace!.trainingsReady : Boolean(userId && localLoadedUserId === userId)
  const loadTrainings = workspace?.loadTrainings

  const refresh = async () => {
    if (!userId) return
    if (loadTrainings) {
      await loadTrainings({ force: true })
      return
    }
    const [nextProfile, nextRemote, nextPackages] = await Promise.all([
      api<Profile>('/api/v1/me', { cache: 'no-store' }).catch(() => null),
      api<BookingRecord[]>('/api/v1/bookings?perspective=consumer').catch(() => []),
      api<any[]>('/api/v1/packages').catch(() => []),
    ])
    setLocalProfile(nextProfile)
    setLocalRemote(nextRemote)
    setLocalPackages(nextPackages)
    setLocalLoadedUserId(userId)
    void api<PendingFeedbackResponse>('/api/v1/feedback/pending?perspective=consumer').then((feedback) => setLocalPendingFeedback(feedback.items)).catch(() => undefined)
  }

  useEffect(() => {
    if (!userId) return
    if (loadTrainings) {
      void loadTrainings()
      return
    }
    let current = true
    Promise.all([
      api<Profile>('/api/v1/me', { cache: 'no-store' }).catch(() => null),
      api<BookingRecord[]>('/api/v1/bookings?perspective=consumer').catch(() => []),
      api<any[]>('/api/v1/packages').catch(() => []),
    ]).then(([nextProfile, nextRemote, nextPackages]) => {
      if (!current) return
      setLocalProfile(nextProfile)
      setLocalRemote(nextRemote)
      setLocalPackages(nextPackages)
      setLocalLoadedUserId(userId)
    })
    void api<PendingFeedbackResponse>('/api/v1/feedback/pending?perspective=consumer').then((feedback) => { if (current) setLocalPendingFeedback(feedback.items) }).catch(() => undefined)
    return () => { current = false }
  }, [userId, loadTrainings])

  const returnedBooking = records.find(item => item.id === returnId)
  const returnStatus = returnId ? (returnedBooking?.request_expires_at ? 'awaiting_coach' : returnedBooking?.status)
    : returnPackage ? packages.find(item => item.id === returnPackage)?.status : undefined
  useEffect(() => {
    setVerificationExpired(false)
    if (!userId || (!returnId && !returnPackage) || !trainingsReady ||
      (returnStatus && !['pending_payment', 'pending'].includes(returnStatus))) return
    let cancelled = false
    let timer: number
    let attempts = 0
    const verify = async () => {
      try {
        if (returnId && attempts === 0) await api('/api/v1/bookings/' + encodeURIComponent(returnId) + '/sync-checkout', { method: 'POST' })
        if (cancelled) return
        if (loadTrainings) await loadTrainings({ force: true })
        else {
          const [nextBookings, nextPackages] = await Promise.all([
            api<BookingRecord[]>('/api/v1/bookings?perspective=consumer'),
            api<any[]>('/api/v1/packages'),
          ])
          if (cancelled) return
          setLocalRemote(nextBookings)
          setLocalPackages(nextPackages)
        }
      } catch { /* Retry temporary failures while the payment is being reconciled. */ }
      if (cancelled) return
      if (++attempts < 12) timer = window.setTimeout(verify, attempts < 3 ? 2000 : 6500)
      else setVerificationExpired(true)
    }
    void verify()
    return () => { cancelled = true; window.clearTimeout(timer) }
  }, [userId, returnId, returnPackage, returnStatus, trainingsReady, loadTrainings])

  useEffect(() => {
    const bookingId = accountSearch.get('booking')
    if (!bookingId || openedBookingRef.current === bookingId || !remote.length) return
    const booking = remote.find((item) => item.id === bookingId)
    if (booking) {
      openedBookingRef.current = bookingId
      setActiveBookingDetails(booking)
    }
  }, [accountSearch, remote])

  useEffect(() => {
    const interval = window.setInterval(() => setClock(Date.now()), 60000)
    return () => window.clearInterval(interval)
  }, [])

  if (!inShell && (loading || (user && !trainingsReady))) return <LoadingPage />
  if (!user) return <AuthRequired onAuth={onAuth} title="Inicia sesión para ver tus entrenamientos" />

  const cancelBooking = async (bookingId: string, reason: string) => {
    try {
      await api(`/api/v1/bookings/${bookingId}/cancel`, {
        method: 'POST',
        body: JSON.stringify({ reason }),
      })
      setRemote((items) => items.map((item) => (item.id === bookingId ? { ...item, status: 'cancelled' } : item)))
      toast.success('Reserva cancelada. La otra persona ha sido avisada.')
    } catch (error) {
      toast.error(error instanceof Error ? error.message : 'No se pudo cancelar')
      throw error
    }
  }

  const upcoming = (item: BookingRecord) => ['pending_payment', 'awaiting_coach', 'confirmed'].includes(item.status) && Date.parse(item.ends_at) > clock
  const nextCount = remote.filter(upcoming).length
  const showUpcoming = listView ? listView === 'upcoming' : nextCount > 0
  const periodStart = filterPeriod === 'week' ? startOfWeek(periodDate) : startOfMonth(periodDate)
  const periodEnd = filterPeriod === 'week' ? addDays(periodStart, 7) : addMonths(periodStart, 1)
  const movePeriod = (direction: number) => {
    setPeriodDate(filterPeriod === 'week' ? addDays(periodDate, direction * 7) : addMonths(periodDate, direction))
    setDisplayCount(3)
  }
  const sortedRemote = remote.filter(item => upcoming(item) === showUpcoming && (filterPeriod === 'all' ||
    (Date.parse(item.starts_at) >= periodStart.getTime() && Date.parse(item.starts_at) < periodEnd.getTime())))
    .sort((a, b) => (Date.parse(a.starts_at) - Date.parse(b.starts_at)) * (showUpcoming ? 1 : -1))
  const bookingStatusLabels = sessionStates
  const outcomeStatusLabels: Record<string, string> = {
    attended: 'Asistida',
    attended_with_issues: 'Con incidencias',
    assumed_attended: 'Asistida',
    client_no_show: 'Cliente no asistió',
    coach_no_show: 'Entrenador no asistió',
    mutually_rescheduled: 'Reprogramada',
    technical_failure: 'Problema técnico',
  }
  const packageStatusLabels: Record<string, string> = {
    pending: 'Pago pendiente',
    awaiting_coach: 'Pendiente de aprobación',
    active: 'Activo',
    completed: 'Completado',
    expired: 'Caducado',
    cancelled: 'Cancelado',
    refunded: 'Reembolsado',
  }

  const content = (
    <>
      <div className="account-section-bar">
        <div className="account-section-copy">
          <h2>Mi entrenamiento</h2>
        </div>
      </div>
      {!trainingsReady ? (
        <LoadingBlock label="Cargando tus entrenamientos" />
      ) : (
        <>
          {verificationExpired && <p role="status">Aún no hemos podido confirmar el pago. <button className="text-button visible-text-button" onClick={() => void refresh()}>Actualizar</button></p>}
          {pendingFeedback.length > 0 && <section className="pending-feedback-manager client-pending-feedback" aria-labelledby="client-pending-feedback-title">
            <h2 id="client-pending-feedback-title">{pendingFeedback.length === 1 ? '1 sesión pendiente de cerrar' : `${pendingFeedback.length} sesiones pendientes de cerrar`}</h2>
            {pendingFeedback.slice(0, feedbackExpanded ? undefined : 3).map((item) => <article key={item.booking.id}>
              <button type="button" className="pending-feedback-main" onClick={() => setActiveBookingDetails(item.booking)}>
                <CalendarDays aria-hidden="true" />
                <span>
                  <strong>{item.booking.coach_services?.name || 'Sesión de entrenamiento'}</strong>
                  <small>{item.booking.coach_profiles?.profiles?.display_name || 'Entrenador CoachConnect'} · {new Date(item.booking.starts_at).toLocaleString('es-ES', { dateStyle: 'medium', timeStyle: 'short' })}</small>
                </span>
              </button>
              <div className="pending-feedback-actions">
                {item.needs_outcome && <Button size="sm" onClick={() => setActiveOutcome(item.booking)}>Confirmar resultado</Button>}
                {item.needs_review && <Button size="sm" variant={item.needs_outcome ? 'outline' : 'primary'} onClick={() => setActiveReview(item.booking)}>Valorar entrenador</Button>}
              </div>
            </article>)}
            {pendingFeedback.length > 3 && <button className="agenda-more" aria-expanded={feedbackExpanded} onClick={() => setFeedbackExpanded(!feedbackExpanded)}>
              {feedbackExpanded ? 'Ver menos' : 'Ver las ' + pendingFeedback.length + ' pendientes'}</button>}
          </section>}
          {profile?.role === 'coach' && <div className="booking-perspective-note"><UserRound aria-hidden="true" /><span><strong>Estas son tus reservas como cliente.</strong> Las sesiones que impartes están separadas en tu <Link to="/profesional">perfil profesional</Link>.</span></div>}
          {packages.some((item) => item.status === 'active' && item.offer_type !== 'recurring_plan' && (item.session_credits?.some((credit: any) => credit.status === 'available') || item.used_sessions < item.total_sessions)) && (
            <a className="package-reminder" href="#mis-bonos">
              <CreditCard aria-hidden="true" />
              <span><strong>Tienes sesiones de bono sin fecha.</strong> Elige fecha para cada sesión en «Mis bonos y planes».</span>
              <ArrowRight aria-hidden="true" />
            </a>
          )}
          {remote.length > 0 && <SessionCalendar bookings={remote} perspective="consumer" onSelect={setActiveBookingDetails} />}
          <section className="booking-list">
            <div className="section-title">
              <h2>Sesiones</h2>
              {remote.length > 0 && <div className="calendar-view-tabs" role="group" aria-label="Filtrar sesiones">
                <button className={showUpcoming ? 'active' : ''} aria-pressed={showUpcoming} onClick={() => { setListView('upcoming'); setDisplayCount(3) }}>Próximas ({nextCount})</button>
                <button className={!showUpcoming ? 'active' : ''} aria-pressed={!showUpcoming} onClick={() => { setListView('past'); setDisplayCount(3) }}>Historial ({remote.length - nextCount})</button>
              </div>}
            </div>
            {remote.length > 0 && <div className="session-period">
              <label>Periodo
                <select value={filterPeriod} onChange={event => {
                  setFilterPeriod(event.target.value as typeof filterPeriod)
                  setPeriodDate(new Date())
                  setDisplayCount(3)
                }}>
                  <option value="all">Todas las fechas</option><option value="week">Semana</option><option value="month">Mes</option>
                </select>
              </label>
              {filterPeriod !== 'all' && <div className="calendar-controls">
                <button aria-label="Retroceder periodo" onClick={() => movePeriod(-1)}><ChevronLeft /></button>
                <span aria-live="polite">{filterPeriod === 'week'
                  ? new Intl.DateTimeFormat('es-ES', { day: 'numeric', month: 'short', year: 'numeric' }).formatRange(periodStart, addDays(periodEnd, -1))
                  : periodStart.toLocaleDateString('es-ES', { month: 'long', year: 'numeric' })}</span>
                <button aria-label="Avanzar periodo" onClick={() => movePeriod(1)}><ChevronRight /></button>
              </div>}
            </div>}
            {!remote.length && !local.length && (
              <Empty
                title="Todavía no has reservado."
                copy="Encuentra a tu entrenador y elige el primer hueco que te venga bien."
                action={
                  <Link className="button button-primary button-md" to="/">
                    Buscar entrenador
                  </Link>
                }
              />
            )}
            {remote.length > 0 && !sortedRemote.length && <p role="status">{filterPeriod !== 'all' ? 'No hay sesiones en este periodo.' : showUpcoming ? 'No tienes próximas sesiones.' : 'Tu historial está vacío.'}</p>}
            {local.map((item) => (
              <article className="booking-row" key={item.id}>
                <div className="date-block">
                  <strong>{item.startsAt.split(' · ')[0]}</strong>
                  <span>{item.startsAt.split(' · ')[1]}</span>
                </div>
                <div>
                  <p className="booking-status">{item.status === 'confirmed' ? 'Confirmada (demo)' : (bookingStatusLabels[item.status] || item.status)}</p>
                  <h3>{item.coachName}</h3>
                  <span>{item.serviceName}</span>
                </div>
                <strong>{item.amount} €</strong>
              </article>
            ))}
            {sortedRemote.slice(0, displayCount).map((item: BookingRecord & any, index) => {
              const ownReport = item.session_reports?.some((report: any) => report.author_id === user.id)
              const ownReview = item.reviews?.some((review: any) => review.author_id === user.id)
              const startsAt = new Date(item.starts_at).getTime()
              const endsAt = new Date(item.ends_at).getTime()
              const isGroupBooking = Boolean(item.group_session_id)
              const groupCutoff = item.group_sessions?.min_check_at ? new Date(item.group_sessions.min_check_at).getTime() : startsAt - 86400000
              const canCancel = ['pending_payment', 'confirmed'].includes(item.status) && (
                isGroupBooking ? clock < groupCutoff : startsAt - clock >= 86400000
              )
              const groupStatusLabels: Record<string, string> = {
                open: 'Pendiente de mínimo',
                awaiting_coach_decision: 'Decisión del entrenador',
                confirmed: 'Grupo confirmado',
                confirmed_reduced: 'Grupo reducido',
                cancelled_min_not_met: 'Cancelada sin mínimo',
                cancelled_by_coach: 'Cancelada por entrenador',
                completed: 'Completada',
              }
              const groupStateBadge = isGroupBooking && item.group_sessions?.status
                ? (groupStatusLabels[item.group_sessions.status] || '')
                : ''
              const inProgress = item.status === 'confirmed' && startsAt <= clock && endsAt > clock
              const attended = ['attended', 'attended_with_issues', 'assumed_attended'].includes(item.outcome_status || '')
              const statusLabel = item.status === 'cancelled'
                ? 'Cancelada'
                : inProgress
                  ? 'En curso'
                  : item.status === 'confirmed'
                    ? 'Confirmada'
                    : item.status === 'completed' && item.outcome_finalized_at
                      ? 'Resultado confirmado'
                      : item.status === 'completed' && ownReport
                        ? 'Tu resultado está enviado'
                        : item.status === 'completed'
                          ? 'Pendiente de confirmar'
                          : sessionStatus(item)
              const previous = sortedRemote[index - 1]
              const day = new Date(item.starts_at).toLocaleDateString('es-ES', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' })
              const previousDay = previous ? new Date(previous.starts_at).toLocaleDateString('es-ES') : ''
              const currentDay = new Date(item.starts_at).toLocaleDateString('es-ES')
              const finalizedOutcomeLabel = item.outcome_finalized_at && item.outcome_status
                ? outcomeStatusLabels[item.outcome_status] || item.outcome_status.replaceAll('_', ' ')
                : ''
              return (
                <div className="booking-day-group" key={item.id}>
                  {(currentDay !== previousDay) && <p className="booking-day-heading">{day}</p>}
                  <article className="booking-row">
                    <div className="date-block">
                      <strong>
                        {new Date(item.starts_at).toLocaleDateString('es-ES', {
                          day: '2-digit',
                          month: 'short',
                        })}
                      </strong>
                      <span>
                        {new Date(item.starts_at).toLocaleTimeString('es-ES', {
                          hour: '2-digit',
                          minute: '2-digit',
                        })}
                      </span>
                    </div>
                    <div>
                      <p className="booking-status">
                        {statusLabel}
                        {isGroupBooking && (
                          <span className="booking-group-tag">
                            <Users aria-hidden="true" /> Grupal{groupStateBadge ? ` · ${groupStateBadge}` : ''}
                          </span>
                        )}
                      </p>
                      <h3>{item.coach_profiles?.profiles?.display_name || 'Entrenador CoachConnect'}</h3>
                      <span>
                        {item.coach_services?.name}
                        {finalizedOutcomeLabel ? `, ${finalizedOutcomeLabel.toLowerCase()}` : ''}
                      </span>
                      {inProgress && <small className="booking-guidance">Podrás confirmar qué ocurrió cuando termine a las {new Date(item.ends_at).toLocaleTimeString('es-ES', { hour: '2-digit', minute: '2-digit' })}.</small>}
                      {item.status === 'completed' && ownReport && !item.outcome_finalized_at && <small className="booking-guidance">Esperando la confirmación de la otra persona; si no responde, se cerrará en 48 h.</small>}
                    </div>
                    <strong>{item.amount_cents / 100} €</strong>
                    <div className="booking-actions">
                      <button className="login-button" onClick={() => setActiveBookingDetails(item)}>Ver detalles</button>
                      {item.video_url && (
                        <a className="login-button" href={item.video_url} target="_blank" rel="noreferrer">
                          <Video aria-hidden="true" /> Entrar a la videollamada
                        </a>
                      )}
                      {canCancel && (
                        <button className="text-button visible-text-button" onClick={() => setActiveCancellation(item)}>
                          Cancelar
                        </button>
                      )}
                      {['pending_payment', 'confirmed'].includes(item.status) && !canCancel && (
                        <span className="locked-action">
                          <ShieldCheck aria-hidden="true" /> Cancelación cerrada
                        </span>
                      )}
                      {item.status === 'completed' && !ownReport && !item.outcome_finalized_at && (
                        <button className="text-button visible-text-button" onClick={() => setActiveOutcome(item)}>
                          Confirmar resultado
                        </button>
                      )}
                      {item.status === 'completed' && !ownReview && (attended || item.session_reports?.some((report: any) => report.author_id === user.id && ['attended', 'attended_with_issues'].includes(report.outcome))) && (
                        <button className="text-button visible-text-button" onClick={() => setActiveReview(item)}>
                          Valorar
                        </button>
                      )}
                      {ownReview && (
                        <span className="locked-action">
                          <Check aria-hidden="true" /> Valoración guardada
                        </span>
                      )}
                    </div>
                  </article>
                </div>
              )
            })}
            {sortedRemote.length > 3 && <button type="button" className="agenda-more" onClick={() => setDisplayCount(
              displayCount < sortedRemote.length ? displayCount + 3 : 3
            )}>{displayCount < sortedRemote.length ? 'Ver más sesiones (' + (sortedRemote.length - displayCount) + ')' : 'Ver menos'}</button>}
          </section>
          {packages.length > 0 && (
            <section className="package-list" id="mis-bonos">
              <div className="section-title">
                <h2>Mis bonos y planes</h2>
              </div>
              {packages.map((item) => {
                const available = item.session_credits?.filter((credit: any) => credit.status === 'available').length ?? Math.max(0, item.total_sessions - item.used_sessions)
                const pkgStatus = item.id === returnPackage && item.status === 'pending' && !verificationExpired
                  ? 'Verificando el pago' : packageStatusLabels[item.status] || item.status
                return (
                  <article key={item.id}>
                    <div>
                      <p className="booking-status">
                        {item.offer_type === 'recurring_plan' ? 'Serie programada' : 'Bono flexible'}, {pkgStatus.toLowerCase()}
                      </p>
                      <h3>{item.coach_services?.name}</h3>
                      <span>
                        {item.offer_type === 'recurring_plan'
                          ? `${item.total_sessions} sesiones programadas. Pago único, sin renovación automática.`
                          : `${available} de ${item.total_sessions} sesiones por reservar.`}
                        {item.expires_at ? ` Caduca el ${new Date(item.expires_at).toLocaleDateString('es-ES')}.` : ''}
                      </span>
                    </div>
                    {item.status === 'active' && item.offer_type !== 'recurring_plan' && (
                      <Link className="login-button" to={`/entrenadores/${item.coach_id}?package=${item.id}&service=${item.service_id}`}>
                        Reservar sesión <ArrowRight aria-hidden="true" />
                      </Link>
                    )}
                  </article>
                )
              })}
            </section>
          )}
          {activeReview && <ReviewDialog booking={activeReview} isCoach={false} onClose={() => setActiveReview(null)} onSaved={refresh} />}
          {activeOutcome && <OutcomeDialog booking={activeOutcome} onClose={() => setActiveOutcome(null)} onSaved={refresh} />}
          {activeCancellation && <CancellationDialog booking={activeCancellation} onClose={() => setActiveCancellation(null)} onConfirm={(reason) => cancelBooking(activeCancellation.id, reason)} />}
          {activeBookingDetails && <BookingDetailsDialog key={activeBookingDetails.id} booking={remote.find(item => item.id === activeBookingDetails.id) ?? activeBookingDetails} perspective="consumer" currentUserId={user.id} onClose={() => setActiveBookingDetails(null)} onSaved={() => { setActiveBookingDetails(null); void refresh() }} />}
        </>
      )}
    </>
  )

  if (inShell) return content

  return (
    <section className="account-shell account-layout">
      <AccountNavigation active="trainings" profile={profile} pendingFeedbackCount={pendingFeedback.length} />
      <div className="account-shell-panel">{content}</div>
    </section>
  )
}

function Messages({ onAuth }: { onAuth: () => void }) {
  const { user, loading } = useAuth()
  const [search, setSearch] = useSearchParams()
  const location = useLocation()
  const navigate = useNavigate()
  const workspace = useContext(AccountWorkspaceContext)
  const returnTarget = useMemo(() => {
    const state = location.state as { returnTo?: string; returnLabel?: string } | null
    if (state?.returnTo && state.returnTo !== '/mensajes') {
      return { returnTo: state.returnTo, returnLabel: state.returnLabel || 'Volver' }
    }
    if (search.get('conversation')) {
      try {
        const raw = sessionStorage.getItem('cc-messages-return')
        if (raw) {
          const parsed = JSON.parse(raw) as { returnTo?: string; returnLabel?: string }
          if (parsed?.returnTo && !parsed.returnTo.startsWith('/mensajes')) {
            return { returnTo: parsed.returnTo, returnLabel: parsed.returnLabel || 'Volver' }
          }
        }
      } catch { /* ignore storage errors */ }
    }
    return null
  }, [location.state, search])
  const inShell = Boolean(workspace?.inShell)
  const [pickerOpen, setPickerOpen] = useState(false)
  const [localConversations, setLocalConversations] = useState<ConversationRecord[]>([])
  const [localBlockedUsers, setLocalBlockedUsers] = useState<BlockedUserRecord[]>([])
  const [localConversationsLoading, setLocalConversationsLoading] = useState(true)
  const [localLoadError, setLocalLoadError] = useState('')
  const conversations = inShell ? workspace!.conversations : localConversations
  const setConversations = inShell ? workspace!.setConversations : setLocalConversations
  const blockedUsers = inShell ? workspace!.blockedUsers : localBlockedUsers
  const setBlockedUsers = inShell ? workspace!.setBlockedUsers : setLocalBlockedUsers
  const conversationsLoading = inShell ? !workspace!.messagesReady : localConversationsLoading
  const loadError = inShell ? workspace!.messagesError : localLoadError
  const setLoadError = inShell ? workspace!.setMessagesError : setLocalLoadError
  const userId = user?.id ?? null
  const loadMessages = workspace?.loadMessages
  const loadConversationMessages = workspace?.loadConversationMessages
  const setMessagesForConversation = workspace?.setMessagesForConversation
  const [active, setActive] = useState<string | null>(() => {
    const requested = search.get('conversation')
    return conversations.find((item) => item.id === requested)?.id || conversations[0]?.id || null
  })
  const [localMessages, setLocalMessages] = useState<ChatMessage[]>([])
  const [localMessagesLoading, setLocalMessagesLoading] = useState(false)
  const hasCachedMessages = Boolean(inShell && active && Object.prototype.hasOwnProperty.call(workspace!.messagesByConversation, active))
  const messages = inShell ? (active ? workspace!.messagesByConversation[active] ?? [] : []) : localMessages
  const messagesLoading = inShell ? Boolean(active && !hasCachedMessages) : localMessagesLoading
  const updateActiveMessages = useCallback(
    (updater: (current: ChatMessage[]) => ChatMessage[]) => {
      if (inShell && active && setMessagesForConversation) {
        setMessagesForConversation(active, updater)
        return
      }
      setLocalMessages(updater)
    },
    [inShell, active, setMessagesForConversation],
  )
  const [drafts, setDrafts] = useState<Record<string, string>>({})
  const body = active ? drafts[active] ?? '' : ''
  const setBody = (text: string) => { if (active) setDrafts(current => ({ ...current, [active]: text })) }
  const [profileOpen, setProfileOpen] = useState(false)
  const [busy, setBusy] = useState(false)
  const [showBlocked, setShowBlocked] = useState(false)
  const [reportContext, setReportContext] = useState<{ messageId?: string } | null>(null)
  const chatPanel = useMessageReceipts(active, userId, messages, Boolean(reportContext || profileOpen))
  useEffect(() => {
    if (!userId) return
    if (loadMessages) {
      void loadMessages()
      return
    }
    let current = true
    setLocalConversationsLoading(true)
    Promise.all([api<ConversationRecord[]>('/api/v1/conversations'), api<BlockedUserRecord[]>('/api/v1/blocks')])
      .then(([rows, blocks]) => {
        if (!current) return
        setLocalConversations(rows)
        setLocalBlockedUsers(blocks)
        setLocalLoadError('')
      })
      .catch((error) => { if (current) setLocalLoadError(error instanceof Error ? error.message : 'No se pudieron cargar las conversaciones') })
      .finally(() => { if (current) setLocalConversationsLoading(false) })
    return () => { current = false }
  }, [userId, loadMessages])
  const requestedConversationId = search.get('conversation')
  const refreshedForMissingRef = useRef<string | null>(null)
  useEffect(() => {
    if (!requestedConversationId || conversationsLoading || !loadMessages) return
    if (conversations.some((item) => item.id === requestedConversationId)) return
    if (refreshedForMissingRef.current === requestedConversationId) return
    refreshedForMissingRef.current = requestedConversationId
    void loadMessages()
  }, [requestedConversationId, conversations, conversationsLoading, loadMessages])
  useEffect(() => {
    const requested = search.get('conversation')
    if (requested && conversations.some((item) => item.id === requested)) {
      setActive((current) => (current === requested ? current : requested))
      return
    }
    if (requested) {
      setActive(requested)
      return
    }
    setActive((current) => {
      if (current && conversations.some((item) => item.id === current)) return current
      return conversations[0]?.id || null
    })
  }, [conversations, search])
  useEffect(() => {
    if (!active) {
      setLocalMessagesLoading(false)
      return
    }
    let current = true
    if (loadConversationMessages) {
      void loadConversationMessages(active, { force: true })
    } else {
      setLocalMessagesLoading(true)
      setLocalMessages([])
      api<ChatMessage[]>(`/api/v1/conversations/${active}/messages`)
        .then((rows) => {
          if (!current) return
          setLocalMessages(rows)
          setLoadError('')
        })
        .catch((error) => { if (current) setLoadError(error instanceof Error ? error.message : 'No se pudieron cargar los mensajes') })
        .finally(() => { if (current) setLocalMessagesLoading(false) })
    }
    const channel = supabase
      .channel(`conversation:${active}`)
      .on(
        'postgres_changes',
        {
          event: '*',
          schema: 'public',
          table: 'messages',
          filter: `conversation_id=eq.${active}`,
        },
        (payload) => {
          if (!current || payload.eventType === 'DELETE') return
          const incoming = payload.new as ChatMessage
          if (setMessagesForConversation) setMessagesForConversation(active, (items) => mergeMessage(items, incoming))
          else setLocalMessages((items) => mergeMessage(items, incoming))
        },
      )
      .subscribe()
    const refresh = () => {
      if (current && !document.hidden && loadConversationMessages) void loadConversationMessages(active, { force: true })
    }
    const interval = window.setInterval(refresh, 30000)
    document.addEventListener('visibilitychange', refresh)
    return () => {
      window.clearInterval(interval)
      document.removeEventListener('visibilitychange', refresh)
      current = false
      void supabase.removeChannel(channel)
    }
  }, [active, userId, loadConversationMessages, setMessagesForConversation, setLoadError])
  if (!inShell && loading) return <LoadingPage />
  if (!user) return <AuthRequired onAuth={onAuth} title="Inicia sesión para ver tus mensajes" />
  const chooseConversation = (id: string) => {
    setPickerOpen(false)
    setActive(id)
    setSearch({ conversation: id }, { replace: true })
  }
  const deliver = async (message: ChatMessage) => {
    updateActiveMessages(items => mergeMessage(items, { ...message, delivery_status: 'sending' }))
    try {
      const row = await api<ChatMessage>(`/api/v1/conversations/${message.conversation_id}/messages`, {
        method: 'POST', body: JSON.stringify({ body: message.body, client_id: message.id, service_id: message.service_id, attachment_path: message.attachment_path }),
      })
      updateActiveMessages(items => mergeMessage(items, row))
    } catch (error) {
      updateActiveMessages(items => mergeMessage(items, { ...message, delivery_status: 'failed' }))
      toast.error(error instanceof Error ? error.message : 'No se pudo enviar')
    }
  }
  const send = (event: FormEvent) => {
    event.preventDefault()
    if (!active || !body.trim() || busy || messagingUnavailable) return
    void deliver({ id: crypto.randomUUID(), conversation_id: active, sender_id: user.id,
      body: body.trim(), created_at: new Date().toISOString(), delivery_status: 'sending' })
    setBody('')
  }
  const activeConversation = conversations.find((item) => item.id === active)
  const activeOther = activeConversation ? (activeConversation.consumer_id === user.id ? activeConversation.coach : activeConversation.consumer) : null
  const messagingUnavailable = Boolean(activeConversation?.blocked_by_me || activeConversation?.blocked_me)
  const isCoachProfile = activeConversation?.consumer_id === user.id
  const identity = activeOther && <>
    <ProfileAvatar profile={activeOther} className="avatar" />
    <span><strong>{activeOther.display_name}</strong><small>{isCoachProfile ? 'Entrenador' : 'Cliente'} · Ver perfil</small></span>
  </>
  const attach = async (event: React.ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0]
    if (!file || !active || messagingUnavailable) return
    event.currentTarget.value = ''
    const id = crypto.randomUUID()
    const path = `${active}/${user.id}/${id}-${file.name.replace(/[^a-zA-Z0-9._-]/g, '-')}`
    const pending: ChatMessage = {
      id, conversation_id: active, sender_id: user.id, body: file.name,
      created_at: new Date().toISOString(), delivery_status: 'sending',
    }
    updateActiveMessages(items => mergeMessage(items, pending))
    try {
      const { error } = await supabase.storage.from('chat-files').upload(path, file)
      if (error) throw error
      await deliver({ ...pending, attachment_path: path })
    } catch (error) {
      updateActiveMessages(items => items.filter(item => item.id !== id))
      toast.error(error instanceof Error ? error.message : 'No se pudo adjuntar el archivo')
    }
  }
  const openAttachment = async (path: string) => {
    const { data, error } = await supabase.storage.from('chat-files').createSignedUrl(path, 300)
    if (error) return toast.error(error.message)
    window.open(data.signedUrl, '_blank', 'noopener,noreferrer')
  }
  const submitReport = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    if (!active || !activeOther?.id || busy) return
    const form = new FormData(event.currentTarget)
    const reason = String(form.get('reason') || '')
    const details = String(form.get('details') || '')
    const blockAfter = form.get('block_after') === 'on'
    setBusy(true)
    try {
      await api('/api/v1/reports', {
        method: 'POST',
        body: JSON.stringify({
          conversation_id: active,
          message_id: reportContext?.messageId || null,
          reported_user_id: activeOther.id,
          reason,
          details,
        }),
      })
      if (blockAfter && !activeConversation?.blocked_by_me) {
        const block = await api<BlockedUserRecord>('/api/v1/blocks', {
          method: 'POST',
          body: JSON.stringify({ user_id: activeOther.id }),
        })
        setBlockedUsers((items) => [block, ...items.filter((item) => item.blocked_id !== block.blocked_id)])
        setConversations((items) => items.map((item) => (item.id === active ? { ...item, blocked_by_me: true } : item)))
      }
      setReportContext(null)
      toast.success('Denuncia enviada al equipo')
    } catch (error) {
      toast.error(error instanceof Error ? error.message : 'No se pudo denunciar')
    } finally {
      setBusy(false)
    }
  }
  const blockActiveUser = async () => {
    if (!activeOther?.id || !active || busy) return
    setBusy(true)
    try {
      const row = await api<BlockedUserRecord>('/api/v1/blocks', {
        method: 'POST',
        body: JSON.stringify({ user_id: activeOther.id }),
      })
      setBlockedUsers((items) => [row, ...items.filter((item) => item.blocked_id !== row.blocked_id)])
      setConversations((items) => items.map((item) => (item.id === active ? { ...item, blocked_by_me: true } : item)))
      toast.success('Usuario bloqueado. Ya no puede enviarte mensajes.')
    } catch (error) {
      toast.error(error instanceof Error ? error.message : 'No se pudo bloquear')
    } finally {
      setBusy(false)
    }
  }
  const unblockUser = async (blockedUserId: string) => {
    if (busy) return
    setBusy(true)
    try {
      await api(`/api/v1/blocks/${blockedUserId}`, { method: 'DELETE' })
      setBlockedUsers((items) => items.filter((item) => item.blocked_id !== blockedUserId))
      setConversations((items) =>
        items.map((item) => {
          const otherId = item.consumer_id === user.id ? item.coach_id : item.consumer_id
          return otherId === blockedUserId ? { ...item, blocked_by_me: false } : item
        }),
      )
      toast.success('Usuario desbloqueado')
    } catch (error) {
      toast.error(error instanceof Error ? error.message : 'No se pudo desbloquear')
    } finally {
      setBusy(false)
    }
  }
  const content = (
    <>
      <div className="account-section-bar">
        <div className="account-section-copy">
          {returnTarget && (
            <button
              type="button"
              className="back-link messages-back-btn"
              onClick={() => {
                try { sessionStorage.removeItem('cc-messages-return') } catch { /* ignore storage errors */ }
                navigate(returnTarget.returnTo)
              }}
            >
              <ArrowLeft aria-hidden="true" /> {returnTarget.returnLabel}
            </button>
          )}
          <h2>Tus conversaciones</h2>
        </div>
        <button className={`blocked-users-toggle ${showBlocked ? 'active' : ''}`} onClick={() => setShowBlocked((value) => !value)} aria-expanded={showBlocked}>
          <UserRoundX aria-hidden="true" />
          <span>Usuarios bloqueados</span>
          <strong>{blockedUsers.length}</strong>
        </button>
      </div>
      {loadError && <p className="inbox-error" role="alert">{loadError}</p>}
      {showBlocked && (
        <section className="blocked-users-panel" aria-label="Usuarios bloqueados">
          <header>
            <h2>Usuarios bloqueados</h2>
            <button className="icon-button" onClick={() => setShowBlocked(false)} aria-label="Cerrar usuarios bloqueados"><X /></button>
          </header>
          <div>
            {blockedUsers.map((item) => (
              <article key={item.blocked_id}>
                <span className="avatar">{(item.profile?.display_name || 'CC').slice(0, 2).toUpperCase()}</span>
                <div><strong>{item.profile?.display_name || 'Usuario de CoachConnect'}</strong><small>Bloqueado el {new Date(item.created_at).toLocaleDateString('es-ES')}</small></div>
                <button onClick={() => unblockUser(item.blocked_id)} disabled={busy}><Unlock aria-hidden="true" /> Desbloquear</button>
              </article>
            ))}
            {!blockedUsers.length && <Empty title="No has bloqueado a nadie." copy="Cuando bloquees a una persona desde un chat, podrás administrarla aquí." />}
          </div>
        </section>
      )}
      <div className="inbox">
        <aside>
          <div className="inbox-list-label"><span>Conversaciones</span><strong>{conversations.length}</strong></div>
          {conversationsLoading ? <LoadingBlock label="Cargando conversaciones" /> : conversations.map((item) => {
            const other = item.consumer_id === user.id ? item.coach : item.consumer
            return (
              <button
                className={active === item.id ? 'active' : ''}
                key={item.id}
                onClick={() => chooseConversation(item.id)}
                onMouseEnter={() => loadConversationMessages && void loadConversationMessages(item.id)}
                onFocus={() => loadConversationMessages && void loadConversationMessages(item.id)}
              >
                {other ? <ProfileAvatar profile={other} className="avatar" /> : <span className="avatar">CC</span>}
                <span>
                  <strong>{other?.display_name || 'CoachConnect'}</strong>
                  {(item.blocked_by_me || item.blocked_me) && <small>{item.blocked_by_me ? 'Bloqueado por ti' : 'Mensajería no disponible'}</small>}
                </span>
                {(item.blocked_by_me || item.blocked_me) && <Ban className="conversation-blocked-icon" />}
              </button>
            )
          })}
          {!conversationsLoading && !conversations.length && <p>Aún no tienes conversaciones.</p>}
        </aside>
        <div className="conversation">
          {active ? (
            <>
              <div className="conversation-actions">
                {activeOther && !messagingUnavailable ? isCoachProfile
                  ? <Link className="chat-identity" to={`/entrenadores/${activeOther.id}`}>{identity}</Link>
                  : <button type="button" className="chat-identity" onClick={() => setProfileOpen(true)}>{identity}</button>
                  : <strong>{activeOther?.display_name || 'CoachConnect'}</strong>}
                <div>
                  <button className="chat-action report" onClick={() => setReportContext({})}><Flag /> Denunciar</button>
                  {activeConversation?.blocked_by_me ? (
                    <button className="chat-action" onClick={() => activeOther?.id && unblockUser(activeOther.id)} disabled={busy}><Unlock /> Desbloquear</button>
                  ) : (
                    <button className="chat-action danger" onClick={blockActiveUser} disabled={busy}><Ban /> Bloquear</button>
                  )}
                </div>
              </div>
              {messagingUnavailable && (
                <div className="chat-restriction-banner"><MessageSquareOff /><div><strong>Mensajería detenida</strong><span>{activeConversation?.blocked_by_me ? 'Has bloqueado a esta persona. Desbloquéala para volver a conversar.' : 'No es posible intercambiar mensajes con esta persona.'}</span></div></div>
              )}
              <div className="chat-messages" ref={chatPanel} role="log" aria-label="Mensajes de la conversación">
                {messagesLoading ? <LoadingBlock label="Cargando mensajes" /> : messages.map((item) => {
                  const disputeMatch = typeof item.body === 'string' ? item.body.match(/^\[\[dispute:([a-zA-Z0-9-]+)\]\]\s*(.*)$/s) : null
                  if (disputeMatch) {
                    const disputeBookingId = disputeMatch[1]
                    const noticeText = disputeMatch[2] || 'Se ha abierto una incidencia sobre una sesión. Revisa las versiones y llega a un acuerdo.'
                    const disputeHref = activeConversation?.coach_id === user.id
                      ? `/profesional?tab=incidents&dispute=${encodeURIComponent(disputeBookingId)}`
                      : `/cuenta/incidencias?dispute=${encodeURIComponent(disputeBookingId)}`
                    return (
                      <div className="message-dispute-card" key={item.id}>
                        <div className="message-dispute-card-copy">
                          <strong><ShieldAlert aria-hidden="true" /> Incidencia abierta</strong>
                          <p>{noticeText}</p>
                        </div>
                        <div className="message-dispute-card-foot">
                          <time dateTime={item.created_at}>{sessionTime(item.created_at)}</time>
                          <Link className="button button-primary button-sm" to={disputeHref}>
                            Ir a la disputa <ArrowRight aria-hidden="true" />
                          </Link>
                        </div>
                      </div>
                    )
                  }
                  return (
                    <div data-incoming={item.sender_id !== user.id && !item.read_at ? item.id : undefined} className={`message ${item.sender_id === user.id ? 'outgoing' : 'incoming'} ${item.delivery_status === 'sending' ? 'sending' : ''}`} key={item.id}>
                      {item.service_id && item.sender_id === activeConversation?.coach_id
                        ? <TrainingAttachment item={item} own={user.id === item.sender_id} /> : item.body}
                      {item.attachment_path && <button className="attachment-link" onClick={() => openAttachment(item.attachment_path || '')}><Paperclip /> Abrir archivo</button>}
                      <small className="message-meta"><time dateTime={item.created_at}>{sessionTime(item.created_at)}</time>
                        {item.sender_id === user.id && <MessageDelivery message={item} />}
                      </small>
                      {item.delivery_status === 'failed' && <button className="retry-message" disabled={messagingUnavailable} onClick={() => void deliver(item)}>Reintentar</button>}
                      {item.sender_id !== user.id && <button className="message-report-button" onClick={() => setReportContext({ messageId: item.id })} aria-label="Denunciar este mensaje"><Flag /></button>}
                    </div>
                  )
                })}
                {!messagesLoading && !messages.length && (
                  <p className="chat-empty-state">
                    Todavía no hay mensajes{activeOther?.display_name ? ` con ${activeOther.display_name}` : ''}. Escribe el primer mensaje para empezar a coordinar el entrenamiento.
                  </p>
                )}
              </div>
              <form className={`chat-composer ${messagingUnavailable ? 'disabled' : ''}`} onSubmit={send}>
                {activeConversation?.coach_id === user.id && !messagingUnavailable && <>
                  <button type="button" aria-label="Adjuntar entrenamiento" title="Adjuntar entrenamiento" onClick={() => setPickerOpen(true)}><Dumbbell /></button>
                  {pickerOpen && <TrainingPicker key={active} onClose={() => setPickerOpen(false)} onPick={offer => {
                    setPickerOpen(false)
                    if (active) void deliver({ id: crypto.randomUUID(), conversation_id: active, sender_id: user.id,
                      service_id: offer.id, body: offer.name, created_at: new Date().toISOString() })
                  }} />}
                </>}
                <label className="attachment-button" aria-label="Adjuntar archivo"><Paperclip /><input type="file" accept=".pdf,image/jpeg,image/png,image/webp" onChange={attach} disabled={messagingUnavailable || busy} /></label>
                <input aria-label="Mensaje" maxLength={4000} value={body} onChange={(event) => setBody(event.target.value)} placeholder={messagingUnavailable ? 'Desbloquea al usuario para escribir' : 'Escribe un mensaje…'} disabled={busy || messagingUnavailable} />
                <button type="submit" aria-label="Enviar" disabled={busy || messagingUnavailable || !body.trim()}>{busy ? <LoaderCircle className="spin" /> : <Send />}</button>
              </form>
            </>
          ) : conversationsLoading ? <LoadingBlock label="Preparando tu bandeja" /> : <Empty title="Elige una conversación." copy="Tus mensajes aparecerán aquí." />}
        </div>
      </div>
      {profileOpen && activeOther && !messagingUnavailable && !isCoachProfile &&
        <ClientOperationalProfileModal clientId={activeOther.id} clientName={activeOther.display_name}
          chatProfile={activeOther} onClose={() => setProfileOpen(false)} />}
      {reportContext && (
        <div className="dialog-backdrop" onMouseDown={(event) => event.target === event.currentTarget && setReportContext(null)}>
          <form className="report-dialog" role="dialog" aria-modal="true" aria-labelledby="report-title" onSubmit={submitReport}>
            <header>
              <h2 id="report-title">Denunciar a {activeOther?.display_name || 'este usuario'}</h2>
              <button type="button" className="icon-button" onClick={() => setReportContext(null)} aria-label="Cerrar denuncia"><X /></button>
            </header>
            <p>El equipo de operaciones revisará el contexto de la conversación. La otra persona no sabrá quién realizó la denuncia.</p>
            {reportContext.messageId && <div className="reported-message-note"><Flag aria-hidden="true" /> Se adjuntará el mensaje seleccionado como evidencia.</div>}
            <label>Motivo<select name="reason" required defaultValue=""><option value="" disabled>Selecciona un motivo</option><option>Acoso o comportamiento abusivo</option><option>Contenido inapropiado</option><option>Fraude o intento de estafa</option><option>Riesgo para la seguridad</option><option>Suplantación de identidad</option><option>Otro motivo</option></select></label>
            <label>Cuéntanos qué ha ocurrido<textarea name="details" maxLength={1200} rows={4} /></label>
            {!activeConversation?.blocked_by_me && <label className="report-block-option"><input type="checkbox" name="block_after" /><span><strong>Bloquear también a esta persona</strong><small>No podréis enviaros más mensajes hasta que la desbloquees.</small></span></label>}
            <footer><button type="button" className="text-button" onClick={() => setReportContext(null)}>Cancelar</button><Button type="submit" disabled={busy}>{busy ? 'Enviando…' : 'Enviar denuncia'}</Button></footer>
          </form>
        </div>
      )}
    </>
  )
  if (inShell) return content
  return (
    <section className="account-shell account-layout">
      <AccountNavigation active="messages" />
      <div className="account-shell-panel">{content}</div>
    </section>
  )
}

type NotificationPreference = {
  category: 'chat' | 'reminders' | 'reviews' | 'summaries'
  email_enabled: boolean
  in_app_enabled: boolean
}

type ConnectedIntegration = {
  provider: 'google' | 'zoom'
  calendar_enabled?: boolean
  calendar_id?: string
}

function CommunicationSettings() {
  const workspace = useContext(AccountWorkspaceContext)
  const inShell = Boolean(workspace?.inShell)
  const [localPreferences, setLocalPreferences] = useState<NotificationPreference[]>([])
  const [localConnections, setLocalConnections] = useState<ConnectedIntegration[]>([])
  const preferences = inShell ? workspace!.notificationPreferences : localPreferences
  const setPreferences = inShell ? workspace!.setNotificationPreferences : setLocalPreferences
  const connections = inShell ? workspace!.connectedIntegrations : localConnections
  const setConnections = inShell ? workspace!.setConnectedIntegrations : setLocalConnections
  const loadCommunicationSettings = workspace?.loadCommunicationSettings
  const [busyKey, setBusyKey] = useState('')
  useEffect(() => {
    if (loadCommunicationSettings) {
      void loadCommunicationSettings()
      return
    }
    Promise.all([
      api<NotificationPreference[]>('/api/v1/notification-preferences'),
      api<{ providers: ConnectedIntegration[] }>('/api/v1/integrations'),
    ]).then(([nextPreferences, integrations]) => {
      setLocalPreferences(nextPreferences)
      setLocalConnections(integrations.providers)
    }).catch(() => undefined)
  }, [loadCommunicationSettings])
  const updatePreference = async (preference: NotificationPreference, channel: 'email_enabled' | 'in_app_enabled') => {
    const next = { ...preference, [channel]: !preference[channel] }
    setBusyKey(`${preference.category}:${channel}`)
    try {
      const saved = await api<NotificationPreference>('/api/v1/notification-preferences', { method: 'PATCH', body: JSON.stringify(next) })
      setPreferences((items) => items.map((item) => item.category === saved.category ? saved : item))
    } catch (error) {
      toast.error(error instanceof Error ? error.message : 'No se pudo guardar la preferencia')
    } finally { setBusyKey('') }
  }
  const connectGoogle = async () => {
    setBusyKey('google')
    try {
      const result = await api<{ url: string }>('/api/v1/integrations/google/oauth-url')
      window.location.assign(result.url)
    } catch (error) {
      toast.error(error instanceof Error ? error.message : 'No se pudo conectar Google')
      setBusyKey('')
    }
  }
  const google = connections.find((connection) => connection.provider === 'google')
  const toggleCalendar = async () => {
    if (!google) return void connectGoogle()
    setBusyKey('calendar')
    try {
      const saved = await api<ConnectedIntegration>('/api/v1/integrations/google/calendar', {
        method: 'PATCH', body: JSON.stringify({ enabled: !google.calendar_enabled, calendar_id: google.calendar_id || 'primary' }),
      })
      setConnections((items) => items.map((item) => item.provider === 'google' ? saved : item))
      toast.success(saved.calendar_enabled ? 'Las reservas se añadirán a Google Calendar' : 'Sincronización de calendario desactivada')
    } catch (error) { toast.error(error instanceof Error ? error.message : 'No se pudo actualizar Calendar') }
    finally { setBusyKey('') }
  }
  const labels: Record<NotificationPreference['category'], [string, string]> = {
    chat: ['Mensajes sin leer', 'Un resumen por correo tras 15 minutos; se cancela si ya has leído la conversación.'],
    reminders: ['Recordatorios de sesiones', 'Avisos 24 horas y 1 hora antes del entrenamiento.'],
    reviews: ['Valoraciones', 'Recordatorios para dejar una valoración después del entrenamiento.'],
    summaries: ['Resúmenes de actividad', 'Novedades agrupadas que no requieren una acción inmediata.'],
  }
  return <section className="communication-settings">
    <div><h2>Decide qué avisos recibes.</h2><p>Pagos, cambios de reserva, seguridad y moderación se envían siempre.</p></div>
    <div className="preference-table">
      <div className="preference-head"><span>Tipo de aviso</span><span>Correo</span><span>En la app</span></div>
      {preferences.map((preference) => <div className="preference-row" key={preference.category}>
        <span><strong>{labels[preference.category][0]}</strong><small>{labels[preference.category][1]}</small></span>
        <button type="button" className={preference.email_enabled ? 'switch active' : 'switch'} aria-pressed={preference.email_enabled} aria-label={`Correo para ${labels[preference.category][0]}`} disabled={Boolean(busyKey)} onClick={() => updatePreference(preference, 'email_enabled')}><span /></button>
        <button type="button" className={preference.in_app_enabled ? 'switch active' : 'switch'} aria-pressed={preference.in_app_enabled} aria-label={`Notificación en la app para ${labels[preference.category][0]}`} disabled={Boolean(busyKey)} onClick={() => updatePreference(preference, 'in_app_enabled')}><span /></button>
      </div>)}
    </div>
    <div className="calendar-connection"><CalendarDays aria-hidden="true" /><span><strong>Google Calendar</strong><small>{google ? google.calendar_enabled ? 'Las reservas confirmadas y sus cambios se sincronizan con tu calendario.' : 'Google está conectado, pero la sincronización está pausada.' : 'Conecta Google para añadir y actualizar tus entrenamientos.'}</small></span><Button type="button" onClick={toggleCalendar} disabled={Boolean(busyKey)}>{busyKey === 'calendar' || busyKey === 'google' ? <LoaderCircle className="spin" aria-hidden="true" /> : google?.calendar_enabled ? <Check aria-hidden="true" /> : <Plus aria-hidden="true" />}{google?.calendar_enabled ? 'Activo' : google ? 'Activar' : 'Conectar'}</Button></div>
  </section>
}

function Notifications({ onAuth }: { onAuth: () => void }) {
  const { user, loading } = useAuth()
  const navigate = useNavigate()
  const workspace = useContext(AccountWorkspaceContext)
  const inShell = Boolean(workspace?.inShell)
  const [localItems, setLocalItems] = useState<any[]>([])
  const [localItemsLoading, setLocalItemsLoading] = useState(true)
  const [localLoadError, setLocalLoadError] = useState('')
  const items = inShell ? workspace!.notifications : localItems
  const setItems = inShell ? workspace!.setNotifications : setLocalItems
  const userId = user?.id ?? null
  const itemsLoading = inShell ? !workspace!.notificationsReady : localItemsLoading
  const loadError = inShell ? workspace!.notificationsError : localLoadError
  const loadNotifications = workspace?.loadNotifications
  useEffect(() => {
    if (!userId) {
      setLocalItemsLoading(false)
      return
    }
    if (loadNotifications) {
      void loadNotifications()
    } else {
      setLocalItemsLoading(true)
      setLocalLoadError('')
      api<any[]>('/api/v1/notifications')
        .then(setLocalItems)
        .catch((error) => setLocalLoadError(error instanceof Error ? error.message : 'No se pudieron cargar las notificaciones'))
        .finally(() => setLocalItemsLoading(false))
    }
    const channel = supabase
      .channel(`notifications:${userId}`)
      .on(
        'postgres_changes',
        {
          event: 'INSERT',
          schema: 'public',
          table: 'notifications',
          filter: `user_id=eq.${userId}`,
        },
        (payload) => setItems((current) => [payload.new, ...current.filter((item) => item.id !== (payload.new as any)?.id)]),
      )
      .subscribe()
    return () => {
      void supabase.removeChannel(channel)
    }
  }, [userId, loadNotifications, setItems])
  if (!inShell && loading) return <LoadingPage />
  if (!user) return <AuthRequired onAuth={onAuth} title="Tus notificaciones" />
  const open = async (item: any) => {
    if (!item.read_at) {
      await api(`/api/v1/notifications/${item.id}/read`, { method: 'PATCH' })
      setItems((current) => current.map((currentItem) => (currentItem.id === item.id ? { ...currentItem, read_at: new Date().toISOString() } : currentItem)))
    }
    if (item.action_url) {
      if (item.action_url.startsWith('/')) navigate(item.action_url)
      else window.location.assign(item.action_url)
    }
  }
  const content = (
    <>
      <div className="account-section-bar">
        <div className="account-section-copy">
          <h2>Notificaciones</h2>
        </div>
        <Link className="account-inline-link" to="/cuenta?tab=notificaciones">
          <Settings aria-hidden="true" /> Preferencias de avisos
        </Link>
      </div>
      <div className="notification-list">
        {itemsLoading ? <LoadingBlock label="Cargando notificaciones" /> : items.map((item) => (
          <button key={item.id} className={item.read_at ? 'read' : 'unread'} onClick={() => open(item)}>
            <Bell aria-hidden="true" />
            <span>
              <strong>{item.title}</strong>
              <small>{item.body}</small>
            </span>
            <time>{new Date(item.created_at).toLocaleString('es-ES')}</time>
          </button>
        ))}
        {loadError && !itemsLoading && <p className="form-error" role="alert">{loadError}</p>}
        {!itemsLoading && !loadError && !items.length && <Empty title="Todo al día." copy="Aquí aparecerán mensajes, reservas y cambios importantes." />}
      </div>
    </>
  )
  if (inShell) return content
  return (
    <section className="account-shell account-layout">
      <AccountNavigation active="notifications" />
      <div className="account-shell-panel">{content}</div>
    </section>
  )
}

const REQUEST_STATUS_LABELS: Record<string, string> = {
  awaiting_coach: 'Pendiente de respuesta',
  accepted: 'Aceptada',
  rejected: 'Rechazada',
  expired: 'Expirada',
  cancelled: 'Cancelada',
}

const REVIEW_DIMENSION_LABELS: Record<string, string> = {
  punctuality: 'Puntualidad',
  communication: 'Comunicación',
  respect: 'Trato y respeto',
  quality: 'Calidad',
  personalization: 'Personalización',
  safety: 'Seguridad',
}

export function ProPortal({ onAuth }: { onAuth: () => void }) {
  const { user, loading } = useAuth()
  const workspace = useContext(AccountWorkspaceContext)
  const inShell = Boolean(workspace?.inShell)
  const [localProfile, setLocalProfile] = useState<Profile | null>(null)
  const [localOverviewData, setLocalOverviewData] = useState<ProfessionalOverviewData | null>(null)
  const [localLoadedUserId, setLocalLoadedUserId] = useState<string | null>(null)
  const [selectedHistoryBooking, setSelectedHistoryBooking] = useState<BookingRecord | null>(null)
  const [portalSearch, setPortalSearch] = useSearchParams()
  const tab = (portalSearch.get('tab') || 'overview') as ProTabKey
  const profile = inShell ? workspace!.profile : localProfile
  const setProfile = inShell ? workspace!.setProfile : setLocalProfile
  const userId = user?.id ?? null
  const localProTabs = useProTabsStore(inShell ? null : userId)
  const proTabs = inShell ? workspace!.proTabs : localProTabs
  const overviewData = inShell ? workspace!.proOverview : localOverviewData
  const hasCoachProfile = Boolean(overviewData?.coachProfile?.user_id)
  const setOverviewData = inShell ? workspace!.setProOverview : setLocalOverviewData
  const proReady = inShell ? workspace!.proReady : Boolean(userId && localLoadedUserId === userId)
  const loadProOverview = workspace?.loadProOverview
  const setTab = (nextTab: string) => {
    const next = new URLSearchParams(portalSearch)
    next.delete('booking')
    next.delete('edit')
    next.set('tab', nextTab)
    setPortalSearch(next)
  }
  useEffect(() => {
    if (!userId) return
    if (loadProOverview) {
      void loadProOverview()
      return
    }
    let current = true
    Promise.all([
      api<Profile>('/api/v1/me').catch(() => null),
      api<CoachProfileRecord & { availability_rules?: any[]; stripe_account_id?: string | null }>('/api/v1/coach/profile').catch(() => null),
      api<CoachServiceRecord[]>('/api/v1/coach/services').catch(() => []),
      api<BookingRecord[]>('/api/v1/bookings?perspective=coach').catch(() => []),
    ]).then(([nextProfile, coachProfile, services, bookings]) => {
      if (!current) return
      setLocalProfile(nextProfile)
      setLocalOverviewData({ coachProfile, services, bookings })
      setLocalLoadedUserId(userId)
    })
    return () => { current = false }
  }, [userId, loadProOverview])

  useEffect(() => {
    if (!userId || !proReady) return
    if (hasCoachProfile) proTabs.warmAllTabs(true)
  }, [userId, proReady, proTabs, hasCoachProfile])

  const loadNotifications = workspace?.loadNotifications
  useEffect(() => {
    if (!hasCoachProfile || !loadNotifications) return
    const update = () => { if (!document.hidden) void loadNotifications() }
    update()
    const timer = window.setInterval(update, 30000)
    window.addEventListener('focus', update)
    return () => { window.clearInterval(timer); window.removeEventListener('focus', update) }
  }, [hasCoachProfile, loadNotifications])
  const newBookings = workspace?.notifications.filter(item => !item.read_at &&
    ['booking.confirmed', 'booking.credit_reserved'].includes(item.kind) && item.action_url?.startsWith('/profesional?')) ?? []

  if (loading || (user && (inShell ? !workspace!.profileReady : !proReady))) return <LoadingPage />
  if (!user) return <AuthRequired onAuth={onAuth} title="Gestiona tu perfil profesional" coach />

  const pendingRequestsCount = proTabs.requests.filter((item) => item.status === 'awaiting_coach').length
  const pendingReviewsCount = proTabs.pendingCoachFeedback.length
  const servicesCount = overviewData?.services.length || 0

  type ProSubNavItem = {
    key: ProTabKey
    label: string
    icon: typeof LayoutGrid
    badge?: number
    attention?: boolean
  }
  type ProNavGroup = {
    id: 'summary' | 'trainings' | 'growth' | 'promo' | 'profile' | 'payments'
    label: string
    icon: typeof LayoutGrid
    defaultTab: ProTabKey
    items: ProSubNavItem[]
  }

  const allNavGroups: ProNavGroup[] = [
    {
      id: 'summary',
      label: 'Resumen',
      icon: LayoutGrid,
      defaultTab: 'overview',
      items: [
        { key: 'overview', label: 'General', icon: LayoutGrid },
        { key: 'stats', label: 'Estadísticas', icon: BarChart3 },
      ],
    },
    {
      id: 'trainings',
      label: 'Entrenamientos',
      icon: Dumbbell,
      defaultTab: 'requests',
      items: [
        { key: 'requests', label: 'Solicitudes', icon: Inbox, badge: pendingRequestsCount || undefined, attention: pendingRequestsCount > 0 },
        { key: 'availability', label: 'Agenda', icon: CalendarDays },
        { key: 'history', label: 'Historial', icon: History },
        { key: 'services', label: 'Servicios', icon: Briefcase, badge: servicesCount || undefined },
      ],
    },
    {
      id: 'growth',
      label: 'Mi crecimiento',
      icon: TrendingUp,
      defaultTab: 'recognition',
      items: [
        { key: 'recognition', label: 'Reconocimiento', icon: Award, attention: Boolean(proTabs.recognitionData?.grace?.active) },
        { key: 'reviews', label: 'Valoraciones', icon: Star, badge: pendingReviewsCount || undefined, attention: pendingReviewsCount > 0 },
        { key: 'referrals', label: 'Invitaciones', icon: Gift },
      ],
    },
    {
      id: 'promo',
      label: 'Estudio de promoción',
      icon: QrCode,
      defaultTab: 'promo',
      items: [
        { key: 'promo', label: 'Editor de material promocional', icon: QrCode },
      ],
    },
    {
      id: 'profile',
      label: 'Mi perfil',
      icon: UserRound,
      defaultTab: 'profile',
      items: [
        { key: 'profile', label: 'Información', icon: UserRound },
        { key: 'validation', label: 'Verificación', icon: BadgeCheck },
        { key: 'video', label: 'Vídeo', icon: Video },
        { key: 'socials', label: 'Redes sociales', icon: Share2 },
        { key: 'incidents', label: 'Incidencias', icon: ShieldAlert },
      ],
    },
    {
      id: 'payments',
      label: 'Pagos',
      icon: CreditCard,
      defaultTab: 'payments_income',
      items: [
        { key: 'payments_income', label: 'Ingresos', icon: Wallet },
        { key: 'payments_commissions', label: 'Comisiones', icon: Percent },
        { key: 'payments_credit', label: 'Crédito', icon: Gift },
        { key: 'integrations', label: 'Cuenta de cobro', icon: CreditCard },
      ],
    },
  ]

  const isOnboardingStage =
    hasCoachProfile &&
    !servicesCount &&
    !overviewData?.bookings.length &&
    overviewData?.coachProfile?.verification_status !== 'verified'

  const allowedKeys = new Set<ProTabKey>(
    !hasCoachProfile
      ? ['overview', 'profile']
      : isOnboardingStage
        ? ['overview', 'profile', 'validation', 'video', 'socials', 'availability', 'services', 'integrations']
        : allNavGroups.flatMap((group) => group.items.map((item) => item.key)),
  )

  const visibleGroups = allNavGroups
    .map((group) => ({
      ...group,
      items: group.items.filter((item) => allowedKeys.has(item.key)),
    }))
    .filter((group) => group.items.length > 0)

  const activeGroup = visibleGroups.find((group) => group.items.some((item) => item.key === tab)) || visibleGroups[0]

  const profilePrerequisites: Partial<Record<ProTabKey, string>> = {
    history: 'Guarda tu perfil para consultar tu historial de entrenamientos.',
    requests: 'Guarda tu perfil para recibir solicitudes.',
    reviews: 'Guarda tu perfil para consultar tus valoraciones.',
    integrations: 'Guarda tu perfil para configurar tu cuenta de cobro.',
    payments_income: 'Guarda tu perfil para consultar tus ingresos.',
    payments_commissions: 'Guarda tu perfil para consultar tus comisiones.',
    payments_credit: 'Guarda tu perfil para consultar tu crédito en comisiones.',
    recognition: 'Guarda tu perfil para consultar tus niveles e hitos.',
    referrals: 'Guarda tu perfil para consultar tu crédito en comisiones e invitaciones.',
    promo: 'Guarda tu perfil para crear materiales promocionales con tu código QR.',
    stats: 'Guarda tu perfil para consultar tus estadísticas orientativas de actividad.',
    validation: 'Cuando guardes tu perfil, podrás enviar tu título para validación.',
    video: 'Cuando guardes tu perfil, podrás subir tu vídeo y conectar tus videollamadas.',
    socials: 'Guarda tu perfil antes de añadir tus redes sociales.',
    incidents: 'Guarda tu perfil para gestionar tus incidencias.',
    availability: 'Guarda tu perfil para configurar tu disponibilidad.',
    services: 'Guarda tu perfil para empezar a ofrecer servicios.',
  }
  const needsProfile = !hasCoachProfile && Boolean(profilePrerequisites[tab])
  const hasAvailability = Boolean(overviewData?.coachProfile?.availability_rules?.length)
  const agendaLink = (
    <Link className="button button-primary button-md" to="/profesional?tab=availability">Ir a Agenda</Link>
  )
  const prefetchTab = (next: ProTabKey) => {
    if (hasCoachProfile || !profilePrerequisites[next]) proTabs.prefetchTab(next)
  }

  const shellBody = !proReady ? (
    <LoadingBlock label="Preparando tu panel profesional" />
  ) : (
    <div className="pro-shell">
      <aside className="pro-sidebar">
        <div className="pro-user">
          {profile && <ProfileAvatar profile={profile} className="pro-user-avatar" />}
          <div>
            <strong>{profile?.display_name || user.email}</strong>
            <span>{profile?.role === 'coach' ? 'Perfil profesional' : 'Completa tu alta'}</span>
          </div>
        </div>
        <nav className="pro-sidebar-nav" aria-label="Secciones del panel profesional">
          {visibleGroups.map((group) => {
            const GroupIcon = group.icon
            const groupActive = activeGroup?.id === group.id
            const groupBadge = group.items.reduce((sum, item) => sum + (item.attention && item.badge ? item.badge : 0), 0)
            const hasAttention = group.items.some((item) => item.attention)
            const targetTab = group.items.find((item) => item.key === group.defaultTab)?.key || group.items[0].key
            return (
              <button
                key={group.id}
                type="button"
                className={`pro-nav-group-trigger ${groupActive ? 'active' : ''}`}
                aria-current={groupActive ? 'page' : undefined}
                onMouseEnter={() => prefetchTab(targetTab)}
                onFocus={() => prefetchTab(targetTab)}
                onClick={() => {
                  if (!groupActive) setTab(targetTab)
                }}
              >
                <GroupIcon aria-hidden="true" />
                <span className="pro-sidebar-label">{group.label}</span>
                {groupBadge > 0 && (
                  <small className={`pro-sidebar-badge ${hasAttention ? 'is-attention' : ''}`} aria-hidden="true">
                    {groupBadge}
                  </small>
                )}
              </button>
            )
          })}
        </nav>
        <div className="pro-sidebar-footer">
          <Link className="workspace-switch-link" to="/reservas">
            <ArrowLeft aria-hidden="true" />
            <span className="pro-sidebar-label">Modo cliente</span>
          </Link>
          {profile?.admin_enabled && (
            <Link className="workspace-switch-link" to="/admin">
              <ShieldCheck aria-hidden="true" />
              <span className="pro-sidebar-label">Administración</span>
              <ArrowRight className="workspace-switch-arrow" aria-hidden="true" />
            </Link>
          )}
        </div>
      </aside>
      <div className="pro-content">
        {hasCoachProfile && newBookings.length > 0 && <Link className="pro-booking-notice" to="/notificaciones">
          <Bell aria-hidden="true" />
          <span><strong>{newBookings.length === 1 ? 'Nueva reserva' : newBookings.length + ' reservas nuevas'}</strong>
            {newBookings[0].body}</span>
          <ArrowRight aria-hidden="true" />
        </Link>}
        {activeGroup && activeGroup.items.length > 1 && (
          <nav className="pro-subtabs" aria-label={`Subsecciones de ${activeGroup.label}`}>
            {activeGroup.items.map((item) => {
              const SubIcon = item.icon
              const active = tab === item.key
              return (
                <button
                  key={item.key}
                  type="button"
                  className={`pro-subtab ${active ? 'active' : ''}`}
                  aria-current={active ? 'page' : undefined}
                  onMouseEnter={() => prefetchTab(item.key)}
                  onFocus={() => prefetchTab(item.key)}
                  onClick={() => setTab(item.key)}
                >
                  <SubIcon aria-hidden="true" />
                  <span>{item.label}</span>
                  {item.badge !== undefined && (
                    <small className={`pro-sidebar-badge ${item.attention ? 'is-attention' : ''}`} aria-hidden="true">
                      {item.badge}
                    </small>
                  )}
                </button>
              )
            })}
          </nav>
        )}
        <div className="pro-tab-stage" key={tab}>
          {tab === 'overview' && overviewData && (
            <ProOverview
              profile={profile}
              userId={user.id}
              onTab={setTab}
              data={overviewData}
              pendingRequestsCount={pendingRequestsCount}
              pendingReviewsCount={pendingReviewsCount}
              recognition={proTabs.recognitionData}
              onBookingUpdated={() => {
                if (loadProOverview) void loadProOverview()
              }}
            />
          )}
          {tab === 'history' && overviewData && hasCoachProfile && (
            <CoachTrainingHistory
              bookings={overviewData.bookings}
              onSelectBooking={(booking) => setSelectedHistoryBooking(booking)}
            />
          )}
          {tab === 'requests' && hasCoachProfile && (
            <BookingRequestsPanel
              store={proTabs}
              onDecisionSaved={() => {
                if (loadProOverview) void loadProOverview()
              }}
            />
          )}
          {tab === 'reviews' && hasCoachProfile && <CoachReviewsPanel store={proTabs} />}
          {needsProfile && (
            <Empty
              title="Completa tu perfil de entrenador"
              copy={profilePrerequisites[tab] || ''}
              action={<Link className="button button-primary button-md" to="/profesional?tab=overview">Ir a Resumen</Link>}
            />
          )}
          {tab === 'recognition' && hasCoachProfile && <CoachRecognitionPanel store={proTabs} />}
          {tab === 'referrals' && hasCoachProfile && <CoachReferralsPanel userId={user.id} />}
          {tab === 'promo' && hasCoachProfile && overviewData?.coachProfile && (
            <CoachPromoStudio
              coach={{
                userId: user.id,
                displayName:
                  overviewData.coachProfile.profiles?.display_name
                  || profile?.display_name
                  || user.email
                  || 'Entrenador',
                headline: overviewData.coachProfile.headline || '',
                bio: overviewData.coachProfile.bio || '',
                city: overviewData.coachProfile.city || profile?.city || '',
                mode: overviewData.coachProfile.mode || 'both',
                avatarUrl: overviewData.coachProfile.profiles?.avatar_url || profile?.avatar_url || null,
                rating: overviewData.coachProfile.rating,
                reviewCount: overviewData.coachProfile.review_count,
                yearsExperience: overviewData.coachProfile.years_experience,
                socialLinks: overviewData.coachProfile.social_links || null,
              }}
              services={overviewData.services || []}
              isVerified={
                overviewData.coachProfile.verification_status === 'verified'
                || proTabs.credentials?.verification_status === 'verified'
              }
              onOpenTab={setTab}
            />
          )}
          {tab === 'stats' && hasCoachProfile && <CoachStatsPanel userId={user.id} />}
          {(tab === 'profile' || (tab === 'socials' && hasCoachProfile)) && (
            <CoachOnboarding
              key={tab}
              section={tab === 'socials' ? 'socials' : 'info'}
              accountProfile={profile}
              current={overviewData?.coachProfile || null}
              onSaved={(saved) => {
                setOverviewData((data) =>
                  data
                    ? { ...data, coachProfile: { ...data.coachProfile, ...saved } as ProfessionalOverviewData['coachProfile'] }
                    : data,
                )
                void api<Profile>('/api/v1/me').then(setProfile)
              }}
            />
          )}
          {tab === 'services' && hasCoachProfile && !hasAvailability && servicesCount === 0 && (
            <Empty title="Configura tu agenda" copy="Guarda al menos una franja horaria para crear un servicio." action={agendaLink} />
          )}
          {tab === 'services' && hasCoachProfile && (hasAvailability || servicesCount > 0) && (
            <ServicesForm
              agendaLink={hasAvailability ? null : agendaLink}
              services={overviewData?.services || []}
              setServices={(updater) =>
                setOverviewData((data) =>
                  data ? { ...data, services: updater(data.services) } : data,
                )
              }
              store={proTabs}
            />
          )}
          {tab === 'availability' && hasCoachProfile && (
            <AvailabilityForm
              requestedBookingId={portalSearch.get('booking')}
              coachProfile={overviewData?.coachProfile || null}
              onProfilePatched={(patch) =>
                setOverviewData((data) =>
                  data && data.coachProfile
                    ? { ...data, coachProfile: { ...data.coachProfile, ...patch } }
                    : data,
                )
              }
              store={proTabs}
            />
          )}
          {tab === 'validation' && hasCoachProfile && <CredentialForm userId={user.id} store={proTabs} section="verification" />}
          {tab === 'video' && hasCoachProfile && (
            <div className="pro-video-stack">
              <CredentialForm userId={user.id} store={proTabs} section="video" />
              <Integrations store={proTabs} mode="video" />
            </div>
          )}
          {tab === 'incidents' && hasCoachProfile && <CoachIncidentsPanel userId={user.id} />}
          {(tab === 'payments_income' || tab === 'payments_commissions' || tab === 'payments_credit' || tab === 'integrations') && hasCoachProfile && (
            <CoachPaymentsPanel
              subtab={
                tab === 'payments_income'
                  ? 'income'
                  : tab === 'payments_commissions'
                    ? 'commissions'
                    : tab === 'payments_credit'
                      ? 'credit'
                      : 'payout'
              }
              userId={user.id}
              bookings={overviewData?.bookings || []}
              store={proTabs}
              onOpenTab={setTab}
            />
          )}
        </div>
      </div>
      {selectedHistoryBooking && (
        <BookingDetailsDialog
          booking={selectedHistoryBooking}
          perspective="coach"
          currentUserId={user.id}
          onClose={() => setSelectedHistoryBooking(null)}
          onSaved={() => {
            setSelectedHistoryBooking(null)
            if (loadProOverview) void loadProOverview()
          }}
        />
      )}
    </div>
  )
  return (
    <section className="pro-screen">
      <div className="pro-header">
        <div className="pro-header-profile">
          <h1>Panel profesional</h1>
        </div>
        <div className="pro-header-actions">
          {profile?.role === 'coach' && <Link className="preview-link" to={`/entrenadores/${user.id}?preview=1`}><Eye aria-hidden="true" /> Ver como cliente</Link>}
          <Link className="back-link" to="/reservas"><ArrowLeft aria-hidden="true" /> Volver a modo cliente</Link>
        </div>
      </div>
      {shellBody}
    </section>
  )
}

function ProOverview({
  profile,
  userId,
  onTab,
  data,
  pendingRequestsCount,
  pendingReviewsCount,
  recognition,
  onBookingUpdated,
}: {
  profile: Profile | null
  userId: string
  onTab: (tab: string) => void
  data: ProfessionalOverviewData
  pendingRequestsCount: number
  pendingReviewsCount: number
  recognition: CoachRecognitionDashboard | null
  onBookingUpdated?: () => void
}) {
  const { coachProfile, services, bookings } = data
  const [selectedOverviewBooking, setSelectedOverviewBooking] = useState<BookingRecord | null>(null)
  const now = Date.now()
  const upcoming = bookings
    .filter((item) => new Date(item.ends_at).getTime() >= now && ['pending_payment', 'awaiting_coach', 'confirmed'].includes(item.status))
    .sort((a, b) => new Date(a.starts_at).getTime() - new Date(b.starts_at).getTime())
  const past = bookings
    .filter((item) => !(item.status === 'pending_payment' && !item.request_expires_at && new Date(item.ends_at).getTime() < now))
    .filter((item) => new Date(item.ends_at).getTime() < now || ['completed', 'cancelled', 'disputed', 'refunded', 'no_show'].includes(item.status))
    .sort((a, b) => new Date(b.starts_at).getTime() - new Date(a.starts_at).getTime())
  const nextSession = upcoming[0] || null
  const visibleUpcoming = upcoming.slice(0, 4)
  const visiblePast = past.slice(0, 4)
  const netRevenue =
    bookings
      .filter((item) => ['confirmed', 'completed'].includes(item.status))
      .reduce((sum, item) => sum + item.amount_cents - (item.platform_fee_cents ?? Math.round(item.amount_cents * 0.15)), 0) / 100
  const checks = [
    {
      label: 'Completa tu perfil y especialidad',
      hint: 'Nombre, titular, ciudad y cómo trabajas',
      tab: 'profile',
      done: Boolean(coachProfile?.headline && coachProfile?.bio && coachProfile?.city),
    },
    {
      label: 'Configura tu disponibilidad',
      hint: 'Horario habitual y margen mínimo de reserva',
      tab: 'availability',
      done: Boolean(coachProfile?.availability_rules?.length),
    },
    {
      label: 'Añade un servicio con precio',
      hint: 'Sesión suelta, bono flexible o plan de sesiones',
      tab: 'services',
      done: services.length > 0,
    },
    {
      label: 'Sube tu título para revisión',
      hint: 'Necesario para activar tu perfil en las búsquedas',
      tab: 'validation',
      done: Boolean(coachProfile && coachProfile.verification_status !== 'draft' && coachProfile.verification_status !== 'rejected'),
    },
    {
      label: 'Conecta Stripe y videollamada',
      hint: 'Para recibir cobros y enlaces de videollamada',
      tab: 'integrations',
      done: Boolean(coachProfile?.stripe_account_id),
    },
  ]
  const doneCount = checks.filter((item) => item.done).length
  const progress = Math.round((doneCount / checks.length) * 100)
  const verificationStatus = coachProfile?.verification_status || 'draft'
  const publication = (
    {
      draft: 'Borrador privado',
      credentials_submitted: 'Documentación recibida',
      under_review: 'En revisión',
      verified: 'Perfil publicado',
      rejected: 'Requiere cambios',
      suspended: 'Perfil suspendido',
    } as Record<string, string>
  )[verificationStatus] || 'Borrador privado'

  return (
    <div className="pro-overview">
      <header className="pro-overview-head">
        <div>
          <h2>{profile?.role === 'coach' ? 'Resumen' : 'Completa tu perfil'}</h2>
          <p className="pro-overview-sub">
            {verificationStatus === 'verified'
              ? 'Tu perfil ya aparece en las búsquedas. Los clientes pueden verlo, escribirte y reservar.'
              : 'Tu perfil todavía es privado. Puedes previsualizarlo y se publicará al completar la validación.'}
          </p>
        </div>
        <div className="pro-overview-actions">
          <span className={`pro-status-pill status-${verificationStatus}`}>
            {publication}
          </span>
          {coachProfile && profile?.role !== 'coach' && (
            <Link className="preview-link" to={`/entrenadores/${userId}?preview=1`}>
              <Eye aria-hidden="true" /> Previsualizar
            </Link>
          )}
        </div>
      </header>

      {(pendingRequestsCount > 0 || pendingReviewsCount > 0) && (
        <div className="pro-attention-strip">
          {pendingRequestsCount > 0 && (
            <button type="button" className="pro-attention-card" onClick={() => onTab('requests')}>
              <Inbox aria-hidden="true" />
              <span className="pro-attention-copy">
                <strong>
                  {pendingRequestsCount === 1
                    ? '1 solicitud esperando respuesta'
                    : `${pendingRequestsCount} solicitudes esperando respuesta`}
                </strong>
                <small>Si no respondes en 12 horas, la autorización de pago se libera.</small>
              </span>
              <span className="pro-attention-cta">
                Revisar <ArrowRight aria-hidden="true" />
              </span>
            </button>
          )}
          {pendingReviewsCount > 0 && (
            <button type="button" className="pro-attention-card tone-info" onClick={() => onTab('reviews')}>
              <Star aria-hidden="true" />
              <span className="pro-attention-copy">
                <strong>
                  {pendingReviewsCount === 1
                    ? '1 sesión pendiente de valorar'
                    : `${pendingReviewsCount} sesiones pendientes de valorar`}
                </strong>
              </span>
              <span className="pro-attention-cta">
                Confirmar o valorar <ArrowRight aria-hidden="true" />
              </span>
            </button>
          )}
        </div>
      )}

      {coachProfile && <div className="pro-kpi-grid">
        <div className="pro-kpi-card">
          <span>Próximas sesiones</span>
          <strong>{upcoming.length}</strong>
          <small>
            {nextSession
              ? `Siguiente: ${new Date(nextSession.starts_at).toLocaleString('es-ES', { dateStyle: 'short', timeStyle: 'short' })}`
              : 'Sin reservas próximas'}
          </small>
        </div>
        <div className="pro-kpi-card">
          <span>Servicios activos</span>
          <strong>{services.length}</strong>
          {(coachProfile?.review_count || !services.length) && (
            <small>
              {coachProfile?.review_count
                ? `Valoración ${Number(coachProfile.rating || 0).toFixed(1)}/5 (${coachProfile.review_count})`
                : 'Añade tu primera oferta'}
            </small>
          )}
        </div>
        <div className="pro-kpi-card">
          <span>Ingresos netos</span>
          <strong>
            {netRevenue.toLocaleString('es-ES', {
              style: 'currency',
              currency: 'EUR',
            })}
          </strong>
          <small>Estimación después de comisión</small>
        </div>
      </div>}

      {coachProfile && (
        <section className="pro-sessions-glance" aria-label="Tus entrenamientos de un vistazo">
          <div className="pro-sessions-glance-col">
            <header className="pro-sessions-glance-head">
              <div>
                <h3><CalendarDays aria-hidden="true" /> Próximos entrenamientos</h3>
                <span>{upcoming.length}</span>
              </div>
              <button type="button" className="text-button visible-text-button" onClick={() => onTab('availability')}>
                Abrir agenda <ArrowRight aria-hidden="true" />
              </button>
            </header>
            {!upcoming.length ? (
              <p className="pro-sessions-glance-empty">No tienes sesiones programadas próximamente.</p>
            ) : (
              <div className="pro-sessions-glance-list">
                {visibleUpcoming.map((item) => {
                  const meta = sessionStatusMeta(item)
                  const StatusIcon = meta.Icon
                  const start = new Date(item.starts_at)
                  return (
                    <button
                      key={item.id}
                      type="button"
                      className="pro-session-glance-row"
                      onClick={() => setSelectedOverviewBooking(item)}
                    >
                      <div className="pro-session-glance-date">
                        <strong>{start.toLocaleDateString('es-ES', { day: 'numeric', month: 'short' })}</strong>
                        <span>{sessionTime(item.starts_at)}</span>
                      </div>
                      <div className="pro-session-glance-copy">
                        <strong>{item.coach_services?.name || 'Entrenamiento'}</strong>
                        <small>
                          {item.profiles?.display_name || 'Cliente'}
                          {item.coach_services?.mode === 'online' ? ' · Online' : item.private_location?.locality ? ` · ${item.private_location.locality}` : ''}
                        </small>
                      </div>
                      <span className={`booking-state-pill tone-${meta.tone}`}>
                        <StatusIcon aria-hidden="true" /> {meta.label}
                      </span>
                    </button>
                  )
                })}
                {upcoming.length > 4 && (
                  <button type="button" className="pro-glance-more" onClick={() => onTab('history')}>
                    Ver todos en historial ({upcoming.length})
                  </button>
                )}
              </div>
            )}
          </div>

          <div className="pro-sessions-glance-col">
            <header className="pro-sessions-glance-head">
              <div>
                <h3><History aria-hidden="true" /> Entrenamientos pasados</h3>
                <span>{past.length}</span>
              </div>
              <button type="button" className="text-button visible-text-button" onClick={() => onTab('history')}>
                Historial <ArrowRight aria-hidden="true" />
              </button>
            </header>
            {!past.length ? (
              <p className="pro-sessions-glance-empty">Cuando completes entrenamientos aparecerán aquí con su estado.</p>
            ) : (
              <div className="pro-sessions-glance-list">
                {visiblePast.map((item) => {
                  const meta = sessionStatusMeta(item)
                  const StatusIcon = meta.Icon
                  const start = new Date(item.starts_at)
                  return (
                    <button
                      key={item.id}
                      type="button"
                      className="pro-session-glance-row is-past"
                      onClick={() => setSelectedOverviewBooking(item)}
                    >
                      <div className="pro-session-glance-date">
                        <strong>{start.toLocaleDateString('es-ES', { day: 'numeric', month: 'short' })}</strong>
                        <span>{sessionTime(item.starts_at)}</span>
                      </div>
                      <div className="pro-session-glance-copy">
                        <strong>{item.coach_services?.name || 'Entrenamiento'}</strong>
                        <small>{item.profiles?.display_name || 'Cliente'}</small>
                      </div>
                      <span className={`booking-state-pill tone-${meta.tone}`}>
                        <StatusIcon aria-hidden="true" /> {meta.label}
                      </span>
                    </button>
                  )
                })}
                {past.length > 4 && (
                  <button type="button" className="pro-glance-more" onClick={() => onTab('history')}>
                    Abrir historial completo ({past.length})
                  </button>
                )}
              </div>
            )}
          </div>
        </section>
      )}

      {coachProfile && recognition?.tier && (
        <section className="pro-recognition-summary" aria-label="Reconocimiento profesional">
          <div className="pro-recognition-summary-left">
            <RankCrestSvg tier={recognition.tier} size={38} />
            <div>
              <strong>{recognition.tier_label}</strong>
              <small>
                Comisión {recognition.effective_fee_percent} % · {euroPrice.format((recognition.lifetime_fee_savings_cents || 0) / 100)} ahorrados
                {recognition.grace?.active ? ` · Gracia (${recognition.grace.days_remaining} d)` : ''}
              </small>
            </div>
          </div>
          <Button type="button" size="sm" variant="outline" onClick={() => onTab('recognition')}>
            Ver carrera <ArrowRight aria-hidden="true" />
          </Button>
        </section>
      )}

      <section className="pro-checklist-card" aria-labelledby="pro-checklist-title">
        <div className="pro-checklist-head">
          <h3 id="pro-checklist-title">
            {progress === 100 ? 'Perfil completo' : 'Completa tu alta'}
          </h3>
          <div className="pro-checklist-meta">
            <span>{doneCount} de {checks.length} pasos</span>
          </div>
        </div>
        <div
          className="pro-progress-bar"
          role="progressbar"
          aria-valuemin={0}
          aria-valuemax={100}
          aria-valuenow={progress}
          aria-label="Progreso de publicación del perfil"
        >
          <span style={{ width: `${progress}%` }} />
        </div>
        <div className="pro-checklist-rows">
          {checks.slice(0, coachProfile ? undefined : 1).map((item) => (
            <button
              type="button"
              className={`pro-checklist-row ${item.done ? 'done' : ''}`}
              key={item.label}
              onClick={() => onTab(item.tab)}
            >
              <span className="pro-checklist-num" aria-hidden="true">
                {item.done ? <Check /> : null}
              </span>
              <span>
                <strong>{item.label}</strong>
                <small>{item.done ? 'Completado' : item.hint}</small>
              </span>
              <span className="pro-checklist-action">
                {item.done ? 'Revisar' : 'Completar'}
                <ArrowRight aria-hidden="true" />
              </span>
            </button>
          ))}
        </div>
      </section>
      {selectedOverviewBooking && (
        <BookingDetailsDialog
          key={selectedOverviewBooking.id}
          booking={bookings.find((item) => item.id === selectedOverviewBooking.id) ?? selectedOverviewBooking}
          perspective="coach"
          currentUserId={userId}
          onClose={() => setSelectedOverviewBooking(null)}
          onSaved={() => {
            setSelectedOverviewBooking(null)
            onBookingUpdated?.()
          }}
        />
      )}
    </div>
  )
}

function BookingRequestsPanel({
  store,
  onDecisionSaved,
}: {
  store: ProTabsStore
  onDecisionSaved?: () => void
}) {
  const { user } = useAuth()
  const [filter, setFilter] = useState<'pending' | 'history' | 'all'>('all')
  const [searchQuery, setSearchQuery] = useState('')
  const [requestsPage, setRequestsPage] = useState(1)
  const [pendingDecision, setPendingDecision] = useState<{ item: any; decision: 'accept' | 'reject' } | null>(null)
  const [inspectingRequest, setInspectingRequest] = useState<any | null>(null)
  const [activeBookingDetails, setActiveBookingDetails] = useState<BookingRecord | null>(null)
  const [decisionBusy, setDecisionBusy] = useState(false)

  useEffect(() => {
    void store.loadRequests()
  }, [store])

  const decide = async (id: string, decision: 'accept' | 'reject') => {
    setDecisionBusy(true)
    try {
      await api(`/api/v1/coach/booking-requests/${id}/decision`, {
        method: 'POST',
        body: JSON.stringify({
          decision,
          reason_code: decision === 'reject' ? 'not_available' : null,
        }),
      })
      toast.success(decision === 'accept' ? 'Solicitud aceptada y pago capturado' : 'Solicitud rechazada y autorización liberada')
      setPendingDecision(null)
      await store.loadRequests({ force: true })
      onDecisionSaved?.()
    } catch (error) {
      toast.error(error instanceof Error ? error.message : 'No se pudo responder')
    } finally {
      setDecisionBusy(false)
    }
  }

  if (!store.requestsReady && !store.requests.length) {
    return <LoadingBlock label="Cargando solicitudes" />
  }

  const items = store.requests
  const pendingItems = items.filter((item) => item.status === 'awaiting_coach')
  const historyItems = items.filter((item) => item.status !== 'awaiting_coach')
  const normalizedQuery = normalizeSearchText(searchQuery)

  const visibleItems = items.filter((item) => {
    if (filter === 'pending' && item.status !== 'awaiting_coach') return false
    if (filter === 'history' && item.status === 'awaiting_coach') return false
    if (!normalizedQuery) return true
    const service = item.bookings?.coach_services || item.booking_packages?.coach_services
    const haystack = normalizeSearchText(
      `${item.client?.display_name || ''} ${service?.name || ''} ${REQUEST_STATUS_LABELS[item.status] || item.status}`,
    )
    return haystack.includes(normalizedQuery)
  })
  const REQUESTS_PAGE_SIZE = 5
  const safeRequestsPage = Math.min(requestsPage, Math.max(1, Math.ceil(visibleItems.length / REQUESTS_PAGE_SIZE)))
  const pagedRequestItems = visibleItems.slice((safeRequestsPage - 1) * REQUESTS_PAGE_SIZE, safeRequestsPage * REQUESTS_PAGE_SIZE)

  return (
    <section className="request-panel">
      <h2 className="form-title">Solicitudes de reserva</h2>
      <p className="form-intro">
        Solo se muestran datos de conducta en CoachConnect. Si no respondes en 12 horas, la autorización se libera.
      </p>

      {store.requestsError && (
        <p className="form-error" role="alert">
          {store.requestsError}
        </p>
      )}

      {items.length > 0 && (
        <div className="pro-toolbar">
          <div className="pro-filter-pills" role="group" aria-label="Filtrar solicitudes por estado">
            <button type="button" className={filter === 'all' ? 'active' : ''} onClick={() => { setFilter('all'); setRequestsPage(1) }}>
              Todas <span>{items.length}</span>
            </button>
            <button type="button" className={filter === 'pending' ? 'active' : ''} onClick={() => { setFilter('pending'); setRequestsPage(1) }}>
              Pendientes <span>{pendingItems.length}</span>
            </button>
            <button type="button" className={filter === 'history' ? 'active' : ''} onClick={() => { setFilter('history'); setRequestsPage(1) }}>
              Historial <span>{historyItems.length}</span>
            </button>
          </div>
          <div className="pro-search-input">
            <Search aria-hidden="true" />
            <input
              type="search"
              aria-label="Buscar solicitudes por cliente o servicio"
              value={searchQuery}
              onChange={(event) => { setSearchQuery(event.target.value); setRequestsPage(1) }}
              placeholder="Buscar cliente o servicio…"
            />
            {searchQuery && (
              <button type="button" aria-label="Limpiar búsqueda" onClick={() => { setSearchQuery(''); setRequestsPage(1) }}>
                <X aria-hidden="true" />
              </button>
            )}
          </div>
        </div>
      )}

      <div className="request-list">
        {pagedRequestItems.map((item) => {
          const service = item.bookings?.coach_services || item.booking_packages?.coach_services
          const summary = item.client_reputation
          const statusText = REQUEST_STATUS_LABELS[item.status] || item.status.replaceAll('_', ' ')
          const StatusIcon = item.status === 'awaiting_coach' ? Clock3 : item.status === 'accepted' ? CheckCircle2 : XCircle
          const linkedBooking = item.bookings?.id ? (item.bookings as BookingRecord) : null
          return (
            <article key={item.id} className={item.status === 'awaiting_coach' ? 'is-pending' : ''}>
              <header>
                <div>
                  <span className={`request-status-pill status-${item.status}`}>
                    <StatusIcon aria-hidden="true" /> {statusText}
                  </span>
                  <button
                    type="button"
                    className="cpv-request-client-trigger"
                    onClick={() => setInspectingRequest(item)}
                  >
                    <ClientAvatarBadge
                      name={item.client?.display_name || 'Cliente CoachConnect'}
                      avatarUrl={item.client?.avatar_url}
                      size="sm"
                    />
                    <span className="cpv-request-client-copy">
                      <strong>{item.client?.display_name || 'Cliente CoachConnect'}</strong>
                      <small>Ver perfil operativo</small>
                    </span>
                  </button>
                </div>
                <time>
                  {item.status === 'awaiting_coach'
                    ? `Plazo hasta ${new Date(item.expires_at).toLocaleString('es-ES', { dateStyle: 'short', timeStyle: 'short' })}`
                    : new Date(item.created_at).toLocaleDateString('es-ES')}
                </time>
              </header>
              <div className="reputation-strip">
                <span>
                  {summary?.unique_reviewers >= 3 && <Star fill="currentColor" aria-hidden="true" />} {summary?.unique_reviewers >= 3 ? `${summary.star_rating}/5` : 'Cliente nuevo'}
                </span>
                <span>
                  <ShieldCheck aria-hidden="true" /> {summary?.reliability_percent != null ? `${summary.reliability_percent}% asistencia` : 'Sin historial suficiente'}
                </span>
                <span>{summary?.completed_sessions || 0} sesiones completadas</span>
                {item.client_reward && item.client_reward.tier !== 'standard' && (
                  <span className={`client-tier tier-${item.client_reward.tier}`}>
                    <BadgeCheck aria-hidden="true" /> Cliente {clientTierLabels[item.client_reward.tier as ClientTier]}
                  </span>
                )}
              </div>
              <div className="request-session-summary">
                <strong>{service?.name || 'Oferta de entrenamiento'}</strong>
                <span>
                  {item.booking_packages?.total_sessions ? `${item.booking_packages.total_sessions} sesiones` : null}
                  {item.booking_packages?.total_sessions && item.bookings?.starts_at ? ' · ' : null}
                  {item.bookings?.starts_at ? new Date(item.bookings.starts_at).toLocaleString('es-ES', { dateStyle: 'medium', timeStyle: 'short' }) : null}
                </span>
              </div>
              {item.payment_terms && (
                <small className="request-fee-note">
                  Comisión fijada para esta compra: {Number(item.payment_terms.platform_fee_rate_bps) / 100}%.
                </small>
              )}
              <div className="request-actions">
                {item.status === 'awaiting_coach' && (
                  <>
                    <Button size="sm" onClick={() => setPendingDecision({ item, decision: 'accept' })}>Aceptar y capturar</Button>
                    <button type="button" className="danger-action" onClick={() => setPendingDecision({ item, decision: 'reject' })}>
                      Rechazar
                    </button>
                  </>
                )}
                <div className="request-utility-actions">
                  {linkedBooking && (
                    <button
                      type="button"
                      className="login-button"
                      onClick={() => setActiveBookingDetails(linkedBooking)}
                    >
                      <CalendarDays aria-hidden="true" /> Ver detalles
                    </button>
                  )}
                  <OpenConversationButton
                    targetUserId={item.consumer_id}
                    targetRole="consumer"
                    label="Mensajes"
                    ariaLabel={`Abrir mensajes con ${item.client?.display_name || 'este cliente'}`}
                  />
                </div>
              </div>
            </article>
          )
        })}
        {!items.length && (
          <Empty
            title="Sin solicitudes pendientes."
            copy="Cuando recibas una solicitud que requiera aprobación, aparecerá aquí."
          />
        )}
        {items.length > 0 && !visibleItems.length && (
          <Empty
            title="Ninguna solicitud coincide con ese filtro."
            copy="Prueba a cambiar de estado o limpiar el buscador."
            action={
              <Button variant="outline" onClick={() => { setFilter('all'); setSearchQuery('') }}>
                Ver todas
              </Button>
            }
          />
        )}
      </div>
      <PaginationBar
        page={safeRequestsPage}
        totalItems={visibleItems.length}
        pageSize={REQUESTS_PAGE_SIZE}
        onPageChange={setRequestsPage}
        ariaLabel="Paginación de solicitudes"
        itemLabel="solicitudes"
      />

      {inspectingRequest && (
        <ClientOperationalProfileModal
          clientId={inspectingRequest.consumer_id}
          clientName={inspectingRequest.client?.display_name || 'Cliente CoachConnect'}
          requestSummary={
            (inspectingRequest.bookings?.coach_services || inspectingRequest.booking_packages?.coach_services)?.name ||
            'Solicitud de entrenamiento'
          }
          canDecide={inspectingRequest.status === 'awaiting_coach'}
          onAccept={() => setPendingDecision({ item: inspectingRequest, decision: 'accept' })}
          onReject={() => setPendingDecision({ item: inspectingRequest, decision: 'reject' })}
          onClose={() => setInspectingRequest(null)}
        />
      )}

      {activeBookingDetails && (
        <BookingDetailsDialog
          key={activeBookingDetails.id}
          booking={activeBookingDetails}
          perspective="coach"
          currentUserId={user?.id}
          onClose={() => setActiveBookingDetails(null)}
          onSaved={() => {
            setActiveBookingDetails(null)
            void store.loadRequests({ force: true })
            onDecisionSaved?.()
          }}
        />
      )}

      {pendingDecision && (
        <ConfirmDialog
          kind="decision"
          title={pendingDecision.decision === 'accept' ? '¿Aceptar esta solicitud?' : '¿Rechazar esta solicitud?'}
          copy={
            pendingDecision.decision === 'accept'
              ? `Confirmarás la sesión con ${pendingDecision.item.client?.display_name || 'este cliente'} y capturarás el pago autorizado. La fecha quedará comprometida en tu agenda.`
              : `Liberarás la autorización de pago de ${pendingDecision.item.client?.display_name || 'este cliente'} y los horarios volverán a estar disponibles.`
          }
          confirmLabel={pendingDecision.decision === 'accept' ? 'Sí, aceptar y capturar' : 'Sí, rechazar y liberar'}
          busy={decisionBusy}
          onCancel={() => setPendingDecision(null)}
          onConfirm={() => void decide(pendingDecision.item.id, pendingDecision.decision)}
        />
      )}
    </section>
  )
}

function CoachReviewsPanel({ store }: { store: ProTabsStore }) {
  const { user } = useAuth()
  const [portalSearch] = useSearchParams()
  const [activeDetails, setActiveDetails] = useState<BookingRecord | null>(null)
  const [activeOutcome, setActiveOutcome] = useState<BookingRecord | null>(null)
  const [activeReview, setActiveReview] = useState<BookingRecord | null>(null)
  const [filter, setFilter] = useState<'all' | 'unanswered' | 'replied'>('all')
  const [searchQuery, setSearchQuery] = useState('')
  const [reviewsPage, setReviewsPage] = useState(1)
  const [expandedPending, setExpandedPending] = useState(false)
  const [replyingId, setReplyingId] = useState<string | null>(null)
  const [replyBody, setReplyBody] = useState('')
  const [replyBusy, setReplyBusy] = useState(false)

  useEffect(() => {
    void store.loadReviews()
  }, [store])

  const pending = store.pendingCoachFeedback as PendingFeedbackItem[]
  const data = store.reviewsData

  useEffect(() => {
    const bookingId = portalSearch.get('booking')
    const target = pending.find((item) => item.booking.id === bookingId)
    if (target) setActiveDetails(target.booking)
  }, [pending, portalSearch])

  const submitReply = async (reviewId: string) => {
    const body = replyBody.trim()
    if (body.length < 3) {
      toast.error('Escribe al menos 3 caracteres antes de publicar.')
      return
    }
    setReplyBusy(true)
    try {
      await api(`/api/v1/reviews/${reviewId}/reply`, {
        method: 'POST',
        body: JSON.stringify({ body }),
      })
      toast.success('Respuesta publicada')
      setReplyingId(null)
      setReplyBody('')
      await store.loadReviews({ force: true })
    } catch (error) {
      toast.error(error instanceof Error ? error.message : 'No se pudo responder')
    } finally {
      setReplyBusy(false)
    }
  }

  if (!store.reviewsReady) return <LoadingBlock label="Calculando tu reputación" />

  const summary = data.summary
  const dimensions = Object.keys(REVIEW_DIMENSION_LABELS)
  const unansweredCount = data.items.filter((item) => !item.review_replies?.[0]).length
  const repliedCount = data.items.length - unansweredCount
  const normalizedQuery = normalizeSearchText(searchQuery)

  const visibleReviews = data.items.filter((item) => {
    const hasReply = Boolean(item.review_replies?.[0])
    if (filter === 'unanswered' && hasReply) return false
    if (filter === 'replied' && !hasReply) return false
    if (!normalizedQuery) return true
    const haystack = normalizeSearchText(
      `${item.profiles?.display_name || ''} ${item.comment || ''} ${item.review_replies?.[0]?.body || ''}`,
    )
    return haystack.includes(normalizedQuery)
  })
  const REVIEWS_PAGE_SIZE = 5
  const safeReviewsPage = Math.min(reviewsPage, Math.max(1, Math.ceil(visibleReviews.length / REVIEWS_PAGE_SIZE)))
  const pagedReviews = visibleReviews.slice((safeReviewsPage - 1) * REVIEWS_PAGE_SIZE, safeReviewsPage * REVIEWS_PAGE_SIZE)

  return (
    <section className="coach-reviews-panel">
      <h2 className="form-title">Valoraciones</h2>
      <div className="review-metrics-strip">
        <div className="review-metric-item">
          <Star aria-hidden="true" />
          <div>
            <strong>{summary?.unique_reviewers >= 3 ? Number(summary.star_rating).toLocaleString('es-ES', { maximumFractionDigits: 2 }) + ' / 5' : 'Sin media pública'}</strong>
            <span>{data.items.length === 1 ? '1 valoración' : data.items.length + ' valoraciones'}</span>
          </div>
        </div>
        <div className="review-metric-item">
          <ShieldCheck aria-hidden="true" />
          <div>
            <strong>{summary?.reliability_percent != null ? `${summary.reliability_percent} %` : 'Sin datos'}</strong>
            <span>Fiabilidad</span>
          </div>
        </div>
        {summary?.median_response_minutes != null && (
          <div className="review-metric-item">
            <Clock3 aria-hidden="true" />
            <div>
              <strong>{summary.median_response_minutes} min</strong>
              <span>Respuesta (90 días)</span>
            </div>
          </div>
        )}
      </div>
      <p className="review-publish-note">Las valoraciones se publican cuando ambos respondéis o a los 14 días. Puedes responder en público una vez.</p>

      {pending.length > 0 && (
        <section className="pending-feedback-manager">
          <h3>Pendientes ({pending.length})</h3>
          {pending.slice(0, expandedPending ? undefined : 3).map((item) => (
            <article key={item.booking.id}>
              <button type="button" className="pending-feedback-main" onClick={() => setActiveDetails(item.booking)}>
                <CalendarDays aria-hidden="true" />
                <span>
                  <strong>{item.booking.profiles?.display_name || 'Cliente CoachConnect'}</strong>
                  <small>
                    {item.booking.coach_services?.name} ·{' '}
                    {new Date(item.booking.starts_at).toLocaleString('es-ES', { dateStyle: 'medium', timeStyle: 'short' })}
                  </small>
                </span>
              </button>
              <div className="pending-feedback-actions">
                {item.needs_outcome && (
                  <Button size="sm" onClick={() => setActiveOutcome(item.booking)}>Confirmar resultado</Button>
                )}
                {item.needs_review && (
                  <Button
                    size="sm"
                    variant={item.needs_outcome ? 'outline' : 'primary'}
                    onClick={() => setActiveReview(item.booking)}
                  >
                    Valorar cliente
                  </Button>
                )}
              </div>
            </article>
          ))}
          {pending.length > 3 && <button type="button" className="agenda-more" aria-expanded={expandedPending}
            onClick={() => setExpandedPending(!expandedPending)}>
            {expandedPending ? 'Ver menos' : 'Ver las ' + (pending.length - 3) + ' restantes'}
          </button>}
        </section>
      )}

      {data.items.length > 0 && (
        <div className="pro-toolbar">
          <div className="pro-filter-pills" role="group" aria-label="Filtrar valoraciones">
            <button type="button" className={filter === 'all' ? 'active' : ''} onClick={() => { setFilter('all'); setReviewsPage(1) }}>
              Todas <span>{data.items.length}</span>
            </button>
            <button type="button" className={filter === 'unanswered' ? 'active' : ''} onClick={() => { setFilter('unanswered'); setReviewsPage(1) }}>
              Sin responder <span>{unansweredCount}</span>
            </button>
            <button type="button" className={filter === 'replied' ? 'active' : ''} onClick={() => { setFilter('replied'); setReviewsPage(1) }}>
              Respondidas <span>{repliedCount}</span>
            </button>
          </div>
          <div className="pro-search-input">
            <Search aria-hidden="true" />
            <input
              type="search"
              aria-label="Buscar en valoraciones"
              value={searchQuery}
              onChange={(event) => { setSearchQuery(event.target.value); setReviewsPage(1) }}
              placeholder="Buscar cliente o comentario…"
            />
            {searchQuery && (
              <button type="button" aria-label="Limpiar búsqueda" onClick={() => { setSearchQuery(''); setReviewsPage(1) }}>
                <X aria-hidden="true" />
              </button>
            )}
          </div>
        </div>
      )}

      <div className="review-manager">
        {pagedReviews.map((item) => {
          const isReplying = replyingId === item.id
          return (
            <article key={item.id}>
              <header>
                <div>
                  <strong>{item.profiles?.display_name || 'Cliente verificado'}</strong>
                  <span>
                    <Star fill="currentColor" aria-hidden="true" /> {item.rating}/5,{' '}
                    {new Date(item.revealed_at).toLocaleDateString('es-ES')}
                  </span>
                </div>
              </header>
              <div className="dimension-pills">
                {dimensions
                  .filter((key) => item[key])
                  .map((key) => (
                    <span key={key}>
                      {REVIEW_DIMENSION_LABELS[key] || key}: <strong>{item[key]}/5</strong>
                    </span>
                  ))}
              </div>
              <p>{item.comment || 'Sin comentario.'}</p>
              {item.review_replies?.[0] ? (
                <blockquote>
                  <b>Tu respuesta</b>
                  {item.review_replies[0].body}
                </blockquote>
              ) : isReplying ? (
                <form
                  className="review-reply-composer"
                  onSubmit={(event) => {
                    event.preventDefault()
                    void submitReply(item.id)
                  }}
                >
                  <label>
                    Tu respuesta pública
                    <textarea
                      rows={3}
                      maxLength={600}
                      value={replyBody}
                      onChange={(event) => setReplyBody(event.target.value)}
                      autoFocus
                    />
                    <small>La respuesta se mostrará públicamente debajo de esta valoración y es definitiva.</small>
                  </label>
                  <div className="review-reply-actions">
                    <Button type="submit" size="sm" disabled={replyBusy}>
                      {replyBusy && <LoaderCircle className="spin" aria-hidden="true" />} Publicar respuesta
                    </Button>
                    <button
                      type="button"
                      className="text-button visible-text-button"
                      onClick={() => {
                        setReplyingId(null)
                        setReplyBody('')
                      }}
                    >
                      Cancelar
                    </button>
                  </div>
                </form>
              ) : (
                <button
                  type="button"
                  className="pro-reply-trigger"
                  onClick={() => {
                    setReplyingId(item.id)
                    setReplyBody('')
                  }}
                >
                  Responder públicamente
                </button>
              )}
            </article>
          )
        })}
        {!data.items.length && (
          <Empty
            title="Todavía no hay valoraciones publicadas."
            copy="Las nuevas valoraciones permanecen ocultas hasta que ambas partes respondan o se cumplan 14 días."
          />
        )}
        {data.items.length > 0 && !visibleReviews.length && (
          <Empty
            title="No hay valoraciones con ese filtro."
            copy="Limpia el buscador o cambia de pestaña para ver el resto."
            action={
              <Button variant="outline" onClick={() => { setFilter('all'); setSearchQuery('') }}>
                Ver todas
              </Button>
            }
          />
        )}
      </div>
      <PaginationBar
        page={safeReviewsPage}
        totalItems={visibleReviews.length}
        pageSize={REVIEWS_PAGE_SIZE}
        onPageChange={setReviewsPage}
        ariaLabel="Paginación de valoraciones"
        itemLabel="valoraciones"
      />

      {activeDetails && (
        <BookingDetailsDialog
          booking={activeDetails}
          perspective="coach"
          currentUserId={user?.id}
          onClose={() => setActiveDetails(null)}
          onSaved={() => {
            setActiveDetails(null)
            void store.loadReviews({ force: true })
          }}
        />
      )}
      {activeOutcome && (
        <OutcomeDialog
          booking={activeOutcome}
          onClose={() => setActiveOutcome(null)}
          onSaved={() => store.loadReviews({ force: true })}
        />
      )}
      {activeReview && (
        <ReviewDialog
          booking={activeReview}
          isCoach
          onClose={() => setActiveReview(null)}
          onSaved={() => store.loadReviews({ force: true })}
        />
      )}
    </section>
  )
}

function CoachOnboarding({
  accountProfile,
  current,
  onSaved,
  section = 'info',
}: {
  accountProfile: Profile | null
  current: ProfessionalOverviewData['coachProfile']
  onSaved: (profile: CoachProfileRecord) => void
  section?: 'info' | 'socials'
}) {
  const [busy, setBusy] = useState(false)
  const [mode, setMode] = useState<Mode>(current?.mode || 'hibrido')
  const [venue, setVenue] = useState<Venue>(current?.public_venue || { address: '' })
  const [bioLength, setBioLength] = useState((current?.bio || '').length)
  const knownCodes = new Set<string>(COACH_LANGUAGE_OPTIONS.map((item) => item.code))
  const initialLangs = current?.languages?.length ? current.languages.map((code) => code.toLowerCase()) : ['es']
  const [selectedLanguages, setSelectedLanguages] = useState<string[]>(
    initialLangs.filter((code) => knownCodes.has(code)),
  )
  const [extraLanguages, setExtraLanguages] = useState(
    initialLangs.filter((code) => !knownCodes.has(code)).join(', '),
  )
  const [socialLinks, setSocialLinks] = useState<Record<SocialPlatform, string>>(() => ({
    instagram: current?.social_links?.instagram || '',
    tiktok: current?.social_links?.tiktok || '',
    youtube: current?.social_links?.youtube || '',
    linkedin: current?.social_links?.linkedin || '',
    website: current?.social_links?.website || '',
  }))
  const [socialErrors, setSocialErrors] = useState<Partial<Record<SocialPlatform, string>>>({})

  const updateSocialField = (platform: SocialPlatform, value: string) => {
    setSocialLinks((prev) => ({ ...prev, [platform]: value }))
    setSocialErrors((prev) => (prev[platform] ? { ...prev, [platform]: undefined } : prev))
  }

  const validateSocialField = (platform: SocialPlatform, value: string) => {
    try {
      const normalized = normalizeSocialLink(platform, value)
      setSocialErrors((prev) => (prev[platform] ? { ...prev, [platform]: undefined } : prev))
      if (normalized && normalized !== value.trim()) {
        setSocialLinks((prev) => ({ ...prev, [platform]: normalized }))
      }
      return normalized
    } catch (error) {
      const message = error instanceof Error ? error.message : 'Enlace no válido.'
      setSocialErrors((prev) => ({ ...prev, [platform]: message }))
      return null
    }
  }

  const toggleLanguage = (code: string) => {
    setSelectedLanguages((prev) =>
      prev.includes(code) ? (prev.length > 1 || extraLanguages.trim() ? prev.filter((item) => item !== code) : prev) : [...prev, code],
    )
  }

  const submit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    const form = new FormData(event.currentTarget)
    const values = Object.fromEntries(form)
    if (section === 'socials') {
      const normalizedSocial: CoachSocialLinks = {}
      const nextSocialErrors: Partial<Record<SocialPlatform, string>> = {}
      for (const { key } of SOCIAL_PLATFORMS) {
        try {
          const value = normalizeSocialLink(key, socialLinks[key])
          if (value) normalizedSocial[key] = value
        } catch (error) {
          nextSocialErrors[key] = error instanceof Error ? error.message : 'Enlace no válido.'
        }
      }
      if (Object.keys(nextSocialErrors).length > 0) {
        setSocialErrors(nextSocialErrors)
        return toast.error('Revisa los enlaces marcados antes de guardar.')
      }
      setSocialErrors({})
      setBusy(true)
      const payload = {
        display_name: current?.profiles?.display_name || accountProfile?.display_name || '',
        headline: current?.headline || '',
        bio: current?.bio || '',
        city: current?.city || accountProfile?.city || '',
        area: current?.latitude != null && current?.longitude != null
          ? { latitude: current.latitude, longitude: current.longitude }
          : null,
        public_venue: current?.public_venue ?? null,
        mode: current?.mode || 'hibrido',
        years_experience: Number(current?.years_experience || 0),
        languages: current?.languages?.length ? current.languages : ['es'],
        social_links: normalizedSocial,
      }
      try {
        const saved = await api<CoachProfileRecord>('/api/v1/coach/onboarding', {
          method: 'POST',
          body: JSON.stringify(payload),
        })
        setSocialLinks({
          instagram: saved.social_links?.instagram || normalizedSocial.instagram || '',
          tiktok: saved.social_links?.tiktok || normalizedSocial.tiktok || '',
          youtube: saved.social_links?.youtube || normalizedSocial.youtube || '',
          linkedin: saved.social_links?.linkedin || normalizedSocial.linkedin || '',
          website: saved.social_links?.website || normalizedSocial.website || '',
        })
        clearPublicCache()
        toast.success('Redes sociales guardadas')
        onSaved(saved)
      } catch (error) {
        toast.error(error instanceof Error ? error.message : 'No se pudo guardar')
      } finally {
        setBusy(false)
      }
      return
    }
    if (!String(values.city || '').trim()) {
      return toast.error('Selecciona una ciudad de la lista de coincidencias.')
    }
    const extraList = extraLanguages
      .split(',')
      .map((item) => item.trim().toLowerCase())
      .filter(Boolean)
    const languages = Array.from(new Set([...selectedLanguages, ...extraList]))
    if (!languages.length) {
      return toast.error('Selecciona al menos un idioma.')
    }
    const normalizedSocial: CoachSocialLinks = {}
    const nextSocialErrors: Partial<Record<SocialPlatform, string>> = {}
    for (const { key } of SOCIAL_PLATFORMS) {
      try {
        const value = normalizeSocialLink(key, socialLinks[key])
        if (value) normalizedSocial[key] = value
      } catch (error) {
        nextSocialErrors[key] = error instanceof Error ? error.message : 'Enlace no válido.'
      }
    }
    if (Object.keys(nextSocialErrors).length > 0) {
      setSocialErrors(nextSocialErrors)
      return toast.error('Revisa los enlaces marcados antes de guardar.')
    }
    setSocialErrors({})
    setBusy(true)
    const payload = {
      ...values,
      public_venue: mode !== 'online' && venue.address.trim() ? { ...venue, address: venue.address.trim() } : null,
      area: values.area ? JSON.parse(String(values.area)) : null,
      mode,
      years_experience: Number(values.years_experience),
      languages,
      social_links: normalizedSocial,
    }
    delete (payload as Record<string, unknown>).extra_languages
    for (const { key } of SOCIAL_PLATFORMS) {
      delete (payload as Record<string, unknown>)[`social_${key}`]
    }
    try {
      const saved = await api<CoachProfileRecord>('/api/v1/coach/onboarding', {
        method: 'POST',
        body: JSON.stringify(payload),
      })
      setSocialLinks({
        instagram: saved.social_links?.instagram || normalizedSocial.instagram || '',
        tiktok: saved.social_links?.tiktok || normalizedSocial.tiktok || '',
        youtube: saved.social_links?.youtube || normalizedSocial.youtube || '',
        linkedin: saved.social_links?.linkedin || normalizedSocial.linkedin || '',
        website: saved.social_links?.website || normalizedSocial.website || '',
      })
      clearPublicCache()
      toast.success('Perfil profesional guardado')
      onSaved(saved)
    } catch (error) {
      toast.error(error instanceof Error ? error.message : 'No se pudo guardar')
    } finally {
      setBusy(false)
    }
  }

  if (section === 'socials') {
    return (
      <form className="coach-profile-form" onSubmit={submit}>
        <header>
          <h2 className="form-title">Redes sociales y web</h2>
          <p className="form-intro">Añade tus perfiles públicos y tu página web para que los clientes puedan conocerte mejor.</p>
        </header>
        <section className="coach-profile-section">
          <div className="coach-profile-grid social-links-grid">
            {SOCIAL_PLATFORMS.map((platform) => {
              const Icon = SOCIAL_PLATFORM_ICONS[platform.key]
              const value = socialLinks[platform.key]
              const error = socialErrors[platform.key]
              return (
                <label key={platform.key} className={`social-link-field${platform.key === 'website' ? ' wide' : ''}`}>
                  <span className="social-link-label">
                    <Icon size={16} stroke={1.8} aria-hidden="true" />
                    <span>{platform.label}</span>
                  </span>
                  <div className="social-link-input-wrap">
                    <input
                      name={`social_${platform.key}`}
                      type="text"
                      inputMode="url"
                      autoCapitalize="off"
                      autoCorrect="off"
                      spellCheck={false}
                      value={value}
                      aria-invalid={Boolean(error)}
                      placeholder={platform.placeholder}
                      onChange={(event) => updateSocialField(platform.key, event.target.value)}
                      onBlur={(event) => validateSocialField(platform.key, event.target.value)}
                    />
                    {value && (
                      <button
                        type="button"
                        className="social-link-clear"
                        aria-label={`Quitar ${platform.label}`}
                        onClick={() => updateSocialField(platform.key, '')}
                      >
                        <X size={14} aria-hidden="true" />
                      </button>
                    )}
                  </div>
                  {error && <small className="field-inline-error" role="alert">{error}</small>}
                </label>
              )
            })}
          </div>
        </section>
        <div className="coach-profile-footer">
          <Button type="submit" disabled={busy}>
            {busy && <LoaderCircle className="spin" aria-hidden="true" />} Guardar redes sociales
          </Button>
        </div>
      </form>
    )
  }

  return (
    <form className="coach-profile-form" onSubmit={submit}>
      <header>
        <h2 className="form-title">Perfil profesional</h2>
      </header>

      <section className="coach-profile-section">
        <div className="coach-profile-section-head">
          <h3>Identidad visible</h3>
        </div>
        <div className="profile-form-identity">
          {accountProfile && <ProfileAvatar profile={accountProfile} />}
          <div>
            <strong>{accountProfile?.display_name || 'Tu identidad'}</strong>
            <span>{accountProfile?.email || 'Correo no disponible'}</span>
          </div>
          <Link className="login-button" to="/cuenta">
            <Camera aria-hidden="true" /> Cambiar foto
          </Link>
        </div>
        <div className="coach-profile-grid">
          <label>
            Nombre visible
            <input
              name="display_name"
              required
              minLength={2}
              defaultValue={current?.profiles?.display_name || accountProfile?.display_name || ''}
            />
          </label>
          <ReadonlyAccountEmail email={accountProfile?.email} />
        </div>
      </section>

      <section className="coach-profile-section">
        <div className="coach-profile-section-head">
          <h3>Cómo te presentas</h3>
        </div>
        <div className="coach-profile-grid">
          <label className="wide">
            Titular profesional
            <input
              name="headline"
              required
              minLength={5}
              placeholder="Ej. Fuerza y movilidad para entrenar sin dolor"
              defaultValue={current?.headline || ''}
            />
          </label>
          <label className="wide">
            <span className="wizard-label-row">
              <span>Sobre tu método</span>
              <small>{bioLength} caracteres (mínimo 20)</small>
            </span>
            <textarea
              name="bio"
              required
              minLength={20}
              rows={5}
              defaultValue={current?.bio || ''}
              onChange={(event) => setBioLength(event.target.value.length)}
            />
          </label>
          <label>
            Años de experiencia
            <input name="years_experience" type="number" min="0" defaultValue={current?.years_experience || 0} />
          </label>
        </div>
      </section>

      <section className="coach-profile-section">
        <div className="coach-profile-section-head">
          <h3>Modalidad, ciudad e idiomas</h3>
        </div>
        <input type="hidden" name="mode" value={mode} />
        <fieldset className="wizard-card-fieldset">
          <legend>Modalidad principal</legend>
          <div className="wizard-choice-grid three-cols">
            {([
              { id: 'hibrido', label: 'Online y presencial', hint: 'Atiendes en ambos formatos', icon: Sparkles },
              { id: 'online', label: 'Solo online', hint: 'Sesiones por videollamada', icon: Globe2 },
              { id: 'presencial', label: 'Solo presencial', hint: 'En persona en tu ciudad', icon: MapPin },
            ] as const).map((option) => {
              const Icon = option.icon
              const active = mode === option.id
              return (
                <button
                  type="button"
                  key={option.id}
                  className={`wizard-choice-card ${active ? 'is-active' : ''}`}
                  aria-pressed={active}
                  onClick={() => setMode(option.id)}
                >
                  <Icon aria-hidden="true" />
                  <strong>{option.label}</strong>
                  <small>{option.hint}</small>
                  {active && <Check className="choice-check" aria-hidden="true" />}
                </button>
              )
            })}
          </div>
        </fieldset>

        <div className="coach-profile-grid">
          <CityAutocompleteField professional={current ?? {}} initialValue={current?.city || accountProfile?.city || ''} />
          {mode !== 'online' && <div className="wide">
            <PlaceField exact label="Gimnasio o dirección pública (opcional)" value={venue.address}
              hint="Cualquiera que visite tu perfil podrá ver este lugar."
              onChange={(address, place) => setVenue({ address, point: place?.point })} />
            {venue.point && <PlaceMap point={venue.point} onChange={point => setVenue({ ...venue, point })} />}
          </div>}
          <label>
            Otros idiomas (opcional)
            <input
              name="extra_languages"
              value={extraLanguages}
              onChange={(event) => setExtraLanguages(event.target.value)}
              placeholder="Ej. eu, gl"
            />
            <small>Códigos separados por comas si entrenas en otro idioma.</small>
          </label>
        </div>

        <fieldset className="wizard-card-fieldset">
          <legend>Idiomas en los que entrenas</legend>
          <div className="language-chip-group">
            {COACH_LANGUAGE_OPTIONS.map((option) => {
              const active = selectedLanguages.includes(option.code)
              return (
                <button
                  type="button"
                  key={option.code}
                  className={`language-chip ${active ? 'is-active' : ''}`}
                  aria-pressed={active}
                  onClick={() => toggleLanguage(option.code)}
                >
                  {active && <Check aria-hidden="true" />}
                  {option.label}
                </button>
              )
            })}
          </div>
        </fieldset>
      </section>

      <div className="coach-profile-footer">
        <Button type="submit" disabled={busy}>
          {busy && <LoaderCircle className="spin" aria-hidden="true" />} Guardar perfil
        </Button>
      </div>
    </form>
  )
}

function ServicesForm({
  agendaLink,
  services,
  setServices,
  store,
}: {
  agendaLink: React.ReactNode
  services: CoachServiceRecord[]
  setServices: (updater: (current: CoachServiceRecord[]) => CoachServiceRecord[]) => void
  store: ProTabsStore
}) {
  const [servicesSearch, setServicesSearch] = useSearchParams()
  const [editing, setEditing] = useState<CoachServiceRecord | null>(() =>
    services.find(item => item.id === servicesSearch.get('edit')) ?? null)
  const [formOpen, setFormOpen] = useState(() => Boolean(editing) || services.length === 0)
  const [busy, setBusy] = useState(false)
  const [searchQuery, setSearchQuery] = useState('')
  const [modeFilter, setModeFilter] = useState<'all' | Mode>('all')
  const [offerFilter, setOfferFilter] = useState<'all' | 'single' | 'flex_pack' | 'recurring_plan'>('all')
  const [editorTarget, setEditorTarget] = useState<HTMLElement | null>(null)
  const [pendingDelete, setPendingDelete] = useState<CoachServiceRecord | null>(null)
  const [deleteBusy, setDeleteBusy] = useState(false)
  const [groupRefreshToken, setGroupRefreshToken] = useState(0)
  const [focusedGroupServiceId, setFocusedGroupServiceId] = useState<string | null>(null)
  const [groupDrawerTrigger, setGroupDrawerTrigger] = useState(0)

  const individualServices = useMemo(
    () => services.filter((item) => item.service_format !== 'group'),
    [services],
  )
  const groupServices = useMemo(
    () => services.filter((item) => item.service_format === 'group'),
    [services],
  )
  const groupServicesCount = groupServices.length

  const [servicesSection, setServicesSection] = useState<'individual' | 'group'>(() => {
    if (editing) return editing.service_format === 'group' ? 'group' : 'individual'
    const param = servicesSearch.get('section')
    if (param === 'group' || param === 'individual') return param
    return services.length > 0 && services.every((item) => item.service_format === 'group') ? 'group' : 'individual'
  })

  useEffect(() => {
    const param = servicesSearch.get('section')
    if (param === 'group' || param === 'individual') {
      setServicesSection(param)
    }
  }, [servicesSearch])

  const [servicesPage, setServicesPage] = useState(1)
  const selectServicesSection = (next: 'individual' | 'group') => {
    setServicesSection(next)
    setModeFilter('all')
    setOfferFilter('all')
    setSearchQuery('')
    setServicesPage(1)
    setEditing(null)
    setFormOpen(false)
    setServicesSearch(
      (current) => {
        const updated = new URLSearchParams(current)
        if (next === 'group') updated.set('section', 'group')
        else updated.delete('section')
        return updated
      },
      { replace: true },
    )
  }

  useEffect(() => {
    void store.loadCatalog()
  }, [store])

  useEffect(() => {
    const target = editing && formOpen ? document.getElementById(`service-editor-${editing.id}`) : null
    setEditorTarget(target)
    if (servicesSearch.has('edit')) {
      const next = new URLSearchParams(servicesSearch)
      next.delete('edit')
      setServicesSearch(next, { replace: true })
      if (target) target.scrollIntoView?.({ block: 'center' })
      else toast.error('El entrenamiento ya no está disponible para editar.')
    }
  }, [editing, formOpen, servicesSearch, setServicesSearch])

  const specialtyById = useMemo(() => {
    const map = new Map<string, { name: string; parentName: string }>()
    for (const group of store.catalogGroups) {
      for (const item of group.subcategories) {
        map.set(item.id, { name: item.name, parentName: group.name })
      }
    }
    return map
  }, [store.catalogGroups])

  const submitService = async (
    payload: Record<string, unknown>,
    coverDraft?: ServiceCoverDraft,
    groupSchedule?: InitialGroupScheduleDraft,
  ) => {
    setBusy(true)
    try {
      let item = await api<CoachServiceRecord>(
        editing ? `/api/v1/coach/services/${editing.id}` : '/api/v1/coach/services',
        { method: editing ? 'PUT' : 'POST', body: JSON.stringify(payload) },
      )
      clearPublicCache()
      const savedBase = item
      if (coverDraft) {
        try {
          const updatedCover = coverDraft.status === 'upload'
            ? await api<CoachServiceRecord>(`/api/v1/coach/services/${savedBase.id}/cover`, {
                method: 'PUT',
                body: JSON.stringify({
                  cover_base64: coverDraft.coverBase64,
                  thumb_base64: coverDraft.thumbBase64,
                }),
              })
            : await api<CoachServiceRecord>(`/api/v1/coach/services/${savedBase.id}/cover`, {
                method: 'DELETE',
              })
          item = {
            ...savedBase,
            cover_url: updatedCover.cover_url ?? null,
            cover_thumb_url: updatedCover.cover_thumb_url ?? null,
            cover_updated_at: updatedCover.cover_updated_at ?? null,
            cover_removed_by_admin_at: updatedCover.cover_removed_by_admin_at ?? null,
            cover_removal_reason: updatedCover.cover_removal_reason ?? null,
          }
        } catch (coverError) {
          setServices((items) =>
            editing
              ? items.map((current) => (current.id === savedBase.id ? savedBase : current))
              : [...items, savedBase],
          )
          setEditing(savedBase)
          setFormOpen(true)
          toast.error(
            coverError instanceof Error
              ? `Servicio guardado, pero falló la portada: ${coverError.message}`
              : 'Servicio guardado, pero no se pudo actualizar la portada.',
          )
          return
        }
      }
      let createdGroupSessions = 0
      let failedGroupSchedules = 0
      if (!editing && groupSchedule) {
        const tz = Intl.DateTimeFormat().resolvedOptions().timeZone || 'Europe/Madrid'
        if (groupSchedule.mode === 'recurring') {
          try {
            const batchResult = await createCoachGroupSchedulesBatch({
              service_id: item.id,
              weekdays: groupSchedule.weekdays,
              starts_at: groupSchedule.startsAt,
              timezone: tz,
              start_date: groupSchedule.startDate,
              end_date: groupSchedule.endDate,
            })
            createdGroupSessions += batchResult.created_sessions.length
            if (batchResult.skipped_conflicts.length > 0 && batchResult.created_sessions.length === 0) {
              failedGroupSchedules += 1
            }
          } catch {
            failedGroupSchedules += 1
          }
        } else {
          const results = await Promise.allSettled(
            groupSchedule.dates.map(({ date, time }) =>
              createCoachGroupSession({
                service_id: item.id,
                starts_at: new Date(`${date}T${time}:00`).toISOString(),
              }),
            ),
          )
          for (const res of results) {
            if (res.status === 'fulfilled') createdGroupSessions += 1
            else failedGroupSchedules += 1
          }
        }
      }
      setServices((items) =>
        editing ? items.map((current) => (current.id === item.id ? item : current)) : [...items, item],
      )
      setServicesSection(item.service_format === 'group' ? 'group' : 'individual')
      setGroupRefreshToken((n) => n + 1)
      setEditing(null)
      setFormOpen(false)
      if (editing) {
        toast.success('Servicio actualizado')
      } else if (createdGroupSessions > 0 && failedGroupSchedules === 0) {
        toast.success(`Servicio añadido con ${createdGroupSessions} ${createdGroupSessions === 1 ? 'sesión programada' : 'sesiones programadas'}`)
      } else if (failedGroupSchedules > 0) {
        toast.warning(
          createdGroupSessions > 0
            ? `Servicio guardado con ${createdGroupSessions} sesiones; alguna fecha solapaba o no cumplía antelación.`
            : 'Servicio guardado, pero no se pudieron programar las fechas elegidas. Puedes añadirlas en «Sesiones grupales».',
        )
      } else {
        toast.success('Servicio añadido')
      }
    } catch (error) {
      toast.error(error instanceof Error ? error.message : 'No se pudo guardar')
    } finally {
      setBusy(false)
    }
  }

  const confirmRemove = async (service: CoachServiceRecord) => {
    setDeleteBusy(true)
    try {
      await api(`/api/v1/coach/services/${service.id}`, { method: 'DELETE' })
      clearPublicCache()
      setServices((items) => items.filter((item) => item.id !== service.id))
      if (editing?.id === service.id) {
        setEditing(null)
        setFormOpen(false)
      }
      setPendingDelete(null)
      toast.success('Servicio desactivado')
    } catch (error) {
      toast.error(error instanceof Error ? error.message : 'No se pudo desactivar')
    } finally {
      setDeleteBusy(false)
    }
  }

  const openEdit = (item: CoachServiceRecord) => {
    setEditing(item)
    setFormOpen(true)
  }

  const openCreate = () => {
    setEditing(null)
    setFormOpen(true)
  }

  const sectionServices = servicesSection === 'group' ? groupServices : individualServices
  const normalizedQuery = normalizeSearchText(searchQuery)
  const visibleServices = sectionServices.filter((item) => {
    if (modeFilter !== 'all' && item.mode !== modeFilter) return false
    if (servicesSection === 'individual') {
      const effectiveOffer = item.offer_type || (item.package_size > 1 ? 'flex_pack' : 'single')
      if (offerFilter !== 'all' && effectiveOffer !== offerFilter) return false
    }
    if (!normalizedQuery) return true
    const spec = specialtyById.get(item.category_id)
    const haystack = normalizeSearchText(
      `${item.name} ${item.description || ''} ${spec?.name || ''} ${spec?.parentName || ''} ${item.categories?.name_es || ''} ${item.public_area_label || ''}`,
    )
    return haystack.includes(normalizedQuery)
  })
  const SERVICES_PAGE_SIZE = 6
  const safeServicesPage = Math.min(servicesPage, Math.max(1, Math.ceil(visibleServices.length / SERVICES_PAGE_SIZE)))
  const pagedServices = visibleServices.slice((safeServicesPage - 1) * SERVICES_PAGE_SIZE, safeServicesPage * SERVICES_PAGE_SIZE)

  return (
    <section className="services-manager">
      <div className="section-title services-heading">
        <h2 className="form-title">Servicios y precios</h2>
        {!formOpen && (
          <Button onClick={openCreate}>
            <Plus aria-hidden="true" />
            {servicesSection === 'group' ? 'Nuevo entrenamiento grupal' : 'Nueva oferta'}
          </Button>
        )}
      </div>

      <div className="services-section-tabs" role="tablist" aria-label="Tipo de servicios">
        <button
          type="button"
          role="tab"
          aria-selected={servicesSection === 'individual'}
          className={servicesSection === 'individual' ? 'is-active' : ''}
          onClick={() => selectServicesSection('individual')}
        >
          <UserRound aria-hidden="true" />
          <span>Individuales</span>
          <span className="services-tab-count">{individualServices.length}</span>
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={servicesSection === 'group'}
          className={servicesSection === 'group' ? 'is-active' : ''}
          onClick={() => selectServicesSection('group')}
        >
          <Users aria-hidden="true" />
          <span>Entrenamientos grupales</span>
          <span className="services-tab-count">{groupServices.length}</span>
        </button>
      </div>

      {agendaLink && servicesSection === 'individual' && (
        <p>Guarda primero tus franjas en Agenda para ofrecer sesiones individuales, o crea entrenamientos grupales en la pestaña «Entrenamientos grupales».</p>
      )}

      {store.catalogError && (
        <p className="form-error" role="alert">
          {store.catalogError}
        </p>
      )}

      {formOpen && (
        <PortalTo target={editing ? editorTarget : null} waitForTarget={Boolean(editing)}>
          <ServiceWizard
            key={editing?.id || `new-${servicesSection}`}
            groups={store.catalogGroups}
            editing={editing}
            busy={busy}
            canCancel={services.length > 0 || servicesSection === 'group'}
            groupOnlyAllowed={Boolean(agendaLink)}
            initialFormat={servicesSection}
            onCancel={() => {
              setEditing(null)
              setFormOpen(false)
            }}
            onSubmit={submitService}
          />
        </PortalTo>
      )}

      {sectionServices.length > 0 ? (
        <>
          {(sectionServices.length > 1 || searchQuery || modeFilter !== 'all' || offerFilter !== 'all') && (
            <div className="pro-toolbar">
              <div className="pro-filter-pills" role="group" aria-label="Filtrar servicios por modalidad">
                {([
                  ['all', 'Todas'],
                  ['online', 'Online'],
                  ['presencial', 'Presencial'],
                  ['hibrido', 'Híbrido'],
                ] as const).map(([key, label]) => (
                  <button
                    type="button"
                    key={key}
                    className={modeFilter === key ? 'active' : ''}
                    onClick={() => { setModeFilter(key); setServicesPage(1) }}
                  >
                    {label}
                  </button>
                ))}
                {servicesSection === 'individual' && sectionServices.length > 1 && (
                  <select
                    aria-label="Filtrar por tipo de oferta"
                    className="pro-filter-select"
                    value={offerFilter}
                    onChange={(event) => { setOfferFilter(event.target.value as typeof offerFilter); setServicesPage(1) }}
                  >
                    <option value="all">Todos los formatos</option>
                    <option value="single">Sesión individual</option>
                    <option value="flex_pack">Bono flexible</option>
                    <option value="recurring_plan">Plan de sesiones</option>
                  </select>
                )}
              </div>
              <div className="pro-search-input">
                <Search aria-hidden="true" />
                <input
                  type="search"
                  aria-label="Buscar entre tus servicios"
                  value={searchQuery}
                  onChange={(event) => { setSearchQuery(event.target.value); setServicesPage(1) }}
                  placeholder={servicesSection === 'group' ? 'Buscar entrenamiento grupal…' : 'Buscar servicio o especialidad…'}
                />
                {searchQuery && (
                  <button type="button" aria-label="Limpiar búsqueda" onClick={() => { setSearchQuery(''); setServicesPage(1) }}>
                    <X aria-hidden="true" />
                  </button>
                )}
              </div>
            </div>
          )}

          <div className="service-manager-list">
            {pagedServices.map((item) => {
              const spec = specialtyById.get(item.category_id)
              const specialtyBadge = spec
                ? `${spec.parentName} / ${spec.name}`
                : item.categories?.name_es || null
              const totalEur = item.price_cents / 100
              const perSessionEur = item.package_size > 1 ? totalEur / item.package_size : null
              const isGroupOffer = item.service_format === 'group'
              const offerFormatLabel = isGroupOffer
                ? `Grupal · ${item.min_participants || 2}–${item.max_participants || 8} pers.`
                : item.offer_type === 'recurring_plan'
                  ? `${item.recurring_schedule_mode === 'flexible' ? 'Plan flexible' : `Serie ${item.cadence_weeks === 2 ? 'quincenal' : 'semanal'}`} de ${item.package_size} sesiones`
                  : item.offer_type === 'flex_pack' || item.package_size > 1
                    ? `Bono de ${item.package_size} sesiones`
                    : 'Sesión individual'
              return (
                <Fragment key={item.id}>
                  <article className={item.cover_thumb_url || item.cover_url ? 'has-cover' : ''}>
                    {item.cover_thumb_url || item.cover_url ? (
                      <TrainingCoverMedia
                        coverUrl={item.cover_url}
                        coverThumbUrl={item.cover_thumb_url}
                        variant="thumb"
                        className="service-manager-cover"
                      />
                    ) : (
                      <div className="service-manager-icon" aria-hidden="true">
                        {isGroupOffer ? <Users /> : item.package_size > 1 ? <span>{item.package_size}×</span> : <CalendarDays />}
                      </div>
                    )}
                    <div className="service-manager-copy">
                      <div>
                        <div className="service-manager-tags">
                          {specialtyBadge && <span className="service-specialty-tag">{specialtyBadge}</span>}
                          {item.cover_removed_by_admin_at && !item.cover_url && (
                            <span className="service-cover-removed-pill">
                              <AlertCircle aria-hidden="true" /> Portada retirada
                            </span>
                          )}
                        </div>
                        <h3>{item.name}</h3>
                      </div>
                      <p>{item.description || 'Sin descripción todavía.'}</p>
                      <div className="service-facts">
                        <span>{offerFormatLabel}</span>
                        {!isGroupOffer && <span>{item.booking_mode === 'request' ? 'Con aprobación' : 'Reserva inmediata'}</span>}
                        <span>{item.duration_minutes} min</span>
                        <span>{item.mode === 'hibrido' ? 'Híbrido' : item.mode === 'presencial' ? 'Presencial' : 'Online'}</span>
                        {!isGroupOffer && item.expiry_days && <span>Caduca en {item.expiry_days} días</span>}
                        {isGroupOffer ? (
                          <span>Aviso {item.group_min_check_hours || 24} h · Límite {item.group_final_confirm_hours || 12} h</span>
                        ) : (
                          <>
                            <span>{formatServiceWeekdays(item.available_weekdays || [0, 1, 2, 3, 4, 5, 6])}</span>
                            <span>{formatServiceHours(item.available_start_time, item.available_end_time)}</span>
                          </>
                        )}
                        {item.mode !== 'online' && <span>{item.public_area_label || 'Lugar por acordar'}</span>}
                        {!isGroupOffer && <span>{item.booking_end_date ? 'Hasta el ' + new Date(item.booking_end_date + 'T12:00').toLocaleDateString('es-ES') : 'Hasta ' + (item.booking_window_days || 31) + ' días'}</span>}
                        {!isGroupOffer && item.booking_mode === 'request' && (
                          <span>Antelación {Math.round((item.request_booking_notice_minutes || 2160) / 60)} h</span>
                        )}
                        <strong>
                          {totalEur.toLocaleString('es-ES', {
                            style: 'currency',
                            currency: 'EUR',
                          })}
                          {isGroupOffer
                            ? '/plaza'
                            : perSessionEur !== null
                              ? ` (${perSessionEur.toLocaleString('es-ES', { style: 'currency', currency: 'EUR' })}/sesión)`
                              : ''}
                        </strong>
                      </div>
                    </div>
                    <div className="service-manager-actions">
                      {isGroupOffer && (
                        <button
                          type="button"
                          onClick={() => {
                            setFocusedGroupServiceId(item.id)
                            setGroupDrawerTrigger((n) => n + 1)
                          }}
                        >
                          <CalendarDays aria-hidden="true" /> Fechas
                        </button>
                      )}
                      <button type="button" onClick={() => openEdit(item)}>
                        <Pencil aria-hidden="true" /> Editar
                      </button>
                      <button type="button" className="danger-action" onClick={() => setPendingDelete(item)}>
                        Desactivar
                      </button>
                    </div>
                  </article>
                  {editing?.id === item.id && <div id={`service-editor-${item.id}`} className="service-editor-anchor" />}
                </Fragment>
              )
            })}
            {!visibleServices.length && (
              <Empty
                title="No hay servicios que coincidan con tu búsqueda."
                copy="Prueba a quitar algún filtro o limpia el cuadro de búsqueda."
                action={
                  <Button
                    variant="outline"
                    onClick={() => {
                      setSearchQuery('')
                      setModeFilter('all')
                      setOfferFilter('all')
                    }}
                  >
                    Ver todos los servicios
                  </Button>
                }
              />
            )}
          </div>
          <PaginationBar
            page={safeServicesPage}
            totalItems={visibleServices.length}
            pageSize={SERVICES_PAGE_SIZE}
            onPageChange={setServicesPage}
            ariaLabel="Paginación de servicios"
            itemLabel="servicios"
          />
        </>
      ) : (
        !formOpen && (
          <Empty
            title={servicesSection === 'group' ? 'Aún no tienes entrenamientos grupales.' : 'Aún no tienes servicios individuales.'}
            copy={
              servicesSection === 'group'
                ? 'Crea un entrenamiento con aforo mínimo y máximo, precio por plaza y calendario propio.'
                : 'Crea tu primera sesión, bono o plan individual para recibir reservas.'
            }
            action={
              <Button onClick={openCreate}>
                {servicesSection === 'group' ? 'Crear entrenamiento grupal' : 'Crear oferta'}
              </Button>
            }
          />
        )
      )}

      {servicesSection === 'group' && (
        <GroupSessionsManager
          groupServicesCount={groupServicesCount}
          refreshToken={groupRefreshToken}
          focusedServiceId={focusedGroupServiceId}
          openTrigger={groupDrawerTrigger}
        />
      )}

      {pendingDelete && (
        <ConfirmDialog
          kind="decision"
          title="¿Desactivar este servicio?"
          copy={`«${pendingDelete.name}» dejará de mostrarse en tu ficha pública. Las reservas y bonos que ya compraron tus clientes se conservan sin cambios.`}
          confirmLabel="Sí, desactivar servicio"
          busy={deleteBusy}
          onCancel={() => setPendingDelete(null)}
          onConfirm={() => void confirmRemove(pendingDelete)}
        />
      )}
    </section>
  )
}

function AvailabilityForm({
  requestedBookingId,
  coachProfile,
  onProfilePatched,
  store,
}: {
  requestedBookingId: string | null
  coachProfile: ProfessionalOverviewData['coachProfile']
  onProfilePatched: (patch: Partial<CoachProfileRecord>) => void
  store: ProTabsStore
}) {
  const { user } = useAuth()
  const days = ['Lunes', 'Martes', 'Miércoles', 'Jueves', 'Viernes', 'Sábado', 'Domingo']
  const buildScheduleFromRules = (rules: any[]) =>
    days.map((_, weekday) => {
      if (rules.length) {
        const rule = rules.find((item) => item.weekday === weekday)
        return rule
          ? { weekday, enabled: true, startsAt: rule.starts_at.slice(0, 5), endsAt: rule.ends_at.slice(0, 5) }
          : { weekday, enabled: false, startsAt: '09:00', endsAt: '19:00' }
      }
      return { weekday, enabled: weekday < 5, startsAt: '09:00', endsAt: '19:00' }
    })

  const [schedule, setSchedule] = useState(() =>
    buildScheduleFromRules(store.availability.rules.length ? store.availability.rules : coachProfile?.availability_rules || []),
  )
  const [respondsNow, setRespondsNow] = useState(Boolean(coachProfile?.responds_now))
  const [minBookingNotice, setMinBookingNotice] = useState(coachProfile?.min_booking_notice_minutes ?? 30)
  const [calendarView, setCalendarView] = useState<CalendarView>('week')
  const [calendarDate, setCalendarDate] = useState(() => startOfDay(new Date()))
  const [calendarError, setCalendarError] = useState('')
  const [selectedBooking, setSelectedBooking] = useState<BookingRecord | null>(null)
  const [calendarRefreshToken, setCalendarRefreshToken] = useState(0)
  useEffect(() => {
    if (!requestedBookingId || !user?.id) return
    const controller = new AbortController()
    api<BookingRecord[]>('/api/v1/bookings?perspective=coach', { signal: controller.signal }).then(rows => {
      if (controller.signal.aborted) return
      const booking = rows.find(row => row.id === requestedBookingId)
      if (!booking) return toast.error('No se encontró la reserva.')
      setCalendarRefreshToken(value => value + 1)
      setCalendarDate(startOfDay(new Date(booking.starts_at)))
      setSelectedBooking(booking)
    }).catch(() => { if (!controller.signal.aborted) toast.error('No se pudo abrir la reserva.') })
    return () => controller.abort()
  }, [requestedBookingId, user?.id])
  const [exceptionStartDate, setExceptionStartDate] = useState('')
  const [exceptionStartTime, setExceptionStartTime] = useState('09:00')
  const [exceptionEndDate, setExceptionEndDate] = useState('')
  const [exceptionEndTime, setExceptionEndTime] = useState('10:00')

  useEffect(() => {
    void store.loadAvailability()
  }, [store])

  useEffect(() => {
    if (store.availability.rules.length) {
      setSchedule(buildScheduleFromRules(store.availability.rules))
    }
  }, [store.availability.rules])

  useEffect(() => {
    if (coachProfile) {
      setRespondsNow(Boolean(coachProfile.responds_now))
      setMinBookingNotice(coachProfile.min_booking_notice_minutes ?? 30)
    }
  }, [coachProfile])

  const visibleDays = calendarDaysFor(calendarView, calendarDate)
  const rangeStart = visibleDays[0]
  const rangeEnd = addDays(visibleDays[visibleDays.length - 1], 1)
  const rangeKey = `${calendarView}:${rangeStart.toISOString()}`
  const cachedRange = store.calendarCache[rangeKey]
  const calendarBookings = (cachedRange?.bookings || []) as BookingRecord[]
  const calendarExceptions = (cachedRange?.exceptions || []) as CalendarExceptionRecord[]
  const calendarLoading = !cachedRange && !calendarError

  const loadCalendarRange = store.loadCalendarRange
  useEffect(() => {
    void loadCalendarRange(rangeKey, rangeStart.toISOString(), rangeEnd.toISOString(), {
      force: calendarRefreshToken > 0,
    })
      .then(() => setCalendarError(''))
      .catch((error) => setCalendarError(error instanceof Error ? error.message : 'No pudimos cargar el calendario'))
  }, [loadCalendarRange, rangeKey, calendarRefreshToken])

  const hasPendingPayment = calendarBookings.some(booking => booking.status === 'pending_payment' && !booking.request_expires_at)
  useEffect(() => {
    if (!hasPendingPayment) return
    const timer = window.setInterval(() => {
      if (!document.hidden) setCalendarRefreshToken(value => value + 1)
    }, 15000)
    return () => window.clearInterval(timer)
  }, [hasPendingPayment])

  const exceptions = store.availability.exceptions

  const save = async () => {
    const invalidDay = schedule.find((day) => day.enabled && day.endsAt <= day.startsAt)
    if (invalidDay) return toast.error(`La hora final del ${days[invalidDay.weekday].toLowerCase()} debe ser posterior a la inicial.`)
    const rules = schedule
      .filter((day) => day.enabled)
      .map((day) => ({ weekday: day.weekday, starts_at: day.startsAt, ends_at: day.endsAt, timezone: 'Europe/Madrid' }))
    try {
      await Promise.all([
        api('/api/v1/coach/availability', { method: 'PUT', body: JSON.stringify(rules) }),
        api('/api/v1/coach/booking-settings', { method: 'PATCH', body: JSON.stringify({ min_booking_notice_minutes: minBookingNotice }) }),
      ])
      store.setAvailability((current) => ({ ...current, rules }))
      onProfilePatched({ min_booking_notice_minutes: minBookingNotice, availability_rules: rules } as Partial<CoachProfileRecord>)
      toast.success('Disponibilidad y condiciones actualizadas')
    } catch (error) {
      toast.error(error instanceof Error ? error.message : 'No se pudo guardar')
    }
  }
  const addException = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    const formElement = event.currentTarget
    const form = new FormData(formElement)
    const available = form.get('kind') === 'available'
    const startsAt = new Date(`${exceptionStartDate}T${exceptionStartTime}`)
    const endsAt = new Date(`${exceptionEndDate}T${exceptionEndTime}`)
    if (!exceptionStartDate || !exceptionEndDate || endsAt <= startsAt) {
      return toast.error('La fecha y hora final debe ser posterior a la inicial.')
    }
    try {
      const item = await api<any>('/api/v1/coach/availability/exceptions', {
        method: 'POST',
        body: JSON.stringify({
          starts_at: startsAt.toISOString(),
          ends_at: endsAt.toISOString(),
          available,
          label: form.get('label'),
        }),
      })
      store.setAvailability((current) => ({ ...current, exceptions: [...current.exceptions, item] }))
      store.patchCalendarExceptions((current) => [...current, item])
      formElement.reset()
      setExceptionStartDate('')
      setExceptionEndDate('')
      setExceptionStartTime('09:00')
      setExceptionEndTime('10:00')
      toast.success(available ? 'Disponibilidad puntual añadida' : 'Bloqueo añadido')
    } catch (error) {
      toast.error(error instanceof Error ? error.message : 'No se pudo añadir')
    }
  }
  const removeException = async (id: string) => {
    try {
      await api(`/api/v1/coach/availability/exceptions/${id}`, { method: 'DELETE' })
      store.setAvailability((current) => ({ ...current, exceptions: current.exceptions.filter((item) => item.id !== id) }))
      store.patchCalendarExceptions((current) => current.filter((item) => item.id !== id))
      toast.success('Bloqueo eliminado')
    } catch (error) {
      toast.error(error instanceof Error ? error.message : 'No se pudo eliminar')
    }
  }
  const toggleRespondsNow = async () => {
    const enabled = !respondsNow
    try {
      await api('/api/v1/coach/responds-now', { method: 'PATCH', body: JSON.stringify({ enabled }) })
      setRespondsNow(enabled)
      onProfilePatched({ responds_now: enabled })
    } catch (error) {
      toast.error(error instanceof Error ? error.message : 'No se pudo actualizar')
    }
  }
  return <section className="agenda-manager">
    <div className="section-title"><h2 className="form-title">Agenda profesional</h2><button type="button" className={`status-toggle ${respondsNow ? 'active' : ''}`} aria-pressed={respondsNow} onClick={toggleRespondsNow}>{respondsNow && <span className="live-dot" aria-hidden="true" />} {respondsNow ? 'Respondo ahora' : 'Activar Responde ahora'}</button></div>
    <SessionCalendar
      bookings={calendarBookings}
      exceptions={calendarExceptions}
      perspective="coach"
      view={calendarView}
      onViewChange={setCalendarView}
      anchor={calendarDate}
      onAnchorChange={setCalendarDate}
      loading={calendarLoading}
      error={calendarError}
      onSelect={setSelectedBooking}
    />
    <section className="availability-settings">
      <div><h3>Horario recurrente</h3><p>El horario de cada servicio se cruza con esta agenda general.</p></div>
      <div className="booking-policy-setting"><div><Clock3 aria-hidden="true" /><span><strong>Margen mínimo de reserva</strong><small>Se mostrará en tu perfil y se aplicará a todos tus servicios.</small></span></div><select aria-label="Margen mínimo de reserva" value={minBookingNotice} onChange={(event) => setMinBookingNotice(Number(event.target.value))}><option value="0">Sin margen mínimo</option><option value="30">30 minutos</option><option value="60">1 hora</option><option value="120">2 horas</option><option value="360">6 horas</option><option value="720">12 horas</option><option value="1440">1 día</option><option value="2880">2 días</option><option value="10080">1 semana</option></select></div>
      <div className="availability-day-list">{schedule.map((item) => <div className={item.enabled ? 'availability-day-row active' : 'availability-day-row'} key={item.weekday}><button type="button" className="availability-day-toggle" aria-pressed={item.enabled} onClick={() => setSchedule((current) => current.map((day) => day.weekday === item.weekday ? { ...day, enabled: !day.enabled } : day))}><span>{days[item.weekday]}</span><Check /></button><label>Desde<Time24Field label={`Desde el ${days[item.weekday].toLowerCase()}`} value={item.startsAt} disabled={!item.enabled} onChange={(value) => setSchedule((current) => current.map((day) => day.weekday === item.weekday ? { ...day, startsAt: value } : day))} /></label><label>Hasta<Time24Field label={`Hasta el ${days[item.weekday].toLowerCase()}`} value={item.endsAt} disabled={!item.enabled} onChange={(value) => setSchedule((current) => current.map((day) => day.weekday === item.weekday ? { ...day, endsAt: value } : day))} /></label></div>)}</div>
      <Button onClick={save}>Guardar disponibilidad</Button>
    </section>
    <form className="exception-form" onSubmit={addException}><h3>Días sueltos y bloqueos</h3><label>Tipo<select name="kind" defaultValue="available"><option value="available">Disponibilidad puntual</option><option value="blocked">Bloqueo / no disponible</option></select></label><label>Fecha inicial<input type="date" value={exceptionStartDate} onChange={(event) => setExceptionStartDate(event.target.value)} required /></label><label>Hora inicial<Time24Field label="Hora inicial de la excepción" value={exceptionStartTime} onChange={setExceptionStartTime} /></label><label>Fecha final<input type="date" value={exceptionEndDate} onChange={(event) => setExceptionEndDate(event.target.value)} required /></label><label>Hora final<Time24Field label="Hora final de la excepción" value={exceptionEndTime} onChange={setExceptionEndTime} /></label><label>Motivo<input name="label" placeholder="Clase especial, vacaciones…" /></label><Button type="submit">Añadir fecha</Button></form><div className="compact-list exception-list">{exceptions.map((item) => <div key={item.id}><div><strong>{item.label || (item.available ? 'Disponibilidad puntual' : 'Bloqueo')}</strong><span>{item.available ? 'Disponible' : 'No disponible'}, {new Date(item.starts_at).toLocaleString('es-ES')}–{new Date(item.ends_at).toLocaleString('es-ES')}</span></div><button className="danger-action" onClick={() => removeException(item.id)}>Eliminar</button></div>)}</div>
    {selectedBooking && <BookingDetailsDialog key={selectedBooking.id} booking={calendarBookings.find(item => item.id === selectedBooking.id) ?? selectedBooking} perspective="coach" currentUserId={user?.id} onClose={() => setSelectedBooking(null)} onSaved={() => { setSelectedBooking(null); setCalendarRefreshToken((value) => value + 1) }} />}
  </section>
}

function CredentialForm({
  userId,
  store,
  section = 'all',
}: {
  userId: string
  store: ProTabsStore
  section?: 'verification' | 'video' | 'all'
}) {
  const [busy, setBusy] = useState(false)
  const [videoBusy, setVideoBusy] = useState(false)
  const status = store.credentials as CredentialStatus | null
  const loaded = store.credentialsReady
  const loadError = store.credentialsError

  useEffect(() => {
    void store.loadCredentials()
  }, [store])

  const upload = async (event: React.ChangeEvent<HTMLInputElement>) => {
    const input = event.currentTarget
    const file = input.files?.[0]
    if (!file) return
    setBusy(true)
    const path = `${userId}/${crypto.randomUUID()}-${file.name.replace(/[^a-zA-Z0-9._-]/g, '-')}`
    const { error } = await supabase.storage.from('credentials').upload(path, file)
    if (error) {
      toast.error(error.message)
      setBusy(false)
      return
    }
    try {
      await api('/api/v1/coach/credentials', {
        method: 'POST',
        body: JSON.stringify({
          title: file.name,
          kind: 'qualification',
          storage_path: path,
        }),
      })
      await store.loadCredentials({ force: true })
      toast.success('Título enviado para revisión manual')
    } catch (apiError) {
      toast.error(apiError instanceof Error ? apiError.message : 'No se pudo registrar')
    } finally {
      setBusy(false)
      input.value = ''
    }
  }
  const uploadVideo = async (event: React.ChangeEvent<HTMLInputElement>) => {
    const input = event.currentTarget
    const file = input.files?.[0]
    if (!file) return
    setVideoBusy(true)
    const path = `${userId}/${crypto.randomUUID()}-${file.name.replace(/[^a-zA-Z0-9._-]/g, '-')}`
    const { error } = await supabase.storage.from('coach-videos').upload(path, file)
    if (error) {
      toast.error(error.message)
      setVideoBusy(false)
      return
    }
    try {
      await api('/api/v1/coach/video', {
        method: 'POST',
        body: JSON.stringify({ storage_path: path }),
      })
      await store.loadCredentials({ force: true })
      toast.success('Vídeo enviado para revisión')
    } catch (apiError) {
      toast.error(apiError instanceof Error ? apiError.message : 'No se pudo registrar el vídeo')
    } finally {
      setVideoBusy(false)
      input.value = ''
    }
  }
  if (!loaded && !status) return <LoadingBlock label="Consultando tu validación" />
  const hasCredential = Boolean(status?.credential)
  const hasVideo = Boolean(status?.video_path)
  const waiting = status?.verification_status === 'credentials_submitted' || status?.verification_status === 'under_review' || status?.credential?.status === 'pending'
  const videoName = status?.video_path
    ?.split('/')
    .pop()
    ?.replace(/^[0-9a-f-]{36}-/i, '')
  return (
    <section className="credential-panel">
      <h2 className="form-title">{section === 'video' ? 'Vídeo de presentación' : 'Verificación profesional'}</h2>
      <p className="form-intro">
        {section === 'video'
          ? 'Sube un vídeo breve presentándote a tus clientes. Lo revisamos antes de publicarlo en tu perfil.'
          : 'Revisamos manualmente tu acreditación profesional. El archivo es privado y solo el equipo de validación puede abrirlo.'}
      </p>
      {loadError && (
        <p className="form-error" role="alert">
          {loadError}
        </p>
      )}
      {status && section !== 'video' && (
        <section className={`validation-progress status-${status.verification_status}`} aria-labelledby="validation-progress-title">
          <div className="validation-progress-head">
            <h3 id="validation-progress-title">{status.verification_status === 'verified' ? 'Validación completada' : status.verification_status === 'rejected' ? 'Necesitamos que hagas un cambio' : status.verification_status === 'suspended' ? 'Validación pausada' : waiting ? 'Estamos revisando tus archivos' : 'Prepara tu documentación'}</h3>
          </div>
          {waiting && (
            <p>
              <Clock3 aria-hidden="true" />
              Tu acreditación está en proceso de validación. Tendrás respuesta en un máximo de 3 días hábiles.
            </p>
          )}
          {status.verification_status === 'verified' && (
            <p>
              <ShieldCheck aria-hidden="true" />
              Tu título está validado y tu perfil profesional puede publicarse.
            </p>
          )}
          {['rejected', 'suspended'].includes(status.verification_status) && (
            <p>
              <ShieldAlert aria-hidden="true" />
              {status.verification_note || 'El equipo revisará contigo los cambios necesarios.'}
            </p>
          )}
          <ol>
            <li className={hasCredential ? 'done' : ''}>
              <span>1</span> Acreditación enviada
            </li>
            <li className={waiting || status.verification_status === 'verified' ? 'done' : ''}>
              <span>2</span> Revisión manual
            </li>
            <li className={status.verification_status === 'verified' ? 'done' : ''}>
              <span>3</span> Perfil validado
            </li>
          </ol>
        </section>
      )}
      <div className="credential-files">
        {section !== 'video' && (
          <label className={`upload-box ${hasCredential ? 'has-file' : ''}`}>
            {hasCredential ? <FileCheck2 aria-hidden="true" /> : <Upload aria-hidden="true" />}
            <strong>{busy ? 'Subiendo…' : hasCredential ? 'Cambiar título o acreditación' : 'Subir título o acreditación'}</strong>
            {hasCredential ? (
              <span>
                <b>{status?.credential?.title}</b>, {status?.credential?.status === 'pending' ? 'pendiente de revisión' : status?.credential?.status === 'approved' ? 'aprobada' : 'cambios solicitados'}
              </span>
            ) : (
              <span>PDF, JPG o PNG, máximo 10 MB</span>
            )}
            <small>{hasCredential ? 'Al cambiarlo, volverá a revisión.' : 'Necesario para validar tu perfil.'}</small>
            <input type="file" accept=".pdf,image/jpeg,image/png" onChange={upload} disabled={busy || status?.verification_status === 'suspended'} />
          </label>
        )}
        {section !== 'verification' && (
          <label className={`upload-box video-upload ${hasVideo ? 'has-file' : ''}`}>
            <Video aria-hidden="true" />
            <strong>{videoBusy ? 'Subiendo vídeo…' : hasVideo ? 'Cambiar vídeo' : 'Añadir vídeo promocional'}</strong>
            {hasVideo ? (
              <span>
                <b>{videoName || 'Vídeo enviado'}</b>, {status?.video_status === 'pending' ? 'pendiente de revisión' : status?.video_status === 'approved' ? 'aprobado' : 'cambios solicitados'}
              </span>
            ) : (
              <span>MP4 o WebM, máximo 100 MB</span>
            )}
            <small>{hasVideo ? 'Al cambiarlo, volverá a revisión.' : 'Opcional; se revisará antes de publicarse.'}</small>
            <input type="file" accept="video/mp4,video/webm" onChange={uploadVideo} disabled={videoBusy || status?.verification_status === 'suspended'} />
          </label>
        )}
      </div>
      {section !== 'verification' && status?.video_status === 'rejected' && status.video_review_note && (
        <p className="form-error"><strong>Cambios solicitados en el vídeo.</strong> {status.video_review_note}</p>
      )}
    </section>
  )
}

function Integrations({ store, mode = 'all' }: { store: ProTabsStore; mode?: 'all' | 'video' }) {
  const status = store.integrations
  useEffect(() => {
    void store.loadIntegrations()
  }, [store])

  const connect = async (provider: 'google' | 'zoom') => {
    try {
      const result = await api<{ url: string }>(`/api/v1/integrations/${provider}/oauth-url`)
      window.location.assign(result.url)
    } catch (error) {
      toast.error(error instanceof Error ? error.message : 'No se pudo conectar')
    }
  }
  const stripeConnect = async () => {
    try {
      const result = await api<{ url: string }>('/api/v1/stripe/connect', {
        method: 'POST',
      })
      window.location.assign(result.url)
    } catch (error) {
      toast.error(error instanceof Error ? error.message : 'No se pudo conectar Stripe')
    }
  }
  const saveCustom = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    const url = String(new FormData(event.currentTarget).get('url'))
    try {
      await api('/api/v1/coach/custom-video-link', {
        method: 'PUT',
        body: JSON.stringify({ url }),
      })
      store.setIntegrations((current) => ({ ...current, custom_video_url: url }))
      toast.success('Enlace guardado')
    } catch (error) {
      toast.error(error instanceof Error ? error.message : 'No se pudo guardar')
    }
  }
  const stripeLabel = status.stripe ? 'Abrir panel de Stripe' : status.stripe_status === 'pending' ? `Completa la verificación${status.stripe_requirements_due ? ` (${status.stripe_requirements_due} datos pendientes)` : ''}` : status.stripe_status === 'unavailable' ? 'No se pudo comprobar el estado' : 'Recibe pagos y consulta tus ingresos'
  const google = status.connections?.find((connection) => connection.provider === 'google')
  const toggleCalendar = async () => {
    if (!google) return void connect('google')
    try {
      const saved = await api<ConnectedIntegration>('/api/v1/integrations/google/calendar', { method: 'PATCH', body: JSON.stringify({ enabled: !google.calendar_enabled, calendar_id: google.calendar_id || 'primary' }) })
      store.setIntegrations((current) => ({ ...current, connections: (current.connections || []).map((item) => item.provider === 'google' ? saved : item) }))
      toast.success(saved.calendar_enabled ? 'Google Calendar activado' : 'Google Calendar pausado')
    } catch (error) { toast.error(error instanceof Error ? error.message : 'No se pudo actualizar Calendar') }
  }
  return (
    <section>
      <h2 className="form-title">{mode === 'video' ? 'Videollamadas y calendario' : 'Pagos y videollamadas'}</h2>
      <div className="integration-grid">
        {mode !== 'video' && (
          <button onClick={stripeConnect}>
            <CreditCard aria-hidden="true" />
            <span>
              <strong>Stripe Connect</strong>
              <small>{stripeLabel}</small>
            </span>
            {status.stripe ? <Check aria-hidden="true" /> : <ArrowRight aria-hidden="true" />}
          </button>
        )}
        <button onClick={() => connect('google')}>
          <Globe2 aria-hidden="true" />
          <span>
            <strong>Google Meet</strong>
            <small>{status.providers.includes('google') ? 'Conectado' : 'Crea enlaces desde Calendar'}</small>
          </span>
          {status.providers.includes('google') ? <Check aria-hidden="true" /> : <ArrowRight aria-hidden="true" />}
        </button>
        <button onClick={() => connect('zoom')}>
          <Video aria-hidden="true" />
          <span>
            <strong>Zoom</strong>
            <small>{status.providers.includes('zoom') ? 'Conectado' : 'Crea enlaces de reunión'}</small>
          </span>
          {status.providers.includes('zoom') ? <Check aria-hidden="true" /> : <ArrowRight aria-hidden="true" />}
        </button>
      </div>
      <div className="calendar-connection professional-calendar-connection"><CalendarDays aria-hidden="true" /><span><strong>Sincronizar agenda con Google Calendar</strong><small>{google?.calendar_enabled ? 'Tus sesiones se crean y actualizan en tu calendario. Los enlaces de Meet se generan desde cada evento.' : google ? 'La cuenta está conectada; activa la sincronización de reservas.' : 'Conecta Google para generar Meet y mantener tu calendario al día.'}</small></span><Button type="button" onClick={toggleCalendar}>{google?.calendar_enabled ? <Check aria-hidden="true" /> : <Plus aria-hidden="true" />}{google?.calendar_enabled ? 'Activo' : google ? 'Activar' : 'Conectar'}</Button></div>
      <form className="custom-link-form" onSubmit={saveCustom}>
        <label>
          Enlace personalizado HTTPS
          <input name="url" type="url" pattern="https://.*" defaultValue={status.custom_video_url || ''} placeholder="https://…" />
        </label>
        <Button type="submit">Guardar enlace</Button>
      </form>
    </section>
  )
}

function ProForm({ title, intro, onSubmit, children }: { title: string; intro: string; onSubmit: (event: FormEvent<HTMLFormElement>) => void; children: React.ReactNode }) {
  return (
    <form className="pro-form" onSubmit={onSubmit}>
      <h2 className="form-title">{title}</h2>
      <p className="form-intro">{intro}</p>
      <div className="form-grid">{children}</div>
    </form>
  )
}

function AdminRoute({ onAuth }: { onAuth: () => void }) {
  const { user, loading } = useAuth()
  const { search } = useLocation()
  const workspace = useContext(AccountWorkspaceContext)
  const userId = user?.id
  const refreshProfile = workspace?.refreshProfile
  const [access, setAccess] = useState<{ userId: string; profile: Profile | null } | null>(null)
  useEffect(() => {
    if (!userId) return
    if (refreshProfile) {
      const check = () => { void refreshProfile() }
      check()
      window.addEventListener('focus', check)
      return () => { window.removeEventListener('focus', check) }
    }
    let controller: AbortController
    const check = () => {
      controller?.abort()
      const request = new AbortController()
      controller = request
      api<Profile>('/api/v1/me', { signal: request.signal, cache: 'no-store' })
        .then((profile) => { if (!request.signal.aborted) setAccess({ userId, profile }) })
        .catch(() => { if (!request.signal.aborted) setAccess({ userId, profile: null }) })
    }
    check()
    window.addEventListener('focus', check)
    return () => {
      controller.abort()
      window.removeEventListener('focus', check)
    }
  }, [userId, search, refreshProfile])
  const profileReady = workspace ? workspace.profileReady : access?.userId === userId
  const activeProfile = workspace ? workspace.profile : access?.profile
  if (loading || (userId && !profileReady)) return <LoadingPage />
  if (!userId) return <AuthRequired title="Inicia sesión para acceder a Administración." onAuth={onAuth} />
  if (!activeProfile?.admin_enabled) return <Navigate to="/" replace />
  return <Admin key={userId} userId={userId} profile={activeProfile} />
}

const adminPermissionActions = {
  grant: { roleClass: 'role-admin', button: 'Hacer administrador', title: '¿Conceder el permiso de administración?', body: 'podrá revisar archivos privados y moderar cuentas.', enabled: true },
  maximum: { roleClass: 'role-maximum', button: 'Hacer administrador máximo', title: '¿Conceder el nivel máximo?', body: 'podrá conceder el nivel máximo y gestionar otros administradores.', enabled: true, maximum: true },
  downgrade: { button: 'Quitar nivel máximo', title: '¿Retirar el nivel máximo?', body: 'conservará el acceso como administrador normal.', enabled: true, maximum: false },
  revoke: { button: 'Retirar permiso de administración', title: '¿Retirar el permiso de administración?', body: 'perderá el acceso al panel de administración.', enabled: false },
} as const

type AdminPermissionAction = keyof typeof adminPermissionActions

function Admin({ userId, profile }: { userId: string; profile: Profile }) {
  const canManageAdmins = profile.admin_owner || profile.admin_maximum
  const [reports, setReports] = useState<AdminReport[]>([])
  const [history, setHistory] = useState<{ id: string; name: string } | null>(null)
  const [applying, setApplying] = useState<string | null>(null)
  const [measureError, setMeasureError] = useState<{ id: string; message: string } | null>(null)
  const reportsByUser = useMemo(() => {
    const groups = new Map<string, AdminReport[]>()
    for (const report of reports) {
      const id = report.reported_user_id
      if (!id) continue
      if (!groups.has(id)) groups.set(id, [])
      groups.get(id)!.push(report)
    }
    return groups
  }, [reports])
  const historyButton = (id: string, name: string) => {
    const count = reportsByUser.get(id)?.length ?? 0
    return count > 0 && <button type="button" className="report-history-trigger" onClick={() => setHistory({ id, name })}>
      {count === 1 ? '1 denuncia recibida' : `${count} denuncias recibidas`}
    </button>
  }
  const [sanctions, setSanctions] = useState<ModerationSanction[]>([])
  const [reportNotes, setReportNotes] = useState<Record<string, string>>({})
  const [sessionDisputes, setSessionDisputes] = useState<any[]>([])
  const [catalog, setCatalog] = useState<AdminCategory[] | null>(null)
  const [bookings, setBookings] = useState<any[]>([])
  const [payments, setPayments] = useState<any[]>([])
  const [users, setUsers] = useState<AdminUser[]>([])
  const [userQuery, setUserQuery] = useState('')
  const [roleFilter, setRoleFilter] = useState('all')
  const [accessFilter, setAccessFilter] = useState('all')
  const [verificationFilter, setVerificationFilter] = useState('all')
  const [adminError, setAdminError] = useState('')
  const [params, setParams] = useSearchParams()
  const [permissionChange, setPermissionChange] = useState<{ target: AdminUser; action: AdminPermissionAction } | null>(null)
  const [permissionBusy, setPermissionBusy] = useState(false)
  const [mfaTargetUser, setMfaTargetUser] = useState<AdminMfaTargetUser | null>(null)
  const [moderationView, setModerationView] = useState<'reports' | 'covers'>('reports')
  const coachId = params.get('coach')
  const tab = coachId ? 'validation' : getAdminSection(params.get('tab'))
  const requestedPage = Number(params.get('page'))
  const page = Number.isSafeInteger(requestedPage) && requestedPage > 0 && requestedPage <= 1_000_000 ? requestedPage : 1

  useEffect(() => {
    const controller = new AbortController()
    const options = { signal: controller.signal, cache: 'no-store' } as const
    void Promise.all([
      api<AdminReport[]>('/api/v1/admin/reports', options).then(setReports),
      api<ModerationSanction[]>('/api/v1/admin/sanctions', options).then(setSanctions),
      api<any[]>('/api/v1/admin/session-disputes', options).then(setSessionDisputes),
      api<AdminCategory[]>('/api/v1/admin/categories', options).then(setCatalog),
      api<any[]>('/api/v1/admin/bookings', options).then(setBookings),
      api<any[]>('/api/v1/admin/payments', options).then(setPayments),
      api<AdminUser[]>('/api/v1/admin/users', options).then(setUsers),
    ]).catch((error) => {
      if (!controller.signal.aborted) setAdminError(error instanceof Error ? error.message : 'No se pudo cargar el panel')
    })
    return () => controller.abort()
  }, [userId])
  const filteredUsers = useMemo(
    () =>
      users.filter((item) => {
        const query = userQuery.trim().toLocaleLowerCase('es')
        const matchesQuery = !query || item.display_name.toLocaleLowerCase('es').includes(query) || item.email?.toLocaleLowerCase('es').includes(query)
        const matchesRole = roleFilter === 'all' ||
          (roleFilter === 'maximum' && (item.admin_maximum || item.admin_owner)) ||
          (roleFilter === 'admin' && item.admin_enabled) || item.role === roleFilter
        const matchesAccess = accessFilter === 'all' || (accessFilter === 'active' ? item.access_enabled : !item.access_enabled)
        const matchesVerification = verificationFilter === 'all' || (verificationFilter === 'not_coach' ? !item.coach : item.coach?.verification_status === verificationFilter)
        return matchesQuery && matchesRole && matchesAccess && matchesVerification
      }),
    [users, userQuery, roleFilter, accessFilter, verificationFilter],
  )
  const updateVerification = (coachId: string, status: string, note: string | null) => {
    setUsers((items) => items.map((item) => item.id === coachId && item.coach
      ? { ...item, coach: { ...item.coach, verification_status: status, verification_note: note } }
      : item))
  }
  const setCoachStatus = async (coachId: string, status: 'verified' | 'suspended', note: string) => {
    try {
      await api(`/api/v1/admin/coaches/${coachId}/verification`, {
        method: 'PATCH',
        body: JSON.stringify({ status, note }),
      })
      updateVerification(coachId, status, note)
      toast.success(status === 'verified' ? 'Entrenador validado' : 'Validez profesional retirada')
    } catch (error) {
      toast.error(error instanceof Error ? error.message : 'No se pudo actualizar la validación')
    }
  }
  const setUserPermission = async () => {
    if (!canManageAdmins || !permissionChange) return
    const { target, action } = permissionChange
    const decision = adminPermissionActions[action]
    setPermissionBusy(true)
    try {
      const updated = await api<{ id: string; admin_enabled: boolean; admin_maximum?: boolean }>(`/api/v1/admin/users/${target.id}/permission`, {
        method: 'PATCH',
        body: JSON.stringify({ enabled: decision.enabled, maximum: 'maximum' in decision ? decision.maximum : undefined }),
      })
      setUsers((items) => items.map((item) => item.id === updated.id
        ? { ...item, admin_enabled: updated.admin_enabled, admin_maximum: updated.admin_maximum ?? false }
        : item))
      setPermissionChange(null)
      toast.success('Permiso de administración actualizado')
    } catch (error) {
      toast.error(error instanceof Error ? error.message : 'No se pudo cambiar el permiso')
    } finally {
      setPermissionBusy(false)
    }
  }
  const setUserAccess = async (item: AdminUser) => {
    const enabled = !item.access_enabled
    try {
      await api(`/api/v1/admin/users/${item.id}/access`, {
        method: 'PATCH',
        body: JSON.stringify({ enabled }),
      })
      setUsers((items) => items.map((current) => (current.id === item.id ? { ...current, access_enabled: enabled } : current)))
      toast.success(enabled ? 'Acceso restaurado' : 'Acceso revocado')
    } catch (error) {
      toast.error(error instanceof Error ? error.message : 'No se pudo cambiar el acceso')
    }
  }
  const [reportFilter, setReportFilter] = useState('active')
  const [savingReport, setSavingReport] = useState<string | null>(null)
  const openReports = reports.filter(item => !item.archived_at && ['open', 'reviewing'].includes(item.status))
  const visibleReports = reportFilter === 'active' ? openReports : reports.filter(item =>
    reportFilter === 'archived' ? item.archived_at : !item.archived_at && item.status === reportFilter)
  const reportActions = {
    reviewing: 'Denuncia en revisión', dismissed: 'Denuncia descartada', resolved: 'Denuncia resuelta',
    archived: 'Denuncia archivada', restore: 'Denuncia restaurada',
  }
  const updateReport = async (id: string, status: keyof typeof reportActions) => {
    if (savingReport || applying === id) return
    setSavingReport(id)
    try {
      const row = await api<any>(`/api/v1/admin/reports/${id}`, {
        method: 'PATCH',
        body: JSON.stringify({ status, resolution_note: reportNotes[id] }),
      })
      setReports((items) => items.map((item) => (item.id === id ? { ...item, ...row } : item)))
      toast.success(reportActions[status])
    } catch (error) {
      toast.error(error instanceof Error ? error.message : 'No se pudo actualizar la denuncia')
    } finally { setSavingReport(null) }
  }
  const createSanction = async (event: FormEvent<HTMLFormElement>, report: AdminReport) => {
    event.preventDefault()
    if (!report.reported_user_id || applying || savingReport === report.id) return
    const form = new FormData(event.currentTarget)
    setApplying(report.id)
    setMeasureError(null)
    try {
      const row = await api<ModerationSanction>('/api/v1/admin/sanctions', {
        method: 'POST',
        body: JSON.stringify({
          user_id: report.reported_user_id,
          report_id: report.id,
          kind: form.get('kind'),
          duration_hours: Number(form.get('duration_hours')),
          reason: form.get('reason'),
        }),
      })
      setSanctions((items) => [row, ...items])
      setReports((items) => items.map((item) => (item.id === report.id ? { ...item, status: 'reviewing', sanctions: [row, ...(item.sanctions || [])] } : item)))
      setUsers(items => items.map(item => item.id === row.user_id
        ? { ...item, active_sanctions: [...(item.active_sanctions ?? []), row] } : item))
      toast.success(`Medida aplicada a ${row.profile?.display_name || report.reported_user?.display_name || 'la cuenta'}`)
    } catch (error) {
      const message = error instanceof Error ? error.message : 'No se pudo aplicar la medida'
      setMeasureError({ id: report.id, message })
      toast.error(message)
    } finally { setApplying(null) }
  }
  const revokeSanction = async (id: string) => {
    try {
      const row = await api<ModerationSanction>(`/api/v1/admin/sanctions/${id}/revoke`, {
        method: 'PATCH',
        body: JSON.stringify({ reason: 'Revocada manualmente desde el panel de moderación' }),
      })
      setSanctions((items) => items.map((item) => (item.id === id ? { ...item, ...row } : item)))
      setReports((items) => items.map((item) => ({ ...item, sanctions: (item.sanctions || []).map((sanction: ModerationSanction) => (sanction.id === id ? { ...sanction, ...row } : sanction)) })))
      setUsers(items => items.map(item => item.id === row.user_id
        ? { ...item, active_sanctions: item.active_sanctions?.filter(sanction => sanction.id !== id) } : item))
      toast.success('Restricción retirada')
    } catch (error) {
      toast.error(error instanceof Error ? error.message : 'No se pudo retirar la restricción')
    }
  }
  const activeSanctions = sanctions.filter((item) => !item.revoked_at && new Date(item.expires_at) > new Date())
  return (
    <AdminWorkspace section={tab}>
      {history && <ReportHistory name={history.name} reports={reportsByUser.get(history.id) ?? []} onClose={() => setHistory(null)} />}
      {adminError && (
        <p className="form-error" role="alert">
          {adminError}
        </p>
      )}
      {canManageAdmins && permissionChange && <ConfirmDialog
        kind="decision"
        title={adminPermissionActions[permissionChange.action].title}
        copy={`${permissionChange.target.display_name} ${adminPermissionActions[permissionChange.action].body}`}
        confirmLabel={adminPermissionActions[permissionChange.action].button}
        confirmClassName={permissionChange.action === 'grant' || permissionChange.action === 'maximum'
          ? adminPermissionActions[permissionChange.action].roleClass : undefined}
        busy={permissionBusy}
        onCancel={() => setPermissionChange(null)}
        onConfirm={() => void setUserPermission()}
      />}
      {tab === 'feedback' && <FeedbackInbox key={userId} />}
      {tab === 'voting' && <AdminVoting />}
      {tab === 'validation' && (coachId
        ? <AdminCoachValidation
            key={coachId}
            coachId={coachId}
            backTo={params.get('tab') === 'users' ? '/admin?tab=users' : `/admin?page=${page}`}
            fromUsers={params.get('tab') === 'users'}
            onVerificationChange={updateVerification}
          />
        : <AdminValidationQueue page={page} onPageChange={(nextPage) => setParams({ page: String(nextPage) })} />
      )}
      {tab === 'users' && (
        <>
          <div className="admin-users-head">
            <div>
              <h2>Usuarios y accesos</h2>
              <p>
                {filteredUsers.length} de {users.length} usuarios
              </p>
            </div>
          </div>
          <div className="admin-user-filters">
            <label>
              <span>Buscar</span>
              <input value={userQuery} onChange={(event) => setUserQuery(event.target.value)} placeholder="Nombre o email" />
            </label>
            <label>
              <span>Tipo</span>
              <select value={roleFilter} onChange={(event) => setRoleFilter(event.target.value)}>
                <option value="all">Todos</option>
                <option value="coach">Entrenadores</option>
                <option value="consumer">Clientes</option>
                <option value="admin">Administradores</option>
                <option value="maximum">Administradores máximos y propietario</option>
              </select>
            </label>
            <label>
              <span>Acceso</span>
              <select value={accessFilter} onChange={(event) => setAccessFilter(event.target.value)}>
                <option value="all">Todos</option>
                <option value="active">Con acceso</option>
                <option value="revoked">Revocados</option>
              </select>
            </label>
            <label>
              <span>Validez profesional</span>
              <select value={verificationFilter} onChange={(event) => setVerificationFilter(event.target.value)}>
                <option value="all">Cualquier estado</option>
                <option value="verified">Válidos</option>
                <option value="credentials_submitted">Pendientes</option>
                <option value="under_review">En revisión</option>
                <option value="rejected">Cambios solicitados</option>
                <option value="suspended">Suspendidos</option>
                <option value="not_coach">No entrenadores</option>
              </select>
            </label>
          </div>
          <div className="admin-user-list">
            {filteredUsers.map((item) => (
              <article className={!item.access_enabled ? 'access-revoked' : ''} key={item.id}>
                <div className="admin-user-avatar">{item.display_name.slice(0, 2).toUpperCase()}</div>
                <div className="admin-user-identity">
                  <strong>{item.display_name}</strong>
                  <span>{item.email || 'Email no disponible'}</span>
                  <small>Alta: {item.created_at ? new Date(item.created_at).toLocaleDateString('es-ES') : 'sin fecha'}</small>
                </div>
                <div className="admin-user-badges">
                  <span className={`role-badge role-${item.role}`}>{item.role === 'coach' ? 'Entrenador' : 'Cliente'}</span>
                  {item.admin_enabled && <span className={`role-badge ${item.admin_owner || item.admin_maximum ? 'role-maximum' : 'role-admin'}`}>
                    {item.admin_owner ? 'Cuenta propietaria' : item.admin_maximum ? 'Administrador máximo' : 'Administrador'}
                  </span>}
                  <span className={`access-badge ${item.access_enabled ? 'active' : 'revoked'}`}>{item.access_enabled ? 'Acceso activo' : 'Acceso revocado'}</span>
                  {item.coach && <span className={`status-pill status-${item.coach.verification_status}`}>{verificationLabels[item.coach.verification_status] || item.coach.verification_status}</span>}
                  {(item.active_sanctions || []).map((sanction) => <span className={`sanction-badge kind-${sanction.kind}`} key={sanction.id}>{sanctionLabels[sanction.kind]}</span>)}
                </div>
                <div className="admin-user-actions">
                  {historyButton(item.id, item.display_name)}
                  <button type="button" onClick={() => setMfaTargetUser(item)}>Gestionar MFA</button>
                  {item.coach && <Link to={`/admin?tab=users&coach=${item.id}`} aria-label={`Ver documentación y vídeo de ${item.display_name}`}>Documentación y vídeo</Link>}
                  {canManageAdmins && !item.admin_owner && item.id !== userId && (
                    item.admin_maximum ? (profile.admin_owner && item.access_enabled &&
                      <button onClick={() => setPermissionChange({ target: item, action: 'downgrade' })}>Quitar nivel máximo</button>
                    ) : <>
                      {item.admin_enabled
                        ? <button onClick={() => setPermissionChange({ target: item, action: 'revoke' })}>Retirar permiso de administración</button>
                        : item.access_enabled && item.account_confirmed &&
                          <button className={adminPermissionActions.grant.roleClass} onClick={() => setPermissionChange({ target: item, action: 'grant' })}>Hacer administrador</button>}
                      {profile.admin_maximum_available && item.access_enabled && item.account_confirmed &&
                        <button className={adminPermissionActions.maximum.roleClass} onClick={() => setPermissionChange({ target: item, action: 'maximum' })}>Hacer administrador máximo</button>}
                    </>
                  )}
                  {item.coach && <button onClick={() => setCoachStatus(item.id, item.coach?.verification_status === 'verified' ? 'suspended' : 'verified', item.coach?.verification_status === 'verified' ? 'Validez retirada por administración' : 'Validez concedida por administración')}>{item.coach.verification_status === 'verified' ? 'Retirar validez' : 'Dar validez'}</button>}
                  {(!item.admin_owner || !item.access_enabled) && (
                    <button className={item.access_enabled ? 'danger-action' : ''} disabled={item.admin_enabled && item.access_enabled} title={item.admin_enabled && item.access_enabled ? 'Retira el permiso de administración antes de revocar el acceso' : undefined} onClick={() => setUserAccess(item)}>
                      {item.access_enabled ? 'Revocar acceso' : 'Restaurar acceso'}
                    </button>
                  )}
                </div>
              </article>
            ))}
            {!filteredUsers.length && <Empty title="Ningún usuario coincide." copy="Prueba a cambiar los filtros o el texto de búsqueda." />}
          </div>
          {mfaTargetUser && <AdminUserMfaPanel user={mfaTargetUser} onClose={() => setMfaTargetUser(null)} />}
        </>
      )}
      {tab === 'moderation' && (
        <div className="moderation-workspace">
          <div className="admin-moderation-subnav" role="tablist" aria-label="Áreas de moderación">
            <button
              type="button"
              role="tab"
              aria-selected={moderationView === 'reports'}
              className={moderationView === 'reports' ? 'is-active' : ''}
              onClick={() => setModerationView('reports')}
            >
              <Flag aria-hidden="true" /> Denuncias y medidas
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={moderationView === 'covers'}
              className={moderationView === 'covers' ? 'is-active' : ''}
              onClick={() => setModerationView('covers')}
            >
              <Images aria-hidden="true" /> Portadas publicadas
            </button>
          </div>
          {moderationView === 'covers' ? (
            <AdminServiceCovers />
          ) : (
            <>
              <div className="moderation-summary">
                <div><span><Flag aria-hidden="true" /></span><strong>{openReports.filter((item) => item.status === 'open').length}</strong><small>Denuncias nuevas</small></div>
                <div><span><ShieldAlert aria-hidden="true" /></span><strong>{openReports.filter((item) => item.status === 'reviewing').length}</strong><small>En revisión</small></div>
                <div><span><Ban aria-hidden="true" /></span><strong>{activeSanctions.length}</strong><small>Medidas activas</small></div>
              </div>
              <div className="moderation-layout">
                <div className="report-queue">
                  <header><h2>Denuncias de usuarios</h2><span aria-live="polite">{visibleReports.length} {visibleReports.length === 1 ? 'caso' : 'casos'}</span></header>
                  <label className="report-filter">Mostrar
                    <select value={reportFilter} onChange={event => setReportFilter(event.target.value)}>
                      <option value="active">Activas ({openReports.length})</option>
                      <option value="open">Nuevas</option>
                      <option value="reviewing">En revisión</option>
                      <option value="resolved">Resueltas</option>
                      <option value="dismissed">Descartadas</option>
                      <option value="archived">Archivadas</option>
                    </select>
                  </label>
                  {visibleReports.map((item) => (
                    <article className={`moderation-report status-${item.status}`} key={item.id}>
                      <header>
                        <div className="report-identities">
                          <span className="avatar">{(item.reporter?.display_name || 'CC').slice(0, 2).toUpperCase()}</span>
                          <div><small>Denuncia de</small><strong>{item.reporter?.display_name || 'Usuario'}</strong></div>
                          <ArrowRight aria-hidden="true" />
                          <span className="avatar reported">{(item.reported_user?.display_name || 'CC').slice(0, 2).toUpperCase()}</span>
                          <div>
                            <small>Usuario denunciado</small>
                            <strong>{item.reported_user?.display_name || 'Usuario no disponible'}</strong>
                            {item.reported_user_id && historyButton(item.reported_user_id, item.reported_user?.display_name || 'esta cuenta')}
                          </div>
                        </div>
                        <span className={`report-status ${item.status}`}>{reportLabels[item.status]}</span>
                      </header>
                      <div className="report-body">
                        <div className="report-reason"><Flag aria-hidden="true" /><div><small>Motivo</small><strong>{item.reason}</strong><p>{item.details || 'La persona no añadió más detalles.'}</p></div></div>
                        {item.message && <blockquote><small>Mensaje señalado, {new Date(item.message.created_at).toLocaleString('es-ES')}</small><p>“{item.message.body}”</p></blockquote>}
                        <small className="report-date">Recibida el {new Date(item.created_at).toLocaleString('es-ES')}</small>
                      </div>
                      <div role="status" aria-live="polite">
                        {applying === item.id && <p className="measure-pending">Aplicando la medida a {item.reported_user?.display_name || 'esta cuenta'}…</p>}
                        {!!item.sanctions?.length && <div className="report-measures">
                          {item.sanctions.map(sanction => (
                            <span className={sanction.revoked_at || Date.parse(sanction.expires_at) <= Date.now() ? 'ended' : ''} key={sanction.id}>
                              <ShieldCheck aria-hidden="true" /> {sanctionLabels[sanction.kind]} · {measurePeriod(sanction)}
                            </span>
                          ))}
                        </div>}
                      </div>
                      {measureError?.id === item.id && <p className="measure-error" role="alert">{measureError.message}</p>}
                      {!item.archived_at && item.reported_user_id && ['open', 'reviewing'].includes(item.status) && (
                        <form onSubmit={event => createSanction(event, item)} aria-busy={applying === item.id}>
                          <fieldset className="sanction-form" disabled={!!applying || savingReport === item.id}>
                            <strong>Aplicar restricción temporal</strong>
                            <label>Medida
                              <select name="kind" defaultValue="messaging">
                                <option value="messaging">Bloquear mensajes</option>
                                <option value="training">Bloquear entrenamientos</option>
                                <option value="account" disabled={users.some(target => target.id === item.reported_user_id && target.admin_enabled)}>Suspender cuenta</option>
                              </select>
                            </label>
                            <label>Duración
                              <select name="duration_hours" defaultValue="168">
                                <option value="24">24 horas</option>
                                <option value="72">3 días</option>
                                <option value="168">7 días</option>
                                <option value="720">30 días</option>
                                <option value="2160">90 días</option>
                              </select>
                            </label>
                            <label className="sanction-reason">Justificación
                              <input name="reason" minLength={3} maxLength={500} required defaultValue={`Denuncia: ${item.reason}`} />
                            </label>
                            <Button type="submit">{applying === item.id ? <><LoaderCircle className="spin" aria-hidden="true" /> Aplicando…</> : 'Aplicar medida'}</Button>
                          </fieldset>
                        </form>
                      )}
                      <div className="report-resolution" aria-busy={savingReport === item.id}>
                        <label>Nota interna<textarea disabled={savingReport === item.id} value={reportNotes[item.id] ?? item.resolution_note ?? ''} onChange={(event) => setReportNotes((notes) => ({ ...notes, [item.id]: event.target.value }))} rows={2} maxLength={1200} placeholder="Conclusión de la revisión, evidencias o criterio aplicado…" /></label>
                        <div>
                          {item.archived_at ? <button disabled={!!savingReport || applying === item.id} onClick={() => updateReport(item.id, 'restore')}>Restaurar</button> : <>
                            {item.status !== 'reviewing' && <button disabled={!!savingReport || applying === item.id} onClick={() => updateReport(item.id, 'reviewing')}>{item.status === 'open' ? 'Marcar en revisión' : 'Reabrir'}</button>}
                            {['open', 'reviewing'].includes(item.status) && <>
                              <button disabled={!!savingReport || applying === item.id} onClick={() => updateReport(item.id, 'dismissed')}>Descartar</button>
                              <button disabled={!!savingReport || applying === item.id} className="primary-action" onClick={() => updateReport(item.id, 'resolved')}>Resolver caso</button>
                            </>}
                            <button disabled={!!savingReport || applying === item.id} onClick={() => updateReport(item.id, 'archived')}>Archivar</button>
                          </>}
                        </div>
                      </div>
                    </article>
                  ))}
                  {!visibleReports.length && <Empty title="No hay denuncias en esta vista." copy="Puedes consultar los demás casos cambiando el filtro." />}
                </div>
                <aside className="active-sanctions-panel">
                  <header><h2>Medidas vigentes</h2><span>{activeSanctions.length}</span></header>
                  <div>
                    {activeSanctions.map((item) => (
                      <article key={item.id}>
                        <span className={`sanction-icon kind-${item.kind}`} aria-hidden="true">{item.kind === 'account' ? <UserRoundX /> : item.kind === 'messaging' ? <MessageSquareOff /> : <Dumbbell />}</span>
                        <div><strong>{item.profile?.display_name || 'Usuario'}</strong><span>{sanctionLabels[item.kind]}</span><small>Hasta {new Date(item.expires_at).toLocaleString('es-ES')}</small><p>{item.reason}</p></div>
                        <button onClick={() => revokeSanction(item.id)}><Unlock aria-hidden="true" /> Retirar</button>
                      </article>
                    ))}
                    {!activeSanctions.length && <p className="sanctions-empty"><ShieldCheck aria-hidden="true" /> No hay restricciones temporales activas.</p>}
                  </div>
                </aside>
              </div>
            </>
          )}
        </div>
      )}
      {tab === 'sessions' && (
        <AdminDisputesPanel
          disputes={sessionDisputes}
          onResolved={(bookingId, updated) => {
            setSessionDisputes((items) =>
              items.map((item) => (item.id === bookingId ? { ...item, ...updated } : item)),
            )
            void api<ModerationSanction[]>('/api/v1/admin/sanctions').then(setSanctions).catch(() => undefined)
          }}
        />
      )}
      {tab === 'catalog' && (catalog
        ? <AdminCatalog categories={catalog} onSaved={(item) => setCatalog((items) => items?.some((existing) => existing.id === item.id)
          ? items.map((existing) => existing.id === item.id ? item : existing)
          : [...(items ?? []), item])} onDeleted={(id) => setCatalog((items) => items?.filter((item) => item.id !== id) ?? null)} />
        : !adminError && <p role="status">Cargando categorías…</p>
      )}
      {tab === 'recognition' && <AdminRecognition />}
      {tab === 'referrals' && <AdminReferrals />}
      {(tab === 'showcases' || tab === 'loyalty') && <AdminPilotSettings key={tab} panel={tab} />}
      {tab === 'matching' && <AdminMatching />}
      {tab === 'business' && (
        <>
          <div className="metric-grid">
            <div>
              <span>Reservas</span>
              <strong>{bookings.length}</strong>
              <small>{bookings.filter((item) => item.status === 'confirmed').length} confirmadas</small>
            </div>
            <div>
              <span>Volumen pagado</span>
              <strong>{(payments.filter((item) => item.status === 'paid').reduce((sum, item) => sum + item.amount_cents, 0) / 100).toFixed(0)} €</strong>
              <small>{payments.length} pagos</small>
            </div>
            <div>
              <span>Comisión de plataforma</span>
              <strong>{(payments.filter((item) => item.status === 'paid').reduce((sum, item) => sum + item.platform_fee_cents, 0) / 100).toFixed(0)} €</strong>
            </div>
          </div>
          <AdminGroupSettings />
        </>
      )}
    </AdminWorkspace>
  )
}

function AuthRequired({ onAuth, title }: { onAuth: () => void; title: string; coach?: boolean }) {
  return (
    <section className="auth-required">
      <h1>{title}</h1>
      <Button onClick={onAuth}>
        Entrar o crear cuenta <ArrowRight aria-hidden="true" />
      </Button>
    </section>
  )
}

function Empty({ title, copy, action }: { title: string; copy: string; action?: React.ReactNode }) {
  return (
    <div className="empty-state">
      <h2>{title}</h2>
      <p>{copy}</p>
      {action}
    </div>
  )
}
function LoadingBlock({ label }: { label: string }) {
  return (
    <div className="loading-block">
      <LoaderCircle className="spin" aria-hidden="true" />
      <span>{label}</span>
    </div>
  )
}
function LoadingPage() {
  return (
    <section className="loading-page">
      <LoaderCircle className="spin" aria-hidden="true" />
      <span>Cargando…</span>
    </section>
  )
}
function NotFound() {
  return (
    <section className="auth-required">
      <h1>No encontramos ese entrenador.</h1>
      <Link className="button button-primary button-md" to="/">
        Volver al inicio
      </Link>
    </section>
  )
}

function Footer({ onHelp }: { onHelp: () => void }) {
  const { t } = useTranslation()
  return (
    <footer className="footer">
      <span>© 2026 CoachConnect</span>
      <div className="footer-links">
        <Link to="/profesional">Entrenadores</Link>
        <button onClick={() => toast.info('Legal y privacidad estarán disponibles antes del lanzamiento público.')}>Privacidad</button>
        <button type="button" aria-haspopup="dialog" onClick={onHelp}>{t('help.label')}</button>
      </div>
    </footer>
  )
}

export default App
