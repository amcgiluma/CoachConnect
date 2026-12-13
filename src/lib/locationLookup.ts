import { useEffect, useRef, useState } from 'react'
import type { SearchPayload } from './publicCache'

type PhotonFeature = {
  geometry?: { coordinates?: [number, number] }
  properties: {
    street?: string
    housenumber?: string
    district?: string
    osm_type?: string
    osm_id?: number
    name?: string
    city?: string
    county?: string
    state?: string
    postcode?: string
    countrycode?: string
    type?: string
    osm_key?: string
  }
}
export type LocationSuggestion = {
  lookup?: { id: string; type: string; q: string }
  point?: SearchPayload['near']
  id: string
  label: string
  name: string
  detail: string
  value: string
}

export function toLocationSuggestions(features: PhotonFeature[], allowStreets = true, exact = false): LocationSuggestion[] {
  const seen = new Set<string>()
  return features.flatMap((feature, index) => {
    const properties = feature.properties
    const street = properties.osm_key === 'highway' || properties.type === 'street'
    const address = [properties.street, properties.housenumber].filter(Boolean).join(' ')
    const name = (exact && address
      ? [properties.name !== properties.street ? properties.name : '', address].filter(Boolean).join(', ')
      : properties.name || properties.street)?.trim()
    if (street && (!allowStreets || !properties.city)) return []
    const coords = feature.geometry?.coordinates
    const point = coords && Number.isFinite(coords[0]) && Number.isFinite(coords[1]) &&
      (exact || street || properties.type === 'district' || properties.type === 'city' || properties.type === 'locality' || (properties.city && properties.city !== name))
      ? { latitude: Number(coords[1].toFixed(exact ? 6 : 3)), longitude: Number(coords[0].toFixed(exact ? 6 : 3)) } : undefined
    if (!name || properties.countrycode?.toUpperCase() !== 'ES' || (!exact && !street && !['place', 'boundary'].includes(properties.osm_key || ''))) return []
    const detailParts = [properties.city, properties.district, properties.postcode, properties.county, properties.state]
      .map((part) => part?.trim())
      .filter((part): part is string => Boolean(part) && part?.toLocaleLowerCase('es') !== name.toLocaleLowerCase('es'))
      .filter((part, partIndex, parts) => parts.findIndex((candidate) => candidate.toLocaleLowerCase('es') === part.toLocaleLowerCase('es')) === partIndex)
    const detail = detailParts.join(', ')
    const label = detail ? `${name}, ${detail}` : name
    if (seen.has(label.toLocaleLowerCase('es'))) return []
    seen.add(label.toLocaleLowerCase('es'))
    return [
      {
        id: `${properties.osm_type || 'place'}-${properties.osm_id || index}`,
        label,
        name,
        point,
        detail: detail || 'España',
        value: properties.city?.trim() || name,
      },
    ]
  })
}

type StreetCandidate = {
  id: string; type: string; address: string; muni?: string; province?: string; lat: number; lng: number
}
const cartoBase = 'https://www.cartociudad.es/geocoder/api/geocoder/'
async function cartoSuggestions(query: string, allowStreets: boolean, signal: AbortSignal): Promise<LocationSuggestion[]> {
  const response = await fetch(cartoBase + 'candidates?' + new URLSearchParams({ q: query, limit: '8' }), { signal })
  if (!response.ok) throw new Error('No se pudo consultar CartoCiudad')
  const rows: StreetCandidate[] = await response.json()
  const results = new Map<string, LocationSuggestion>()
  for (const row of rows) {
    if (!row.address || !row.muni || !row.id) continue
    const name = row.address.split(',')[0].replace(/ S-N$/, '').trim()
    const area = name.toLocaleLowerCase('es') !== row.muni.toLocaleLowerCase('es')
    if (!allowStreets && area) continue
    const detail = area ? row.muni : row.province || 'España'
    const label = name === detail ? name : name + ', ' + detail
    if (results.has(label)) continue
    results.set(label, {
      id: row.type + '-' + row.id, name, label, detail, value: row.muni,
      lookup: allowStreets ? { id: row.id, type: row.type, q: row.address } : undefined,
    })
  }
  return [...results.values()].slice(0, 5)
}

