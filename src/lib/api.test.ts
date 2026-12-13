import { afterEach, expect, it, vi } from 'vitest'
import { api } from './api'

afterEach(() => vi.restoreAllMocks())

it('shows validation messages from FastAPI without stringifying objects', async () => {
  vi.spyOn(globalThis, 'fetch').mockResolvedValue(new Response(JSON.stringify({
    detail: [{ loc: ['body'], msg: 'Value error, Indica una zona pública' }],
  }), { status: 422 }))
  await expect(api('/api/v1/coach/services', { authenticated: false })).rejects.toThrow('Indica una zona pública')
})
