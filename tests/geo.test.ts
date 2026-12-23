import { expect, test } from 'vitest'
import { distanceMeters } from '../src/logic/geo'

test('ten sam punkt ma odległość zero', () => {
  expect(distanceMeters({ lat: 52, lon: 21 }, { lat: 52, lon: 21 })).toBe(0)
})

test('jedna tysięczna stopnia szerokości to około 111 m', () => {
  expect(distanceMeters({ lat: 52, lon: 21 }, { lat: 52.001, lon: 21 })).toBeCloseTo(111.2, 0)
})
