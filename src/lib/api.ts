import { supabase } from './supabase'

const configuredApiUrl = (
  import.meta.env.VITE_API_URL || (import.meta.env.DEV ? 'http://localhost:8000' : '')
).replace(/\/$/, '')
// API call sites use versioned paths. Accept legacy env values ending in /api/v1
// without producing /api/v1/api/v1 URLs.
const API_URL = configuredApiUrl.replace(/\/api\/v1$/, '')

export class ApiError extends Error {
  constructor(message: string, public status: number) {
    super(message)
  }
}

export async function api<T>(path: string, { authenticated = true, ...init }: RequestInit & { authenticated?: boolean } = {}): Promise<T> {
  if (init.signal) {
    // Let an effect cancelled during setup exit before it sends a request.
    await Promise.resolve()
    init.signal.throwIfAborted()
  }
  const headers = new Headers(init.headers)
  if (!headers.has('Content-Type') && (authenticated || init.body != null)) {
    headers.set('Content-Type', 'application/json')
  }
  if (authenticated) {
    const { data } = await supabase.auth.getSession()
    if (data.session?.access_token) headers.set('Authorization', `Bearer ${data.session.access_token}`)
  }
  const response = await fetch(`${API_URL}${path}`, { ...init, headers })
  if (!response.ok) {
    let message = 'No se pudo completar la operación.'
    try {
      const payload = await response.json()
      const detail = payload.detail
      if (typeof detail === 'string' && detail.trim()) message = detail
      else if (Array.isArray(detail)) {
        const labels: Record<string, string> = {
          private_locality: 'Localidad', private_address_line: 'Dirección', public_area_label: 'Zona',
          address_line: 'Dirección', locality: 'Localidad', booking_window_days: 'Periodo de reserva',
          postal_code: 'Código postal', name: 'Nombre', description: 'Descripción',
        }
        message = detail.map(item => {
          const label = labels[item?.loc?.at(-1)]
          const reason = typeof item?.msg === 'string' ? item.msg.replace(/^Value error, /, '') : ''
          if (item?.type === 'string_too_short') return (label || 'El campo') + ' requiere al menos ' + item.ctx?.min_length + ' caracteres.'
          if (item?.type === 'string_too_long') return (label || 'El campo') + ' admite hasta ' + item.ctx?.max_length + ' caracteres.'
          return label ? 'Revisa el campo «' + label + '».' : reason
        }).filter(Boolean).join(' ') || message
      } else if (typeof detail?.message === 'string') message = detail.message
    } catch { /* response without JSON */ }
    throw new ApiError(message, response.status)
  }
  return response.json() as Promise<T>
}
