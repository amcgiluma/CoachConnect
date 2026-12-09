import {
  Apple,
  AudioWaveform,
  BatteryCharging,
  BicepsFlexed,
  Bike,
  CalendarCheck2,
  CircleDot,
  Dumbbell,
  Footprints,
  Goal,
  HeartPulse,
  Medal,
  Mountain,
  Music2,
  PersonStanding,
  Route,
  Scale,
  Shield,
  Sparkles,
  Sun,
  Swords,
  Target,
  Trees,
  Trophy,
  UsersRound,
  Waves,
  Zap,
  createLucideIcon,
  type LucideIcon,
} from 'lucide-react'
import {
  IconArcheryArrow,
  IconAvocado,
  IconBallAmericanFootball,
  IconBallBaseball,
  IconBallBasketball,
  IconBallBowling,
  IconBallFootball,
  IconBallTennis,
  IconBallVolleyball,
  IconBarbell,
  IconBrain,
  IconCampfire,
  IconCompass,
  IconCricket,
  IconExerciseBall,
  IconFirstAidKit,
  IconFlame,
  IconGolf,
  IconGymnastics,
  IconHeadphones,
  IconHeartRateMonitor,
  IconHeartbeat,
  IconHorse,
  IconIceSkating,
  IconJumpRope,
  IconKarate,
  IconKayak,
  IconLeaf,
  IconLungs,
  IconMassage,
  IconMoonStars,
  IconOlympics,
  IconParachute,
  IconPhysiotherapist,
  IconPingPong,
  IconPlayHandball,
  IconPodium,
  IconRollerSkating,
  IconRun,
  IconRunSprint,
  IconSailboat,
  IconSalad,
  IconScubaDiving,
  IconSkateboarding,
  IconSkiJumping,
  IconSnowboarding,
  IconSoccerField,
  IconStethoscope,
  IconStopwatch,
  IconStretching,
  IconStretching2,
  IconSwimming,
  IconTent,
  IconTrekking,
  IconVinyl,
  IconWalk,
  IconWaterpolo,
  IconWeight,
  IconWind,
  IconYinYang,
  IconYoga,
  type TablerIcon,
} from '@tabler/icons-react'

export type TrainingIconComponent = LucideIcon | TablerIcon

export type TrainingIconGroupId =
  | 'fitness'
  | 'martial'
  | 'running'
  | 'mobility'
  | 'sport'
  | 'dance'
  | 'outdoor'
  | 'wellbeing'

export type TrainingIconOption = {
  id: string
  name: string
  group: TrainingIconGroupId
  keywords: string[]
  icon: TrainingIconComponent
}

export const trainingIconGroups: { id: TrainingIconGroupId; label: string }[] = [
  { id: 'fitness', label: 'Fitness' },
  { id: 'martial', label: 'Artes marciales' },
  { id: 'running', label: 'Resistencia' },
  { id: 'mobility', label: 'Movilidad' },
  { id: 'sport', label: 'Deportes' },
  { id: 'dance', label: 'Danza' },
  { id: 'outdoor', label: 'Exterior' },
  { id: 'wellbeing', label: 'Bienestar' },
]

// Custom stroke-2 24x24 icons crafted to match Lucide and Tabler geometry where open-source sets lack clear discipline symbols.

const MartialBelt = createLucideIcon('MartialBelt', [
  ['path', { d: 'M3 9h6.5M14.5 9H21M3 13h6.5M14.5 13H21', key: 'mb-1' }],
  ['rect', { x: '9.5', y: '8', width: '5', height: '6', rx: '1', key: 'mb-2' }],
  ['path', { d: 'M10.5 14 7 21M13.5 14 17 21', key: 'mb-3' }],
])

const BoxingGlove = createLucideIcon('BoxingGlove', [
  ['path', { d: 'M7 11.5V7a5 5 0 0 1 10 0v1.5', key: 'bg-1' }],
  ['path', { d: 'M17 7.5h1a3 3 0 0 1 3 3v2a5 5 0 0 1-5 5H9', key: 'bg-2' }],
  ['rect', { x: '4', y: '10', width: '5', height: '8', rx: '2', key: 'bg-3' }],
  ['path', { d: 'M8 17.5V21h8v-3.5', key: 'bg-4' }],
])

const MuayThai = createLucideIcon('MuayThai', [
  ['circle', { cx: '10', cy: '4.5', r: '2', key: 'mt-1' }],
  ['path', { d: 'm4 10 5-2 4 2 3-3v4', key: 'mt-2' }],
  ['path', { d: 'm9 8-1 6-2 7h3m-1-7 9-2-2 6', key: 'mt-3' }],
])

const KungFu = createLucideIcon('KungFu', [
  ['circle', { cx: '12', cy: '4.5', r: '2', key: 'kf-1' }],
  ['path', { d: 'm4 11 3-2h6l6-3 1-2M7 9l2 3 3-1', key: 'kf-2' }],
  ['path', { d: 'm13 9-1 6m0 0-4-1-4 6m8-5 7 5', key: 'kf-3' }],
])

const JudoGi = createLucideIcon('JudoGi', [
  ['path', { d: 'M8 3 2 7l2 4 3-1v11h10V10l3 1 2-4-6-4', key: 'jg-1' }],
  ['path', { d: 'm8 3 4 7m4-7-6 10M7 14h10m-5 0 2 4', key: 'jg-2' }],
])

