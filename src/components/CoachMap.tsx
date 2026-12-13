import { useEffect, useMemo, useRef, useState } from 'react'
import * as maplibregl from 'maplibre-gl'
import 'maplibre-gl/dist/maplibre-gl.css'
import { euroPrice, type Coach } from '../data'
import { createGeoJsonCircle, ensureMapLibreWorker, getCartoVectorStyleUrl, supportsWebGL } from '../lib/mapConfig'

const SPAIN_CENTER: [number, number] = [-3.7, 40.2]

const spanishCityCoordinates: Record<string, [number, number]> = {
  madrid: [40.4168, -3.7038],
  barcelona: [41.3874, 2.1686],
  valencia: [39.4699, -0.3763],
  sevilla: [37.3891, -5.9845],
  zaragoza: [41.6488, -0.8891],
  malaga: [36.7213, -4.4214],
  murcia: [37.9922, -1.1307],
  palma: [39.5696, 2.6502],
  'palma de mallorca': [39.5696, 2.6502],
  'las palmas': [28.1235, -15.4363],
  'las palmas de gran canaria': [28.1235, -15.4363],
  bilbao: [43.263, -2.935],
  alicante: [38.3452, -0.481],
  cordoba: [37.8882, -4.7794],
  valladolid: [41.6523, -4.7245],
  vigo: [42.2406, -8.7207],
  gijon: [43.5322, -5.6611],
  vitoria: [42.8467, -2.6716],
  'vitoria-gasteiz': [42.8467, -2.6716],
  'a coruna': [43.3623, -8.4115],
  'la coruna': [43.3623, -8.4115],
  granada: [37.1773, -3.5986],
  elche: [38.2699, -0.7126],
  oviedo: [43.3619, -5.8494],
  'santa cruz de tenerife': [28.4636, -16.2518],
  pamplona: [42.8125, -1.6458],
  almeria: [36.834, -2.4637],
  'san sebastian': [43.3183, -1.9812],
  donostia: [43.3183, -1.9812],
  burgos: [42.3439, -3.6969],
  santander: [43.4623, -3.8099],
  castellon: [39.9864, -0.0513],
  'castellon de la plana': [39.9864, -0.0513],
  albacete: [38.9943, -1.8585],
  salamanca: [40.9701, -5.6635],
  logrono: [42.4627, -2.445],
  badajoz: [38.8794, -6.9707],
  huelva: [37.2614, -6.9447],
  lleida: [41.6176, 0.62],
  tarragona: [41.1189, 1.2445],
  leon: [42.5987, -5.5671],
  cadiz: [36.5271, -6.2886],
  jaen: [37.7796, -3.7849],
  ourense: [42.3358, -7.8639],
  girona: [41.9794, 2.8214],
  lugo: [43.0097, -7.5568],
  caceres: [39.4753, -6.3724],
  toledo: [39.8628, -4.0273],
  pontevedra: [42.431, -8.6444],
  palencia: [42.0096, -4.5288],
  'ciudad real': [38.9848, -3.9274],
  guadalajara: [40.6337, -3.1674],
  zamora: [41.5035, -5.7468],
  avila: [40.6567, -4.6812],
  cuenca: [40.0704, -2.1374],
  huesca: [42.1401, -0.4089],
  segovia: [40.9429, -4.1088],
  soria: [41.7665, -2.479],
  teruel: [40.3456, -1.1065],
  ceuta: [35.8894, -5.3213],
  melilla: [35.2923, -2.9381],
  marbella: [36.5099, -4.8862],
  jerez: [36.685, -6.1261],
  'jerez de la frontera': [36.685, -6.1261],
  cartagena: [37.6257, -0.9966],
  'santiago de compostela': [42.8782, -8.5448],
  fuengirola: [36.5396, -4.6247],
  torremolinos: [36.6203, -4.4998],
  benalmadena: [36.5988, -4.5168],
  mijas: [36.5959, -4.637],
  estepona: [36.4267, -5.1459],
  'alcala de henares': [40.482, -3.36],
  mostoles: [40.3223, -3.865],
  getafe: [40.3083, -3.7327],
  leganes: [40.3272, -3.7635],
  fuenlabrada: [40.2842, -3.7942],
  alcorcon: [40.3458, -3.8249],
  hospitalet: [41.3597, 2.1003],
  badalona: [41.45, 2.2474],
  sabadell: [41.5433, 2.1094],
  terrassa: [41.5632, 2.0089],
}

const geocodeCache = new Map<string, [number, number] | null>()

const normalizeCityKey = (raw: string) =>
  raw
    .trim()
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/\s+/g, ' ')

export function lookupCityCoordinates(city?: string | null): [number, number] | null {
  if (!city) return null
  const normalized = normalizeCityKey(city)
  if (!normalized || normalized === 'online' || normalized.startsWith('cualquier')) return null
  if (spanishCityCoordinates[normalized]) return spanishCityCoordinates[normalized]
  const parts = normalized.split(/[,/·-]+/).map((part) => part.trim()).filter(Boolean)
  for (const part of parts) {
    if (spanishCityCoordinates[part]) return spanishCityCoordinates[part]
  }
  return null
}

