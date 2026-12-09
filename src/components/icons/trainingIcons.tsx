import { getCatalogIcon, iconCatalogById, normalizeIconSearch, type CatalogIcon } from './iconCatalog'

const categoryIcons: Record<string, string> = {
  fitness: 'dumbbell',
  martial: 'martial-belt',
  running: 'route',
  mobility: 'yoga-mat',
  sport: 'trophy',
  dance: 'dance',
  outdoor: 'mountain',
  wellbeing: 'heart-pulse',
}

function normalizeIconLookup(value: string): string {
  return normalizeIconSearch(value)
    .replace(/[-_]+/g, ' ')
    .replace(/\s+/g, ' ')
}

const normalizedOptionIcons: Record<string, string> = {
  // Fitness & strength
  musculacion: 'strength',
  strength: 'strength',
  'strength training': 'strength',
  hipertrofia: 'strength',
  'perdida de peso': 'scale',
  'perdida peso': 'scale',
  'perder peso': 'scale',
  'weight loss': 'scale',
  funcional: 'kettlebell',
  functional: 'kettlebell',
  'entrenamiento funcional': 'kettlebell',
  'functional training': 'kettlebell',
  kettlebell: 'kettlebell',
  calistenia: 'calisthenics',
  calisthenics: 'calisthenics',
  dominadas: 'pull-ups',
  'pull ups': 'pull-ups',
  pullups: 'pull-ups',
  'press de banca': 'bench-press',
  'bench press': 'bench-press',
  powerlifting: 'barbell',
  halterofilia: 'barbell',
  crossfit: 'jump-rope',
  hiit: 'flame',
  gimnasia: 'gymnastics',

  // Martial arts
  'muay thai': 'muay-thai',
  boxeo: 'boxing',
  boxing: 'boxing',
  karate: 'karate',
  'kung fu': 'kung-fu',
  kungfu: 'kung-fu',
  wushu: 'kung-fu',
  judo: 'judo',
  bjj: 'judo',
  'jiu jitsu': 'judo',
  'jiu jitsu brasileno': 'judo',
  grappling: 'judo',
  aikido: 'judo',
  mma: 'mma',
  'artes marciales mixtas': 'mma',
  'mixed martial arts': 'mma',
  kickboxing: 'kickboxing',
  'kick boxing': 'kickboxing',
  taekwondo: 'karate',
  'tai chi': 'tai-chi',
  taichi: 'tai-chi',
  'defensa personal': 'self-defense',
  'self defense': 'self-defense',
  'krav maga': 'self-defense',
  esgrima: 'swords',
  fencing: 'swords',
  fitboxing: 'punching-bag',

  // Running & endurance
  running: 'run',
  'running road': 'run',
  sprint: 'sprint',
  velocidad: 'sprint',
  trail: 'trail',
  'trail running': 'trail',
  senderismo: 'trail',
  hiking: 'trail',
  ciclismo: 'bike',
  cycling: 'bike',
  natacion: 'swimming',
  swimming: 'swimming',
  remo: 'kayak',
  kayak: 'kayak',
  rowing: 'kayak',
  marcha: 'walk',
  'marcha nordica': 'walk',
  patinaje: 'roller-skating',
  'patinaje sobre hielo': 'ice-skating',

  // Mobility & body
  yoga: 'yoga',
  pilates: 'pilates',
  flexibilidad: 'stretch',
  flexibility: 'stretch',
  estiramientos: 'stretch',
  movilidad: 'rotation',
  mobility: 'rotation',
  postura: 'standing',
  fisioterapia: 'physiotherapy',
  readaptacion: 'physiotherapy',
  respiracion: 'breathing',
  breathwork: 'breathing',
  masaje: 'massage',

  // Sports performance
  futbol: 'football',
  football: 'football',
  soccer: 'football',
  padel: 'padel',
  tenis: 'tennis',
  tennis: 'tennis',
  rendimiento: 'medal',
  performance: 'medal',
  baloncesto: 'basketball',
  basketball: 'basketball',
  voleibol: 'volleyball',
  volleyball: 'volleyball',
  balonmano: 'handball',
  handball: 'handball',
  beisbol: 'baseball',
  baseball: 'baseball',
  rugby: 'rugby',
  'ping pong': 'ping-pong',
  'tenis de mesa': 'ping-pong',
  golf: 'golf',
  escalada: 'climbing',
  climbing: 'climbing',
  bulder: 'climbing',
  surf: 'surf',
  'paddle surf': 'surf',
  esqui: 'ski',
  ski: 'ski',
  snowboard: 'snowboard',
  skate: 'skate',
  'tiro con arco': 'archery',
  archery: 'archery',
  buceo: 'scuba',
  vela: 'sailing',
  waterpolo: 'waterpolo',
  bolos: 'bowling',
  equitacion: 'equestrian',
  atletismo: 'olympics',

  // Dance & movement
  'danza urbana': 'urban-dance',
  'urban dance': 'urban-dance',
  'hip hop': 'urban-dance',
  breakdance: 'urban-dance',
  ballet: 'ballet',
  contemporaneo: 'contemporary-dance',
  contemporary: 'contemporary-dance',
  'danza contemporanea': 'contemporary-dance',
  'contemporary dance': 'contemporary-dance',
  flamenco: 'flamenco',
  salsa: 'latin-dance',
  bachata: 'latin-dance',
  'baile latino': 'latin-dance',
  'latin dance': 'latin-dance',
  'danza aerea': 'aerial-dance',
  'pole dance': 'aerial-dance',
  zumba: 'music',

  // Outdoor
  parque: 'trees',
  park: 'trees',
  'entrenamiento en parque': 'trees',
  'park training': 'trees',
  outdoor: 'orientation',
  bootcamp: 'tent',
  'entreno en grupo': 'group',
  grupo: 'group',
  'group training': 'group',

  // Wellbeing
  nutricion: 'apple',
  nutrition: 'apple',
  'nutricion deportiva': 'apple',
  'sports nutrition': 'apple',
  dieta: 'salad',
  habitos: 'calendar',
  habits: 'calendar',
  recuperacion: 'battery',
  recovery: 'battery',
  mindfulness: 'brain',
  meditacion: 'brain',
  sueno: 'sleep',
  descanso: 'sleep',
}

export function getCategoryIcon(categoryId: string, customIcon?: string | null): CatalogIcon {
  const normalized = normalizeIconLookup(categoryId)
  const automatic = Object.hasOwn(categoryIcons, normalized) ? categoryIcons[normalized] : getDisciplineIconKey(normalized)
  const selected = customIcon && iconCatalogById.get(customIcon)
  return selected ? selected.icon : getCatalogIcon(automatic)
}

function getDisciplineIconKey(normalized: string): string | undefined {
  return Object.hasOwn(normalizedOptionIcons, normalized) ? normalizedOptionIcons[normalized] : undefined
}

export function getTrainingIcon(
  label: string,
  categoryId?: string,
  customIcon?: string | null,
  parentIcon?: string | null,
): CatalogIcon {
  const custom = customIcon && iconCatalogById.get(customIcon)
  if (custom) return custom.icon
  const key = getDisciplineIconKey(normalizeIconLookup(label))
  if (key) return getCatalogIcon(key)
  return categoryId ? getCategoryIcon(categoryId, parentIcon) : getCatalogIcon()
}
