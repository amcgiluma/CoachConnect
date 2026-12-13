import { PlaceField, PlaceMap, type Point } from './PlaceField'
import { WeekExceptions } from './WeekExceptions'
import { useEffect, useMemo, useRef, useState, type FormEvent } from 'react'
import {
  ArrowLeft,
  ArrowRight,
  CalendarDays,
  Check,
  Clock3,
  Globe2,
  Layers,
  LoaderCircle,
  MapPin,
  Plus,
  Repeat,
  ShieldCheck,
  Sparkles,
  UserRound,
  Users,
  X,
  Zap,
} from 'lucide-react'
import type { Mode } from '../data'
import {
  DEFAULT_GROUP_SESSION_SETTINGS,
  addDaysToDateInput,
  addMonthsToDateInput,
  countOccurrencesInRange,
  fetchGroupSessionSettings,
  formatShortDateOnly,
  toLocalDateInput,
  type GroupSessionSettings,
} from '../lib/groupSessions'
import {
  buildServiceCoverUpload,
  computeCoverPreviewLayout,
  type ServiceCoverDraft,
} from '../lib/serviceCover'
import { ServiceCoverField, type CoverEditorSelection } from './ServiceCoverField'
import { TrainingCoverMedia } from './TrainingCoverMedia'
import { Button } from './ui/button'
import {
  ServiceSpecialtyPicker,
  type ServiceCategoryGroup,
  type ServiceSpecialtyItem,
} from './ServiceSpecialtyPicker'

