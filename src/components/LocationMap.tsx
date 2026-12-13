import { useEffect, useMemo, useRef } from 'react'
import L from 'leaflet'
import { Circle, MapContainer, Marker, TileLayer, useMapEvents } from 'react-leaflet'
import type { Point } from './PlaceField'
import 'leaflet/dist/leaflet.css'

type MapProps = { point: Point; onChange?: (point: Point) => void; radius?: number }

const TILE_URL = 'https://{s}.basemaps.cartocdn.com/rastertiles/voyager/{z}/{x}/{y}{r}.png'
const TILE_ATTRIBUTION = '&copy; <a href="https://carto.com/attributions">CARTO</a> &copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>'

const PIN_ICON = L.divIcon({
  className: 'cc-map-pin-wrap',
  html: '<span class="cc-map-pin" aria-hidden="true"></span>',
  iconSize: [28, 28],
  iconAnchor: [14, 14],
})

function MapController({
  point,
  radius,
  onChange,
  internalPickRef,
}: MapProps & { internalPickRef: React.MutableRefObject<string | null> }) {
  const prevRadiusRef = useRef<number | undefined>(undefined)
  const mountedRef = useRef(false)
  const map = useMapEvents({
    click({ latlng }) {
      if (!onChange) return
      const next = {
        latitude: Number(latlng.lat.toFixed(6)),
        longitude: Number(latlng.lng.toFixed(6)),
      }
      internalPickRef.current = `${next.latitude},${next.longitude}`
      onChange(next)
    },
  })
  const { latitude, longitude } = point

  useEffect(() => {
    const key = `${latitude},${longitude}`
    const radiusChanged = prevRadiusRef.current !== radius
    prevRadiusRef.current = radius

    if (radius && (radiusChanged || !mountedRef.current || internalPickRef.current !== key)) {
      const dy = radius / 111
      const dx = dy / Math.max(0.2, Math.cos((latitude * Math.PI) / 180))
      map.fitBounds(
        [[latitude - dy, longitude - dx], [latitude + dy, longitude + dx]],
        { padding: [24, 24], animate: mountedRef.current },
      )
      mountedRef.current = true
      internalPickRef.current = null
      return
    }

    if (internalPickRef.current === key) {
      // User clicked or dragged directly on the map: keep their exact zoom level.
      internalPickRef.current = null
      mountedRef.current = true
      return
    }

    const targetZoom = mountedRef.current ? Math.max(map.getZoom(), 15) : 15
    map.setView([latitude, longitude], targetZoom, { animate: mountedRef.current })
    mountedRef.current = true
  }, [latitude, longitude, radius, map, internalPickRef])

  return null
}

export default function LocationMap({ point, radius, onChange }: MapProps) {
  const internalPickRef = useRef<string | null>(null)
  const center: [number, number] = [point.latitude, point.longitude]

  const markerHandlers = useMemo(
    () =>
      onChange
        ? {
            dragend(event: L.DragEndEvent) {
              const marker = event.target as L.Marker
              const { lat, lng } = marker.getLatLng()
              const next = {
                latitude: Number(lat.toFixed(6)),
                longitude: Number(lng.toFixed(6)),
              }
              internalPickRef.current = `${next.latitude},${next.longitude}`
              onChange(next)
            },
          }
        : undefined,
    [onChange],
  )

  return (
    <div className="place-map">
      <MapContainer center={center} zoom={15} scrollWheelZoom={false} className="cc-clean-map">
        <TileLayer attribution={TILE_ATTRIBUTION} url={TILE_URL} subdomains="abcd" maxZoom={20} />
        {radius && radius > 0 && (
          <Circle
            center={center}
            radius={radius * 1000}
            pathOptions={{
              color: '#15803d',
              fillColor: '#22c55e',
              fillOpacity: 0.14,
              weight: 2,
            }}
          />
        )}
        <Marker
          position={center}
          icon={PIN_ICON}
          draggable={Boolean(onChange)}
          eventHandlers={markerHandlers}
        />
        <MapController point={point} onChange={onChange} radius={radius} internalPickRef={internalPickRef} />
      </MapContainer>
      {onChange && <small>Pulsa en el mapa o arrastra el marcador para ajustar el punto.</small>}
    </div>
  )
}
