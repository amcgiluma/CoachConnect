import { describe, expect, it } from 'vitest'
import { lookupCityCoordinates } from './CoachMap'

describe('lookupCityCoordinates', () => {
  it('resolves Málaga and other Spanish cities accurately regardless of accents or region suffixes', () => {
    const malaga = lookupCityCoordinates('Málaga')
    expect(malaga).not.toBeNull()
    expect(malaga![0]).toBeCloseTo(36.7213, 2)
    expect(malaga![1]).toBeCloseTo(-4.4214, 2)

    expect(lookupCityCoordinates('malaga')).toEqual(malaga)
    expect(lookupCityCoordinates('Málaga, Andalucía')).toEqual(malaga)
    expect(lookupCityCoordinates('Granada, España')).not.toBeNull()
    expect(lookupCityCoordinates('Sevilla')).not.toBeNull()
  })

  it('does not fall back to Madrid for online or unrecognized cities', () => {
    expect(lookupCityCoordinates('Online')).toBeNull()
    expect(lookupCityCoordinates('')).toBeNull()
    expect(lookupCityCoordinates('Pueblo Inventado 123')).toBeNull()
  })
})
