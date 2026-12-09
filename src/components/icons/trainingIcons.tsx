import {
  Apple,
  AudioWaveform,
  BatteryCharging,
  BicepsFlexed,
  Bike,
  CalendarDays,
  CircleDot,
  Dumbbell,
  Footprints,
  Medal,
  Mountain,
  MoveDiagonal2,
  Music2,
  PersonStanding,
  RotateCcw,
  Route,
  Scale,
  Sparkles,
  Sun,
  Swords,
  Trees,
  Trophy,
  UsersRound,
  Waves,
  Zap,
  type LucideIcon,
} from 'lucide-react'
import {
  BoxingGlove,
  FootballBall,
  Karate,
  KungFu,
  MuayThai,
  PadelRacket,
  TennisRacket,
  getCatalogIcon,
  iconCatalog,
  iconCatalogById,
} from './iconCatalog'

export const categoryIcons: Record<string, LucideIcon> = {
  fitness: Dumbbell,
  martial: Swords,
  running: Route,
  mobility: PersonStanding,
  sport: Trophy,
  dance: Music2,
  outdoor: Trees,
  wellbeing: Sparkles,
}

const optionIcons: Record<string, LucideIcon> = {
  Musculación: BicepsFlexed,
  Strength: BicepsFlexed,
  'Pérdida de peso': Scale,
  'Perder peso': Scale,
  'Weight loss': Scale,
  Funcional: Zap,
  Functional: Zap,
  Calistenia: PersonStanding,
  Calisthenics: PersonStanding,
  'Muay Thai': MuayThai,
  Boxeo: BoxingGlove,
  Boxing: BoxingGlove,
  Karate,
  'Kung fu': KungFu,
  Running: Footprints,
  Trail: Mountain,
  Ciclismo: Bike,
  Cycling: Bike,
  Natación: Waves,
  Swimming: Waves,
  Yoga: Sun,
  Pilates: CircleDot,
  Flexibilidad: MoveDiagonal2,
  Flexibility: MoveDiagonal2,
  Movilidad: RotateCcw,
  Mobility: RotateCcw,
  Fútbol: FootballBall,
  Football: FootballBall,
  Pádel: PadelRacket,
  Padel: PadelRacket,
  Tenis: TennisRacket,
  Tennis: TennisRacket,
  Rendimiento: Medal,
  Performance: Medal,
  'Danza urbana': AudioWaveform,
  'Urban dance': AudioWaveform,
  Ballet: Sparkles,
  Contemporáneo: Music2,
  Contemporary: Music2,
  Parque: Trees,
  Park: Trees,
  Outdoor: Sun,
  'Entreno en grupo': UsersRound,
  'Group training': UsersRound,
  Nutrición: Apple,
  Nutrition: Apple,
  Hábitos: CalendarDays,
  Habits: CalendarDays,
  Recuperación: BatteryCharging,
  Recovery: BatteryCharging,
}

export const trainingIconOptions = iconCatalog.map(({ id, name, icon, group, keywords }) => ({
  id,
  name,
  icon,
  group,
  keywords,
}))

export function getCategoryIcon(categoryId: string, customIcon?: string | null): LucideIcon {
  if (customIcon && iconCatalogById.has(customIcon)) {
    return getCatalogIcon(customIcon)
  }
  return categoryIcons[categoryId] || Sparkles
}

export function getTrainingIcon(label: string, categoryId?: string, customIcon?: string | null): LucideIcon {
  if (customIcon && iconCatalogById.has(customIcon)) {
    return getCatalogIcon(customIcon)
  }
  return optionIcons[label] || (categoryId ? categoryIcons[categoryId] : undefined) || Sparkles
}