export type ServiceWizardRecord = {
  id: string
  category_id: string
  name: string
  description: string
  mode: Mode
  duration_minutes: number
  regular_price_cents?: number | null
  price_cents: number
  package_size: number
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
  categories?: { slug?: string; name_es?: string } | null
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

export type InitialGroupScheduleDraft =
  | { mode: 'recurring'; weekdays: number[]; startsAt: string; startDate: string; endDate: string }
  | { mode: 'single'; dates: Array<{ date: string; time: string }> }

type ServiceWizardProps = {
  groups: ServiceCategoryGroup[]
  editing: ServiceWizardRecord | null
  busy: boolean
  canCancel: boolean
  groupOnlyAllowed?: boolean
  initialFormat?: 'individual' | 'group'
  onCancel: () => void
  onSubmit: (
    payload: Record<string, unknown>,
    cover?: ServiceCoverDraft,
    groupSchedule?: InitialGroupScheduleDraft,
  ) => Promise<void> | void
}

const WEEKDAY_SHORT = ['L', 'M', 'X', 'J', 'V', 'S', 'D']
const WEEKDAY_NAMES = ['lunes', 'martes', 'miércoles', 'jueves', 'viernes', 'sábado', 'domingo']
const DURATION_PRESETS = [30, 45, 60, 90]

function formatWeekdaysSummary(days: number[]) {
  if (!days.length) return 'Sin días seleccionados'
  if (days.length === 7) return 'Todos los días'
  if (days.length === 5 && days.every((day, idx) => day === idx)) return 'De lunes a viernes'
  if (days.length === 2 && days[0] === 5 && days[1] === 6) return 'Sábado y domingo'
  return days.map((day) => WEEKDAY_NAMES[day]).filter(Boolean).join(', ')
}

function formatEur(amount: number) {
  return amount.toLocaleString('es-ES', { style: 'currency', currency: 'EUR' })
}

function Time24Control({
  value,
  onChange,
  label,
}: {
  value: string
  onChange: (value: string) => void
  label: string
}) {
  const [hour = '09', minute = '00'] = value.slice(0, 5).split(':')
  const hours = Array.from({ length: 24 }, (_, idx) => String(idx).padStart(2, '0'))
  const minutes = ['00', '15', '30', '45']
  const minuteOptions = minutes.includes(minute) ? minutes : [...minutes, minute].sort()
  return (
    <span className="time-24-field" role="group" aria-label={label}>
      <select
        aria-label={`${label}: hora`}
        value={hour}
        onChange={(event) => onChange(`${event.target.value}:${minute}`)}
      >
        {hours.map((item) => (
          <option value={item} key={item}>{item}</option>
        ))}
      </select>
      <span aria-hidden="true">:</span>
      <select
        aria-label={`${label}: minutos`}
        value={minute}
        onChange={(event) => onChange(`${hour}:${event.target.value}`)}
      >
        {minuteOptions.map((item) => (
          <option value={item} key={item}>{item}</option>
        ))}
      </select>
    </span>
  )
}

function formatExampleClock(hoursBefore: number): string {
  // Reference class: Tuesday at 19:00 (2026-12-15T19:00 local).
  const base = new Date(2026, 11, 15, 19, 0, 0, 0)
  const target = new Date(base.getTime() - Math.max(0, hoursBefore) * 3600 * 1000)
  const weekday = ['Domingo', 'Lunes', 'Martes', 'Miércoles', 'Jueves', 'Viernes', 'Sábado'][target.getDay()]
  const hh = String(target.getHours()).padStart(2, '0')
  const mm = String(target.getMinutes()).padStart(2, '0')
  return `${weekday} ${hh}:${mm}`
}

function defaultFutureDateInput(): string {
  const dt = new Date(Date.now() + 48 * 3600 * 1000)
  const year = dt.getFullYear()
  const month = String(dt.getMonth() + 1).padStart(2, '0')
  const day = String(dt.getDate()).padStart(2, '0')
  return `${year}-${month}-${day}`
}

function formatDateChip(dateStr: string, timeStr: string): string {
  const dt = new Date(`${dateStr}T${timeStr}:00`)
  if (Number.isNaN(dt.getTime())) return `${dateStr} ${timeStr}`
  const label = dt.toLocaleDateString('es-ES', { weekday: 'short', day: 'numeric', month: 'short' })
  return `${label.charAt(0).toUpperCase() + label.slice(1)} · ${timeStr}`
}

const STEPS = [
  { id: 1, title: 'Qué ofreces' },
  { id: 2, title: 'Formato y precio' },
  { id: 3, title: 'Horario y reglas' },
] as const

export function ServiceWizard({
  groups,
  editing,
  busy,
  canCancel,
  groupOnlyAllowed = false,
  initialFormat,
  onCancel,
  onSubmit,
}: ServiceWizardProps) {
  const isEditing = Boolean(editing)
  const [step, setStep] = useState<1 | 2 | 3>(1)
  const [maxUnlocked, setMaxUnlocked] = useState<1 | 2 | 3>(isEditing ? 3 : 1)
  const [stepError, setStepError] = useState('')
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({})

  // Step 1 fields
  const [categoryId, setCategoryId] = useState(editing?.category_id || '')
  const [selectedSpecialty, setSelectedSpecialty] = useState<ServiceSpecialtyItem | null>(null)
  const [coverSelection, setCoverSelection] = useState<CoverEditorSelection | null>(null)
  const [coverRemoved, setCoverRemoved] = useState(false)
  const [preparingCover, setPreparingCover] = useState(false)
  const coverUrlRef = useRef<string | null>(null)
  coverUrlRef.current = coverSelection?.sourceUrl ?? null
  useEffect(() => {
    return () => {
      if (coverUrlRef.current?.startsWith('blob:')) {
        URL.revokeObjectURL(coverUrlRef.current)
      }
    }
  }, [])
  const [name, setName] = useState(editing?.name || '')
  const [description, setDescription] = useState(editing?.description || '')
  const [serviceMode, setServiceMode] = useState<Mode>(editing?.mode || 'online')
  const [locationPolicy, setLocationPolicy] = useState<'fixed_private' | 'travel' | 'agreed'>(
    editing?.location_policy || 'agreed',
  )
  const [publicAreaLabel, setPublicAreaLabel] = useState(editing?.public_area_label || '')
  const [publicPoint, setPublicPoint] = useState(editing?.public_area)
  const [publicCity, setPublicCity] = useState(editing?.public_city)
  const [privatePoint, setPrivatePoint] = useState<Point | undefined>(() => {
    const place = editing?.private_location
    return place?.latitude != null && place.longitude != null ? { latitude: place.latitude, longitude: place.longitude } : undefined
  })
  const [privateAddressLine, setPrivateAddressLine] = useState(editing?.private_location?.address_line || '')
  const [privateLocality, setPrivateLocality] = useState(editing?.private_location?.locality || '')
  const [privatePostalCode, setPrivatePostalCode] = useState(editing?.private_location?.postal_code || '')
  const [privateInstructions, setPrivateInstructions] = useState(editing?.private_location?.instructions || '')

  // Step 2 fields
  const [serviceFormat, setServiceFormat] = useState<'individual' | 'group'>(
    editing?.service_format === 'group'
      ? 'group'
      : editing
        ? 'individual'
        : initialFormat || (groupOnlyAllowed ? 'group' : 'individual'),
  )
  const [minParticipants, setMinParticipants] = useState(editing?.min_participants ?? 3)
  const [maxParticipants, setMaxParticipants] = useState(editing?.max_participants ?? 8)
  const [groupSettings, setGroupSettings] = useState<GroupSessionSettings>(DEFAULT_GROUP_SESSION_SETTINGS)
  const [groupMinCheckHours, setGroupMinCheckHours] = useState<number>(
    editing?.group_min_check_hours ?? DEFAULT_GROUP_SESSION_SETTINGS.default_min_check_hours,
  )
  const [groupFinalConfirmHours, setGroupFinalConfirmHours] = useState<number>(
    editing?.group_final_confirm_hours ?? DEFAULT_GROUP_SESSION_SETTINGS.default_final_confirm_hours,
  )
  const [offerType, setOfferType] = useState<'single' | 'flex_pack' | 'recurring_plan'>(
    editing?.offer_type || (editing && editing.package_size > 1 ? 'flex_pack' : 'single'),
  )

  useEffect(() => {
    let cancelled = false
    fetchGroupSessionSettings()
      .then((cfg) => {
        if (cancelled) return
        setGroupSettings(cfg)
        if (editing?.group_min_check_hours == null) {
          setGroupMinCheckHours(cfg.default_min_check_hours)
        }
        if (editing?.group_final_confirm_hours == null) {
          setGroupFinalConfirmHours(cfg.default_final_confirm_hours)
        }
      })
      .catch(() => undefined)
    return () => {
      cancelled = true
    }
  }, [editing?.group_final_confirm_hours, editing?.group_min_check_hours])
  const [durationMinutes, setDurationMinutes] = useState(editing?.duration_minutes || 60)
  const [offerText, setOfferText] = useState(editing?.regular_price_cents ? String(editing.price_cents / 100) : '')
  const [priceText, setPriceText] = useState(editing ? String((editing.regular_price_cents ?? editing.price_cents) / 100) : '')
  const [packageSize, setPackageSize] = useState(editing?.package_size && editing.package_size > 1 ? editing.package_size : 4)
  const [expiryDays, setExpiryDays] = useState(editing?.expiry_days || 90)
  const [recurringScheduleMode, setRecurringScheduleMode] = useState<'fixed' | 'flexible'>(
    editing?.recurring_schedule_mode || 'fixed',
  )
  const [cadenceWeeks, setCadenceWeeks] = useState(editing?.cadence_weeks || 1)
  const [bookingMode, setBookingMode] = useState<'instant' | 'request'>(editing?.booking_mode || 'instant')
  const [requestNoticeHours, setRequestNoticeHours] = useState(
    Math.round((editing?.request_booking_notice_minutes || 2160) / 60),
  )

  // Step 3 fields
  const [groupScheduleKind, setGroupScheduleKind] = useState<'recurring' | 'single'>('recurring')
  const [groupWeekdays, setGroupWeekdays] = useState<number[]>([1, 3])
  const [groupTime, setGroupTime] = useState('19:00')
  const [groupStartDate, setGroupStartDate] = useState(() => defaultFutureDateInput())
  const [groupEndDate, setGroupEndDate] = useState(() => addMonthsToDateInput(defaultFutureDateInput(), 1))
  const [groupSingleDate, setGroupSingleDate] = useState(defaultFutureDateInput)
  const [groupSingleTime, setGroupSingleTime] = useState('19:00')
  const [groupSingleDates, setGroupSingleDates] = useState<Array<{ date: string; time: string }>>([])
  const [availableWeekdays, setAvailableWeekdays] = useState<number[]>(
    editing?.available_weekdays || [0, 1, 2, 3, 4],
  )
  const [availableStartTime, setAvailableStartTime] = useState(
    editing?.available_start_time?.slice(0, 5) || '09:00',
  )
  const [availableEndTime, setAvailableEndTime] = useState(
    editing?.available_end_time?.slice(0, 5) || '19:00',
  )
  const today = toLocalDateInput(new Date())
  const [customPeriod, setCustomPeriod] = useState(Boolean(editing?.booking_start_date))
  const [firstDate, setFirstDate] = useState(editing?.booking_start_date || today)
  const [lastDate, setLastDate] = useState(editing?.booking_end_date || addMonthsToDateInput(today, 1))
  const [excludedWeeks, setExcludedWeeks] = useState(editing?.excluded_weeks ?? [])
  const [bookingWindowDays, setBookingWindowDays] = useState(editing?.booking_window_days || 60)

  const resolvedSpecialty = useMemo(() => {
    if (selectedSpecialty && selectedSpecialty.id === categoryId) return selectedSpecialty
    for (const group of groups) {
      const match = group.subcategories.find((item) => item.id === categoryId)
      if (match) return match
    }
    return null
  }, [groups, categoryId, selectedSpecialty])

  const regularPrice = Number(priceText.replace(',', '.'))
  const parsedPrice = offerText ? Number(offerText.replace(',', '.')) : regularPrice
  const pricePerSession =
    offerType !== 'single' && Number.isFinite(parsedPrice) && parsedPrice > 0 && packageSize > 0
      ? parsedPrice / packageSize
      : null

  const clearFieldError = (key: string) => {
    setFieldErrors((current) => {
      if (!current[key]) return current
      const next = { ...current }
      delete next[key]
      return next
    })
    setStepError('')
  }

  const validateStep = (targetStep: 1 | 2 | 3): boolean => {
    const errors: Record<string, string> = {}

    if (targetStep === 1) {
      if (!categoryId) errors.category_id = 'Elige una especialidad para continuar.'
      if (name.trim().length < 3) errors.name = 'Escribe un nombre descriptivo de al menos 3 caracteres.'
      if (serviceMode !== 'online' && locationPolicy !== 'agreed' && !publicAreaLabel.trim()) {
        errors.public_area_label = 'Indica una zona pública aproximada para que el cliente sepa dónde entrenáis.'
      }
      if (serviceMode !== 'online' && locationPolicy === 'fixed_private') {
        if (privateAddressLine.trim().length < 3) errors.private_address_line = 'Escribe al menos 3 caracteres para la dirección.'
        if (privateLocality.trim().length < 2) errors.private_locality = 'Indica la localidad.'
      }
    }

    if (targetStep === 2) {
      if (!Number.isFinite(durationMinutes) || durationMinutes < 20 || durationMinutes > 240) {
        errors.duration_minutes = 'La duración debe estar entre 20 y 240 minutos.'
      }
      if (!Number.isFinite(parsedPrice) || parsedPrice < 5 || parsedPrice > 1000) {
        errors.price = 'Indica un precio entre 5 € y 1.000 €.'
      }
      if (offerText && (regularPrice > 1000 || regularPrice <= parsedPrice || !Number.isFinite(regularPrice))) {
        errors.price = 'El precio en oferta debe ser menor que el habitual (máximo 1.000 €).'
      }
      if (serviceFormat === 'group') {
        if (!Number.isFinite(minParticipants) || minParticipants < 2 || minParticipants > 100) {
          errors.min_participants = 'El mínimo de participantes debe estar entre 2 y 100.'
        }
        if (!Number.isFinite(maxParticipants) || maxParticipants < minParticipants || maxParticipants > 100) {
          errors.max_participants = 'El máximo de plazas debe ser mayor o igual que el mínimo (máx. 100).'
        }
      } else {
        if (offerType !== 'single' && (!Number.isFinite(packageSize) || packageSize < 2 || packageSize > 24)) {
          errors.package_size = 'Indica entre 2 y 24 sesiones.'
        }
        if (offerType === 'flex_pack' && (!Number.isFinite(expiryDays) || expiryDays < 30 || expiryDays > 365)) {
          errors.expiry_days = 'La caducidad debe estar entre 30 y 365 días.'
        }
        const minNotice = editing?.acceptance_window_hours || 12
        if (bookingMode === 'request' && (!Number.isFinite(requestNoticeHours) || requestNoticeHours < minNotice || requestNoticeHours > 168)) {
          errors.request_notice_hours = `Indica entre ${minNotice} y 168 horas de antelación.`
        }
      }
    }

    if (targetStep === 3) {
      if (serviceFormat === 'group') {
        if (!isEditing && groupScheduleKind === 'recurring' && groupWeekdays.length === 0) {
          errors.group_weekdays = 'Elige al menos un día de la semana para las sesiones.'
        }
        if (!isEditing && groupScheduleKind === 'recurring') {
          if (!groupStartDate || !groupEndDate || groupEndDate < groupStartDate) {
            errors.group_date_range = 'La fecha «Hasta» debe ser igual o posterior a «Desde».'
          } else {
            const maxEnd = addDaysToDateInput(groupStartDate, 731)
            if (groupEndDate > maxEnd) {
              errors.group_date_range = 'El rango máximo para programar sesiones recurrentes es de dos años.'
            } else if (countOccurrencesInRange(groupWeekdays, groupStartDate, groupEndDate) === 0) {
              errors.group_date_range = 'Ninguno de los días elegidos cae dentro de ese rango de fechas.'
            }
          }
        }
        if (
          !isEditing
          && groupScheduleKind === 'single'
          && groupSingleDates.length === 0
          && !groupSingleDate
        ) {
          errors.group_single_date = 'Indica al menos una fecha para la primera sesión.'
        }
        if (
          !Number.isFinite(groupMinCheckHours)
          || groupMinCheckHours < groupSettings.min_allowed_min_check_hours
          || groupMinCheckHours > groupSettings.max_allowed_min_check_hours
        ) {
          errors.group_min_check_hours = `El aviso debe quedar entre ${groupSettings.min_allowed_min_check_hours} y ${groupSettings.max_allowed_min_check_hours} h antes.`
        }
        if (
          !Number.isFinite(groupFinalConfirmHours)
          || groupFinalConfirmHours < groupSettings.min_allowed_final_confirm_hours
          || groupFinalConfirmHours > groupSettings.max_allowed_final_confirm_hours
        ) {
          errors.group_final_confirm_hours = `El límite para decidir debe quedar entre ${groupSettings.min_allowed_final_confirm_hours} y ${groupSettings.max_allowed_final_confirm_hours} h antes.`
        }
        if (groupMinCheckHours < groupFinalConfirmHours) {
          errors.group_min_check_hours = 'El aviso debe ocurrir antes o a la vez que el límite para decidir.'
        }
      } else {
        if (customPeriod && (!firstDate || !lastDate || lastDate < firstDate || lastDate < today || lastDate > addDaysToDateInput(firstDate, 731) || lastDate > addDaysToDateInput(today, 731))) {
          errors.booking_dates = 'Elige un periodo de reserva válido dentro de los próximos dos años.'
        }
        if (!availableWeekdays.length) {
          errors.available_weekdays = 'Elige al menos un día para ofrecer este servicio.'
        }
        if (availableEndTime <= availableStartTime) {
          errors.available_time = 'La hora final debe ser posterior a la hora inicial.'
        }
      }
    }

    setFieldErrors(errors)
    const firstMessage = Object.values(errors)[0] || ''
    setStepError(firstMessage)
    return Object.keys(errors).length === 0
  }

  const wizardRef = useRef<HTMLFormElement | null>(null)
  const scrollWizardToTop = () => {
    requestAnimationFrame(() => {
      const node = wizardRef.current
      if (node && typeof node.scrollIntoView === 'function') {
        node.scrollIntoView({ behavior: 'smooth', block: 'start' })
      }
    })
  }

  const goNext = (event?: React.MouseEvent<HTMLButtonElement>) => {
    event?.preventDefault()
    if (!validateStep(step)) return
    const nextStep = (step + 1) as 2 | 3
    setMaxUnlocked((current) => (nextStep > current ? nextStep : current))
    setStep(nextStep)
    scrollWizardToTop()
  }

  const jumpToStep = (target: 1 | 2 | 3) => {
    if (target === step) return
    if (target > maxUnlocked) return
    if (target > step && !validateStep(step)) return
    setStepError('')
    setStep(target)
    scrollWizardToTop()
  }

  const handleSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    if (!validateStep(1)) { setStep(1); return }
    if (!validateStep(2)) { setStep(2); return }
    if (!validateStep(3)) { setStep(3); return }

    const isGroup = serviceFormat === 'group'
    const effectiveOfferType = isGroup ? 'single' : offerType
    const effectiveBookingMode = isGroup ? 'instant' : bookingMode
    const effectivePackageSize = effectiveOfferType === 'single' ? 1 : Number(packageSize)
    const effectiveCadence = effectiveOfferType === 'recurring_plan' && recurringScheduleMode === 'fixed' ? Number(cadenceWeeks) : null
    const effectiveExpiry =
      effectiveOfferType === 'single'
        ? null
        : effectiveOfferType === 'recurring_plan'
          ? Math.min(365, Math.max(30, (effectivePackageSize - 1) * (effectiveCadence || 1) * 7 + 30))
          : Number(expiryDays)

    const payload: Record<string, unknown> = {
      category_id: categoryId,
      name: name.trim(),
      description: description.trim(),
      mode: serviceMode,
      service_format: serviceFormat,
      ...(isGroup ? {
        min_participants: Number(minParticipants),
        max_participants: Number(maxParticipants),
        group_min_check_hours: Number(groupMinCheckHours),
        group_final_confirm_hours: Number(groupFinalConfirmHours),
      } : {
        min_participants: null,
        max_participants: null,
        group_min_check_hours: null,
        group_final_confirm_hours: null,
      }),
      duration_minutes: Number(durationMinutes),
      price_cents: Math.round(parsedPrice * 100),
      ...(offerText ? { regular_price_cents: Math.round(regularPrice * 100) } : {}),
      offer_type: effectiveOfferType,
      booking_mode: effectiveBookingMode,
      acceptance_window_hours: editing?.acceptance_window_hours || 12,
      request_booking_notice_minutes: requestNoticeHours * 60,
      package_size: effectivePackageSize,
      expiry_days: effectiveExpiry,
      cadence_weeks: effectiveCadence,
      booking_window_days: Number(bookingWindowDays),
      booking_start_date: !isGroup && customPeriod ? firstDate : null,
      booking_end_date: !isGroup && customPeriod ? lastDate : null,
      excluded_weeks: excludedWeeks.filter(week => addDaysToDateInput(week, 6) >= today),
      public_area: serviceMode !== 'online' ? publicPoint ?? null : null,
      public_city: serviceMode !== 'online' ? publicCity ?? null : null,
      private_point: serviceMode !== 'online' && locationPolicy === 'fixed_private' ? privatePoint ?? null : null,
      available_weekdays: availableWeekdays,
      available_start_time: availableStartTime,
      available_end_time: availableEndTime,
      location_policy: serviceMode === 'online' ? 'agreed' : locationPolicy,
      public_area_label: serviceMode === 'online' ? null : publicAreaLabel.trim() || null,
      private_address_line:
        serviceMode !== 'online' && locationPolicy === 'fixed_private' ? privateAddressLine.trim() || null : null,
      private_locality:
        serviceMode !== 'online' && locationPolicy === 'fixed_private' ? privateLocality.trim() || null : null,
      private_postal_code:
        serviceMode !== 'online' && locationPolicy === 'fixed_private' ? privatePostalCode.trim() : '',
      private_location_instructions:
        serviceMode !== 'online' && locationPolicy === 'fixed_private' ? privateInstructions.trim() : '',
      ...(effectiveOfferType === 'recurring_plan' ? { recurring_schedule_mode: recurringScheduleMode } : {}),
    }

    let coverDraft: ServiceCoverDraft | undefined
    if (coverSelection) {
      setPreparingCover(true)
      try {
        const encoded = await buildServiceCoverUpload(coverSelection.sourceUrl, coverSelection.crop)
        coverDraft = { status: 'upload', ...encoded }
      } catch (error) {
        setStepError(error instanceof Error ? error.message : 'No pudimos preparar la portada.')
        setStep(1)
        return
      } finally {
        setPreparingCover(false)
      }
    } else if (coverRemoved && editing?.cover_url) {
      coverDraft = { status: 'remove' }
    }

    const initialGroupSchedule: InitialGroupScheduleDraft | undefined =
      isGroup && !isEditing
        ? groupScheduleKind === 'recurring'
          ? {
              mode: 'recurring',
              weekdays: groupWeekdays,
              startsAt: groupTime,
              startDate: groupStartDate,
              endDate: groupEndDate,
            }
          : {
              mode: 'single',
              dates: groupSingleDates.length
                ? groupSingleDates
                : groupSingleDate
                  ? [{ date: groupSingleDate, time: groupSingleTime }]
                  : [],
            }
        : undefined

    if (coverDraft || initialGroupSchedule) {
      await onSubmit(payload, coverDraft, initialGroupSchedule)
    } else {
      await onSubmit(payload)
    }
  }

  const toggleWeekday = (dayIndex: number) => {
    clearFieldError('available_weekdays')
    setAvailableWeekdays((current) =>
      current.includes(dayIndex)
        ? current.filter((day) => day !== dayIndex)
        : [...current, dayIndex].sort((a, b) => a - b),
    )
  }

  const toggleGroupWeekday = (dayIndex: number) => {
    clearFieldError('group_weekdays')
    setGroupWeekdays((current) =>
      current.includes(dayIndex)
        ? current.filter((day) => day !== dayIndex)
        : [...current, dayIndex].sort((a, b) => a - b),
    )
  }

  const addSingleGroupDate = () => {
    if (!groupSingleDate) return
    clearFieldError('group_single_date')
    const key = `${groupSingleDate}|${groupSingleTime}`
    setGroupSingleDates((current) => {
      if (current.some((item) => `${item.date}|${item.time}` === key)) return current
      return [...current, { date: groupSingleDate, time: groupSingleTime }].sort((a, b) =>
        `${a.date}T${a.time}`.localeCompare(`${b.date}T${b.time}`),
      )
    })
  }

  const offerSummaryLabel =
    serviceFormat === 'group'
      ? `Grupal (${minParticipants}–${maxParticipants} personas)`
      : offerType === 'single'
        ? 'Sesión individual'
        : offerType === 'flex_pack'
          ? `Bono flexible de ${packageSize} sesiones`
          : `${recurringScheduleMode === 'flexible' ? 'Plan flexible' : `Serie ${cadenceWeeks === 2 ? 'quincenal' : 'semanal'}`} de ${packageSize} sesiones`

  return (
    <form ref={wizardRef} className="service-wizard" onSubmit={handleSubmit} noValidate>
      <header className="service-wizard-head">
        <div>
          <h3>{isEditing ? (editing?.name ? `Editar ${editing.name}` : 'Editar servicio') : 'Nuevo servicio'}</h3>
          {isEditing && (
            <p className="service-wizard-intro">
              Las compras ya hechas no se modifican.
            </p>
          )}
        </div>
        {canCancel && (
          <button type="button" className="wizard-close-btn" onClick={onCancel}>
            Cerrar
          </button>
        )}
      </header>

      <nav className="service-stepper" aria-label="Pasos para crear el servicio">
        <ol>
          {STEPS.map((item) => {
            const isCurrent = step === item.id
            const isCompleted = item.id < step || (isEditing && item.id !== step)
            const isLocked = item.id > maxUnlocked
            return (
              <li key={item.id}>
                <button
                  type="button"
                  className={`stepper-btn ${isCurrent ? 'is-current' : ''} ${isCompleted ? 'is-completed' : ''} ${isLocked ? 'is-locked' : ''}`}
                  aria-current={isCurrent ? 'step' : undefined}
                  disabled={isLocked}
                  onClick={() => jumpToStep(item.id)}
                >
                  <span className="stepper-index" aria-hidden="true">
                    {item.id < step ? <Check /> : item.id}
                  </span>
                  <span className="stepper-copy">
                    <strong>{item.title}</strong>
                  </span>
                </button>
              </li>
            )
          })}
        </ol>
      </nav>

      {stepError && (
        <p className="form-error wizard-error" role="alert">
          {stepError}
        </p>
      )}

      {step === 1 && (
        <div className="wizard-panel" key="step-1">
          <ServiceSpecialtyPicker
            groups={groups}
            value={categoryId}
            fallbackLabel={editing?.categories?.name_es}
            error={fieldErrors.category_id}
            onChange={(nextId, item) => {
              setCategoryId(nextId)
              setSelectedSpecialty(item)
              clearFieldError('category_id')
            }}
          />

          <ServiceCoverField
            existingCoverUrl={editing?.cover_url}
            removedByAdminAt={editing?.cover_removed_by_admin_at}
            removalReason={editing?.cover_removal_reason}
            selection={coverSelection}
            removed={coverRemoved}
            disabled={busy || preparingCover}
            onSelectionChange={setCoverSelection}
            onRemovedChange={setCoverRemoved}
          />

          <div className="wizard-field-group">
            <label className="wizard-field">
              <span>Nombre de la oferta</span>
              <input
                name="name"
                required
                minLength={3}
                value={name}
                onChange={(event) => {
                  setName(event.target.value)
                  clearFieldError('name')
                }}
                placeholder={
                  resolvedSpecialty
                    ? `Ej. Sesión de ${resolvedSpecialty.name} 1:1`
                    : 'Ej. Plan semanal de fuerza'
                }
              />
              {fieldErrors.name && <small className="field-error-text">{fieldErrors.name}</small>}
            </label>

            <label className="wizard-field">
              <span className="wizard-label-row">
                <span>Descripción para el cliente</span>
                <small>{description.length}/500</small>
              </span>
              <textarea
                name="description"
                rows={3}
                maxLength={500}
                value={description}
                onChange={(event) => setDescription(event.target.value)}
                placeholder="Qué objetivo trabaja, nivel recomendado y si hace falta material."
              />
            </label>
          </div>

          <fieldset className="wizard-card-fieldset">
            <legend>¿Cómo se imparte?</legend>
            <div className="wizard-choice-grid three-cols">
              {([
                { id: 'online', label: 'Online', hint: 'Videollamada desde donde quieras', icon: Globe2 },
                { id: 'presencial', label: 'Presencial', hint: 'Entrenamiento cara a cara', icon: MapPin },
                { id: 'hibrido', label: 'Híbrido', hint: 'Combina online y presencial', icon: Sparkles },
              ] as const).map((option) => {
                const Icon = option.icon
                const active = serviceMode === option.id
                return (
                  <button
                    type="button"
                    key={option.id}
                    className={`wizard-choice-card ${active ? 'is-active' : ''}`}
                    aria-pressed={active}
                    onClick={() => {
                      setServiceMode(option.id)
                      clearFieldError('public_area_label')
                      clearFieldError('private_address_line')
                      clearFieldError('private_locality')
                    }}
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

          {serviceMode !== 'online' && (
            <div className="wizard-subpanel">
              <h4>Ubicación presencial</h4>
              <div className="wizard-two-col">
                <label className="wizard-field">
                  <span>Cómo se decide el lugar</span>
                  <select
                    name="location_policy"
                    value={locationPolicy}
                    onChange={(event) => {
                      setLocationPolicy(event.target.value as typeof locationPolicy)
                      clearFieldError('public_area_label')
                      clearFieldError('private_address_line')
                      clearFieldError('private_locality')
                    }}
                  >
                    <option value="agreed">Se acuerda después por el chat</option>
                    <option value="travel">Me desplazo por una zona</option>
                    <option value="fixed_private">Tengo una ubicación fija</option>
                  </select>
                </label>

                <PlaceField name="public_area_label" label="Zona pública aproximada" value={publicAreaLabel}
                  hint="Visible antes de reservar. Indica solo el barrio o municipio."
                  error={fieldErrors.public_area_label}
                  onChange={(value, place) => {
                    setPublicAreaLabel(value)
                    setPublicPoint(place?.point)
                    setPublicCity(place?.value)
                    if (place) setPrivateLocality(place.value)
                    clearFieldError('public_area_label')
                  }} />
              </div>

              {locationPolicy === 'fixed_private' && (
                <div className="wizard-two-col wizard-private-location">
                  <PlaceField name="private_address_line" label="Dirección exacta privada" exact value={privateAddressLine}
                    hint="Solo se comparte al confirmar la reserva." error={fieldErrors.private_address_line}
                    onChange={(value, place) => {
                      setPrivateAddressLine(value)
                      setPrivatePoint(place?.point)
                      if (place) {
                        setPrivateLocality(place.value)
                        clearFieldError('private_locality')
                        if (!publicAreaLabel.trim()) {
                          setPublicAreaLabel(place.value)
                          setPublicCity(place.value)
                          clearFieldError('public_area_label')
                        }
                      }
                      clearFieldError('private_address_line')
                    }} />
                  <label className="wizard-field">
                    <span>Localidad</span>
                    <input
                      name="private_locality"
                      maxLength={120}
                      value={privateLocality}
                      onChange={(event) => {
                        setPrivateLocality(event.target.value)
                        clearFieldError('private_locality')
                      }}
                      autoComplete="address-level2"
                    />
                    {fieldErrors.private_locality && (
                      <small className="field-error-text">{fieldErrors.private_locality}</small>
                    )}
                  </label>
                  <label className="wizard-field">
                    <span>Código postal</span>
                    <input
                      name="private_postal_code"
                      maxLength={20}
                      value={privatePostalCode}
                      onChange={(event) => setPrivatePostalCode(event.target.value)}
                      autoComplete="postal-code"
                    />
                  </label>
                  <label className="wizard-field">
                    <span>Indicaciones para llegar</span>
                    <input
                      name="private_location_instructions"
                      maxLength={1000}
                      value={privateInstructions}
                      onChange={(event) => setPrivateInstructions(event.target.value)}
                      placeholder="Portal, recepción o punto de encuentro"
                    />
                    <small>Solo se comparte cuando la reserva está confirmada.</small>
                  </label>
                  {privatePoint && <PlaceMap point={privatePoint} onChange={setPrivatePoint} />}
                </div>
              )}
            </div>
          )}
        </div>
      )}

      {step === 2 && (
        <div className="wizard-panel" key="step-2">
          <fieldset className="wizard-card-fieldset">
            <legend>Formato</legend>
            <div className="wizard-choice-grid two-cols">
              {([
                {
                  id: 'individual',
                  label: 'Individual',
                  hint: 'Sesión 1 a 1, bono o plan',
                  icon: UserRound,
                  disabled: Boolean(groupOnlyAllowed && !editing),
                },
                {
                  id: 'group',
                  label: 'Grupal',
                  hint: 'Varias plazas, pago por persona',
                  icon: Users,
                  disabled: false,
                },
              ] as const).map((option) => {
                const Icon = option.icon
                const active = serviceFormat === option.id
                return (
                  <button
                    type="button"
                    key={option.id}
                    className={`wizard-choice-card ${active ? 'is-active' : ''}`}
                    aria-pressed={active}
                    disabled={option.disabled}
                    onClick={() => {
                      setServiceFormat(option.id)
                      if (option.id === 'group') {
                        setOfferType('single')
                        setBookingMode('instant')
                      }
                      clearFieldError('min_participants')
                      clearFieldError('max_participants')
                    }}
                  >
                    <Icon aria-hidden="true" />
                    <strong>{option.label}</strong>
                    <small>{option.disabled ? 'Añade antes una franja en Agenda' : option.hint}</small>
                    {active && <Check className="choice-check" aria-hidden="true" />}
                  </button>
                )
              })}
            </div>
          </fieldset>

          {serviceFormat === 'group' ? (
            <div className="wizard-subpanel">
              <h4>Aforo por sesión</h4>
              <div className="wizard-two-col">
                <label className="wizard-field">
                  <span>Mínimo de personas</span>
                  <input
                    name="min_participants"
                    type="number"
                    min={2}
                    max={100}
                    value={minParticipants}
                    onChange={(event) => {
                      const next = Number(event.target.value)
                      setMinParticipants(next)
                      if (maxParticipants < next) setMaxParticipants(next)
                      clearFieldError('min_participants')
                    }}
                  />
                  {fieldErrors.min_participants && (
                    <small className="field-error-text">{fieldErrors.min_participants}</small>
                  )}
                </label>
                <label className="wizard-field">
                  <span>Máximo de plazas</span>
                  <input
                    name="max_participants"
                    type="number"
                    min={Math.max(2, minParticipants)}
                    max={100}
                    value={maxParticipants}
                    onChange={(event) => {
                      setMaxParticipants(Number(event.target.value))
                      clearFieldError('max_participants')
                    }}
                  />
                  {fieldErrors.max_participants && (
                    <small className="field-error-text">{fieldErrors.max_participants}</small>
                  )}
                </label>
              </div>
            </div>
          ) : (
            <fieldset className="wizard-card-fieldset">
              <legend>Tipo de oferta</legend>
              <div className="wizard-choice-grid three-cols">
                {([
                  {
                    id: 'single',
                    label: 'Sesión individual',
                    hint: 'Una reserva puntual de pago único',
                    icon: CalendarDays,
                  },
                  {
                    id: 'flex_pack',
                    label: 'Bono flexible',
                    hint: 'Varias sesiones; el cliente elige fechas después',
                    icon: Layers,
                  },
                  {
                    id: 'recurring_plan',
                    label: 'Plan de varias sesiones',
                    hint: 'Todas las fechas definidas al comprar',
                    icon: Repeat,
                  },
                ] as const).map((option) => {
                  const Icon = option.icon
                  const active = offerType === option.id
                  return (
                    <button
                      type="button"
                      key={option.id}
                      className={`wizard-choice-card ${active ? 'is-active' : ''}`}
                      aria-pressed={active}
                      onClick={() => setOfferType(option.id)}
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
          )}

          <div className="wizard-two-col">
            <div className="wizard-field">
              <span>Duración por sesión (min)</span>
              <div className="wizard-preset-row">
                {DURATION_PRESETS.map((minutes) => (
                  <button
                    type="button"
                    key={minutes}
                    className={durationMinutes === minutes ? 'active' : ''}
                    aria-pressed={durationMinutes === minutes}
                    onClick={() => {
                      setDurationMinutes(minutes)
                      clearFieldError('duration_minutes')
                    }}
                  >
                    {minutes} min
                  </button>
                ))}
                <input
                  aria-label="Duración personalizada en minutos"
                  name="duration_minutes"
                  type="number"
                  min={20}
                  max={240}
                  value={durationMinutes}
                  onChange={(event) => {
                    setDurationMinutes(Number(event.target.value))
                    clearFieldError('duration_minutes')
                  }}
                />
              </div>
              {fieldErrors.duration_minutes && (
                <small className="field-error-text">{fieldErrors.duration_minutes}</small>
              )}
            </div>

            <label className="wizard-field">
              <span>
                {serviceFormat === 'group'
                  ? 'Precio por plaza (€)'
                  : offerType === 'single'
                    ? 'Precio por sesión (€)'
                    : 'Precio total del paquete (€)'}
              </span>
              <input
                name="price"
                type="number"
                min={5}
                max={1000}
                step="0.01"
                required
                value={priceText}
                onChange={(event) => {
                  setPriceText(event.target.value)
                  clearFieldError('price')
                }}
                placeholder={offerType === 'single' ? '35' : '120'}
              />
              {pricePerSession !== null ? (
                <small className="wizard-price-breakdown">
                  Equivale a <strong>{formatEur(pricePerSession)}</strong> por sesión.
                </small>
              ) : offerType !== 'single' ? (
                <small>Es un único cobro por todas las sesiones, no un precio semanal ni mensual.</small>
              ) : null}
              {fieldErrors.price && <small className="field-error-text">{fieldErrors.price}</small>}
            </label>
            <label className="wizard-field"><span>Precio en oferta (€), opcional</span>
              <input type="number" step="0.01" min={5} max={1000} value={offerText}
                onChange={event => { setOfferText(event.target.value); clearFieldError('price') }} />
            </label>
          </div>

          {serviceFormat === 'individual' && offerType !== 'single' && (
            <div className="wizard-subpanel">
              <h4>Detalles del {offerType === 'flex_pack' ? 'bono flexible' : 'plan de sesiones'}</h4>
              <div className="wizard-two-col">
                <label className="wizard-field">
                  <span>Sesiones incluidas</span>
                  <input
                    name="package_size"
                    type="number"
                    min={2}
                    max={24}
                    value={packageSize}
                    onChange={(event) => {
                      setPackageSize(Number(event.target.value))
                      clearFieldError('package_size')
                    }}
                  />
                  {fieldErrors.package_size && (
                    <small className="field-error-text">{fieldErrors.package_size}</small>
                  )}
                </label>

                {offerType === 'flex_pack' && (
                  <label className="wizard-field">
                    <span>Caducidad (días)</span>
                    <input
                      name="expiry_days"
                      type="number"
                      min={30}
                      max={365}
                      value={expiryDays}
                      onChange={(event) => {
                        setExpiryDays(Number(event.target.value))
                        clearFieldError('expiry_days')
                      }}
                    />
                    {fieldErrors.expiry_days && (
                      <small className="field-error-text">{fieldErrors.expiry_days}</small>
                    )}
                  </label>
                )}

                {offerType === 'recurring_plan' && (
                  <>
                    <label className="wizard-field">
                      <span>Elección de fechas</span>
                      <select
                        name="recurring_schedule_mode"
                        value={recurringScheduleMode}
                        onChange={(event) =>
                          setRecurringScheduleMode(event.target.value as 'fixed' | 'flexible')
                        }
                      >
                        <option value="flexible">Fechas flexibles</option>
                        <option value="fixed">Patrón fijo</option>
                      </select>
                      <small>
                        {recurringScheduleMode === 'flexible'
                          ? 'El cliente combina huecos disponibles antes de pagar.'
                          : 'El cliente elige el primer horario y ve toda la serie antes de pagar.'}
                      </small>
                    </label>
                    {recurringScheduleMode === 'fixed' && (
                      <label className="wizard-field">
                        <span>Frecuencia</span>
                        <select
                          name="cadence_weeks"
                          value={cadenceWeeks}
                          onChange={(event) => setCadenceWeeks(Number(event.target.value))}
                        >
                          <option value={1}>Cada semana</option>
                          <option value={2}>Cada dos semanas</option>
                        </select>
                      </label>
                    )}
                  </>
                )}
              </div>
            </div>
          )}

          {serviceFormat === 'individual' && (
            <>
              <fieldset className="wizard-card-fieldset">
                <legend>Forma de reserva</legend>
                <div className="wizard-choice-grid two-cols">
                  {([
                    {
                      id: 'instant',
                      label: 'Reserva inmediata',
                      hint: 'El cliente confirma sobre tus huecos libres',
                      icon: Zap,
                    },
                    {
                      id: 'request',
                      label: 'Solicitud con aprobación',
                      hint: 'Revisas la solicitud y decides en un máximo de 12 horas',
                      icon: ShieldCheck,
                    },
                  ] as const).map((option) => {
                    const Icon = option.icon
                    const active = bookingMode === option.id
                    return (
                      <button
                        type="button"
                        key={option.id}
                        className={`wizard-choice-card ${active ? 'is-active' : ''}`}
                        aria-pressed={active}
                        onClick={() => {
                          setBookingMode(option.id)
                          clearFieldError('request_notice_hours')
                        }}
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

              {bookingMode === 'request' && (
                <label className="wizard-field wizard-narrow-field">
                  <span>Antelación mínima para solicitar (horas)</span>
                  <input
                    type="number"
                    min={editing?.acceptance_window_hours || 12}
                    max={168}
                    step={1}
                    value={requestNoticeHours}
                    onChange={(event) => {
                      setRequestNoticeHours(Number(event.target.value))
                      clearFieldError('request_notice_hours')
                    }}
                  />
                  {fieldErrors.request_notice_hours && (
                    <small className="field-error-text">{fieldErrors.request_notice_hours}</small>
                  )}
                </label>
              )}
            </>
          )}
        </div>
      )}

      {step === 3 && (
        <div className="wizard-panel" key="step-3">
          {serviceFormat === 'group' ? (
            <>
              {!isEditing && (
                <div className="wizard-subpanel">
                  <h4>¿Cuándo se imparte?</h4>
                  <div className="wizard-choice-grid two-cols">
                    {([
                      {
                        id: 'recurring',
                        label: 'Se repite cada semana',
                        hint: 'Elige días fijos y hora; creamos las sesiones automáticamente',
                        icon: Repeat,
                      },
                      {
                        id: 'single',
                        label: 'Fechas concretas',
                        hint: 'Publica uno o varios días sueltos en el calendario',
                        icon: CalendarDays,
                      },
                    ] as const).map((option) => {
                      const Icon = option.icon
                      const active = groupScheduleKind === option.id
                      return (
                        <button
                          type="button"
                          key={option.id}
                          className={`wizard-choice-card ${active ? 'is-active' : ''}`}
                          aria-pressed={active}
                          onClick={() => {
                            setGroupScheduleKind(option.id)
                            clearFieldError('group_weekdays')
                            clearFieldError('group_single_date')
                          }}
                        >
                          <Icon aria-hidden="true" />
                          <strong>{option.label}</strong>
                          <small>{option.hint}</small>
                          {active && <Check className="choice-check" aria-hidden="true" />}
                        </button>
                      )
                    })}
                  </div>

                  {groupScheduleKind === 'recurring' ? (
                    <>
                      <fieldset className="service-weekdays wizard-group-weekdays">
                        <legend>Días de la semana</legend>
                        <div>
                          {WEEKDAY_SHORT.map((label, index) => (
                            <button
                              type="button"
                              key={label}
                              className={groupWeekdays.includes(index) ? 'active' : ''}
                              aria-pressed={groupWeekdays.includes(index)}
                              onClick={() => toggleGroupWeekday(index)}
                            >
                              <span>{label}</span>
                              <small>{WEEKDAY_NAMES[index]}</small>
                              <Check aria-hidden="true" />
                            </button>
                          ))}
                        </div>
                        {fieldErrors.group_weekdays && (
                          <small className="field-error-text">{fieldErrors.group_weekdays}</small>
                        )}
                      </fieldset>

                      <div className="wizard-group-schedule-grid">
                        <div className="wizard-field">
                          <span>Hora (24 h)</span>
                          <Time24Control
                            label="Hora de inicio del grupo"
                            value={groupTime}
                            onChange={setGroupTime}
                          />
                        </div>
                        <label className="wizard-field">
                          <span>Desde</span>
                          <input
                            type="date"
                            min={toLocalDateInput(new Date())}
                            value={groupStartDate}
                            onChange={(event) => {
                              const nextStart = event.target.value
                              setGroupStartDate(nextStart)
                              if (nextStart && groupEndDate && groupEndDate < nextStart) {
                                setGroupEndDate(addMonthsToDateInput(nextStart, 1))
                              }
                              clearFieldError('group_date_range')
                            }}
                          />
                        </label>
                        <label className="wizard-field">
                          <span>Hasta</span>
                          <input
                            type="date"
                            min={groupStartDate || toLocalDateInput(new Date())}
                            max={groupStartDate ? addDaysToDateInput(groupStartDate, 731) : undefined}
                            value={groupEndDate}
                            onChange={(event) => {
                              setGroupEndDate(event.target.value)
                              clearFieldError('group_date_range')
                            }}
                          />
                        </label>
                      </div>

                      <div className="wizard-range-presets" role="group" aria-label="Atajos de duración">
                        <span>Atajos:</span>
                        {[
                          { label: '2 semanas', end: addDaysToDateInput(groupStartDate, 14) },
                          { label: '1 mes', end: addMonthsToDateInput(groupStartDate, 1) },
                          { label: '2 meses', end: addMonthsToDateInput(groupStartDate, 2) },
                          { label: '3 meses', end: addMonthsToDateInput(groupStartDate, 3) },
                          { label: '1 año', end: addMonthsToDateInput(groupStartDate, 12) },
                          { label: '2 años', end: addMonthsToDateInput(groupStartDate, 24) },
                        ].map((preset) => (
                          <button
                            key={preset.label}
                            type="button"
                            className={groupEndDate === preset.end ? 'is-active' : ''}
                            onClick={() => {
                              setGroupEndDate(preset.end)
                              clearFieldError('group_date_range')
                            }}
                          >
                            {preset.label}
                          </button>
                        ))}
                      </div>
                      {fieldErrors.group_date_range && (
                        <small className="field-error-text">{fieldErrors.group_date_range}</small>
                      )}
                      {groupWeekdays.length > 0 && groupStartDate && groupEndDate && groupEndDate >= groupStartDate && (
                        <p className="wizard-schedule-preview">
                          <strong>{formatWeekdaysSummary(groupWeekdays)}</strong> a las <strong>{groupTime}</strong> · del{' '}
                          <strong>{formatShortDateOnly(groupStartDate)}</strong> al{' '}
                          <strong>{formatShortDateOnly(groupEndDate)}</strong> ({countOccurrencesInRange(groupWeekdays, groupStartDate, groupEndDate)}{' '}
                          {countOccurrencesInRange(groupWeekdays, groupStartDate, groupEndDate) === 1 ? 'sesión' : 'sesiones'}).
                        </p>
                      )}
                    </>
                  ) : (
                    <div className="wizard-single-dates">
                      <div className="wizard-single-dates-row">
                        <label className="wizard-field">
                          <span>Fecha</span>
                          <input
                            type="date"
                            value={groupSingleDate}
                            onChange={(event) => {
                              setGroupSingleDate(event.target.value)
                              clearFieldError('group_single_date')
                            }}
                          />
                        </label>
                        <label className="wizard-field">
                          <span>Hora (24 h)</span>
                          <Time24Control
                            label="Hora de la sesión"
                            value={groupSingleTime}
                            onChange={setGroupSingleTime}
                          />
                        </label>
                        <button
                          type="button"
                          className="wizard-add-date-btn"
                          onClick={addSingleGroupDate}
                        >
                          <Plus aria-hidden="true" /> Añadir fecha
                        </button>
                      </div>
                      {fieldErrors.group_single_date && (
                        <small className="field-error-text">{fieldErrors.group_single_date}</small>
                      )}
                      {groupSingleDates.length > 0 ? (
                        <div className="wizard-date-chips">
                          {groupSingleDates.map((item) => {
                            const key = `${item.date}|${item.time}`
                            return (
                              <span key={key} className="wizard-date-chip">
                                <CalendarDays aria-hidden="true" />
                                {formatDateChip(item.date, item.time)}
                                <button
                                  type="button"
                                  aria-label={`Quitar ${formatDateChip(item.date, item.time)}`}
                                  onClick={() =>
                                    setGroupSingleDates((current) =>
                                      current.filter((entry) => `${entry.date}|${entry.time}` !== key),
                                    )
                                  }
                                >
                                  <X aria-hidden="true" />
                                </button>
                              </span>
                            )
                          })}
                        </div>
                      ) : (
                        <small>Se creará la fecha seleccionada al guardar, o pulsa «Añadir fecha» para programar varias.</small>
                      )}
                    </div>
                  )}
                </div>
              )}

              <div className="wizard-subpanel">
                <h4>Si no se alcanza el mínimo ({minParticipants} personas)</h4>
                <div className="wizard-two-col">
                  <label className="wizard-field">
                    <span>Aviso si faltan inscritos (horas antes)</span>
                    <input
                      name="group_min_check_hours"
                      type="number"
                      min={groupSettings.min_allowed_min_check_hours}
                      max={groupSettings.max_allowed_min_check_hours}
                      value={groupMinCheckHours}
                      onChange={(event) => {
                        setGroupMinCheckHours(Number(event.target.value))
                        clearFieldError('group_min_check_hours')
                      }}
                    />
                    <small>
                      De {groupSettings.min_allowed_min_check_hours} a {groupSettings.max_allowed_min_check_hours} h antes.
                    </small>
                    {fieldErrors.group_min_check_hours && (
                      <small className="field-error-text">{fieldErrors.group_min_check_hours}</small>
                    )}
                  </label>
                  <label className="wizard-field">
                    <span>Límite para decidir (horas antes)</span>
                    <input
                      name="group_final_confirm_hours"
                      type="number"
                      min={groupSettings.min_allowed_final_confirm_hours}
                      max={groupSettings.max_allowed_final_confirm_hours}
                      value={groupFinalConfirmHours}
                      onChange={(event) => {
                        setGroupFinalConfirmHours(Number(event.target.value))
                        clearFieldError('group_final_confirm_hours')
                      }}
                    />
                    <small>
                      De {groupSettings.min_allowed_final_confirm_hours} a {groupSettings.max_allowed_final_confirm_hours} h antes.
                    </small>
                    {fieldErrors.group_final_confirm_hours && (
                      <small className="field-error-text">{fieldErrors.group_final_confirm_hours}</small>
                    )}
                  </label>
                </div>
                <div className="wizard-group-example" aria-label="Ejemplo con una clase el martes a las 19:00">
                  <span className="wizard-group-example-head">Ejemplo: clase el martes a las 19:00</span>
                  <ol className="wizard-group-timeline">
                    <li>
                      <span className="timeline-icon" aria-hidden="true"><Users /></span>
                      <div>
                        <strong>{formatExampleClock(groupMinCheckHours)}</strong>
                        <small>
                          Si hay menos de {minParticipants}, te avisamos
                          {groupMinCheckHours === groupFinalConfirmHours ? ' y se cancela si no hay confirmación.' : '.'}
                        </small>
                      </div>
                    </li>
                    {groupMinCheckHours > groupFinalConfirmHours && (
                      <li>
                        <span className="timeline-icon" aria-hidden="true"><Clock3 /></span>
                        <div>
                          <strong>{formatExampleClock(groupFinalConfirmHours)}</strong>
                          <small>Tope para seguir con menos gente o cancelar sin penalización.</small>
                        </div>
                      </li>
                    )}
                    <li>
                      <span className="timeline-icon is-start" aria-hidden="true"><CalendarDays /></span>
                      <div>
                        <strong>Martes 19:00</strong>
                        <small>Empieza la sesión.</small>
                      </div>
                    </li>
                  </ol>
                </div>
                {isEditing && (
                  <small>Puedes añadir o cancelar fechas concretas en «Sesiones grupales» debajo de tus servicios.</small>
                )}
              </div>
            </>
          ) : (
            <>
              <fieldset className="service-weekdays">
                <div className="wizard-weekdays-head">
                  <legend>Días en que ofreces este servicio</legend>
                  <div className="wizard-quick-days">
                    <button
                      type="button"
                      onClick={() => { setAvailableWeekdays([0, 1, 2, 3, 4]); clearFieldError('available_weekdays') }}
                    >
                      Lunes a viernes
                    </button>
                    <button
                      type="button"
                      onClick={() => { setAvailableWeekdays([0, 1, 2, 3, 4, 5, 6]); clearFieldError('available_weekdays') }}
                    >
                      Todos
                    </button>
                    <button
                      type="button"
                      onClick={() => { setAvailableWeekdays([5, 6]); clearFieldError('available_weekdays') }}
                    >
                      Fin de semana
                    </button>
                  </div>
                </div>
                <div>
                  {WEEKDAY_SHORT.map((label, index) => (
                    <button
                      type="button"
                      key={label}
                      className={availableWeekdays.includes(index) ? 'active' : ''}
                      aria-pressed={availableWeekdays.includes(index)}
                      onClick={() => toggleWeekday(index)}
                    >
                      <span>{label}</span>
                      <small>{WEEKDAY_NAMES[index]}</small>
                      <Check aria-hidden="true" />
                    </button>
                  ))}
                </div>
                <small>Estos días deben estar también activos en tu agenda general.</small>
              </fieldset>

              <div className="wizard-two-col">
                <div className="wizard-time-group">
                  <label className="wizard-field">
                    <span>Disponible desde</span>
                    <Time24Control
                      label="Hora inicial del servicio"
                      value={availableStartTime}
                      onChange={(val) => {
                        setAvailableStartTime(val)
                        clearFieldError('available_time')
                      }}
                    />
                  </label>
                  <label className="wizard-field">
                    <span>Disponible hasta</span>
                    <Time24Control
                      label="Hora final del servicio"
                      value={availableEndTime}
                      onChange={(val) => {
                        setAvailableEndTime(val)
                        clearFieldError('available_time')
                      }}
                    />
                  </label>
                </div>

                <label className="wizard-field">
                  <span>Hasta cuándo se puede reservar</span>
                  <select
                    name="booking_window_days"
                    value={customPeriod ? 'custom' : bookingWindowDays}
                    onChange={event => {
                      setCustomPeriod(event.target.value === 'custom')
                      if (event.target.value !== 'custom') setBookingWindowDays(Number(event.target.value))
                    }}
                  >
                    <option value={14}>2 semanas</option>
                    <option value={31}>1 mes</option>
                    <option value={60}>2 meses</option>
                    <option value={90}>3 meses</option>
                    <option value={180}>6 meses</option>
                    <option value={365}>1 año</option>
                    <option value={731}>2 años</option>
                    <option value="custom">Fechas personalizadas</option>
                  </select>
                </label>
              </div>
              {customPeriod && <div className="wizard-two-col">
                <label className="wizard-field">Desde
                  <input type="date" value={firstDate} min={editing?.booking_start_date || today} max={addDaysToDateInput(today, 731)}
                    onChange={event => { setFirstDate(event.target.value); clearFieldError('booking_dates') }} />
                </label>
                <label className="wizard-field">Hasta
                  <input type="date" value={lastDate} min={firstDate || today} max={addDaysToDateInput(today, 731)}
                    onChange={event => { setLastDate(event.target.value); clearFieldError('booking_dates') }} />
                </label>
              </div>}
            </>
          )}
          {(serviceFormat !== 'group' || isEditing || groupScheduleKind === 'recurring') && <WeekExceptions
            start={serviceFormat === 'group' ? isEditing ? today : groupStartDate : customPeriod ? firstDate : today}
            end={serviceFormat === 'group' ? isEditing ? addDaysToDateInput(today, 731) : groupEndDate : customPeriod ? lastDate : addDaysToDateInput(today, bookingWindowDays)}
            excluded={excludedWeeks} onChange={setExcludedWeeks} />}

          <section className="wizard-summary-card" aria-label="Resumen de la oferta">
            {(coverSelection || (editing?.cover_url && !coverRemoved)) ? (
              <div className="wizard-summary-top">
                <div className="wizard-summary-cover">
                  {coverSelection ? (() => {
                    const layout = computeCoverPreviewLayout(
                      coverSelection.naturalWidth,
                      coverSelection.naturalHeight,
                      coverSelection.crop,
                    )
                    return (
                      <div className="training-cover-media">
                        <img
                          src={coverSelection.sourceUrl}
                          alt=""
                          className="service-cover-crop-img"
                          style={{
                            width: `${layout.widthPercent}%`,
                            height: `${layout.heightPercent}%`,
                            transform: `translate3d(${layout.translateXPercent}%, ${layout.translateYPercent}%, 0)`,
                          }}
                        />
                      </div>
                    )
                  })() : (
                    <TrainingCoverMedia
                      coverUrl={editing?.cover_url}
                      coverThumbUrl={editing?.cover_thumb_url}
                      variant="cover"
                    />
                  )}
                </div>
                <div className="wizard-summary-head">
                  <h4>{name.trim() || 'Resumen de la oferta'}</h4>
                  <strong className="wizard-summary-price">
                    {Number.isFinite(parsedPrice) && parsedPrice > 0 ? formatEur(parsedPrice) : '—'}
                  </strong>
                </div>
              </div>
            ) : (
              <div className="wizard-summary-head">
                <h4>{name.trim() || 'Resumen de la oferta'}</h4>
                <strong className="wizard-summary-price">
                  {Number.isFinite(parsedPrice) && parsedPrice > 0 ? formatEur(parsedPrice) : '—'}
                </strong>
              </div>
            )}
            <dl className="wizard-summary-grid">
              <div>
                <dt>Especialidad</dt>
                <dd>
                  {resolvedSpecialty
                    ? `${resolvedSpecialty.parentName} / ${resolvedSpecialty.name}`
                    : editing?.categories?.name_es || 'Sin seleccionar'}
                </dd>
              </div>
              <div>
                <dt>Formato</dt>
                <dd>
                  {offerSummaryLabel}, {durationMinutes} min
                </dd>
              </div>
              <div>
                <dt>Modalidad y reserva</dt>
                <dd>
                  {serviceMode === 'hibrido' ? 'Híbrido' : serviceMode === 'presencial' ? 'Presencial' : 'Online'},{' '}
                  {bookingMode === 'request' ? `con aprobación (${requestNoticeHours} h)` : 'reserva inmediata'}
                </dd>
              </div>
              <div>
                <dt>{serviceFormat === 'group' ? 'Plazos de mínimo' : 'Disponibilidad'}</dt>
                <dd>
                  {serviceFormat === 'group'
                    ? `Aviso ${groupMinCheckHours} h antes · Límite ${groupFinalConfirmHours} h antes`
                    : `${formatWeekdaysSummary(availableWeekdays)}, ${availableStartTime}–${availableEndTime}, ${customPeriod ? firstDate + ' – ' + lastDate : 'hasta ' + bookingWindowDays + ' días'}`}
                </dd>
              </div>
            </dl>
          </section>
        </div>
      )}

      <footer className="service-wizard-footer">
        <div className="wizard-footer-left">
          {step > 1 ? (
            <button
              type="button"
              className="wizard-back-btn"
              onClick={() => {
                setStepError('')
                setStep((step - 1) as 1 | 2)
                scrollWizardToTop()
              }}
            >
              <ArrowLeft aria-hidden="true" /> Paso anterior
            </button>
          ) : canCancel ? (
            <button type="button" className="wizard-back-btn" onClick={onCancel}>
              Cancelar
            </button>
          ) : null}
        </div>

        <div className="wizard-footer-right">
          {step < 3 ? (
            <>
              {isEditing && (
                <button key="wizard-save-early" type="submit" className="wizard-save-early-btn" disabled={busy || preparingCover}>
                  {(busy || preparingCover) && <LoaderCircle className="spin" aria-hidden="true" />} Guardar cambios
                </button>
              )}
              <Button key="wizard-next" type="button" onClick={goNext}>
                Continuar <ArrowRight aria-hidden="true" />
              </Button>
            </>
          ) : (
            <Button key="wizard-submit" type="submit" disabled={busy || preparingCover}>
              {(busy || preparingCover) && <LoaderCircle className="spin" aria-hidden="true" />}
              {isEditing ? 'Guardar cambios' : 'Crear oferta'}
            </Button>
          )}
        </div>
      </footer>
    </form>
  )
}