const MmaOctagon = createLucideIcon('MmaOctagon', [
  ['polygon', { points: '8,2.5 16,2.5 21.5,8 21.5,16 16,21.5 8,21.5 2.5,16 2.5,8', key: 'mm-1' }],
  ['path', { d: 'M3 9h18M3 15h18M9 3v18m6-18v18', key: 'mm-2' }],
])

const Kickboxing = createLucideIcon('Kickboxing', [
  ['path', { d: 'M9 3h5a2 2 0 0 1 2 2v10l4 2.5a1.5 1.5 0 0 1-.8 2.8H10a2 2 0 0 1-2-2V5a2 2 0 0 1 1-2Z', key: 'kb-1' }],
  ['path', { d: 'M8 8h8M8 13h8', key: 'kb-2' }],
])

const PunchingBag = createLucideIcon('PunchingBag', [
  ['path', { d: 'M12 2v2.5M12 4.5 9 8M12 4.5 15 8', key: 'pb-1' }],
  ['rect', { x: '8', y: '8', width: '8', height: '13', rx: '3.5', key: 'pb-2' }],
  ['path', { d: 'M8 12h8', key: 'pb-3' }],
])

const DancePose = createLucideIcon('DancePose', [
  ['circle', { cx: '12', cy: '4.5', r: '2', key: 'dp-1' }],
  ['path', { d: 'M4.5 8.5c2.5 1.5 5 1 7.5.5 2.5-.5 5-2 7-4.5', key: 'dp-2' }],
  ['path', { d: 'M12 9c-.5 2.5-1 4.5 0 6.5L10.5 21', key: 'dp-3' }],
  ['path', { d: 'M12 15.5c2.5-.5 4.5.5 6.5 2.5', key: 'dp-4' }],
])

const BalletPointe = createLucideIcon('BalletPointe', [
  ['path', { d: 'M5 14.5c0 3 2.5 5.5 7 5.5h5.5a1.5 1.5 0 0 0 1.5-1.5v-1.2a2.5 2.5 0 0 0-2.5-2.5h-2.8a4 4 0 0 1-3.5-2.1L9 11a4 4 0 0 0-4 3.5Z', key: 'bp-1' }],
  ['path', { d: 'M7 11.5 13 4M11.5 12 6.5 4.5', key: 'bp-2' }],
  ['path', { d: 'M6 7.5h7.5', key: 'bp-3' }],
])

const UrbanDance = createLucideIcon('UrbanDance', [
  ['path', { d: 'M7 7V5a1.5 1.5 0 0 1 1.5-1.5h7A1.5 1.5 0 0 1 17 5v2', key: 'ud-1' }],
  ['rect', { x: '3', y: '7', width: '18', height: '12', rx: '2', key: 'ud-2' }],
  ['circle', { cx: '7.5', cy: '13.5', r: '2.5', key: 'ud-3' }],
  ['circle', { cx: '16.5', cy: '13.5', r: '2.5', key: 'ud-4' }],
  ['path', { d: 'M10.5 10h3M11 13.5h2', key: 'ud-5' }],
])

const ContemporaryDance = createLucideIcon('ContemporaryDance', [
  ['circle', { cx: '15.5', cy: '5', r: '2', key: 'cd-1' }],
  ['path', { d: 'M14 8.5c-2.5 1-4 3.5-4.5 6.5L7 21', key: 'cd-2' }],
  ['path', { d: 'M9.5 15c2.5.5 4.5 2 6 5.5', key: 'cd-3' }],
  ['path', { d: 'M3.5 12.5c2-4 5.5-5 10.5-4 3.5.7 5.5-.5 6.5-2.5', key: 'cd-4' }],
])

const FlamencoFan = createLucideIcon('FlamencoFan', [
  ['path', { d: 'M12 19 3 10a12.7 12.7 0 0 1 18 0Z', key: 'ff-1' }],
  ['path', { d: 'M12 19V6.3M12 19 7.2 7.5M12 19l4.8-11.5', key: 'ff-2' }],
])

const LatinDance = createLucideIcon('LatinDance', [
  ['path', { d: 'M5 12v8M5 15l3.5-2.5 4.5 5.5h5.5a1.5 1.5 0 0 0 0-3h-2.5L10.5 9.5a2 2 0 0 0-3 .3L5 12Z', key: 'ld-1' }],
  ['path', { d: 'M15 5.5c1.5.5 2.8 1.5 3.5 3', key: 'ld-2' }],
])

const AerialDance = createLucideIcon('AerialDance', [
  ['path', { d: 'M12 2.5V6', key: 'ad-1' }],
  ['circle', { cx: '12', cy: '13.5', r: '7', key: 'ad-2' }],
  ['path', { d: 'M9 11c1.5 1.5 4.5 1.5 6 0M12 12v4', key: 'ad-3' }],
])

const Kettlebell = createLucideIcon('Kettlebell', [
  ['path', { d: 'M8.5 9V6.5a3.5 3.5 0 0 1 7 0V9', key: 'kt-1' }],
  ['path', { d: 'M6.8 10.5a6.5 6.5 0 0 1 10.4 0l1.1 3.8A5.5 5.5 0 0 1 13 21h-2a5.5 5.5 0 0 1-5.3-6.7Z', key: 'kt-2' }],
])

