import { afterEach, describe, expect, it, vi } from 'vitest'
import {
  clearPublicCache,
  fetchCoachSlotsCached,
  fetchSearchCached,
  getCachedCoachSlots,
  getCachedSearch,
  invalidateCoachSlots,
} from './publicCache'

afterEach(() => {
  clearPublicCache()
  vi.restoreAllMocks()
})

describe('publicCache', () => {
  it('deduplicates concurrent search requests and caches resolved payloads', async () => {
    const fetchSpy = vi.spyOn(globalThis, 'fetch').mockResolvedValue({
      ok: true,
      json: async () => ({ items: [{ id: 'c1' }], relaxed_filter: null }),
    } as Response)

    const payload = { category: 'fitness', mode: 'online', languages: ['es'] }
    const [a, b] = await Promise.all([fetchSearchCached(payload), fetchSearchCached(payload)])

    expect(fetchSpy).toHaveBeenCalledTimes(1)
    expect(a).toEqual(b)
    expect(getCachedSearch(payload)).toEqual({ items: [{ id: 'c1' }], relaxed_filter: null })
  })

  it('never caches rejected requests and invalidates slots when requested', async () => {
    const fetchSpy = vi
      .spyOn(globalThis, 'fetch')
      .mockRejectedValueOnce(new Error('fallo de red'))
      .mockResolvedValueOnce({
        ok: true,
        json: async () => ({ items: [{ starts_at: '2026-12-10T10:00:00Z', ends_at: '2026-12-10T11:00:00Z' }] }),
      } as Response)

    await expect(fetchCoachSlotsCached('coach-1', 'svc-1')).rejects.toThrow('fallo de red')
    expect(getCachedCoachSlots('coach-1', 'svc-1')).toBeUndefined()

    const loaded = await fetchCoachSlotsCached('coach-1', 'svc-1')
    expect(loaded).toEqual({ items: [{ starts_at: '2026-12-10T10:00:00Z', ends_at: '2026-12-10T11:00:00Z' }] })
    expect(fetchSpy).toHaveBeenCalledTimes(2)

    invalidateCoachSlots('coach-1', 'svc-1')
    expect(getCachedCoachSlots('coach-1', 'svc-1')).toBeUndefined()
  })
})
