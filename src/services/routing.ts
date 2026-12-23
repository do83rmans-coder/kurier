import type { LonLat, Point } from '../logic/geo'
import { distanceMeters, lineLength, toLonLat } from '../logic/geo'
import type { Matrix } from '../logic/route'
import type { Leg } from '../model'
import { getJson, ServiceError } from './http'

/** Serwer FOSSGIS: najwyżej jedno zapytanie na sekundę. */
const ROOT = 'https://routing.openstreetmap.de'
const GAP = 1100
/** Budynki co do ok. 1 m; dokładniejsze współrzędne niczego nie dają. */
const coords = (ps: Point[]) => ps.map((p) => `${p.lon.toFixed(5)},${p.lat.toFixed(5)}`).join(';')

type Obj = Record<string, unknown>
const BLOCK = 45

export function straightMatrix(ps: Point[]): Matrix {
  // Droga pieszo na osiedlu jest zwykle o ok. 30% dłuższa niż linia prosta.
  return ps.map((a) => ps.map((b) => distanceMeters(a, b) * 1.3))
}

export async function walkingMatrix(ps: Point[]): Promise<Matrix> {
  const n = ps.length
  const m: Matrix = ps.map(() => Array<number>(n).fill(0))
  const groups: number[][] = []
  for (let i = 0; i < n; i += BLOCK) groups.push(ps.map((_, k) => k).slice(i, i + BLOCK))
  const straight = straightMatrix(ps)
  for (const src of groups)
    for (const dst of groups) {
      const same = src === dst
      const all = same ? src : [...src, ...dst]
      if (all.length < 2) continue
      const url = new URL(`${ROOT}/routed-foot/table/v1/foot/${coords(all.map((i) => ps[i]!))}`)
      url.search = same
        ? 'annotations=distance'
        : `annotations=distance&sources=${src.map((_, i) => i).join(';')}&destinations=${dst.map((_, i) => i + src.length).join(';')}`
      const table = ((await getJson(url, GAP, 20_000)) as Obj | null)?.distances
      if (!Array.isArray(table) || table.length !== src.length) throw new ServiceError('Zła odpowiedź usługi tras.')
      src.forEach((a, i) =>
        dst.forEach((b, j) => {
          const d = (table[i] as unknown[])?.[j]
          m[a]![b] = typeof d === 'number' && d >= 0 ? d : straight[a]![b]!
        }),
      )
    }
  return m
}

const isPair = (c: unknown): c is LonLat =>
  Array.isArray(c) && Number.isFinite(c[0]) && Number.isFinite(c[1])

/** Przebieg drogi pieszo przez kolejne punkty, osobno dla każdego odcinka. */
export async function walkingLegs(stops: { key: string; point: Point }[]): Promise<Leg[]> {
  const url = new URL(`${ROOT}/routed-foot/route/v1/foot/${coords(stops.map((s) => s.point))}`)
  url.search = 'steps=true&overview=false&geometries=geojson'
  const json = (await getJson(url, GAP, 15_000)) as { routes?: { legs?: unknown[] }[] } | null
  const legs = json?.routes?.[0]?.legs
  if (!Array.isArray(legs) || legs.length !== stops.length - 1) throw new ServiceError('Zła odpowiedź usługi tras.')
  return legs.map((l, i) => {
    const from = stops[i]!
    const to = stops[i + 1]!
    const line: LonLat[] = [toLonLat(from.point)]
    for (const s of (l as { steps?: { geometry?: { coordinates?: unknown[] } }[] }).steps ?? [])
      for (const c of s.geometry?.coordinates ?? []) {
        const last = line.at(-1)!
        if (isPair(c) && (c[0] !== last[0] || c[1] !== last[1])) line.push([c[0], c[1]])
      }
    line.push(toLonLat(to.point))
    return { from: from.key, to: to.key, meters: lineLength(line), line }
  })
}

export function straightLegs(stops: { key: string; point: Point }[]): Leg[] {
  return stops.slice(1).map((to, i) => {
    const from = stops[i]!
    const line = [toLonLat(from.point), toLonLat(to.point)]
    return { from: from.key, to: to.key, meters: lineLength(line), line }
  })
}

/** Najbliższe miejsce, do którego da się dojechać autem. */
export async function nearestRoad(p: Point): Promise<Point> {
  const url = new URL(`${ROOT}/routed-car/nearest/v1/driving/${coords([p])}`)
  const json = (await getJson(url, GAP)) as { waypoints?: { location?: unknown }[] } | null
  const c = json?.waypoints?.[0]?.location
  if (!isPair(c)) throw new ServiceError('Zła odpowiedź usługi tras.')
  const road = { lon: c[0], lat: c[1] }
  return distanceMeters(road, p) < 300 ? road : p
}
