import type { Point } from '../logic/geo'
import { loopLength, planSectors, solveLoop, type Matrix } from '../logic/route'
import type { Leg, Sector } from '../model'
import { nearestRoad, straightLegs, straightMatrix, walkingLegs, walkingMatrix } from './routing'

export interface Place {
  key: string
  point: Point
}
export const CAR = 'auto'
/** Auto bliżej niż tyle od sektora uznaję za jego miejsce postoju. */
const CAR_NEAR = 600

async function matrixFor(points: Point[]): Promise<{ m: Matrix; approximate: boolean }> {
  if (points.length < 2) return { m: points.map(() => [0]), approximate: false }
  try {
    return { m: await walkingMatrix(points), approximate: false }
  } catch {
    return { m: straightMatrix(points), approximate: true }
  }
}

/** Linia auto → budynki → auto. Bez sieci: odcinki proste. */
export async function sectorLegs(parking: Point, stops: Place[]): Promise<{ legs: Leg[]; approximate: boolean }> {
  const loop = [{ key: CAR, point: parking }, ...stops, { key: CAR, point: parking }]
  try {
    return { legs: await walkingLegs(loop), approximate: false }
  } catch {
    return { legs: straightLegs(loop), approximate: true }
  }
}
const total = (legs: Leg[]) => legs.reduce((s, l) => s + l.meters, 0)

export async function buildSector(id: string, parking: Point, stops: Place[]): Promise<Sector> {
  const { legs, approximate } = await sectorLegs(parking, stops)
  return { id, parking, stops: stops.map((s) => s.key), meters: total(legs), legs, approximate }
}

/** Pełny plan: kolejność, sektory, postoje i przebieg linii. */
export async function planRoute(
  places: Place[],
  car: Point | null,
  maxLoop: number,
  onProgress: (text: string) => void = () => {},
): Promise<{ sectors: Sector[]; approximate: boolean }> {
  onProgress('Liczę odległości pieszo…')
  const points = car ? [...places.map((p) => p.point), car] : places.map((p) => p.point)
  const { m, approximate } = await matrixFor(points)
  const n = places.length
  const planned = planSectors(m.slice(0, n).map((r) => r.slice(0, n)), maxLoop)

  // Auto już stoi: sektor obok niego idzie pierwszy i zaczyna się przy aucie.
  let first = -1
  if (car) {
    let best = CAR_NEAR
    planned.forEach((s, i) => {
      const d = Math.min(...s.order.map((k) => m[n]![k]!))
      if (d < best) [first, best] = [i, d]
    })
    if (first > 0) planned.unshift(...planned.splice(first, 1))
  }

  const sectors: Sector[] = []
  let guessed = approximate
  for (const [i, s] of planned.entries()) {
    onProgress(`Wyznaczam sektor ${i + 1} z ${planned.length}…`)
    let parking = car!
    let order = s.order
    if (i === 0 && first >= 0) order = solveLoop(m, [n, ...s.order]).slice(1)
    else {
      const start = places[order[0]!]!.point
      parking = guessed ? start : await nearestRoad(start).catch(() => start)
      if (order.length > 2) {
        // Obieg jest ten sam z obu stron; zacznij od bliższego sąsiada.
        const back = [order[0]!, ...order.slice(1).reverse()]
        if (loopLength(m, back) < loopLength(m, order)) order = back
      }
    }
    const stops = order.map((k) => places[k]!)
    const id = crypto.randomUUID()
    if (guessed) {
      const legs = straightLegs([{ key: CAR, point: parking }, ...stops, { key: CAR, point: parking }])
      sectors.push({ id, parking, stops: stops.map((x) => x.key), meters: total(legs), legs, approximate: true })
    } else {
      const sector = await buildSector(id, parking, stops)
      guessed ||= sector.approximate
      sectors.push(sector)
    }
  }
  return { sectors, approximate: sectors.some((s) => s.approximate) }
}

/** Po zaparkowaniu: ta sama grupa budynków, kolejność od prawdziwego miejsca auta. */
export async function replanFromCar(id: string, car: Point, stops: Place[]): Promise<Sector> {
  const { m, approximate } = await matrixFor([car, ...stops.map((s) => s.point)])
  const order = solveLoop(m, [0, ...stops.map((_, i) => i + 1)]).slice(1)
  const sorted = order.map((i) => stops[i - 1]!)
  if (!approximate) return buildSector(id, car, sorted)
  const legs = straightLegs([{ key: CAR, point: car }, ...sorted, { key: CAR, point: car }])
  return { id, parking: car, stops: sorted.map((s) => s.key), meters: total(legs), legs, approximate: true }
}

/** Droga z miejsca, w którym stoję, do jednego celu. Własna pozycja jest zaokrąglona do ok. 10 m. */
export async function pathTo(from: Point, to: Place): Promise<Leg> {
  const rounded = { lat: Number(from.lat.toFixed(4)), lon: Number(from.lon.toFixed(4)) }
  const legs = await walkingLegs([{ key: 'tu', point: rounded }, to])
  return legs[0]!
}

export const straightPath = (from: Point, to: Place): Leg =>
  straightLegs([{ key: 'tu', point: from }, to])[0]!

export const mapsLink = (p: Point) =>
  `https://www.google.com/maps/dir/?api=1&destination=${p.lat.toFixed(5)},${p.lon.toFixed(5)}&travelmode=driving`