const SEARCH_RADIUS_SOURCE = 'cc-search-radius'
const SEARCH_RADIUS_FILL = 'cc-search-radius-fill'
const SEARCH_RADIUS_LINE = 'cc-search-radius-line'

function updateSearchRadius(map: maplibregl.Map, near?: Coach['area'], radius?: number) {
  if (!map.isStyleLoaded()) return
  const data: GeoJSON.FeatureCollection =
    near && radius && radius > 0
      ? { type: 'FeatureCollection', features: [createGeoJsonCircle(near.latitude, near.longitude, radius)] }
      : { type: 'FeatureCollection', features: [] }
  const source = map.getSource(SEARCH_RADIUS_SOURCE) as maplibregl.GeoJSONSource | undefined
  if (source) {
    source.setData(data)
    return
  }
  map.addSource(SEARCH_RADIUS_SOURCE, { type: 'geojson', data })
  map.addLayer({
    id: SEARCH_RADIUS_FILL,
    type: 'fill',
    source: SEARCH_RADIUS_SOURCE,
    paint: { 'fill-color': '#22c55e', 'fill-opacity': 0.12 },
  })
  map.addLayer({
    id: SEARCH_RADIUS_LINE,
    type: 'line',
    source: SEARCH_RADIUS_SOURCE,
    paint: { 'line-color': '#15803d', 'line-width': 2 },
  })
}