export function useLocationLookup(locationValue: string, acceptedLabel?: string, allowStreets = true, exact = false) {
  const [suggestions, setSuggestions] = useState<LocationSuggestion[]>([])
  const [lookupState, setLookupState] = useState<'idle' | 'loading' | 'ready' | 'empty' | 'error'>('idle')
  const selection = useRef<AbortController>()
  const [retryToken, setRetryToken] = useState(0)

  useEffect(() => {
    selection.current?.abort()
    const query = locationValue.trim()
    if (acceptedLabel === query || query.length < 3) {
      setSuggestions([])
      setLookupState(acceptedLabel === query && query ? 'ready' : 'idle')
      return
    }
    setSuggestions([])
    const controller = new AbortController()
    const timeout = window.setTimeout(async () => {
      setLookupState('loading')
      try {
        const url = new URL('https://photon.komoot.io/api/')
        url.searchParams.set('q', query)
        url.searchParams.set('limit', '6')
        url.searchParams.set('countrycode', 'ES')
        if (!/^\d/.test(query)) {
          if (exact) for (const layer of ['house', 'other']) url.searchParams.append('layer', layer)
          if (allowStreets) url.searchParams.append('layer', 'street')
          for (const layer of ['city', 'locality', 'district', 'county', 'state']) url.searchParams.append('layer', layer)
        }
        let nextSuggestions: LocationSuggestion[] = []
        try {
          const response = await fetch(url, { signal: AbortSignal.any([controller.signal, AbortSignal.timeout(3500)]) })
          if (response.ok) {
            const data = (await response.json()) as { features?: PhotonFeature[] }
            nextSuggestions = toLocationSuggestions(data.features || [], allowStreets, exact).slice(0, 5)
          }
        } catch { controller.signal.throwIfAborted() }
        if (!nextSuggestions.length) {
          nextSuggestions = await cartoSuggestions(query, allowStreets, AbortSignal.any([controller.signal, AbortSignal.timeout(6000)]))
        }
        controller.signal.throwIfAborted()
        setSuggestions(nextSuggestions)
        setLookupState(nextSuggestions.length ? 'ready' : 'empty')
      } catch (error) {
        if ((error as Error).name !== 'AbortError') {
          setSuggestions([])
          setLookupState('error')
        }
      }
    }, 400)
    return () => { window.clearTimeout(timeout); controller.abort(); selection.current?.abort() }
  }, [acceptedLabel, locationValue, retryToken, allowStreets, exact])

  const choose = async (item: LocationSuggestion, accept: (place: LocationSuggestion) => void) => {
    if (!item.lookup) return accept(item)
    selection.current?.abort()
    const controller = new AbortController()
    selection.current = controller
    setLookupState('loading')
    setSuggestions([])
    try {
      const response = await fetch(cartoBase + 'find?' + new URLSearchParams(item.lookup), {
        signal: AbortSignal.any([controller.signal, AbortSignal.timeout(6000)]),
      })
      if (!response.ok) throw new Error('No se pudo localizar la zona')
      const { lat, lng } = await response.json() as StreetCandidate
      if (!Number.isFinite(lat) || !Number.isFinite(lng) || !lat) throw new Error('Zona sin coordenadas')
      if (!controller.signal.aborted) accept({ ...item, lookup: undefined, point: {
        latitude: Number(lat.toFixed(exact ? 6 : 3)), longitude: Number(lng.toFixed(exact ? 6 : 3)),
      } })
    } catch { if (!controller.signal.aborted) setLookupState('error') }
  }
  return { choose, suggestions, lookupState, retry: () => setRetryToken((value) => value + 1), clearSuggestions: () => setSuggestions([]), setLookupState }
}

export function readArea(raw?: string | null): LocationSuggestion | null {
  if (!raw) return null
  try {
    const place = JSON.parse(raw)
    return typeof place?.label === 'string' && Number.isFinite(place.point?.latitude) && Number.isFinite(place.point?.longitude) ? place : null
  } catch { return null }
}
