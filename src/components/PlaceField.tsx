import { lazy, Suspense, useId, useState } from 'react'
import { useLocationLookup, type LocationSuggestion } from '../lib/locationLookup'

export type Point = { latitude: number; longitude: number }
export type Venue = { address: string; point?: Point | null }
const LocationMap = lazy(() => import('./LocationMap'))

export function PlaceMap({ point, onChange, radius }: {
  point: Point; onChange?: (point: Point) => void; radius?: number
}) {
  return <Suspense fallback={<p>Cargando mapa…</p>}>
    <LocationMap point={point} onChange={onChange} radius={radius} />
  </Suspense>
}

export function PlaceField({ label, name, value, onChange, exact = false, hint, error, required }: {
  label: string; name?: string; value: string; exact?: boolean; hint?: string; error?: string; required?: boolean
  onChange: (value: string, place?: LocationSuggestion) => void
}) {
  const id = useId()
  const [selected, setSelected] = useState(value)
  const { suggestions, lookupState, choose, retry } = useLocationLookup(value, selected, true, exact)
  const [index, setIndex] = useState(-1)
  const accept = (item: LocationSuggestion) => void choose(item, place => {
    const next = exact ? place.name : place.name === place.value ? place.name : place.name + ', ' + place.value
    setSelected(next)
    onChange(next, place)
    setIndex(-1)
  })
  return <div className="place-field wizard-field">
    <label htmlFor={id}>{label}</label>
    <input id={id} autoComplete="off" name={name || id} value={value} required={required}
      maxLength={exact ? 240 : 120} minLength={exact ? 3 : 2}
      role="combobox" aria-controls={id + '-places'} aria-expanded={suggestions.length > 0}
      aria-autocomplete="list" aria-activedescendant={suggestions[index] ? id + '-' + index : undefined}
      aria-describedby={id + '-hint'} aria-invalid={Boolean(error)}
      onChange={e => { setSelected(''); setIndex(-1); onChange(e.target.value) }}
      onKeyDown={e => {
        if (e.key === 'Escape') { setSelected(value); setIndex(-1) }
        if (!suggestions.length) return
        if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
          e.preventDefault()
          setIndex(i => e.key === 'ArrowDown' ? (i + 1) % suggestions.length : i <= 0 ? suggestions.length - 1 : i - 1)
        } else if (e.key === 'Enter' && suggestions[index]) {
          e.preventDefault()
          accept(suggestions[index])
        }
      }} />
    <div role="listbox" id={id + '-places'} aria-label="Lugares sugeridos">
      {suggestions.map((place, i) => <button key={place.id} type="button" id={id + '-' + i}
        role="option" aria-selected={i === index} onClick={() => accept(place)}>{place.label}</button>)}
    </div>
    <small id={id + '-hint'} aria-live="polite" className={error ? 'field-error-text' : ''}>
      {error || (lookupState === 'loading' ? 'Buscando…' : lookupState === 'error'
        ? <>Puedes escribir el lugar a mano. <button type="button" className="text-button visible-text-button" onClick={retry}>Reintentar</button></>
        : lookupState === 'empty' ? 'Sin coincidencias. Puedes escribir el lugar a mano.' : hint)}
    </small>
  </div>
}
