import { createPortal } from 'react-dom'
import { useEffect, useRef, useState } from 'react'
import { Link } from 'react-router-dom'
import { CalendarDays, Clock3, Globe2, MapPin, Users, X } from 'lucide-react'
import { api } from '../lib/api'
import { fetchCoachProfileCached, fetchCoachSlotsCached } from '../lib/publicCache'
import { AvailabilityCalendar } from './AvailabilityCalendar'
import { euroPrice } from '../data'
import { formatShortDateOnly } from '../lib/groupSessions'
import type { ChatMessage } from '../lib/chat'

type Offer = {
  id: string
  name: string
  active: boolean
  description?: string | null
  mode?: string | null
  cover_url?: string | null
  cover_thumb_url?: string | null
  duration_minutes: number
  price_cents: number
  package_size?: number | null
  service_format?: string | null
  offer_type?: string | null
  recurring_schedule_mode?: string | null
  public_area_label?: string | null
  available_weekdays?: number[] | null
  available_start_time?: string | null
  available_end_time?: string | null
  booking_start_date?: string | null
  booking_end_date?: string | null
  booking_window_days?: number | null
}

type Slot = { starts_at: string; ends_at: string; group_session_id?: string }

const DAY_NAMES = ['Lun', 'Mar', 'Mié', 'Jue', 'Vie', 'Sáb', 'Dom']

function formatWeekdaysSummary(days?: number[] | null) {
  if (!days?.length) return null
  const unique = [...new Set(days)].filter((d) => d >= 0 && d <= 6).sort((a, b) => a - b)
  if (unique.length === 7) return 'Todos los días'
  if (unique.length === 5 && unique[0] === 0 && unique[4] === 4) return 'Lunes a viernes'
  return unique.map((d) => DAY_NAMES[d]).join(', ')
}

function formatTimeRange(start?: string | null, end?: string | null) {
  if (!start || !end) return null
  return `${start.slice(0, 5)}–${end.slice(0, 5)}`
}

function formatPeriodSummary(offer: Offer) {
  if (offer.booking_start_date && offer.booking_end_date) {
    const startYear = offer.booking_start_date.slice(0, 4)
    const endYear = offer.booking_end_date.slice(0, 4)
    const endSuffix = startYear !== endYear ? ` ${endYear}` : ''
    return `Del ${formatShortDateOnly(offer.booking_start_date)} al ${formatShortDateOnly(offer.booking_end_date)}${endSuffix}`
  }
  if (offer.booking_window_days) {
    if (offer.booking_window_days >= 365) {
      const years = Math.round(offer.booking_window_days / 365)
      return `Reservas abiertas hasta ${years === 1 ? '1 año' : `${years} años`}`
    }
    return `Reservas hasta ${offer.booking_window_days} días`
  }
  return null
}

function modeLabel(mode?: string | null) {
  if (mode === 'online') return 'Online'
  if (mode === 'presencial') return 'Presencial'
  if (mode === 'hibrido') return 'Híbrido'
  return null
}

export function TrainingAttachment({ item, own }: { item: ChatMessage; own: boolean }) {
  const [open, setOpen] = useState(false)
  const [offer, setOffer] = useState<Offer | null>()
  const [failed, setFailed] = useState(false)
  const serviceId = item.service_id
  useEffect(() => {
    let current = true
    fetchCoachProfileCached<{ coach_services: Offer[] }>(item.sender_id).then(profile => {
      if (current) setOffer(profile.coach_services?.find(row => row.id === serviceId) ?? null)
    }).catch(() => { if (current) setFailed(true) })
    return () => { current = false }
  }, [item.sender_id, serviceId])
  if (!serviceId) return item.body
  const path = `/entrenadores/${item.sender_id}?training=${encodeURIComponent(serviceId)}&reserve=1`
  const state = { conversationId: item.conversation_id }
  const multiple = offer?.offer_type === 'flex_pack' ||
    (offer?.offer_type === 'recurring_plan' && offer.recurring_schedule_mode === 'flexible')
  const coverSrc = offer?.cover_url || offer?.cover_thumb_url || null
  const weekdaysText = offer ? formatWeekdaysSummary(offer.available_weekdays) : null
  const hoursText = offer ? formatTimeRange(offer.available_start_time, offer.available_end_time) : null
  const scheduleLine = [weekdaysText, hoursText].filter(Boolean).join(' · ')
  const periodLine = offer ? formatPeriodSummary(offer) : null
  const modality = modeLabel(offer?.mode)
  const locationText = offer?.mode === 'online'
    ? 'Online'
    : offer?.public_area_label || modality

  return (
    <div className="training-attachment">
      {coverSrc && (
        <div className="training-attachment-media">
          <img width="300" height="148" loading="lazy" src={coverSrc} alt="" />
        </div>
      )}
      <div className="training-attachment-body">
        <div className="training-attachment-head">
          <strong>{offer?.name || item.body}</strong>
          {offer && <b className="training-attachment-price">{euroPrice.format(offer.price_cents / 100)}</b>}
        </div>
        {offer && (
          <div className="training-attachment-meta">
            <span><Clock3 aria-hidden="true" /> {offer.duration_minutes} min{offer.package_size && offer.package_size > 1 ? ` · ${offer.package_size} sesiones` : ''}</span>
            {offer.service_format === 'group' && <span><Users aria-hidden="true" /> Grupal</span>}
            {locationText && (
              <span>
                {offer.mode === 'online' ? <Globe2 aria-hidden="true" /> : <MapPin aria-hidden="true" />}
                {locationText}
              </span>
            )}
          </div>
        )}
        {scheduleLine && (
          <p className="training-attachment-schedule">
            <CalendarDays aria-hidden="true" /> <span>{scheduleLine}</span>
          </p>
        )}
        {periodLine && (
          <p className="training-attachment-period">{periodLine}</p>
        )}
        {offer?.description && (
          <p className="training-attachment-desc">{offer.description}</p>
        )}
        {offer === null ? (
          <span className="training-attachment-unavailable">Entrenamiento no disponible</span>
        ) : (
          <div className="training-attachment-actions">
            {!own && offer && !multiple && (
              <button className="button button-primary button-sm" type="button" onClick={() => setOpen(true)}>
                <CalendarDays aria-hidden="true" /> Elegir hora
              </button>
            )}
            <Link className="training-attachment-link" to={path} state={state}>
              {!own && (multiple || failed) ? 'Ver y reservar' : 'Ver entrenamiento'}
            </Link>
          </div>
        )}
      </div>
      {open && offer && <ChatSchedule coachId={item.sender_id} offer={offer} path={path}
        conversationId={item.conversation_id} onClose={() => setOpen(false)} />}
    </div>
  )
}