export function CoachMap({ coaches, near, radius, onCoach }: { radius?: number; near?: Coach['area']; coaches: Coach[]; onCoach: (coach: Coach) => void }) {
  const [geocoded, setGeocoded] = useState<Record<string, [number, number] | null>>({})
  const [fallback, setFallback] = useState(false)
  const containerRef = useRef<HTMLDivElement | null>(null)
  const mapRef = useRef<maplibregl.Map | null>(null)
  const markersRef = useRef<maplibregl.Marker[]>([])
  const onCoachRef = useRef(onCoach)
  onCoachRef.current = onCoach

  const unknownCities = useMemo(() => {
    if (near) return []
    const missing = new Set<string>()
    for (const coach of coaches) {
      if (!coach.city) continue
      const key = normalizeCityKey(coach.city)
      if (!key || key === 'online' || key.startsWith('cualquier')) continue
      if (lookupCityCoordinates(coach.city)) continue
      if (geocodeCache.has(key) || key in geocoded) continue
      missing.add(coach.city.trim())
    }
    return [...missing]
  }, [coaches, geocoded, near])

  useEffect(() => {
    if (!unknownCities.length) return
    const controller = new AbortController()
    Promise.all(
      unknownCities.map(async (rawCity) => {
        const key = normalizeCityKey(rawCity)
        try {
          const response = await fetch(
            `https://photon.komoot.io/api/?q=${encodeURIComponent(`${rawCity}, España`)}&limit=1&lang=es`,
            { signal: controller.signal },
          )
          if (!response.ok) return [key, null] as const
          const data = (await response.json()) as { features?: Array<{ geometry?: { coordinates?: [number, number] } }> }
          const coords = data.features?.[0]?.geometry?.coordinates
          const point: [number, number] | null = coords && coords.length >= 2 ? [coords[1], coords[0]] : null
          geocodeCache.set(key, point)
          return [key, point] as const
        } catch {
          return [key, null] as const
        }
      }),
    ).then((entries) => {
      if (controller.signal.aborted) return
      setGeocoded((current) => {
        const next = { ...current }
        for (const [key, point] of entries) next[key] = point
        return next
      })
    })
    return () => controller.abort()
  }, [unknownCities])

  const markers = useMemo(() => {
    const cityCounts = new Map<string, number>()
    return coaches
      .map((coach) => {
        if (coach.area && coach.mode !== 'online') return { coach, position: [coach.area.latitude, coach.area.longitude] as [number, number] }
        if (near) return null
        const key = coach.city ? normalizeCityKey(coach.city) : ''
        const base = lookupCityCoordinates(coach.city) ?? (key ? geocodeCache.get(key) ?? geocoded[key] ?? null : null)
        if (!base) return null
        const seen = cityCounts.get(key) ?? 0
        cityCounts.set(key, seen + 1)
        const angle = seen * 2.39996
        const offset = seen === 0 ? 0 : 0.008 * Math.sqrt(seen)
        const position: [number, number] = [base[0] + Math.sin(angle) * offset, base[1] + Math.cos(angle) * offset]
        return { coach, position }
      })
      .filter((item): item is { coach: Coach; position: [number, number] } => item !== null)
  }, [coaches, geocoded, near])

  const positions = useMemo(() => {
    const points = markers.map(item => item.position)
    if (near) points.unshift([near.latitude, near.longitude])
    return points
  }, [markers, near])

  useEffect(() => {
    const container = containerRef.current
    if (!container) return
    if (!supportsWebGL()) {
      setFallback(true)
      return
    }

    let map: maplibregl.Map
    try {
      ensureMapLibreWorker()
      map = new maplibregl.Map({
        container,
        style: getCartoVectorStyleUrl(),
        center: SPAIN_CENTER,
        zoom: 5.5,
        attributionControl: { compact: true },
      })
    } catch {
      setFallback(true)
      return
    }
    map.addControl(new maplibregl.NavigationControl({ showCompass: false }), 'top-right')
    map.on('load', () => map.resize())
    mapRef.current = map

    const resizeObserver = typeof ResizeObserver !== 'undefined'
      ? new ResizeObserver(() => map.resize())
      : null
    resizeObserver?.observe(container)

    return () => {
      resizeObserver?.disconnect()
      for (const marker of markersRef.current) marker.remove()
      markersRef.current = []
      map.remove()
      mapRef.current = null
    }
  }, [])

  useEffect(() => {
    const map = mapRef.current
    if (!map) return

    const sync = () => {
      updateSearchRadius(map, near, radius)

      for (const marker of markersRef.current) marker.remove()
      markersRef.current = []

      if (near) {
        const originEl = document.createElement('div')
        originEl.className = 'cc-search-origin-dot'
        originEl.title = 'Zona de búsqueda'
        const originPopup = new maplibregl.Popup({ offset: 12 }).setText('Zona de búsqueda')
        const originMarker = new maplibregl.Marker({ element: originEl, anchor: 'center' })
          .setLngLat([near.longitude, near.latitude])
          .setPopup(originPopup)
          .addTo(map)
        markersRef.current.push(originMarker)
      }

      for (const { coach, position } of markers) {
        const markerEl = document.createElement('button')
        markerEl.type = 'button'
        markerEl.className = 'cc-coach-map-dot'
        markerEl.setAttribute('aria-label', `${coach.training?.name || coach.specialty} · ${coach.name}`)

        const popupContent = document.createElement('button')
        popupContent.type = 'button'
        popupContent.className = 'map-popup'
        const strong = document.createElement('strong')
        strong.textContent = coach.training?.name || coach.specialty
        const span = document.createElement('span')
        const pricePart = coach.training
          ? ` · ${euroPrice.format(coach.training.price)} ${(coach.training.packageSize || 1) > 1 ? 'total' : 'por sesión'}`
          : ''
        span.textContent = `${coach.name}${coach.city && coach.city !== 'Online' ? ` · ${coach.city}` : ''}${pricePart}`
        popupContent.append(strong, span)
        popupContent.addEventListener('click', () => onCoachRef.current(coach))

        const popup = new maplibregl.Popup({ offset: 14, closeButton: true }).setDOMContent(popupContent)
        const marker = new maplibregl.Marker({ element: markerEl, anchor: 'center' })
          .setLngLat([position[1], position[0]])
          .setPopup(popup)
          .addTo(map)
        markersRef.current.push(marker)
      }

      if (!positions.length) {
        map.jumpTo({ center: SPAIN_CENTER, zoom: 5.5 })
        return
      }
      if (near && radius && radius > 0) {
        const dy = radius / 111
        const dx = dy / Math.max(0.2, Math.cos((near.latitude * Math.PI) / 180))
        map.fitBounds(
          [[near.longitude - dx, near.latitude - dy], [near.longitude + dx, near.latitude + dy]],
          { padding: 24, duration: 350 },
        )
        return
      }
      if (positions.length === 1) {
        map.easeTo({ center: [positions[0][1], positions[0][0]], zoom: 11.5, duration: 350 })
        return
      }
      const lats = positions.map(([lat]) => lat)
      const lngs = positions.map(([, lng]) => lng)
      const minLat = Math.min(...lats)
      const maxLat = Math.max(...lats)
      const minLng = Math.min(...lngs)
      const maxLng = Math.max(...lngs)
      if (Math.abs(maxLat - minLat) < 0.04 && Math.abs(maxLng - minLng) < 0.04) {
        map.easeTo({ center: [(minLng + maxLng) / 2, (minLat + maxLat) / 2], zoom: 12, duration: 350 })
        return
      }
      map.fitBounds(
        [[minLng, minLat], [maxLng, maxLat]],
        { padding: 44, maxZoom: 12, duration: 350 },
      )
    }

    if (map.isStyleLoaded()) {
      sync()
    } else {
      map.once('load', sync)
    }
  }, [markers, near, positions, radius])

  return (
    <aside className="map-panel real-map" aria-label="Mapa aproximado de entrenadores">
      {fallback ? (
        <div className="leaflet-map cc-map-fallback" role="img" aria-label="Mapa de entrenadores">
          <span>{markers.length ? `${markers.length} ubicaciones en el mapa` : 'Mapa de resultados'}</span>
        </div>
      ) : (
        <div ref={containerRef} className="leaflet-map" />
      )}
      <p className="privacy-map-note">
        {near && !markers.length ? 'Solo se muestra la zona de búsqueda. Los entrenadores no han indicado una zona concreta.' : markers.length
          ? 'Las zonas son aproximadas salvo que el entrenador publique su centro.'
          : 'No hay entrenamientos con ubicación física en estos resultados.'}
      </p>
    </aside>
  )
}
