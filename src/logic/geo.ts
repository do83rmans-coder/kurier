export interface Point {
  lat: number
  lon: number
}

/** Odległość w linii prostej, w metrach. */
export function distanceMeters(a: Point, b: Point): number {
  const rad = Math.PI / 180
  const dLat = (b.lat - a.lat) * rad
  const dLon = (b.lon - a.lon) * rad
  const h =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(a.lat * rad) * Math.cos(b.lat * rad) * Math.sin(dLon / 2) ** 2
  return 2 * 6_371_000 * Math.asin(Math.sqrt(h))
}

export type LonLat = [number, number]
export const toLonLat = (p: Point): LonLat => [p.lon, p.lat]
export const fromLonLat = ([lon, lat]: LonLat): Point => ({ lat, lon })

/** Rzut na płaszczyznę w metrach wokół punktu; dokładny dla odległości osiedlowych. */
function projector(o: Point) {
  const ky = 111_195
  const kx = ky * Math.cos((o.lat * Math.PI) / 180)
  return ([lon, lat]: LonLat): [number, number] => [(lon - o.lon) * kx, (lat - o.lat) * ky]
}

function nearestOnSegment(a: [number, number], b: [number, number]) {
  const dx = b[0] - a[0]
  const dy = b[1] - a[1]
  const len2 = dx * dx + dy * dy
  const t = len2 === 0 ? 0 : Math.max(0, Math.min(1, -(a[0] * dx + a[1] * dy) / len2))
  return { t, d: Math.hypot(a[0] + t * dx, a[1] + t * dy) }
}

export function insideRing(p: Point, ring: LonLat[]): boolean {
  let inside = false
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const [xi, yi] = ring[i]!
    const [xj, yj] = ring[j]!
    if (yi > p.lat !== yj > p.lat && p.lon < ((xj - xi) * (p.lat - yi)) / (yj - yi) + xi)
      inside = !inside
  }
  return inside
}

/** Odległość do obrysu bloku (0 w środku), a bez obrysu do punktu adresu. */
export function distanceToBuilding(
  p: Point,
  b: { point: Point | null; outline: LonLat[][] | null },
): number {
  let best = b.point ? distanceMeters(p, b.point) : Infinity
  const project = projector(p)
  for (const ring of b.outline ?? []) {
    if (ring.length < 3) continue
    if (insideRing(p, ring)) return 0
    for (let i = 1; i < ring.length; i++)
      best = Math.min(best, nearestOnSegment(project(ring[i - 1]!), project(ring[i]!)).d)
  }
  return best
}

export function lineLength(line: LonLat[]): number {
  let sum = 0
  for (let i = 1; i < line.length; i++)
    sum += distanceMeters(fromLonLat(line[i - 1]!), fromLonLat(line[i]!))
  return sum
}

/** Część linii, która została do przebycia z podanego miejsca, i odległość od linii. */
export function remainingLine(line: LonLat[], p: Point): { line: LonLat[]; meters: number; off: number } {
  if (line.length < 2) return { line, meters: 0, off: line[0] ? distanceMeters(p, fromLonLat(line[0])) : Infinity }
  const project = projector(p)
  let best = { i: 1, t: 0, d: Infinity }
  for (let i = 1; i < line.length; i++) {
    const n = nearestOnSegment(project(line[i - 1]!), project(line[i]!))
    if (n.d < best.d) best = { i, ...n }
  }
  const a = line[best.i - 1]!
  const b = line[best.i]!
  const start: LonLat = [a[0] + (b[0] - a[0]) * best.t, a[1] + (b[1] - a[1]) * best.t]
  const rest = [start, ...line.slice(best.i)]
  return { line: rest, meters: lineLength(rest), off: best.d }
}

/** Kierunek od a do b w stopniach, 0 = północ. */
export function bearing(a: Point, b: Point): number {
  const [x, y] = projector(a)(toLonLat(b))
  return (Math.atan2(x, y) * 180) / Math.PI
}

export const formatMeters = (m: number) =>
  m < 1000 ? `${Math.round(m / 10) * 10} m` : `${(m / 1000).toFixed(1).replace('.', ',')} km`
