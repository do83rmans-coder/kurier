import type { Point } from './logic/geo'

export interface Entrance {
  id: string
  label: string
  code: string
  note: string
}

export type PointSource = 'gugik' | 'osm' | 'manual'
export type Ring = [number, number][]

/** Budynek w bazie. Klucz to znormalizowany adres, więc ten sam blok istnieje raz. */
export interface Building {
  key: string
  city: string
  street: string
  number: string
  point: Point | null
  pointSource: PointSource | null
  /** Obrys z danych mapy: pierścienie [lon, lat]. */
  outline: Ring[] | null
  entrances: Entrance[]
  updatedAt: number
}

export type StopStatus = 'todo' | 'done' | 'skipped'
export interface Stop {
  key: string
  status: StopStatus
}

/** Przebieg trasy [lon, lat] do kolejnego celu. */
export interface Leg {
  /** Klucz budynku albo 'auto'. */
  from: string
  to: string
  meters: number
  line: [number, number][]
}

export interface Sector {
  id: string
  /** Proponowane miejsce postoju. */
  parking: Point
  stops: string[]
  meters: number
  legs: Leg[]
  /** Kolejność policzona w linii prostej, bo usługa tras nie odpowiedziała. */
  approximate: boolean
  /** Kolejność zmieniona ręcznie; aplikacja jej sama nie przestawia. */
  manual?: boolean
}

export interface Day {
  /** Dzień pierwszej kupki, RRRR-MM-DD. */
  date?: string
  stops: Stop[]
  sectors: Sector[]
  car: Point | null
  activeSector: string | null
}

export interface City {
  name: string
  region: string
  point: Point | null
}

export interface Settings {
  city: City | null
  maxLoopMeters: number
  lockMinutes: number
  routeLockMinutes: number
  streets: string[]
  lastBackupAt: number | null
}

export const defaultSettings = (): Settings => ({
  city: null,
  maxLoopMeters: 3000,
  lockMinutes: 5,
  routeLockMinutes: 240,
  streets: [],
  lastBackupAt: null,
})
export const emptyDay = (): Day => ({ stops: [], sectors: [], car: null, activeSector: null })

/* ---- Sprawdzanie danych z pliku kopii: nic z zewnątrz nie wchodzi bez kontroli. ---- */

type Obj = Record<string, unknown>
const isObj = (v: unknown): v is Obj => typeof v === 'object' && v !== null && !Array.isArray(v)

function text(v: unknown, max: number): string {
  if (typeof v !== 'string' || v.length > max) throw new Error('Zły tekst w kopii.')
  return v
}
function finite(v: unknown, min: number, max: number): number {
  if (typeof v !== 'number' || !Number.isFinite(v) || v < min || v > max)
    throw new Error('Zła liczba w kopii.')
  return v
}
function list<T>(v: unknown, max: number, item: (x: unknown) => T): T[] {
  if (!Array.isArray(v) || v.length > max) throw new Error('Zła lista w kopii.')
  return v.map(item)
}
function point(v: unknown): Point | null {
  if (v === null) return null
  if (!isObj(v)) throw new Error('Zły punkt w kopii.')
  return { lat: finite(v.lat, -90, 90), lon: finite(v.lon, -180, 180) }
}
function building(v: unknown): Building {
  if (!isObj(v)) throw new Error('Zły budynek w kopii.')
  const source = v.pointSource
  if (source !== null && source !== 'gugik' && source !== 'osm' && source !== 'manual')
    throw new Error('Złe źródło w kopii.')
  return {
    key: text(v.key, 300),
    city: text(v.city, 100),
    street: text(v.street, 150),
    number: text(v.number, 20),
    point: point(v.point),
    pointSource: source,
    outline:
      v.outline === null
        ? null
        : list(v.outline, 50, (ring) =>
            list(ring, 5000, (c): [number, number] => {
              if (!Array.isArray(c) || c.length !== 2) throw new Error('Zły obrys w kopii.')
              return [finite(c[0], -180, 180), finite(c[1], -90, 90)]
            }),
          ),
    entrances: list(v.entrances, 200, (e) => {
      if (!isObj(e)) throw new Error('Zła klatka w kopii.')
      return {
        id: text(e.id, 60),
        label: text(e.label, 30),
        code: text(e.code, 60),
        note: text(e.note, 300),
      }
    }),
    updatedAt: finite(v.updatedAt, 0, 1e15),
  }
}

export interface BackupContent {
  buildings: Building[]
  city: City | null
  streets: string[]
}

export function parseBackupContent(v: unknown): BackupContent {
  if (!isObj(v)) throw new Error('Zła zawartość kopii.')
  const c = v.city
  if (c !== null && !isObj(c)) throw new Error('Zła miejscowość w kopii.')
  return {
    buildings: list(v.buildings, 20_000, building),
    city: c ? { name: text(c.name, 100), region: text(c.region, 200), point: point(c.point) } : null,
    streets: list(v.streets, 5000, (s) => text(s, 150)),
  }
}

/** Łączy kopię z bazą w telefonie. Przy tym samym adresie wygrywa nowszy zapis. */
export function mergeBuildings(current: Building[], incoming: Building[]): Building[] {
  const map = new Map(current.map((b) => [b.key, b]))
  for (const b of incoming) {
    const old = map.get(b.key)
    if (!old) map.set(b.key, b)
    // Pusty wpis nigdy nie kasuje kodów, nawet gdy jest nowszy.
    else if (old.entrances.length === 0 && b.entrances.length > 0) map.set(b.key, b)
    else if (b.updatedAt > old.updatedAt && b.entrances.length > 0) map.set(b.key, b)
  }
  return [...map.values()]
}
