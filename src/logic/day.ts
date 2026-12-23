import { emptyDay, type Building, type Day, type Sector, type StopStatus } from '../model'

/** Czyste operacje na dzisiejszej liście i trasie. Każda zwraca nowy stan. */
export const statusOf = (d: Day, key: string): StopStatus =>
  d.stops.find((s) => s.key === key)?.status ?? 'todo'

export const withStatus = (d: Day, key: string, status: StopStatus): Day => ({
  ...d,
  stops: d.stops.map((s) => (s.key === key ? { ...s, status } : s)),
})

export const today = () => new Date().toLocaleDateString('sv')
export const isOld = (d: Day) => d.stops.length > 0 && d.date !== undefined && d.date !== today()
/** Wczorajsza skończona lista znika sama. Niedokończona zostaje, a ekran Listy o niej mówi. */
export const freshDay = (d: Day): Day =>
  isOld(d) && d.stops.every((s) => s.status === 'done') ? emptyDay() : d

export function addStop(d: Day, key: string): { day: Day; added: boolean } {
  const old = d.stops.find((s) => s.key === key)
  if (old?.status === 'todo') return { day: d, added: false }
  // Druga kupka do bloku, który jest już zrobiony lub pominięty, znów czeka na roznoszenie.
  if (old) return { day: withStatus(d, key, 'todo'), added: true }
  return { day: { ...d, date: d.date ?? today(), stops: [...d.stops, { key, status: 'todo' }] }, added: true }
}

const withoutEmpty = (sectors: Sector[]) => sectors.filter((s) => s.stops.length > 0)

export function removeStop(d: Day, key: string): Day {
  return {
    ...d,
    stops: d.stops.filter((s) => s.key !== key),
    sectors: withoutEmpty(d.sectors.map((s) => (s.stops.includes(key) ? changed(s, s.stops.filter((k) => k !== key)) : s))),
  }
}

/** Zmiana kolejności unieważnia przebieg linii; trzeba go wyznaczyć ponownie. */
const changed = (s: Sector, stops: string[]): Sector => ({ ...s, stops, legs: [] })

export function moveWithin(d: Day, sectorId: string, key: string, by: -1 | 1): Day {
  return {
    ...d,
    sectors: d.sectors.map((s) => {
      if (s.id !== sectorId) return s
      const i = s.stops.indexOf(key)
      const j = i + by
      if (i < 0 || j < 0 || j >= s.stops.length) return s
      const stops = [...s.stops]
      ;[stops[i], stops[j]] = [stops[j]!, stops[i]!]
      return changed(s, stops)
    }),
  }
}

export function moveToSector(d: Day, key: string, targetId: string): Day {
  if (d.sectors.find((s) => s.id === targetId)?.stops.includes(key) !== false) return d
  return {
    ...d,
    sectors: withoutEmpty(
      d.sectors.map((s) => {
        if (s.id === targetId) return changed(s, [...s.stops, key])
        return s.stops.includes(key) ? changed(s, s.stops.filter((k) => k !== key)) : s
      }),
    ),
  }
}

export const activeSector = (d: Day) => d.sectors.find((s) => s.id === d.activeSector) ?? null

export function remaining(d: Day, s: Sector): string[] {
  return s.stops.filter((k) => statusOf(d, k) === 'todo')
}
export const skipped = (d: Day, s: Sector) => s.stops.filter((k) => statusOf(d, k) === 'skipped')

export const nextSector = (d: Day): Sector | null =>
  d.sectors.find((s) => s.id !== d.activeSector && remaining(d, s).length > 0) ?? null

/** Blok po poprawieniu nazwy może okazać się już dodanym: wtedy zostaje jeden wpis. */
export function renameKey(d: Day, from: string, to: string): Day {
  if (from === to) return d
  const swap = (keys: string[]) => [...new Set(keys.map((k) => (k === from ? to : k)))]
  const seen = new Set<string>()
  return {
    ...d,
    stops: d.stops
      .map((s) => (s.key === from ? { ...s, key: to } : s))
      .filter((s) => !seen.has(s.key) && seen.add(s.key)),
    sectors: d.sectors.map((s) => (s.stops.includes(from) ? changed(s, swap(s.stops)) : s)),
  }
}

export const unplanned = (d: Day) => {
  const planned = new Set(d.sectors.flatMap((s) => s.stops))
  return d.stops.filter((s) => s.status === 'todo' && !planned.has(s.key)).map((s) => s.key)
}

export const byKey = (list: Building[]) => new Map(list.map((b) => [b.key, b]))