const GymnasticRings = createLucideIcon('GymnasticRings', [
  ['path', { d: 'M7.5 3v8M16.5 3v8', key: 'gr-1' }],
  ['circle', { cx: '7.5', cy: '15', r: '4', key: 'gr-2' }],
  ['circle', { cx: '16.5', cy: '15', r: '4', key: 'gr-3' }],
])

const PullUpBar = createLucideIcon('PullUpBar', [
  ['path', { d: 'M3 6h18M5 6v14M19 6v14', key: 'pu-1' }],
  ['circle', { cx: '12', cy: '10.5', r: '2', key: 'pu-2' }],
  ['path', { d: 'M8.5 6l1 6.5h5l1-6.5M12 12.5V19', key: 'pu-3' }],
])

const BenchPress = createLucideIcon('BenchPress', [
  ['path', { d: 'M3 8h18M5.5 5.5v5M18.5 5.5v5', key: 'bpr-1' }],
  ['path', { d: 'M5 15h14M7 15v5M17 15v5', key: 'bpr-2' }],
])

const YogaMat = createLucideIcon('YogaMat', [
  ['ellipse', { cx: '7', cy: '14', rx: '3.5', ry: '4.5', key: 'ym-1' }],
  ['circle', { cx: '7', cy: '14', r: '1', key: 'ym-2' }],
  ['path', { d: 'M7 9.5h11a2.5 2.5 0 0 1 2.5 2.5v4a2.5 2.5 0 0 1-2.5 2.5H7', key: 'ym-3' }],
])

const Climbing = createLucideIcon('Climbing', [
  ['path', { d: 'M11 4a5 5 0 0 1 7 7l-5.5 8a4.5 4.5 0 0 1-7.3-5.2Z', key: 'cl-1' }],
  ['path', { d: 'm15.5 14.5-3-2m4.5 0-3-2', key: 'cl-2' }],
])

const Surfboard = createLucideIcon('Surfboard', [
  ['path', { d: 'M18.5 4.5c-4.5-.2-9.5 2.8-12.5 7.5-1.5 2.4-2 4.8-1.5 6.5 1.7.5 4.1 0 6.5-1.5 4.7-3 7.7-8 7.5-12.5Z', key: 'sb-1' }],
  ['path', { d: 'M6 18 18 6', key: 'sb-2' }],
  ['path', { d: 'M11 20.5c1.5-1 3-1 4.5 0s3 1 4.5 0', key: 'sb-3' }],
])

const Whistle = createLucideIcon('Whistle', [
  ['path', { d: 'M10 10h9a2 2 0 0 1 2 2v1.5a2 2 0 0 1-2 2h-3.2A5.5 5.5 0 1 1 10 10Z', key: 'wh-1' }],
  ['circle', { cx: '10', cy: '15.5', r: '1.5', key: 'wh-2' }],
  ['path', { d: 'M4.5 12.5 3 11', key: 'wh-3' }],
])

const TennisRacket = createLucideIcon('TennisRacket', [
  ['ellipse', { cx: '9.2', cy: '8.3', rx: '5.2', ry: '7', transform: 'rotate(-42 9.2 8.3)', key: 'tr-1' }],
  ['path', { d: 'm13 13 7.5 7.5M16.5 17.5l-2 2', key: 'tr-2' }],
  ['path', { d: 'M5.4 5.5 13 11M4.3 9l6.3 4.6M8.2 2.8l6.2 4.5M5.8 12.7 12.9 4', key: 'tr-3' }],
])

const PadelRacket = createLucideIcon('PadelRacket', [
  ['path', { d: 'M7.2 3.8c2.8-2.5 7.4-2 9.5.8s1.4 7.4-1.4 9.5c-2.1 1.6-5 1.8-7 .3-3.3-2.4-4.1-7.8-1.1-10.6Z', key: 'pr-1' }],
  ['path', { d: 'm13.8 14.8 6.3 6.3M17.4 18.4l-1.8 1.8', key: 'pr-2' }],
  ['circle', { cx: '9', cy: '7', r: '.45', fill: 'currentColor', key: 'pr-3' }],
  ['circle', { cx: '12', cy: '6', r: '.45', fill: 'currentColor', key: 'pr-4' }],
  ['circle', { cx: '14.5', cy: '8.5', r: '.45', fill: 'currentColor', key: 'pr-5' }],
  ['circle', { cx: '10', cy: '10.5', r: '.45', fill: 'currentColor', key: 'pr-6' }],
])

const categoryIcons: Record<string, TrainingIconComponent> = {
  fitness: Dumbbell,
  martial: MartialBelt,
  running: Route,
  mobility: YogaMat,
  sport: Trophy,
  dance: DancePose,
  outdoor: Mountain,
  wellbeing: HeartPulse,
}

