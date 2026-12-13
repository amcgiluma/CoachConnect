import { useState, type FormEvent } from 'react'
import {
  Check, ChevronDown, Compass, CreditCard, Dumbbell, Globe2, Languages, MapPin, Tag, Users,
} from 'lucide-react'
import { type Category } from '../data'
import type { LocationSuggestion } from '../lib/locationLookup'
import { PlaceField, PlaceMap } from './PlaceField'

export const COACH_LANGUAGE_OPTIONS = [
  { code: 'es', label: 'Español' }, { code: 'en', label: 'Inglés' },
  { code: 'fr', label: 'Francés' }, { code: 'de', label: 'Alemán' },
  { code: 'it', label: 'Italiano' }, { code: 'pt', label: 'Portugués' },
  { code: 'ca', label: 'Catalán' }, { code: 'eu', label: 'Euskera' },
  { code: 'gl', label: 'Gallego' },
] as const

const EXTRA_LANGUAGE_OPTIONS = COACH_LANGUAGE_OPTIONS.filter(
  (option) => !['es', 'en'].includes(option.code),
)

export const PRICE_SLIDER_MIN = 0
export const PRICE_SLIDER_MAX = 150
export const PRICE_SLIDER_STEP = 5

const PRICE_PRESETS: Array<{ label: string; min: number; max: number }> = [
  { label: 'Flexible', min: 0, max: PRICE_SLIDER_MAX },
  { label: 'Hasta 25 €', min: 0, max: 25 },
  { label: 'Hasta 35 €', min: 0, max: 35 },
  { label: 'Hasta 50 €', min: 0, max: 50 },
]

export function parsePriceBounds(search: URLSearchParams): { min?: number; max?: number } {
  const rawMin = search.get('min_price')
  const rawMax = search.get('max_price')
  let min = rawMin !== null && rawMin !== '' && Number.isFinite(Number(rawMin)) && Number(rawMin) > 0
    ? Number(rawMin)
    : undefined
  let max = rawMax !== null && rawMax !== '' && Number.isFinite(Number(rawMax)) && Number(rawMax) > 0
    ? Number(rawMax)
    : undefined
  if (max === undefined) {
    const rawBudget = search.get('budget') || ''
    const match = rawBudget.match(/\d+/)
    if (rawBudget.startsWith('Hasta') && match) {
      max = Number(match[0])
    }
  }
  if (min !== undefined && max !== undefined && min > max) {
    ;[min, max] = [max, min]
  }
  return { min, max }
}

export function formatPriceRangeLabel(min?: number, max?: number): string {
  const hasMin = typeof min === 'number' && min > PRICE_SLIDER_MIN
  const hasMax = typeof max === 'number' && max < PRICE_SLIDER_MAX
  if (hasMin && hasMax) return `${min} € – ${max} €`
  if (hasMax) return `Hasta ${max} €`
  if (hasMin) return `Desde ${min} €`
  return 'Flexible'
}

export function languageCodes(label: string | null) {
  if (!label || label === 'Me da igual') return []
  return [COACH_LANGUAGE_OPTIONS.find(option => option.label === label)?.code ?? label.trim().toLowerCase()]
}

export function OtherLanguage({ initial, onSelect }: { initial?: string; onSelect: (value: string) => void }) {
  const isExtraInitial = Boolean(initial && !['Español', 'Inglés', 'Me da igual'].includes(initial))
  const [open, setOpen] = useState(isExtraInitial)
  const [language, setLanguage] = useState(isExtraInitial ? initial || '' : '')

  return (
    <div className="more-languages-block">
      <button
        type="button"
        className={`option-card more-languages-trigger ${open ? 'is-open' : ''}`}
        aria-expanded={open}
        onClick={() => setOpen((current) => !current)}
      >
        <span className="option-icon" aria-hidden="true">
          <Languages />
        </span>
        <strong>Otros idiomas</strong>
        <ChevronDown className={`more-languages-chevron ${open ? 'is-rotated' : ''}`} aria-hidden="true" />
      </button>

      {open && (
        <div className="more-languages-panel">
          <div className="more-languages-chips" role="group" aria-label="Idiomas adicionales">
            {EXTRA_LANGUAGE_OPTIONS.map((option) => {
              const selected = language === option.label
              return (
                <button
                  key={option.code}
                  type="button"
                  className={`language-chip ${selected ? 'is-active' : ''}`}
                  aria-pressed={selected}
                  onClick={() => {
                    setLanguage(option.label)
                    onSelect(option.label)
                  }}
                >
                  {selected && <Check aria-hidden="true" />}
                  {option.label}
                </button>
              )
            })}
          </div>
          <form
            className="more-languages-custom"
            onSubmit={(event) => {
              event.preventDefault()
              if (language.trim()) onSelect(language.trim())
            }}
          >
            <label>
              <span>Idioma de entrenamiento</span>
              <input
                name="language"
                autoComplete="off"
                placeholder="Otro idioma (ej. neerlandés, árabe…)"
                maxLength={40}
                value={language}
                onChange={(event) => setLanguage(event.target.value)}
              />
            </label>
            <button className="button button-primary button-md" type="submit" disabled={!language.trim()}>
              Buscar
            </button>
          </form>
        </div>
      )}
    </div>
  )
}

