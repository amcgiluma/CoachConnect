import { expect, it } from 'vitest'
import { toLocationSuggestions } from './locationLookup'
import { searchCacheKey } from './publicCache'

it('separates nearby streets in the search cache but keeps the municipality', () => {
  const street = {
    properties: { countrycode: 'ES', osm_key: 'highway', type: 'street', name: 'Calle Larios', city: 'Málaga' },
    geometry: { coordinates: [-4.421556, 36.719409] as [number, number] },
  }
  const district = {
    properties: { countrycode: 'ES', osm_key: 'place', type: 'district', name: 'Teatinos', city: 'Málaga' },
    geometry: { coordinates: [-4.471, 36.719] as [number, number] },
  }
  const places = toLocationSuggestions([street, street, district])
  expect(places).toHaveLength(2)
  expect(places[0]).toMatchObject({ label: 'Calle Larios, Málaga', value: 'Málaga', point: { latitude: 36.719, longitude: -4.422 } })
  expect(toLocationSuggestions([street], false)).toEqual([])
  const keys = places.map(place => searchCacheKey({ city: place.value, near: place.point, category: 'fitness', languages: [] }))
  expect(keys[0]).not.toBe(keys[1])
})
