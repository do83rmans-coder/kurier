import { buildingKey, correctStreet, numberKey, streetKey } from '../logic/address'
import { addStop, byKey, removeStop, renameKey, withStatus } from '../logic/day'
import type { Repository } from '../data/repository'
import { mergeBuildings, type BackupContent, type Building, type City, type Day, type Settings, type StopStatus } from '../model'
import { locate, type Located } from '../services/geocode'
import { ServiceError } from '../services/http'
import type { Point } from '../logic/geo'

export type LocateState = 'busy' | 'missing' | 'offline'

/** Stan otwartej aplikacji. Istnieje tylko po odblokowaniu i znika po zablokowaniu. */
export class Store {
  private listeners = new Set<() => void>()
  readonly locating = new Map<string, LocateState>()
  private cache: Record<string, unknown> = {}
  private constructor(
    private repo: Repository,
    public buildings: Building[],
    public day: Day,
    public settings: Settings,
    private onSaveError: () => void,
  ) {}

  static async open(repo: Repository, onSaveError: () => void): Promise<Store> {
    const d = await repo.load()
    const s = new Store(repo, d.buildings, d.day, d.settings, onSaveError)
    // Uszkodzona pamięć podręczna map to nie powód, żeby nie otworzyć bazy kodów.
    s.cache = await repo.loadCache().catch(() => ({}))
    return s
  }

  onChange(fn: () => void): () => void {
    this.listeners.add(fn)
    return () => this.listeners.delete(fn)
  }
  private emit() {
    for (const fn of [...this.listeners]) fn()
  }
  private lastSave: Promise<boolean> = Promise.resolve(true)
  private saving(p: Promise<void>) {
    const before = this.lastSave
    const now = p.then(() => true, () => { this.onSaveError(); return false })
    this.lastSave = Promise.all([before, now]).then((r) => r[1])
  }
  /** Prawda, gdy ostatnia zmiana jest już zaszyfrowana i utrwalona w telefonie. */
  saved(): Promise<boolean> {
    return this.lastSave
  }

  setDay(day: Day) {
    this.day = day
    this.saving(this.repo.saveDay(day))
    this.emit()
  }
  setSettings(change: Partial<Settings>) {
    this.settings = { ...this.settings, ...change }
    this.saving(this.repo.saveSettings(this.settings))
    this.emit()
  }
  private setBuildings(list: Building[]) {
    this.buildings = list
    this.saving(this.repo.saveBuildings(list))
    this.emit()
  }

  building(key: string): Building | undefined {
    return this.buildings.find((b) => b.key === key)
  }
  updateBuilding(key: string, change: Partial<Building>) {
    this.setBuildings(this.buildings.map((b) => (b.key === key ? { ...b, ...change, updatedAt: Date.now() } : b)))
  }
  /** Obrys z mapy to dane pomocnicze: nie zmienia daty edycji kodów. */
  setOutlines(found: Map<string, Building['outline']>) {
    if (found.size) this.setBuildings(this.buildings.map((b) => (found.has(b.key) ? { ...b, outline: found.get(b.key)! } : b)))
  }

  private ensureBuilding(street: string, number: string): string {
    const city = this.settings.city!.name
    const name = correctStreet(street.trim().replace(/\s+/g, ' '), this.settings.streets)
    const key = buildingKey(city, name, number)
    if (!this.building(key))
      this.setBuildings([
        ...this.buildings,
        { key, city, street: name, number: numberKey(number), point: null, pointSource: null, outline: null, entrances: [], updatedAt: Date.now() },
      ])
    this.rememberStreet(this.building(key)!.street)
    return key
  }
  private rememberStreet(street: string) {
    const rest = this.settings.streets.filter((s) => streetKey(s) !== streetKey(street))
    this.setSettings({ streets: [street, ...rest].slice(0, 500) })
  }

  /** Dodaje kupkę na dziś. Miejsce na mapie wyszukuje się w tle, więc można dodawać dalej. */
  addPile(street: string, number: string): { key: string; added: boolean } {
    const key = this.ensureBuilding(street, number)
    const { day, added } = addStop(this.day, key)
    if (added) this.setDay(day)
    if (!this.building(key)!.point) void this.locateBuilding(key)
    return { key, added }
  }
  addToBase(street: string, number: string): string {
    const key = this.ensureBuilding(street, number)
    if (!this.building(key)!.point) void this.locateBuilding(key)
    return key
  }