export const trainingIconOptions: TrainingIconOption[] = [
  // Fitness y fuerza
  { id: 'dumbbell', name: 'Mancuerna', group: 'fitness', keywords: ['pesas', 'gimnasio', 'fitness', 'fuerza', 'gym'], icon: Dumbbell },
  { id: 'barbell', name: 'Barra olímpica', group: 'fitness', keywords: ['powerlifting', 'halterofilia', 'sentadilla', 'peso muerto', 'barbell'], icon: IconBarbell },
  { id: 'strength', name: 'Musculación', group: 'fitness', keywords: ['fuerza', 'hipertrofia', 'biceps', 'strength'], icon: BicepsFlexed },
  { id: 'kettlebell', name: 'Pesa rusa', group: 'fitness', keywords: ['funcional', 'kettlebell', 'crossfit', 'entrenamiento funcional'], icon: Kettlebell },
  { id: 'calisthenics', name: 'Anillas calistenia', group: 'fitness', keywords: ['calistenia', 'anillas', 'peso corporal', 'calisthenics'], icon: GymnasticRings },
  { id: 'pull-ups', name: 'Dominadas', group: 'fitness', keywords: ['barra fija', 'pull ups', 'espalda', 'calistenia'], icon: PullUpBar },
  { id: 'bench-press', name: 'Press de banca', group: 'fitness', keywords: ['pecho', 'banca', 'bench press', 'fuerza'], icon: BenchPress },
  { id: 'scale', name: 'Báscula', group: 'fitness', keywords: ['perdida de peso', 'control de peso', 'weight loss'], icon: Scale },
  { id: 'jump-rope', name: 'Comba', group: 'fitness', keywords: ['cardio', 'hiit', 'crossfit', 'salto', 'jump rope'], icon: IconJumpRope },
  { id: 'gymnastics', name: 'Gimnasia', group: 'fitness', keywords: ['acrobacia', 'gimnasia deportiva', 'agilidad'], icon: IconGymnastics },
  { id: 'flame', name: 'Alta intensidad', group: 'fitness', keywords: ['hiit', 'quema', 'cardio', 'metabolico'], icon: IconFlame },
  { id: 'zap', name: 'Explosividad', group: 'fitness', keywords: ['potencia', 'rayo', 'velocidad', 'pliometria'], icon: Zap },
  { id: 'weight', name: 'Lastre', group: 'fitness', keywords: ['carga', 'pesa', 'fuerza'], icon: IconWeight },
  { id: 'stopwatch', name: 'Cronómetro', group: 'fitness', keywords: ['intervalos', 'hiit', 'tabata', 'oposiciones', 'tiempo'], icon: IconStopwatch },

  // Artes marciales
  { id: 'martial-belt', name: 'Cinturón marcial', group: 'martial', keywords: ['artes marciales', 'obi', 'cinturon negro', 'dojo', 'taekwondo', 'bjj'], icon: MartialBelt },
  { id: 'boxing', name: 'Guante de boxeo', group: 'martial', keywords: ['boxeo', 'boxing', 'puño', 'ring'], icon: BoxingGlove },
  { id: 'muay-thai', name: 'Muay Thai', group: 'martial', keywords: ['boxeo tailandes', 'rodilla', 'codo', 'thai'], icon: MuayThai },
  { id: 'karate', name: 'Karate', group: 'martial', keywords: ['patada', 'taekwondo', 'kata', 'artes marciales'], icon: IconKarate },
  { id: 'kung-fu', name: 'Kung fu', group: 'martial', keywords: ['wushu', 'shaolin', 'kungfu'], icon: KungFu },
  { id: 'judo', name: 'Judo / Kimono', group: 'martial', keywords: ['judo', 'judogi', 'bjj', 'jiu jitsu', 'grappling', 'aikido', 'kimono'], icon: JudoGi },
  { id: 'mma', name: 'MMA / Octógono', group: 'martial', keywords: ['mma', 'artes marciales mixtas', 'octogono', 'jaula', 'lucha'], icon: MmaOctagon },
  { id: 'kickboxing', name: 'Kickboxing', group: 'martial', keywords: ['espinillera', 'full contact', 'k1', 'patada'], icon: Kickboxing },
  { id: 'punching-bag', name: 'Saco de golpeo', group: 'martial', keywords: ['saco', 'boxeo', 'kickboxing', 'fitboxing', 'cardio box'], icon: PunchingBag },
  { id: 'tai-chi', name: 'Tai Chi', group: 'martial', keywords: ['yin yang', 'qi gong', 'chikung', 'equilibrio'], icon: IconYinYang },
  { id: 'self-defense', name: 'Defensa personal', group: 'martial', keywords: ['krav maga', 'seguridad', 'escudo', 'self defense'], icon: Shield },
  { id: 'swords', name: 'Esgrima / Espadas', group: 'martial', keywords: ['esgrima', 'kendo', 'espadas', 'fencing'], icon: Swords },

  // Running y resistencia
  { id: 'route', name: 'Ruta de resistencia', group: 'running', keywords: ['running', 'fondo', 'maraton', 'recorrido'], icon: Route },
  { id: 'run', name: 'Running', group: 'running', keywords: ['correr', 'carrera', 'maraton', 'atletismo'], icon: IconRun },
  { id: 'sprint', name: 'Velocidad / Sprint', group: 'running', keywords: ['series', 'atletismo', 'pista', 'sprint'], icon: IconRunSprint },
  { id: 'trail', name: 'Trail running', group: 'running', keywords: ['montaña', 'senderismo', 'trekking', 'trail'], icon: IconTrekking },
  { id: 'bike', name: 'Ciclismo', group: 'running', keywords: ['bicicleta', 'btt', 'spinning', 'triatlon', 'cycling'], icon: Bike },
  { id: 'swimming', name: 'Natación', group: 'running', keywords: ['piscina', 'aguas abiertas', 'triatlon', 'swimming'], icon: IconSwimming },
  { id: 'kayak', name: 'Remo / Kayak', group: 'running', keywords: ['piraguismo', 'remo', 'agua', 'rowing'], icon: IconKayak },
  { id: 'walk', name: 'Marcha / Caminata', group: 'running', keywords: ['marcha nordica', 'caminar', 'paseo'], icon: IconWalk },
  { id: 'footprints', name: 'Pisada / Zancada', group: 'running', keywords: ['tecnica de carrera', 'huellas', 'running'], icon: Footprints },
  { id: 'roller-skating', name: 'Patinaje', group: 'running', keywords: ['patines', 'roller', 'ruedas'], icon: IconRollerSkating },
  { id: 'ice-skating', name: 'Patinaje sobre hielo', group: 'running', keywords: ['hielo', 'patinaje artistico'], icon: IconIceSkating },
  { id: 'waves', name: 'Aguas abiertas', group: 'running', keywords: ['olas', 'mar', 'agua', 'natacion'], icon: Waves },

  // Movilidad y cuerpo
  { id: 'yoga', name: 'Yoga', group: 'mobility', keywords: ['loto', 'vinyasa', 'hatha', 'meditacion'], icon: IconYoga },
  { id: 'pilates', name: 'Pilates / Fitball', group: 'mobility', keywords: ['pilates', 'pelota', 'core', 'suelo'], icon: IconExerciseBall },
  { id: 'stretch', name: 'Flexibilidad', group: 'mobility', keywords: ['estiramiento', 'stretching', 'flexibility'], icon: IconStretching },
  { id: 'rotation', name: 'Movilidad articular', group: 'mobility', keywords: ['movilidad', 'articulaciones', 'calentamiento', 'mobility'], icon: IconStretching2 },
  { id: 'yoga-mat', name: 'Esterilla / Suelo', group: 'mobility', keywords: ['pilates suelo', 'yoga', 'colchoneta', 'hipopresivos'], icon: YogaMat },
  { id: 'breathing', name: 'Respiración', group: 'mobility', keywords: ['breathwork', 'pulmones', 'apnea', 'hipopresivos'], icon: IconLungs },
  { id: 'physiotherapy', name: 'Fisioterapia', group: 'mobility', keywords: ['readaptacion', 'rehabilitacion', 'lesiones', 'postura'], icon: IconPhysiotherapist },
  { id: 'massage', name: 'Masaje deportivo', group: 'mobility', keywords: ['descarga', 'recuperacion', 'osteopatia'], icon: IconMassage },
  { id: 'standing', name: 'Postura corporal', group: 'mobility', keywords: ['espalda sana', 'ergonomia', 'figura'], icon: PersonStanding },
  { id: 'circle', name: 'Centro / Core', group: 'mobility', keywords: ['circulo', 'equilibrio', 'control'], icon: CircleDot },

  // Preparación deportiva
  { id: 'trophy', name: 'Preparación deportiva', group: 'sport', keywords: ['trofeo', 'competicion', 'deporte'], icon: Trophy },
  { id: 'medal', name: 'Rendimiento', group: 'sport', keywords: ['medalla', 'marca', 'performance'], icon: Medal },
  { id: 'podium', name: 'Podio / Competición', group: 'sport', keywords: ['torneo', 'alto rendimiento', 'atleta'], icon: IconPodium },
  { id: 'olympics', name: 'Atletismo / Juegos', group: 'sport', keywords: ['olimpico', 'decatlon', 'pruebas'], icon: IconOlympics },
  { id: 'football', name: 'Balón de fútbol', group: 'sport', keywords: ['futbol', 'soccer', 'football'], icon: IconBallFootball },
  { id: 'soccer-field', name: 'Campo / Táctica', group: 'sport', keywords: ['futbol', 'entrenador', 'tactica'], icon: IconSoccerField },
  { id: 'padel', name: 'Pala de pádel', group: 'sport', keywords: ['padel', 'pala', 'raqueta'], icon: PadelRacket },
  { id: 'tennis', name: 'Raqueta de tenis', group: 'sport', keywords: ['tenis', 'raqueta', 'badminton', 'squash'], icon: TennisRacket },
  { id: 'tennis-ball', name: 'Pelota de tenis', group: 'sport', keywords: ['tenis', 'padel', 'pelota'], icon: IconBallTennis },
  { id: 'basketball', name: 'Baloncesto', group: 'sport', keywords: ['basket', 'basketball', 'balon'], icon: IconBallBasketball },
  { id: 'volleyball', name: 'Voleibol', group: 'sport', keywords: ['voley', 'voley playa', 'volleyball'], icon: IconBallVolleyball },
  { id: 'handball', name: 'Balonmano', group: 'sport', keywords: ['handball', 'lanzamiento'], icon: IconPlayHandball },
  { id: 'baseball', name: 'Béisbol', group: 'sport', keywords: ['baseball', 'softbol'], icon: IconBallBaseball },
  { id: 'rugby', name: 'Rugby / Fútbol americano', group: 'sport', keywords: ['rugby', 'americano', 'ovoloide'], icon: IconBallAmericanFootball },
  { id: 'ping-pong', name: 'Ping pong', group: 'sport', keywords: ['tenis de mesa', 'pala', 'table tennis'], icon: IconPingPong },
  { id: 'golf', name: 'Golf', group: 'sport', keywords: ['swing', 'hoyo', 'golf'], icon: IconGolf },
  { id: 'climbing', name: 'Escalada / Búlder', group: 'sport', keywords: ['mosqueton', 'rocodromo', 'climbing', 'alpinismo'], icon: Climbing },
  { id: 'surf', name: 'Surf / Paddle surf', group: 'sport', keywords: ['tabla', 'surf', 'kitesurf', 'windsurf'], icon: Surfboard },
  { id: 'ski', name: 'Esquí', group: 'sport', keywords: ['nieve', 'esqui', 'montaña', 'ski'], icon: IconSkiJumping },
  { id: 'snowboard', name: 'Snowboard', group: 'sport', keywords: ['nieve', 'tabla', 'invierno'], icon: IconSnowboarding },
  { id: 'skate', name: 'Skate', group: 'sport', keywords: ['monopatin', 'longboard', 'skateboarding'], icon: IconSkateboarding },
  { id: 'archery', name: 'Tiro con arco', group: 'sport', keywords: ['arco', 'flecha', 'archery'], icon: IconArcheryArrow },
  { id: 'scuba', name: 'Buceo / Apnea', group: 'sport', keywords: ['submarinismo', 'buceo', 'mar'], icon: IconScubaDiving },
  { id: 'sailing', name: 'Vela / Náutica', group: 'sport', keywords: ['barco', 'vela', 'regata'], icon: IconSailboat },
  { id: 'waterpolo', name: 'Waterpolo', group: 'sport', keywords: ['piscina', 'agua', 'equipo'], icon: IconWaterpolo },
  { id: 'bowling', name: 'Bolos', group: 'sport', keywords: ['bowling', 'precision'], icon: IconBallBowling },
  { id: 'cricket', name: 'Críquet / Hockey', group: 'sport', keywords: ['bate', 'stick', 'hockey'], icon: IconCricket },
  { id: 'equestrian', name: 'Equitación', group: 'sport', keywords: ['hipica', 'caballo', 'doma'], icon: IconHorse },
  { id: 'goal', name: 'Portería', group: 'sport', keywords: ['gol', 'portero', 'futbol'], icon: Goal },
  { id: 'target', name: 'Diana / Puntería', group: 'sport', keywords: ['precision', 'tiro', 'objetivo'], icon: Target },
  { id: 'whistle', name: 'Silbato / Dirección', group: 'sport', keywords: ['entrenador', 'arbitro', 'equipo', 'coaching'], icon: Whistle },

  // Danza y movimiento
  { id: 'dance', name: 'Danza', group: 'dance', keywords: ['baile', 'movimiento', 'expresion', 'coreografia'], icon: DancePose },
  { id: 'ballet', name: 'Ballet', group: 'dance', keywords: ['puntas', 'danza clasica', 'barra', 'zapatilla'], icon: BalletPointe },
  { id: 'urban-dance', name: 'Danza urbana', group: 'dance', keywords: ['hip hop', 'breakdance', 'street dance', 'boombox', 'reggaeton'], icon: UrbanDance },
  { id: 'contemporary-dance', name: 'Danza contemporánea', group: 'dance', keywords: ['contemporaneo', 'moderno', 'expresion corporal'], icon: ContemporaryDance },
  { id: 'flamenco', name: 'Flamenco', group: 'dance', keywords: ['abanico', 'sevillanas', 'baile español'], icon: FlamencoFan },
  { id: 'latin-dance', name: 'Baile latino', group: 'dance', keywords: ['salsa', 'bachata', 'tango', 'baile de salon'], icon: LatinDance },
  { id: 'aerial-dance', name: 'Danza aérea / Pole', group: 'dance', keywords: ['telas', 'aro', 'pole dance', 'acrobacia'], icon: AerialDance },
  { id: 'music', name: 'Ritmo musical', group: 'dance', keywords: ['zumba', 'baile fitness', 'musica', 'nota'], icon: Music2 },
  { id: 'headphones', name: 'Sesión con ritmo', group: 'dance', keywords: ['auriculares', 'freestyle', 'hip hop'], icon: IconHeadphones },
  { id: 'vinyl', name: 'Breakdance / Vinilo', group: 'dance', keywords: ['dj', 'urbano', 'funk', 'disco'], icon: IconVinyl },
  { id: 'waveform', name: 'Pulso / Ritmo', group: 'dance', keywords: ['onda', 'sonido', 'cadencia'], icon: AudioWaveform },

  // Entrenamiento exterior
  { id: 'trees', name: 'Parque / Arboleda', group: 'outdoor', keywords: ['parque', 'exterior', 'naturaleza', 'street workout'], icon: Trees },
  { id: 'group', name: 'Entreno en grupo', group: 'outdoor', keywords: ['grupo', 'bootcamp', 'comunidad', 'equipo'], icon: UsersRound },
  { id: 'mountain', name: 'Montaña', group: 'outdoor', keywords: ['alpinismo', 'altura', 'senderismo', 'trail'], icon: Mountain },
  { id: 'tent', name: 'Campamento / Bootcamp', group: 'outdoor', keywords: ['retiro', 'aventura', 'exterior'], icon: IconTent },
  { id: 'campfire', name: 'Retiro al aire libre', group: 'outdoor', keywords: ['naturaleza', 'campamento', 'exterior'], icon: IconCampfire },
  { id: 'compass', name: 'Orientación / Outdoor', group: 'outdoor', keywords: ['brujula', 'aventura', 'rutas', 'outdoor'], icon: IconCompass },
  { id: 'sun', name: 'Aire libre / Sol', group: 'outdoor', keywords: ['playa', 'verano', 'exterior'], icon: Sun },
  { id: 'wind', name: 'Viento / Exterior', group: 'outdoor', keywords: ['kitesurf', 'vela', 'aire'], icon: IconWind },
  { id: 'parachute', name: 'Deportes aéreos', group: 'outdoor', keywords: ['parapente', 'paracaidismo', 'aventura'], icon: IconParachute },

  // Bienestar aplicado
  { id: 'heart-pulse', name: 'Salud y bienestar', group: 'wellbeing', keywords: ['bienestar', 'salud', 'corazon', 'cardio'], icon: HeartPulse },
  { id: 'apple', name: 'Nutrición deportiva', group: 'wellbeing', keywords: ['manzana', 'dieta', 'nutricion', 'alimentacion'], icon: Apple },
  { id: 'salad', name: 'Plan nutricional', group: 'wellbeing', keywords: ['ensalada', 'comida saludable', 'dieta'], icon: IconSalad },
  { id: 'avocado', name: 'Alimentación saludable', group: 'wellbeing', keywords: ['aguacate', 'nutricion', 'habitos'], icon: IconAvocado },
  { id: 'calendar', name: 'Hábitos y planificación', group: 'wellbeing', keywords: ['calendario', 'rutina', 'constancia', 'habitos'], icon: CalendarCheck2 },
  { id: 'battery', name: 'Recuperación', group: 'wellbeing', keywords: ['energia', 'descanso', 'bateria', 'recovery'], icon: BatteryCharging },
  { id: 'heart-monitor', name: 'Control cardiovascular', group: 'wellbeing', keywords: ['pulsaciones', 'cardio', 'seguimiento'], icon: IconHeartRateMonitor },
  { id: 'heartbeat', name: 'Salud activa', group: 'wellbeing', keywords: ['latido', 'salud', 'senior', 'embarazo'], icon: IconHeartbeat },
  { id: 'brain', name: 'Mindfulness / Psicología', group: 'wellbeing', keywords: ['mente', 'concentracion', 'coaching mental', 'estres'], icon: IconBrain },
  { id: 'sleep', name: 'Sueño y descanso', group: 'wellbeing', keywords: ['dormir', 'descanso', 'higiene del sueño'], icon: IconMoonStars },
  { id: 'first-aid', name: 'Readaptación / Lesiones', group: 'wellbeing', keywords: ['botiquin', 'prevencion', 'lesion', 'rehabilitacion'], icon: IconFirstAidKit },
  { id: 'leaf', name: 'Bienestar natural', group: 'wellbeing', keywords: ['equilibrio', 'holistico', 'calma'], icon: IconLeaf },
  { id: 'stethoscope', name: 'Seguimiento de salud', group: 'wellbeing', keywords: ['medico', 'valoracion', 'salud'], icon: IconStethoscope },
  { id: 'sparkles', name: 'General', group: 'wellbeing', keywords: ['destellos', 'varios', 'otro'], icon: Sparkles },
]

