import { useEffect, useRef, useState } from 'react'
import * as maplibregl from 'maplibre-gl'
import 'maplibre-gl/dist/maplibre-gl.css'
import type { Point } from './PlaceField'
import { createGeoJsonCircle, ensureMapLibreWorker, getCartoVectorStyleUrl, supportsWebGL } from '../lib/mapConfig'

type MapProps = { point: Point; onChange?: (point: Point) => void; radius?: number }

const RADIUS_SOURCE = 'cc-location-radius'
const RADIUS_FILL_LAYER = 'cc-location-radius-fill'
const RADIUS_LINE_LAYER = 'cc-location-radius-line'

function emptyFeatureCollection(): GeoJSON.FeatureCollection {
  return { type: 'FeatureCollection', features: [] }
}

function updateRadiusLayer(map: maplibregl.Map, point: Point, radius?: number) {
  if (!map.isStyleLoaded()) return
  const data: GeoJSON.FeatureCollection =
    radius && radius > 0
      ? { type: 'FeatureCollection', features: [createGeoJsonCircle(point.latitude, point.longitude, radius)] }
      : emptyFeatureCollection()
  const existing = map.getSource(RADIUS_SOURCE) as maplibregl.GeoJSONSource | undefined
  if (existing) {
    existing.setData(data)
    return
  }
  map.addSource(RADIUS_SOURCE, { type: 'geojson', data })
  map.addLayer({
    id: RADIUS_FILL_LAYER,
    type: 'fill',
    source: RADIUS_SOURCE,
    paint: {
      'fill-color': '#22c55e',
      'fill-opacity': 0.14,
    },
  })
  map.addLayer({
    id: RADIUS_LINE_LAYER,
    type: 'line',
    source: RADIUS_SOURCE,
    paint: {
      'line-color': '#15803d',
      'line-width': 2,
    },
  })
}

export default function LocationMap({ point, radius, onChange }: MapProps) {
  const containerRef = useRef<HTMLDivElement | null>(null)
  const mapRef = useRef<maplibregl.Map | null>(null)
  const markerRef = useRef<maplibregl.Marker | null>(null)
  const onChangeRef = useRef(onChange)
  const pointRef = useRef(point)
  const radiusRef = useRef(radius)
  const internalPickRef = useRef<string | null>(null)
  const prevRadiusRef = useRef<number | undefined>(radius)
  const [fallback, setFallback] = useState(false)

  onChangeRef.current = onChange
  pointRef.current = point
  radiusRef.current = radius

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
        center: [pointRef.current.longitude, pointRef.current.latitude],
        zoom: 15,
        attributionControl: { compact: true },
        cooperativeGestures: false,
      })
    } catch {
      setFallback(true)
      return
    }

    map.addControl(new maplibregl.NavigationControl({ showCompass: false }), 'top-right')
    mapRef.current = map

    const el = document.createElement('div')
    el.className = 'cc-map-pin-wrap'
    el.innerHTML = '<span class="cc-map-pin" aria-hidden="true"></span>'

    const marker = new maplibregl.Marker({
      element: el,
      draggable: Boolean(onChangeRef.current),
      anchor: 'center',
    })
      .setLngLat([pointRef.current.longitude, pointRef.current.latitude])
      .addTo(map)
    markerRef.current = marker

    marker.on('dragend', () => {
      if (!onChangeRef.current) return
      const lngLat = marker.getLngLat()
      const next: Point = {
        latitude: Number(lngLat.lat.toFixed(6)),
        longitude: Number(lngLat.lng.toFixed(6)),
      }
      internalPickRef.current = `${next.latitude},${next.longitude}`
      updateRadiusLayer(map, next, radiusRef.current)
      onChangeRef.current(next)
    })

    map.on('click', (event: maplibregl.MapMouseEvent) => {
      if (!onChangeRef.current) return
      const next: Point = {
        latitude: Number(event.lngLat.lat.toFixed(6)),
        longitude: Number(event.lngLat.lng.toFixed(6)),
      }
      internalPickRef.current = `${next.latitude},${next.longitude}`
      marker.setLngLat([next.longitude, next.latitude])
      updateRadiusLayer(map, next, radiusRef.current)
      onChangeRef.current(next)
    })

    map.on('load', () => {
      map.resize()
      updateRadiusLayer(map, pointRef.current, radiusRef.current)
      const r = radiusRef.current
      if (r && r > 0) {
        const { latitude, longitude } = pointRef.current
        const dy = r / 111
        const dx = dy / Math.max(0.2, Math.cos((latitude * Math.PI) / 180))
        map.fitBounds(
          [[longitude - dx, latitude - dy], [longitude + dx, latitude + dy]],
          { padding: 28, duration: 0 },
        )
      }
    })

    const resizeObserver = typeof ResizeObserver !== 'undefined'
      ? new ResizeObserver(() => map.resize())
      : null
    resizeObserver?.observe(container)

    return () => {
      resizeObserver?.disconnect()
      marker.remove()
      map.remove()
      markerRef.current = null
      mapRef.current = null
    }
  }, [])

  useEffect(() => {
    const marker = markerRef.current
    if (marker) {
      marker.setDraggable(Boolean(onChange))
    }
  }, [onChange])

  useEffect(() => {
    const map = mapRef.current
    const marker = markerRef.current
    if (!map || !marker) return

    const { latitude, longitude } = point
    const key = `${latitude},${longitude}`
    const radiusChanged = prevRadiusRef.current !== radius
    prevRadiusRef.current = radius

    marker.setLngLat([longitude, latitude])
    updateRadiusLayer(map, point, radius)

    if (internalPickRef.current === key && !radiusChanged) {
      // User clicked or dragged directly on the map: preserve exact zoom and viewport.
      internalPickRef.current = null
      return
    }
    internalPickRef.current = null

    if (radius && radius > 0) {
      const dy = radius / 111
      const dx = dy / Math.max(0.2, Math.cos((latitude * Math.PI) / 180))
      map.fitBounds(
        [[longitude - dx, latitude - dy], [longitude + dx, latitude + dy]],
        { padding: 28, duration: 350 },
      )
      return
    }

    map.easeTo({
      center: [longitude, latitude],
      zoom: Math.max(map.getZoom(), 15),
      duration: 350,
    })
  }, [point.latitude, point.longitude, radius])

  return (
    <div className="place-map">
      {fallback ? (
        <div className="cc-clean-map cc-map-fallback" role="img" aria-label={`Ubicación ${point.latitude.toFixed(4)}, ${point.longitude.toFixed(4)}`}>
          <span>Mapa vectorial en {point.latitude.toFixed(4)}, {point.longitude.toFixed(4)}</span>
        </div>
      ) : (
        <div ref={containerRef} className="cc-clean-map" />
      )}
      {onChange && <small>Pulsa en el mapa o arrastra el marcador para ajustar el punto exacto.</small>}
    </div>
  )
}
