import { normalize, numberKey, splitPrefix, streetKey, streetMatch } from '../logic/address'
import { distanceMeters, type Point } from '../logic/geo'
import type { City, PointSource } from '../model'
import { getJson, ServiceError } from './http'

const GUGIK = 'https://services.gugik.gov.pl/uug/'
const PHOTON = 'https://photon.komoot.io/api/'

export interface Located {
  point: Point
  /** Urzędowa nazwa ulicy, np. „os. Centrum A”. */
  street: string
  source: PointSource
}
interface Hit {
  city: string
  street: string
  number: string
  point: Point
}

const str = (v: unknown) => (typeof v === 'string' ? v.slice(0, 200) : '')
type Obj = Record<string, unknown>

function validPoint(lat: unknown, lon: unknown): Point | null {
  const p = { lat: Number(lat), lon: Number(lon) }
  return p.lat > 48 && p.lat < 56 && p.lon > 13 && p.lon < 25 ? p : null
}

export function readGugik(json: unknown): Hit[] {
  const results = (json as Obj | null)?.results
  if (!results || typeof results !== 'object') return []
  return Object.values(results as Obj).flatMap((v) => {
    const r = v as Obj
    const point = validPoint(r?.y, r?.x)
    return point ? [{ city: str(r.city), street: str(r.street), number: str(r.number), point }] : []
  })
}

export function readPhoton(json: unknown): Hit[] {
  const features = (json as Obj | null)?.features
  if (!Array.isArray(features)) return []
  return features.flatMap((f: { properties?: Obj; geometry?: { coordinates?: unknown[] } }) => {
    const p = f?.properties ?? {}
    const point = validPoint(f?.geometry?.coordinates?.[1], f?.geometry?.coordinates?.[0])
    if (!point || !p.housenumber) return []
    return [{ city: str(p.city) || str(p.name), street: str(p.street) || str(p.locality), number: str(p.housenumber), point }]
  })
}

/** Wybiera trafienie zgodne z miejscowością, numerem i ulicą. Przy wątpliwości: null. */
export function pickHit(hits: Hit[], street: string, number: string, city: City): Hit | null {
  const good = hits
    .filter((h) => normalize(h.city) === normalize(city.name) && numberKey(h.number) === numberKey(number))
    .filter((h) => !city.point || distanceMeters(h.point, city.point) < 40_000)
    // Wieś bez ulic: nazwa miejscowości stoi w miejscu ulicy.
    .map((h) => ({ h, rank: h.street ? streetMatch(street, h.street) : streetKey(street) === normalize(h.city) ? 3 : 0 }))
    // Sama literówka to za mało: „Polna” i „Rolna” to różne ulice.
    .filter((x) => x.rank > 1)
    .sort((a, b) => b.rank - a.rank)
  const top = good.filter((x) => x.rank === good[0]?.rank)
  if (!top[0]) return null
  const rival = top.some((x) => distanceMeters(x.h.point, top[0]!.h.point) > 300)
  return rival ? null : top[0].h
}

/** Skraca urzędową nazwę do postaci z koperty: „Osiedle Centrum A” → „os. Centrum A”. */
function displayStreet(official: string, typed: string): string {
  if (!official) return typed
  const { prefix, name } = splitPrefix(official)
  return `${prefix || splitPrefix(typed).prefix} ${name}`.trim()
}

export function addressVariants(street: string, number: string, city: string): string[] {
  const { prefix, name } = splitPrefix(street)
  const forms =
    prefix === 'os.' ? [`Osiedle ${name}`, `os. ${name}`, name]
    : prefix === 'al.' ? [`Aleja ${name}`, `Aleje ${name}`, name]
    : prefix === 'pl.' ? [`Plac ${name}`, name]
    : prefix === 'ul.' ? [name]
    : [name, `Osiedle ${name}`]
  const list = forms.map((f) => `${city}, ${f} ${number}`)
  if (normalize(name) === normalize(city)) list.push(`${city} ${number}`)
  return list
}

/** Zwraca null, gdy adresu nie ma; rzuca ServiceError, gdy usługi nie odpowiadają. */
export async function locate(street: string, number: string, city: City): Promise<Located | null> {
  let failed = false
  for (const address of addressVariants(street, number, city.name)) {
    const url = new URL(GUGIK)
    url.search = new URLSearchParams({ request: 'GetAddress', srid: '4326', address }).toString()
    try {
      const hit = pickHit(readGugik(await getJson(url, 300, 8000)), street, number, city)
      if (hit) return { point: hit.point, street: displayStreet(hit.street, street), source: 'gugik' }
    } catch {
      failed = true
      break
    }
  }
  const url = new URL(PHOTON)
  url.search = new URLSearchParams({
    q: `${splitPrefix(street).name} ${number}, ${city.name}`, limit: '5', layer: 'house',
    ...(city.point && { lat: city.point.lat.toFixed(2), lon: city.point.lon.toFixed(2) }),
  }).toString()
  try {
    const hit = pickHit(readPhoton(await getJson(url, 1100, 8000)), street, number, city)
    if (hit) return { point: hit.point, street: displayStreet(hit.street, street), source: 'osm' }
  } catch {
    throw new ServiceError('Usługa adresowa nie odpowiada.')
  }
  if (failed) throw new ServiceError('Usługa adresowa nie odpowiada.')
  return null
}

/** Miejscowości o podanej nazwie; w Polsce wiele się powtarza, więc użytkownik wybiera. */
export async function findCities(name: string): Promise<City[]> {
  const url = new URL(GUGIK)
  url.search = new URLSearchParams({ request: 'GetAddress', srid: '4326', address: name }).toString()
  const json = (await getJson(url, 300)) as Obj | null
  if (!json || json.type !== 'city' || !json.results || typeof json.results !== 'object') return []
  return Object.values(json.results as Obj).flatMap((v) => {
    const r = v as Obj
    const point = validPoint(r?.y, r?.x)
    if (!point || normalize(str(r.city)) !== normalize(name)) return []
    const county = str(r.county)
    const region = `woj. ${str(r.voivodeship)}${county && county !== str(r.city) ? `, pow. ${county}, gm. ${str(r.commune)}` : ''}`
    return [{ name: str(r.city), region, point }]
  })
    // Miasta na prawach powiatu są krótsze w opisie i trafiają na początek.
    .sort((a, b) => Number(a.region.includes('pow.')) - Number(b.region.includes('pow.')))
}
