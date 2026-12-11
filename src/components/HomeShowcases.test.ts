import { afterEach, expect, it } from 'vitest'
import { rememberShowcaseContext } from './HomeShowcases'

afterEach(() => sessionStorage.clear())

it('keeps the session for the same search and resets it for a different city or discipline', () => {
  const guest = 'coachconnect:showcases:guest'
  const member = 'coachconnect:showcases:member'
  rememberShowcaseContext({ city: 'Madrid', category: 'martial' })
  sessionStorage.setItem(guest, 'first')
  sessionStorage.setItem(member, 'member-session')

  rememberShowcaseContext({ city: ' madrid ', category: 'martial', mode: 'online' })
  expect(sessionStorage.getItem(guest)).toBe('first')

  rememberShowcaseContext({ city: 'Valencia', category: 'martial' })
  expect(sessionStorage.getItem(guest)).toBeNull()

  sessionStorage.setItem(guest, 'second')
  rememberShowcaseContext({ city: 'Valencia', category: 'running' })
  expect(sessionStorage.getItem(guest)).toBeNull()
  expect(sessionStorage.getItem(guest + ':context')).toBe('city=Valencia&category=running')
  expect(sessionStorage.getItem(member)).toBe('member-session')
})
