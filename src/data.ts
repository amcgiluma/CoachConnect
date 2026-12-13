import type { CoachSocialLinks } from './lib/socialLinks'
import type { PublicReferralRecognition } from './lib/referrals'

export type Mode = 'online' | 'presencial' | 'hibrido'

export type Category = {
  id: string; label: string; examples: string[]; accent: string
  iconKey?: string | null; imageUrl?: string | null; imageHidden?: boolean; subcategoryIcons?: (string | null)[]
}
export type PublicMilestone = {
  id: string; code: string; label: string; description?: string; icon_key: string; kind: 'manual' | 'sessions' | 'seniority' | 'community'; achieved_at?: string | null
}
export type CoachService = {
  publicAreaLabel?: string | null
  bookingEndDate?: string | null
  id?: string; name: string; detail: string; price: number; regularPrice?: number; duration?: number; packageSize?: number
  description?: string; mode?: Mode; discipline?: string; iconKey?: string
  coverUrl?: string; coverThumbUrl?: string
  serviceFormat?: 'individual' | 'group'
  minParticipants?: number | null; maxParticipants?: number | null
  groupMinCheckHours?: number | null; groupFinalConfirmHours?: number | null
  nextGroupSessionAt?: string | null; nextGroupSeatsLeft?: number | null; upcomingGroupSessionsCount?: number
  offerType?: 'single' | 'flex_pack' | 'recurring_plan'; bookingMode?: 'instant' | 'request'; recurringScheduleMode?: 'fixed' | 'flexible'
  expiryDays?: number | null; cadenceWeeks?: number | null; bookingWindowDays?: number; availableWeekdays?: number[]
  availableStartTime?: string; availableEndTime?: string; requestBookingNoticeMinutes?: number; acceptanceWindowHours?: number
}
export type Coach = {
  publicVenue?: import('./components/PlaceField').Venue | null
  area?: { latitude: number; longitude: number } | null
  distanceKm?: number | null
  id: string; name: string; initials: string; specialty: string; category: string; mode: Mode; city: string
  rating: number; reviews: number; price: number; response: string; nextSlot: string; verified: boolean
  featured?: boolean; featuredIcon?: string; risingStar?: boolean; risingStarIcon?: string; publicMilestones?: PublicMilestone[]; referralRecognitions?: PublicReferralRecognition[]
  onlineNow: boolean; bio: string; tags: string[]; services: CoachService[]; matchReasons?: string[]
  avatarUrl?: string; avatarAvifUrl?: string; training?: CoachService
  videoProvider?: 'meet' | 'zoom' | 'custom'
  presentationVideoUrl?: string
  minBookingNoticeMinutes?: number
  socialLinks?: CoachSocialLinks
}

export const categories: Category[] = [
  { id: 'fitness', label: 'Fitness y fuerza', examples: ['Musculación', 'Pérdida de peso', 'Entrenamiento funcional', 'Calistenia'], accent: 'lime' },
  { id: 'martial', label: 'Artes marciales', examples: ['Muay Thai', 'Boxeo', 'Karate', 'Kung fu', 'Judo', 'MMA'], accent: 'coral' },
  { id: 'running', label: 'Running y resistencia', examples: ['Running', 'Trail', 'Ciclismo', 'Natación'], accent: 'blue' },
  { id: 'mobility', label: 'Movilidad y cuerpo', examples: ['Yoga', 'Pilates', 'Flexibilidad', 'Movilidad'], accent: 'gold' },
  { id: 'sport', label: 'Preparación deportiva', examples: ['Fútbol', 'Pádel', 'Tenis', 'Rendimiento'], accent: 'violet' },
  { id: 'dance', label: 'Danza y movimiento', examples: ['Danza urbana', 'Ballet', 'Contemporáneo'], accent: 'pink' },
  { id: 'outdoor', label: 'Entrenamiento exterior', examples: ['Entrenamiento en parque', 'Entreno en grupo'], accent: 'mint' },
  { id: 'wellbeing', label: 'Bienestar aplicado', examples: ['Nutrición deportiva', 'Hábitos', 'Recuperación'], accent: 'sand' },
]

