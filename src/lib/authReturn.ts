const storageKey = 'coachconnect-oauth-return'
const maxAgeMs = 30 * 60 * 1000

// Supabase consumes the callback fragment while restoring the session.
const callback = new URL(window.location.href)
const fragment = new URLSearchParams(callback.hash.slice(1))
const returnedFromOAuth = callback.pathname === '/' && (
  (fragment.has('access_token') && fragment.get('type') !== 'recovery') || callback.searchParams.has('code')
)

type AuthReturn = { path: string; state: unknown; startedAt: number }

export function rememberAuthReturn(path: string, state: unknown) {
  try {
    window.sessionStorage.setItem(storageKey, JSON.stringify({ path, state, startedAt: Date.now() }))
  } catch { /* Sign-in still works if browser storage is unavailable. */ }
}

export function clearAuthReturn() {
  try { window.sessionStorage.removeItem(storageKey) } catch { /* Browser storage is unavailable. */ }
}

export function pendingAuthReturn(): AuthReturn | null {
  if (!returnedFromOAuth) return null
  try {
    const saved = JSON.parse(window.sessionStorage.getItem(storageKey) ?? 'null') as AuthReturn | null
    if (!saved || typeof saved.path !== 'string' || !saved.path.startsWith('/')) return null
    const age = Date.now() - saved.startedAt
    if (!Number.isFinite(age) || age < 0 || age > maxAgeMs) return null
    const target = new URL(saved.path, window.location.origin)
    if (target.origin !== window.location.origin) return null
    return { ...saved, path: `${target.pathname}${target.search}${target.hash}` }
  } catch {
    return null
  }
}
