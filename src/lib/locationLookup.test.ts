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

it('keeps the house number and precise point for an exact meeting place', () => {
  const building = {
    properties: { countrycode: 'ES', osm_key: 'building', type: 'house', street: 'Calle Larios', housenumber: '4', city: 'Málaga' },
    geometry: { coordinates: [-4.421556, 36.719409] as [number, number] },
  }
  expect(toLocationSuggestions([building])).toEqual([])
  expect(toLocationSuggestions([building], true, true)[0]).toMatchObject({
    name: 'Calle Larios 4', value: 'Málaga', point: { latitude: 36.719409, longitude: -4.421556 },
  })
})

it('stores different search results for different radii', () => {
  const payload = { category: 'fitness', near: { latitude: 36.7, longitude: -4.4 }, languages: ['es'] }
  expect(searchCacheKey({ ...payload, radius_km: 5 })).not.toEqual(searchCacheKey({ ...payload, radius_km: 20 }))
})
