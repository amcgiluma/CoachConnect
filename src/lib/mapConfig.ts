import * as maplibregl from 'maplibre-gl'
import maplibreWorkerUrl from 'maplibre-gl/dist/maplibre-gl-worker.mjs?url'

const DEFAULT_CARTO_VECTOR_STYLE = 'https://basemaps.cartocdn.com/gl/voyager-gl-style/style.json'

let workerConfigured = false

export function ensureMapLibreWorker(): void {
  if (workerConfigured) return
  if (typeof maplibregl.setWorkerUrl === 'function' && maplibreWorkerUrl) {
    const resolved = typeof window !== 'undefined'
      ? new URL(maplibreWorkerUrl, window.location.href).href
      : maplibreWorkerUrl
    maplibregl.setWorkerUrl(resolved)
  }
  workerConfigured = true
}

export function getCartoVectorStyleUrl(): string {
  const configuredStyle = (import.meta.env.VITE_CARTOMAP_VECTOR_STYLE_URL as string | undefined)?.trim()
  const apiKey = (import.meta.env.VITE_CARTOMAP_API_KEY as string | undefined)?.trim()
  const raw = configuredStyle || DEFAULT_CARTO_VECTOR_STYLE
  if (!apiKey) return raw
  try {
    const parsed = new URL(raw)
    if (!parsed.searchParams.has('key')) {
      parsed.searchParams.set('key', apiKey)
    }
    return parsed.toString()
  } catch {
    return raw
  }
}

export function createGeoJsonCircle(
  latitude: number,
  longitude: number,
  radiusKm: number,
  points = 64,
): GeoJSON.Feature<GeoJSON.Polygon> {
  const coords: [number, number][] = []
  const distanceX = radiusKm / (111.32 * Math.max(0.2, Math.cos((latitude * Math.PI) / 180)))
  const distanceY = radiusKm / 110.574
  for (let i = 0; i <= points; i += 1) {
    const theta = (i / points) * (2 * Math.PI)
    const x = distanceX * Math.cos(theta)
    const y = distanceY * Math.sin(theta)
    coords.push([longitude + x, latitude + y])
  }
  return {
    type: 'Feature',
    properties: {},
    geometry: {
      type: 'Polygon',
      coordinates: [coords],
    },
  }
}

export function supportsWebGL(): boolean {
  if (typeof window === 'undefined' || typeof document === 'undefined') return false
  try {
    const canvas = document.createElement('canvas')
    return Boolean(
      window.WebGLRenderingContext
      && (canvas.getContext('webgl2') || canvas.getContext('webgl') || canvas.getContext('experimental-webgl')),
    )
  } catch {
    return false
  }
}