export const coaches: Coach[] = [
  { id: 'ines-martin', name: 'Inés Martín', initials: 'IM', avatarUrl: '/images/coaches/ines-martin.webp', avatarAvifUrl: '/images/coaches/ines-martin.avif', specialty: 'Fuerza y movilidad', category: 'fitness', mode: 'hibrido', city: 'Madrid', rating: 4.9, reviews: 42, price: 32, response: '< 5 min', nextSlot: 'Hoy · 18:30', verified: true, onlineNow: true, bio: 'Entrenamiento con intención: fuerza, técnica y movilidad para que notes progreso sin vivir en el gimnasio.', tags: ['Musculación', 'Funcional', 'Movilidad'], services: [{ id: 'demo-ines-martin', mode: 'hibrido', discipline: 'Musculación', name: 'Sesión 1:1', detail: '60 min, online o presencial', price: 32, duration: 60 }, { name: 'Bono 4 sesiones', detail: 'Caduca en 60 días', price: 116, packageSize: 4, offerType: 'flex_pack' }] },
  { id: 'marcos-sanz', name: 'Marcos Sanz', initials: 'MS', avatarUrl: '/images/coaches/marcos-sanz.webp', avatarAvifUrl: '/images/coaches/marcos-sanz.avif', specialty: 'Muay Thai', category: 'martial', mode: 'presencial', city: 'Madrid', rating: 5, reviews: 28, price: 28, response: 'Ahora', nextSlot: 'Hoy · 20:00', verified: true, onlineNow: true, bio: 'Técnica, condición y confianza. Clases directas para empezar desde cero o afilar tu juego.', tags: ['Muay Thai', 'Boxeo', 'Defensa personal'], services: [{ id: 'demo-marcos-sanz', mode: 'presencial', discipline: 'Muay Thai', name: 'Primera sesión', detail: '60 min · Lavapiés', price: 28, duration: 60 }, { name: 'Bono 8 sesiones', detail: 'Entrenamiento presencial', price: 198, packageSize: 8, offerType: 'flex_pack' }] },
  { id: 'laura-cano', name: 'Laura Cano', initials: 'LC', avatarUrl: '/images/coaches/laura-cano.webp', avatarAvifUrl: '/images/coaches/laura-cano.avif', specialty: 'Running y resistencia', category: 'running', mode: 'online', city: 'Barcelona', rating: 4.8, reviews: 63, price: 25, response: '< 1 h', nextSlot: 'Mañana · 07:30', verified: true, onlineNow: false, bio: 'Planes claros para correr mejor, desde tus primeros 5K hasta tu próxima marca personal.', tags: ['Running', 'Trail', 'Planificación'], services: [{ id: 'demo-laura-cano', mode: 'online', discipline: 'Running', name: 'Diagnóstico + plan', detail: '45 min · online', price: 25, duration: 45 }, { name: 'Bono mensual', detail: 'Seguimiento semanal', price: 74, packageSize: 4, offerType: 'flex_pack' }] },
  { id: 'diego-ortiz', name: 'Diego Ortiz', initials: 'DO', avatarUrl: '/images/coaches/diego-ortiz.webp', avatarAvifUrl: '/images/coaches/diego-ortiz.avif', specialty: 'Movilidad y yoga', category: 'mobility', mode: 'hibrido', city: 'Valencia', rating: 4.7, reviews: 19, price: 24, response: '< 2 h', nextSlot: 'Jueves · 09:00', verified: true, onlineNow: false, bio: 'Una práctica útil para sentirte ligero, fuerte y presente en tu día a día.', tags: ['Yoga', 'Movilidad', 'Postura'], services: [{ id: 'demo-diego-ortiz', mode: 'hibrido', discipline: 'Yoga', name: 'Sesión individual', detail: '60 min · online o presencial', price: 24, duration: 60 }, { name: 'Bono 4 sesiones', detail: 'Seguimiento flexible', price: 86, packageSize: 4, offerType: 'flex_pack' }] },
]

export const isRemoteCoach = (id: string) => /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(id)

export const modeLabels: Record<Mode, string> = {
  online: 'Online',
  presencial: 'Presencial',
  hibrido: 'Online y presencial',
}

export const euroPrice = new Intl.NumberFormat('es-ES', {
  style: 'currency',
  currency: 'EUR',
  minimumFractionDigits: 0,
  maximumFractionDigits: 2,
})