function ChatSchedule({ coachId, offer, path, conversationId, onClose }: {
  coachId: string; offer: Offer; path: string; conversationId: string; onClose: () => void
}) {
  const dialog = useRef<HTMLDialogElement>(null)
  const [slots, setSlots] = useState<Slot[]>()
  const [failed, setFailed] = useState(false)
  const [slot, setSlot] = useState('')
  useEffect(() => {
    const node = dialog.current!
    node.showModal()
    let current = true
    fetchCoachSlotsCached<{ items: Slot[] }>(coachId, offer.id, { force: true })
      .then(data => { if (current) setSlots(data.items) })
      .catch(() => { if (current) setFailed(true) })
    return () => { current = false; node.close() }
  }, [coachId, offer.id])
  const sessionId = slots?.find(item => item.starts_at === slot)?.group_session_id
  return createPortal(<dialog className="training-picker chat-schedule" ref={dialog} onCancel={onClose} aria-label={offer.name}>
    <header><h2>{offer.name}</h2><button className="icon-button" aria-label="Cerrar" onClick={onClose}><X /></button></header>
    {failed ? <p role="alert">No se han podido consultar los horarios.</p> :
      <AvailabilityCalendar loading={!slots} slots={slots ?? []} value={slot} onChange={setSlot} />}
    {slot ? <Link className="button button-primary button-md" to={sessionId ? path + '&group=1&session=' + sessionId : path}
      state={{ conversationId, bookingDraft: { serviceId: offer.id, serviceIndex: 0, slot, recurringSlots: [] } }}>
      Continuar con la reserva
    </Link> : <Link to={path} state={{ conversationId }}>Ver entrenamiento</Link>}
  </dialog>, document.body)
}

export function TrainingPicker({ onPick, onClose }: {
  onPick: (offer: Offer) => void; onClose: () => void
}) {
  const dialog = useRef<HTMLDialogElement>(null)
  const [offers, setOffers] = useState<Offer[]>()
  const [error, setError] = useState(false)
  const [attempt, setAttempt] = useState(0)
  useEffect(() => {
    const node = dialog.current!
    node.showModal()
    return () => node.close()
  }, [])
  useEffect(() => {
    const controller = new AbortController()
    setError(false)
    api<Offer[]>('/api/v1/coach/services', { signal: controller.signal })
      .then(rows => setOffers(rows.filter(offer => offer.active)))
      .catch(() => { if (!controller.signal.aborted) setError(true) })
    return () => controller.abort()
  }, [attempt])
  return createPortal(<dialog ref={dialog} onCancel={onClose} className="training-picker" aria-labelledby="share-training-title">
    <header><h2 id="share-training-title">Adjuntar entrenamiento</h2>
      <button type="button" className="icon-button" aria-label="Cerrar" onClick={onClose}><X /></button>
    </header>
    {error ? <p role="alert">No se pudieron cargar tus entrenamientos. <button onClick={() => setAttempt(n => n + 1)}>Reintentar</button></p>
      : !offers ? <p role="status">Cargando entrenamientos…</p>
        : !offers.length ? <p>No tienes entrenamientos activos.</p>
          : offers.map(offer => <button key={offer.id} className="picker-offer" type="button" onClick={() => onPick(offer)}>
            {(offer.cover_thumb_url || offer.cover_url) && <img width="64" height="52" src={(offer.cover_thumb_url || offer.cover_url)!} alt="" />}
            <span>
              <strong>{offer.name}</strong>
              {offer.duration_minutes} min · {euroPrice.format(offer.price_cents / 100)}
              {offer.mode ? ` · ${modeLabel(offer.mode)}` : ''}
            </span>
            <b>Enviar</b>
          </button>)}
  </dialog>, document.body)
}