export function SearchFilters({ search, catalog, area, apply }: {
  search: URLSearchParams; catalog: Category[]; area: LocationSuggestion | null
  apply: (next: URLSearchParams, place?: LocationSuggestion) => void
}) {
  const initialBounds = parsePriceBounds(search)
  const [category, setCategory] = useState(search.get('category') || 'fitness')
  const [discipline, setDiscipline] = useState(search.get('subcategory') || '')
  const [mode, setMode] = useState(search.get('mode') || (search.get('city')?.startsWith('Cualquier') ? 'Online' : ''))
  const [format, setFormat] = useState(
    search.get('format') === 'group' ? 'Grupal' : search.get('format') === 'individual' ? 'Individual' : search.get('format') || '',
  )
  const [minPrice, setMinPrice] = useState(
    Math.min(PRICE_SLIDER_MAX - PRICE_SLIDER_STEP, Math.max(PRICE_SLIDER_MIN, initialBounds.min ?? PRICE_SLIDER_MIN)),
  )
  const [maxPrice, setMaxPrice] = useState(
    Math.min(PRICE_SLIDER_MAX, Math.max(PRICE_SLIDER_STEP, initialBounds.max ?? PRICE_SLIDER_MAX)),
  )
  const [language, setLanguage] = useState(search.get('language') === 'Me da igual' ? '' : search.get('language') || '')
  const [place, setPlace] = useState(area ?? undefined)
  const [city, setCity] = useState(area?.label || (search.get('city')?.startsWith('Cualquier') ? '' : search.get('city') || ''))
  const [radius, setRadius] = useState(Math.min(200, Math.max(0, Number(search.get('radius')) || 0)))
  const examples = catalog.find(item => item.id === category)?.examples ?? []
  const knownLanguageLabels = new Set<string>(COACH_LANGUAGE_OPTIONS.map((item) => item.label))

  const hasCustomPrice = minPrice > PRICE_SLIDER_MIN || maxPrice < PRICE_SLIDER_MAX
  const priceLabel = formatPriceRangeLabel(minPrice, maxPrice)
  const minPercent = ((minPrice - PRICE_SLIDER_MIN) / (PRICE_SLIDER_MAX - PRICE_SLIDER_MIN)) * 100
  const maxPercent = ((maxPrice - PRICE_SLIDER_MIN) / (PRICE_SLIDER_MAX - PRICE_SLIDER_MIN)) * 100

  const submit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    const next = new URLSearchParams(search)
    const minStr = minPrice > PRICE_SLIDER_MIN ? String(minPrice) : ''
    const maxStr = maxPrice < PRICE_SLIDER_MAX ? String(maxPrice) : ''
    const budgetLabel =
      !minStr && maxStr && [25, 35, 50].includes(maxPrice)
        ? `Hasta ${maxPrice} €`
        : hasCustomPrice
          ? priceLabel
          : ''
    const filters = {
      category,
      subcategory: discipline,
      mode: ['Presencial', 'Online'].includes(mode) ? mode : '',
      format,
      budget: budgetLabel,
      min_price: minStr,
      max_price: maxStr,
      language: language.trim(),
      city: mode === 'Online' ? '' : place?.value || city.trim(),
      radius: place?.point && radius && mode !== 'Online' ? String(radius) : '',
    }
    for (const [key, value] of Object.entries(filters)) {
      if (value) next.set(key, value)
      else next.delete(key)
    }
    apply(next, mode === 'Online' ? undefined : place)
  }

  return (
    <form className="search-filters" aria-label="Filtros de búsqueda" onSubmit={submit}>
      <div className="search-filters-grid">
        <label className="sf-field">
          <span className="sf-label"><Dumbbell aria-hidden="true" /> Especialidad</span>
          <select value={category} onChange={event => { setCategory(event.target.value); setDiscipline('') }}>
            {catalog.map(item => <option key={item.id} value={item.id}>{item.label}</option>)}
          </select>
        </label>

        <label className={`sf-field ${discipline ? 'is-active' : ''}`}>
          <span className="sf-label"><Tag aria-hidden="true" /> Disciplina</span>
          <select value={discipline} onChange={event => setDiscipline(event.target.value)}>
            <option value="">Cualquiera</option>
            {discipline && !examples.includes(discipline) && <option>{discipline}</option>}
            {examples.map(item => <option key={item}>{item}</option>)}
          </select>
        </label>

        <label className={`sf-field ${mode ? 'is-active' : ''}`}>
          <span className="sf-label"><Globe2 aria-hidden="true" /> Modalidad</span>
          <select value={mode} onChange={event => setMode(event.target.value)}>
            <option value="">Cualquiera</option>
            <option value="Online">Online</option>
            <option value="Presencial">Presencial</option>
          </select>
        </label>

        <label className={`sf-field ${format ? 'is-active' : ''}`}>
          <span className="sf-label"><Users aria-hidden="true" /> Formato</span>
          <select name="format" value={format} onChange={event => setFormat(event.target.value)}>
            <option value="">Cualquiera</option>
            <option value="Individual">Individual</option>
            <option value="Grupal">Grupal</option>
          </select>
        </label>

        <label className={`sf-field ${language ? 'is-active' : ''}`}>
          <span className="sf-label"><Languages aria-hidden="true" /> Idioma de entrenamiento</span>
          <select name="language" value={language} onChange={event => setLanguage(event.target.value)}>
            <option value="">Cualquiera</option>
            {language && !knownLanguageLabels.has(language) && <option value={language}>{language}</option>}
            {COACH_LANGUAGE_OPTIONS.map((option) => (
              <option key={option.code} value={option.label}>{option.label}</option>
            ))}
          </select>
        </label>

        <div className={`sf-field sf-price-field ${hasCustomPrice ? 'is-active' : ''}`}>
          <div className="sf-price-head">
            <span className="sf-label">
              <CreditCard aria-hidden="true" /> Precio por sesión
            </span>
            <b className="sf-radius-pill">{priceLabel}</b>
          </div>
          <div className="sf-price-presets" role="group" aria-label="Rangos rápidos de precio">
            {PRICE_PRESETS.map((preset) => {
              const active = minPrice === preset.min && maxPrice === preset.max
              return (
                <button
                  key={preset.label}
                  type="button"
                  className={`sf-preset-chip ${active ? 'is-active' : ''}`}
                  aria-pressed={active}
                  onClick={() => {
                    setMinPrice(preset.min)
                    setMaxPrice(preset.max)
                  }}
                >
                  {preset.label}
                </button>
              )
            })}
          </div>
          <div className="sf-dual-range">
            <div className="sf-dual-range-track" aria-hidden="true">
              <div
                className="sf-dual-range-fill"
                style={{ left: `${minPercent}%`, width: `${Math.max(0, maxPercent - minPercent)}%` }}
              />
            </div>
            <input
              type="range"
              aria-label="Precio mínimo por sesión"
              min={PRICE_SLIDER_MIN}
              max={PRICE_SLIDER_MAX}
              step={PRICE_SLIDER_STEP}
              value={minPrice}
              onChange={(event) => {
                const value = Number(event.target.value)
                setMinPrice(Math.min(value, maxPrice - PRICE_SLIDER_STEP))
              }}
            />
            <input
              type="range"
              aria-label="Precio máximo por sesión"
              min={PRICE_SLIDER_MIN}
              max={PRICE_SLIDER_MAX}
              step={PRICE_SLIDER_STEP}
              value={maxPrice}
              onChange={(event) => {
                const value = Number(event.target.value)
                setMaxPrice(Math.max(value, minPrice + PRICE_SLIDER_STEP))
              }}
            />
          </div>
          <div className="sf-radius-scale" aria-hidden="true">
            <span>0 €</span>
            <span>50 €</span>
            <span>100 €</span>
            <span>150 €+</span>
          </div>
        </div>
      </div>

      {mode !== 'Online' && (
        <div className="search-filters-location">
          <div className="search-filters-location-row">
            <PlaceField
              label="Zona"
              value={city}
              onChange={(value, suggestion) => {
                setCity(value)
                setPlace(suggestion)
                if (!suggestion?.point) setRadius(0)
              }}
              hint={!place?.point ? 'Elige una sugerencia para ajustar el radio.' : undefined}
            />
            {place?.point && (
              <label className="sf-field sf-radius-field">
                <span className="sf-label">
                  <Compass aria-hidden="true" /> Radio de búsqueda
                  <b className="sf-radius-pill">{radius ? `${radius} km` : 'Sin límite'}</b>
                </span>
                <input
                  type="range"
                  min="0"
                  max="200"
                  step="1"
                  value={radius}
                  onChange={event => setRadius(Number(event.target.value))}
                />
                <span className="sf-radius-scale" aria-hidden="true">
                  <span>Sin límite</span>
                  <span>50 km</span>
                  <span>100 km</span>
                  <span>200 km</span>
                </span>
              </label>
            )}
          </div>
          {place?.point && (
            <PlaceMap point={place.point} radius={radius} onChange={point => setPlace({ ...place, point })} />
          )}
        </div>
      )}

      <div className="search-filters-footer">
        <span className="sf-summary-hint">
          <MapPin aria-hidden="true" /> {mode === 'Online' ? 'Resultados en modalidad online' : place?.label || city || 'Toda España'}
        </span>
        <button className="button button-primary button-md" type="submit">Aplicar filtros</button>
      </div>
    </form>
  )
}