const trainingIconsById = new Map<string, TrainingIconComponent>(
  trainingIconOptions.map(({ id, icon }) => [id, icon]),
)

function normalizeIconLookup(value: string): string {
  return value
    .trim()
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[-_]+/g, ' ')
    .replace(/\s+/g, ' ')
}

const normalizedOptionIcons: Record<string, TrainingIconComponent> = {
  // Fitness & strength
  musculacion: BicepsFlexed,
  strength: BicepsFlexed,
  'strength training': BicepsFlexed,
  hipertrofia: BicepsFlexed,
  'perdida de peso': Scale,
  'perdida peso': Scale,
  'perder peso': Scale,
  'weight loss': Scale,
  funcional: Kettlebell,
  functional: Kettlebell,
  'entrenamiento funcional': Kettlebell,
  'functional training': Kettlebell,
  kettlebell: Kettlebell,
  calistenia: GymnasticRings,
  calisthenics: GymnasticRings,
  dominadas: PullUpBar,
  'pull ups': PullUpBar,
  pullups: PullUpBar,
  'press de banca': BenchPress,
  'bench press': BenchPress,
  powerlifting: IconBarbell,
  halterofilia: IconBarbell,
  crossfit: IconJumpRope,
  hiit: IconFlame,
  gimnasia: IconGymnastics,

  // Martial arts
  'muay thai': MuayThai,
  boxeo: BoxingGlove,
  boxing: BoxingGlove,
  karate: IconKarate,
  'kung fu': KungFu,
  kungfu: KungFu,
  wushu: KungFu,
  judo: JudoGi,
  bjj: JudoGi,
  'jiu jitsu': JudoGi,
  'jiu jitsu brasileno': JudoGi,
  grappling: JudoGi,
  aikido: JudoGi,
  mma: MmaOctagon,
  'artes marciales mixtas': MmaOctagon,
  'mixed martial arts': MmaOctagon,
  kickboxing: Kickboxing,
  'kick boxing': Kickboxing,
  taekwondo: IconKarate,
  'tai chi': IconYinYang,
  taichi: IconYinYang,
  'defensa personal': Shield,
  'self defense': Shield,
  'krav maga': Shield,
  esgrima: Swords,
  fencing: Swords,
  fitboxing: PunchingBag,

  // Running & endurance
  running: IconRun,
  'running road': IconRun,
  sprint: IconRunSprint,
  velocidad: IconRunSprint,
  trail: IconTrekking,
  'trail running': IconTrekking,
  senderismo: IconTrekking,
  hiking: IconTrekking,
  ciclismo: Bike,
  cycling: Bike,
  natacion: IconSwimming,
  swimming: IconSwimming,
  remo: IconKayak,
  kayak: IconKayak,
  rowing: IconKayak,
  marcha: IconWalk,
  'marcha nordica': IconWalk,
  patinaje: IconRollerSkating,
  'patinaje sobre hielo': IconIceSkating,

  // Mobility & body
  yoga: IconYoga,
  pilates: IconExerciseBall,
  flexibilidad: IconStretching,
  flexibility: IconStretching,
  estiramientos: IconStretching,
  movilidad: IconStretching2,
  mobility: IconStretching2,
  postura: PersonStanding,
  fisioterapia: IconPhysiotherapist,
  readaptacion: IconPhysiotherapist,
  respiracion: IconLungs,
  breathwork: IconLungs,
  masaje: IconMassage,

  // Sports performance
  futbol: IconBallFootball,
  football: IconBallFootball,
  soccer: IconBallFootball,
  padel: PadelRacket,
  tenis: TennisRacket,
  tennis: TennisRacket,
  rendimiento: Medal,
  performance: Medal,
  baloncesto: IconBallBasketball,
  basketball: IconBallBasketball,
  voleibol: IconBallVolleyball,
  volleyball: IconBallVolleyball,
  balonmano: IconPlayHandball,
  handball: IconPlayHandball,
  beisbol: IconBallBaseball,
  baseball: IconBallBaseball,
  rugby: IconBallAmericanFootball,
  'ping pong': IconPingPong,
  'tenis de mesa': IconPingPong,
  golf: IconGolf,
  escalada: Climbing,
  climbing: Climbing,
  bulder: Climbing,
  surf: Surfboard,
  'paddle surf': Surfboard,
  esqui: IconSkiJumping,
  ski: IconSkiJumping,
  snowboard: IconSnowboarding,
  skate: IconSkateboarding,
  'tiro con arco': IconArcheryArrow,
  archery: IconArcheryArrow,
  buceo: IconScubaDiving,
  vela: IconSailboat,
  waterpolo: IconWaterpolo,
  bolos: IconBallBowling,
  equitacion: IconHorse,
  atletismo: IconOlympics,

  // Dance & movement
  'danza urbana': UrbanDance,
  'urban dance': UrbanDance,
  'hip hop': UrbanDance,
  breakdance: UrbanDance,
  ballet: BalletPointe,
  contemporaneo: ContemporaryDance,
  contemporary: ContemporaryDance,
  'danza contemporanea': ContemporaryDance,
  'contemporary dance': ContemporaryDance,
  flamenco: FlamencoFan,
  salsa: LatinDance,
  bachata: LatinDance,
  'baile latino': LatinDance,
  'latin dance': LatinDance,
  'danza aerea': AerialDance,
  'pole dance': AerialDance,
  zumba: Music2,

  // Outdoor
  parque: Trees,
  park: Trees,
  'entrenamiento en parque': Trees,
  'park training': Trees,
  outdoor: IconCompass,
  bootcamp: IconTent,
  'entreno en grupo': UsersRound,
  grupo: UsersRound,
  'group training': UsersRound,

  // Wellbeing
  nutricion: Apple,
  nutrition: Apple,
  'nutricion deportiva': Apple,
  'sports nutrition': Apple,
  dieta: IconSalad,
  habitos: CalendarCheck2,
  habits: CalendarCheck2,
  recuperacion: BatteryCharging,
  recovery: BatteryCharging,
  mindfulness: IconBrain,
  meditacion: IconBrain,
  sueno: IconMoonStars,
  descanso: IconMoonStars,
}

export function getCategoryIcon(categoryId: string, customIcon?: string | null): TrainingIconComponent {
  const custom = customIcon && trainingIconsById.get(customIcon)
  if (custom) return custom
  const normalized = normalizeIconLookup(categoryId)
  if (Object.hasOwn(categoryIcons, normalized)) return categoryIcons[normalized]
  return getTrainingIcon(categoryId)
}

export function getTrainingIcon(
  label: string,
  categoryId?: string,
  customIcon?: string | null,
  parentIcon?: string | null,
): TrainingIconComponent {
  const custom = customIcon && trainingIconsById.get(customIcon)
  if (custom) return custom
  const normalized = normalizeIconLookup(label)
  if (Object.hasOwn(normalizedOptionIcons, normalized)) return normalizedOptionIcons[normalized]
  return categoryId ? getCategoryIcon(categoryId, parentIcon) : Sparkles
}
