import { distanceMeters, distanceToBuilding, type LonLat, type Point } from './geo'

/**
 * Rozpoznaje podejście do budynku i odhacza go po wizycie.
 *
 * Liczy się tylko czas, w którym stoję lub chodzę powoli przy budynku, więc przebiegnięcie
 * obok niczego nie odhacza. Odhaczenie następuje dopiero po oddaleniu się.
 */
export const NEAR_METERS = 35
export const LEAVE_METERS = 50
export const VISIT_MS = 20_000
const MAX_ACCURACY = 50
/** Prędkość przemieszczania, poniżej której uznaję, że roznoszę listy, a nie biegnę dalej. */
const SLOW = 1
const WINDOW_MS = 8_000
const MAX_GAP_MS = 600_000

export interface Fix extends Point {
  accuracy: number
  time: number
}
export interface Target {
  key: string
  point: Point | null
  outline: LonLat[][] | null
}
export interface VisitUpdate {
  /** Budynek, przy którym jestem; następny na trasie ma pierwszeństwo. */
  near: string | null
  /** Inny pobliski budynek, dostępny jednym dotknięciem. */
  alsoNear: string[]
  /** Budynki do odhaczenia. */
  visited: string[]
}

export class VisitTracker {
  private dwell = new Map<string, number>()
  private away = new Map<string, number>()
  private recent: Fix[] = []
  private near: string | null = null

  /** `targets` to budynki do zrobienia, pierwszy jest następny na trasie. */
  update(fix: Fix, targets: Target[]): VisitUpdate {
    for (const k of [...this.dwell.keys()]) if (!targets.some((t) => t.key === k)) this.forget(k)
    const distances = targets
      .map((t) => ({ key: t.key, d: distanceToBuilding(fix, t) }))
      .sort((a, b) => a.d - b.d)
    const within = distances.filter((x) => x.d <= NEAR_METERS)
    if (fix.accuracy > MAX_ACCURACY)
      return { near: this.near, alsoNear: within.map((x) => x.key).filter((k) => k !== this.near), visited: [] }

    const next = targets[0]?.key
    const near = within.find((x) => x.key === next)?.key ?? within[0]?.key ?? null

    const last = this.recent.at(-1)
    if (last && fix.time > last.time) {
      const gap = fix.time - last.time
      const start = this.recent.find((f) => fix.time - f.time <= WINDOW_MS) ?? last
      const slack = Math.min(5, Math.max(fix.accuracy, start.accuracy) / 4)
      const moved = Math.max(0, distanceMeters(start, fix) - slack)
      const slow = moved / ((fix.time - start.time) / 1000) < SLOW
      // Bez pełnego okna nie wiadomo, czy biegnę. Przerwa w GPS (klatka, zgaszony ekran)
      // liczy się tylko wtedy, gdy przed nią i po niej jestem przy tym samym budynku.
      const enough = fix.time - this.recent[0]!.time >= WINDOW_MS * 0.6
      const at = this.dwellTarget(distances, next)
      if (slow && enough && at && gap <= MAX_GAP_MS && this.near !== null) {
        const wasThere = distanceToBuilding(last, targets.find((t) => t.key === at)!) <= NEAR_METERS
        if (wasThere) this.dwell.set(at, (this.dwell.get(at) ?? 0) + gap)
      }
    }

    const visited: string[] = []
    for (const { key, d } of distances) {
      const time = this.dwell.get(key) ?? 0
      if (d <= NEAR_METERS || time === 0) {
        this.away.delete(key)
        continue
      }
      if (d < LEAVE_METERS || d - fix.accuracy < NEAR_METERS / 2) continue
      // Dwa kolejne odczyty, żeby pojedynczy skok GPS nie udawał odejścia.
      const count = (this.away.get(key) ?? 0) + 1
      this.away.set(key, count)
      if (count < 2) continue
      if (time >= VISIT_MS) visited.push(key)
      this.forget(key)
    }
    // Bloki stoją gęsto: długi pobyt przy sąsiednim też oznacza odejście od poprzedniego.
    if (near)
      for (const { key, d } of distances)
        if (
          key !== near && d > 20 && !visited.includes(key) &&
          (this.dwell.get(key) ?? 0) >= VISIT_MS && (this.dwell.get(near) ?? 0) >= VISIT_MS / 2 &&
          distances.find((x) => x.key === near)!.d + 15 < d
        ) {
          visited.push(key)
          this.forget(key)
        }

    this.recent.push(fix)
    while (this.recent.length > 1 && fix.time - this.recent[1]!.time > WINDOW_MS) this.recent.shift()
    this.near = near && !visited.includes(near) ? near : null
    return { near: this.near, alsoNear: within.map((x) => x.key).filter((k) => k !== this.near && !visited.includes(k)), visited }
  }

  /** Pobyt zalicza się jednemu budynkowi: najbliższemu, a w razie wątpliwości następnemu. */
  private dwellTarget(sorted: { key: string; d: number }[], next: string | undefined): string | null {
    const first = sorted[0]
    if (!first || first.d > NEAR_METERS) return null
    const n = sorted.find((x) => x.key === next)
    return n && n.d <= NEAR_METERS && n.d <= first.d + 10 ? n.key : first.key
  }

  forget(key: string) {
    this.dwell.delete(key)
    this.away.delete(key)
  }
}