  async locateBuilding(key: string): Promise<void> {
    const b = this.building(key)
    const city = this.settings.city
    if (!b || !city || this.locating.get(key) === 'busy') return
    this.locating.set(key, 'busy')
    this.emit()
    try {
      let found = this.cache[`adres|${key}`] as Located | undefined | null
      if (!found) {
        found = await locate(b.street, b.number, { ...city, name: b.city })
        if (found) {
          this.cache[`adres|${key}`] = found
          this.saving(this.repo.saveCache(this.cache))
        }
      }
      if (!found) this.locating.set(key, 'missing')
      else {
        this.locating.delete(key)
        // Wskazanie palcem w międzyczasie jest ważniejsze niż odpowiedź usługi.
        if (this.building(key) && !this.building(key)!.point) this.adopt(key, found)
      }
    } catch (e) {
      if (e instanceof ServiceError) this.locating.set(key, 'offline')
      else this.locating.delete(key)
    }
    this.emit()
  }

  /** Przyjmuje miejsce i urzędową nazwę; „Bema 5” i „Generała Józefa Bema 5” to jeden blok. */
  private adopt(key: string, found: Located) {
    const b = this.building(key)!
    const newKey = buildingKey(b.city, found.street, b.number)
    const existing = newKey !== key ? this.building(newKey) : undefined
    const merged: Building = {
      ...b,
      key: newKey,
      street: found.street,
      point: existing?.point ?? found.point,
      pointSource: existing?.pointSource ?? found.source,
      outline: existing?.outline ?? b.outline,
      entrances: [...(existing?.entrances ?? []), ...b.entrances],
    }
    this.setBuildings([...this.buildings.filter((x) => x.key !== key && x.key !== newKey), merged])
    if (newKey !== key) {
      this.setDay(renameKey(this.day, key, newKey))
      this.setSettings({ streets: this.settings.streets.filter((s) => streetKey(s) !== streetKey(b.street)) })
    }
    this.rememberStreet(found.street)
  }

  retryMissing() {
    for (const s of this.day.stops)
      if (!this.building(s.key)?.point && this.locating.get(s.key) !== 'missing') void this.locateBuilding(s.key)
  }

  placeByHand(key: string, point: Point) {
    this.locating.delete(key)
    this.updateBuilding(key, { point, pointSource: 'manual', outline: null })
    this.setDay(this.withoutLegs(key))
  }
  private withoutLegs(key: string): Day {
    return { ...this.day, sectors: this.day.sectors.map((s) => (s.stops.includes(key) ? { ...s, legs: [] } : s)) }
  }

  /** Poprawia adres. Kody przechodzą na nowy adres; gdy taki blok już jest, wpisy się łączą. */
  renameBuilding(key: string, street: string, number: string): string {
    const b = this.building(key)!
    const newKey = buildingKey(b.city, street, number)
    if (newKey === key) {
      this.updateBuilding(key, { street: street.trim() })
      return key
    }
    const target = this.building(newKey)
    const next: Building = target
      ? { ...target, entrances: [...target.entrances, ...b.entrances], updatedAt: Date.now() }
      : { ...b, key: newKey, street: street.trim(), number: numberKey(number), point: null, pointSource: null, outline: null, updatedAt: Date.now() }
    this.setBuildings([...this.buildings.filter((x) => x.key !== key && x.key !== newKey), next])
    this.setDay(renameKey(this.day, key, newKey))
    this.rememberStreet(next.street)
    if (!next.point) void this.locateBuilding(newKey)
    return newKey
  }

  setStatus(key: string, status: StopStatus) {
    this.setDay(withStatus(this.day, key, status))
  }
  removePile(key: string) {
    this.setDay(removeStop(this.day, key))
  }
  deleteBuilding(key: string) {
    this.setDay(removeStop(this.day, key))
    this.setBuildings(this.buildings.filter((b) => b.key !== key))
    delete this.cache[`adres|${key}`]
    this.saving(this.repo.saveCache(this.cache))
  }

  setCity(city: City) {
    this.setSettings({ city })
    this.retryMissing()
  }

  backupContent = (): BackupContent => ({
    buildings: this.buildings,
    city: this.settings.city,
    streets: this.settings.streets,
  })
  restore(c: BackupContent) {
    this.setBuildings(mergeBuildings(this.buildings, c.buildings))
    this.setSettings({
      city: this.settings.city ?? c.city,
      streets: [...new Set([...this.settings.streets, ...c.streets])].slice(0, 500),
    })
  }
  changePin = (a: string, b: string) => this.repo.changePin(a, b)

  /** Budynki z miejscem na mapie. */
  places(keys: string[]): { key: string; point: Point }[] {
    const map = byKey(this.buildings)
    return keys.flatMap((key) => {
      const point = map.get(key)?.point
      return point ? [{ key, point }] : []
    })
  }

  async close(): Promise<void> {
    this.listeners.clear()
    await this.repo.close()
    this.buildings = []
    this.cache = {}
  }
}
