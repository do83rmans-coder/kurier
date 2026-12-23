import { afterEach, beforeEach, expect, test, vi } from 'vitest'
import type { City } from '../src/model'
import { addressVariants, findCities, locate, pickHit, readGugik } from '../src/services/geocode'
import { planRoute } from '../src/services/planner'

const city: City = { name: 'Zmyślin', region: '', point: { lat: 52, lon: 19 } }
const hit = (street: string, number = '10', c = 'Zmyślin', lat = 52) => ({ city: c, street, number, point: { lat, lon: 19 } })
let urls: string[] = []
beforeEach(() => { urls = []; vi.useFakeTimers() })
afterEach(() => { vi.unstubAllGlobals(); vi.useRealTimers() })
function serve(answer: (u: URL) => unknown) {
  vi.stubGlobal('fetch', async (u: URL, init: RequestInit) => {
    urls.push(decodeURIComponent(String(u)))
    expect(init.referrerPolicy).toBe('no-referrer')
    expect(init.credentials).toBe('omit')
    const a = answer(u)
    if (a === undefined) throw new TypeError('sieć')
    return new Response(JSON.stringify(a))
  })
}
async function settle<T>(p: Promise<T>): Promise<T> {
  p.catch(() => {})
  await vi.runAllTimersAsync()
  return p
}

test('wybór trafienia: inne miasto, inny numer i podobna ulica odpadają', () => {
  expect(pickHit([hit('Osiedle Centrum C'), hit('Osiedle Centrum A')], 'os. Centrum A', '10', city)?.street).toBe('Osiedle Centrum A')
  expect(pickHit([hit('Długa', '10', 'Inne')], 'ul. Długa', '10', city)).toBeNull()
  expect(pickHit([hit('Długa', '11')], 'ul. Długa', '10', city)).toBeNull()
  expect(pickHit([hit('Długa', '10', 'Zmyślin', 54)], 'ul. Długa', '10', city)).toBeNull()
  expect(pickHit([hit('Jana Bema'), hit('Józefa Bema', '10', 'Zmyślin', 52.02)], 'Bema', '10', city)).toBeNull()
  expect(readGugik({ results: null })).toEqual([])
  expect(readGugik({ results: { 1: { x: 'zło', y: null } } })).toEqual([])
})
test('osiedle ma warianty zapisu', () => {
  expect(addressVariants('os. Słoneczne', '10', 'Zmyślin')).toEqual(
    expect.arrayContaining(['Zmyślin, Osiedle Słoneczne 10', 'Zmyślin, os. Słoneczne 10']))
})
test('brak w GUGiK: pyta zapas; brak wszędzie: null', async () => {
  serve((u) => u.host.includes('gugik') ? { results: null } : { features: [
    { properties: { city: 'Zmyślin', street: 'Długa', housenumber: '5' }, geometry: { coordinates: [19, 52] } }] })
  expect(await settle(locate('ul. Długa', '5', city))).toMatchObject({ source: 'osm', street: 'ul. Długa' })
  expect(await settle(locate('ul. Długa', '6', city))).toBeNull()
  serve(() => undefined)
  await expect(settle(locate('ul. Długa', '5', city))).rejects.toThrow('nie odpowiada')
})
test('powtarzające się nazwy miejscowości wracają z opisem', async () => {
  serve(() => ({ type: 'city', results: { 1: { city: 'Zmyślin', voivodeship: 'a', county: 'b', commune: 'c', x: '19', y: '52' }, 2: { city: 'Zmyślinwo', x: '19', y: '52' } } }))
  expect(await settle(findCities('zmyslin'))).toEqual([{ name: 'Zmyślin', region: 'woj. a, pow. b, gm. c', point: { lat: 52, lon: 19 } }])
})
test('bez usługi tras plan powstaje w linii prostej i jest oznaczony', async () => {
  serve(() => undefined)
  const places = [0, 1, 2, 30, 31].map((i) => ({ key: `k${i}`, point: { lat: 52, lon: 19 + i * 0.002 } }))
  const r = await settle(planRoute(places, null, 3000))
  expect(r.approximate).toBe(true)
  expect(r.sectors).toHaveLength(2)
  expect(r.sectors.flatMap((s) => s.stops).sort()).toEqual(places.map((p) => p.key).sort())
  expect(r.sectors[0]!.legs.at(-1)!.to).toBe('auto')
  // Po pierwszej nieudanej próbie nie zasypuje martwej usługi zapytaniami.
  expect(urls).toHaveLength(1)
})
