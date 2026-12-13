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
  const [category, setCategory] = useState(search.get('category') || 'fitness')
  const [discipline, setDiscipline] = useState(search.get('subcategory') || '')
  const [mode, setMode] = useState(search.get('mode') || (search.get('city')?.startsWith('Cualquier') ? 'Online' : ''))
  const [format, setFormat] = useState(
    search.get('format') === 'group' ? 'Grupal' : search.get('format') === 'individual' ? 'Individual' : search.get('format') || '',
  )
  const [budget, setBudget] = useState(search.get('budget') || '')
  const [language, setLanguage] = useState(search.get('language') === 'Me da igual' ? '' : search.get('language') || '')
  const [place, setPlace] = useState(area ?? undefined)
  const [city, setCity] = useState(area?.label || (search.get('city')?.startsWith('Cualquier') ? '' : search.get('city') || ''))
  const [radius, setRadius] = useState(Math.min(200, Math.max(0, Number(search.get('radius')) || 0)))
  const examples = catalog.find(item => item.id === category)?.examples ?? []
  const knownLanguageLabels = new Set<string>(COACH_LANGUAGE_OPTIONS.map((item) => item.label))

  const submit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    const next = new URLSearchParams(search)
    const filters = {
      category,
      subcategory: discipline,
      mode: ['Presencial', 'Online'].includes(mode) ? mode : '',
      format,
      budget,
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

        <label className={`sf-field ${budget ? 'is-active' : ''}`}>
          <span className="sf-label"><CreditCard aria-hidden="true" /> Precio por sesión</span>
          <select name="budget" value={budget} onChange={event => setBudget(event.target.value)}>
            <option value="">Flexible</option>
            <option value="Hasta 25 €">Hasta 25 €</option>
            <option value="Hasta 35 €">Hasta 35 €</option>
            <option value="Hasta 50 €">Hasta 50 €</option>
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
