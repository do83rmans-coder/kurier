import { buildingKey, numberKey, streetKey } from '../logic/address'
import { addStop, byKey, freshDay, removeStop, renameKey, withStatus } from '../logic/day'
import type { Repository } from '../data/repository'
import { defaultSettings, emptyDay, mergeBuildings, type BackupContent, type Building, type City, type Day, type Settings, type StopStatus } from '../model'
import { locate, type Located } from '../services/geocode'
import { ServiceError } from '../services/http'
import type { Point } from '../logic/geo'

export type LocateState = 'busy' | 'missing' | 'offline'

/** Stan otwartej aplikacji. Istnieje tylko po odblokowaniu i znika po zablokowaniu. */
export class Store {
  private listeners = new Set<() => void>()
  readonly locating = new Map<string, LocateState>()
  private cache: Record<string, unknown> = {}
  private aliases = new Map<string, string>()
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
    s.day = freshDay(s.day)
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

  /** Zmienia kilka części stanu naraz, żeby ekrany nigdy nie zobaczyły stanu pośredniego. */
  private commit(c: { buildings?: Building[]; day?: Day; settings?: Partial<Settings> }) {
    if (c.buildings) this.buildings = c.buildings
    if (c.day) this.day = c.day
    if (c.settings) this.settings = { ...this.settings, ...c.settings }
    if (c.buildings) this.saving(this.repo.saveBuildings(this.buildings))
    if (c.day) this.saving(this.repo.saveDay(this.day))
    if (c.settings) this.saving(this.repo.saveSettings(this.settings))
    this.emit()
  }
  setDay = (day: Day) => this.commit({ day })
  setSettings = (settings: Partial<Settings>) => this.commit({ settings })
  private setBuildings = (buildings: Building[]) => this.commit({ buildings })

  /** Klucz po poprawieniu adresu; otwarte okna mogą jeszcze trzymać stary. */
  resolve(key: string): string {
    for (let i = 0; i < 20 && this.aliases.has(key); i++) key = this.aliases.get(key)!
    return key
  }
  private alias(from: string, to: string) {
    if (from === to) return
    this.aliases.delete(to)
    this.aliases.set(from, to)
  }
  building(key: string): Building | undefined {
    return this.exact(this.resolve(key))
  }
  /** Budynek dokładnie pod tym adresem, bez przekierowań ze starych kluczy. */
  private exact(key: string): Building | undefined {
    return this.buildings.find((b) => b.key === key)
  }
  updateBuilding(oldKey: string, change: Partial<Building>) {
    const key = this.resolve(oldKey)
    this.setBuildings(this.buildings.map((b) => (b.key === key ? { ...b, ...change, updatedAt: Date.now() } : b)))
  }
  /** Obrys z mapy to dane pomocnicze: nie zmienia daty edycji kodów. */
  setOutlines(found: Map<string, Building['outline']>) {
    if (found.size) this.setBuildings(this.buildings.map((b) => (found.has(b.key) ? { ...b, outline: found.get(b.key)! } : b)))
  }

  private ensureBuilding(street: string, number: string): string {
    const city = this.settings.city!.name
    const typed = street.trim().replace(/\s+/g, ' ')
    // Tylko inny zapis tej samej nazwy. Zgadywanie literówek zamieniłoby „Polna” w „Rolna”.
    const name = this.settings.streets.find((s) => streetKey(s) === streetKey(typed)) ?? typed
    const key = buildingKey(city, name, number)
    this.aliases.delete(key)
    if (!this.exact(key))
      this.setBuildings([
        ...this.buildings,
        { key, city, street: name, number: numberKey(number), point: null, pointSource: null, outline: null, entrances: [], updatedAt: Date.now() },
      ])
    this.rememberStreet(this.building(key)!.street)
    return key
  }
  /** Ulica na początek podpowiedzi; `instead` to nazwa, którą zastępuje. */
  private withStreet(street: string, instead = street): string[] {
    const drop = [streetKey(street), streetKey(instead)]
    return [street, ...this.settings.streets.filter((s) => !drop.includes(streetKey(s)))].slice(0, 500)
  }
  private rememberStreet(street: string) {
    this.setSettings({ streets: this.withStreet(street) })
  }

  /** Dodaje kupkę na dziś. Miejsce na mapie wyszukuje się w tle, więc można dodawać dalej. */
  addPile(street: string, number: string): { key: string; added: boolean } {
    const key = this.addToBase(street, number)
    const { day, added } = addStop(this.day, key)
    if (added) this.setDay(day)
    return { key, added }
  }
  addToBase(street: string, number: string): string {
    const typed = this.ensureBuilding(street, number)
    const known = this.cache[`adres|${typed}`] as Located | undefined
    if (known && !this.building(typed)!.point) this.adopt(typed, known)
    const key = this.resolve(typed)
    if (!this.building(key)!.point) void this.locateBuilding(key)
    return key
  }

  async locateBuilding(oldKey: string): Promise<void> {
    const key = this.resolve(oldKey)
    const b = this.building(key)
    const city = this.settings.city
    if (!b || !city || this.locating.get(key) === 'busy') return
    this.locating.set(key, 'busy')
    this.emit()
    try {
      const found = await locate(b.street, b.number, { ...city, name: b.city })
      if (!found) this.locating.set(key, 'missing')
      else {
        this.locating.delete(key)
        this.cache[`adres|${key}`] = found
        this.saving(this.repo.saveCache(this.cache))
        // Wskazanie palcem lub poprawienie adresu w międzyczasie jest ważniejsze niż ta odpowiedź.
        const now = this.exact(key)
        if (now && !now.point) this.adopt(key, found)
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
    const existing = newKey !== key ? this.exact(newKey) : undefined
    const merged: Building = {
      ...b,
      key: newKey,
      street: found.street,
      point: existing?.point ?? found.point,
      pointSource: existing?.pointSource ?? found.source,
      outline: existing?.outline ?? b.outline,
      entrances: [...(existing?.entrances ?? []), ...b.entrances],
    }
    this.alias(key, newKey)
    this.commit({
      buildings: [...this.buildings.filter((x) => x.key !== key && x.key !== newKey), merged],
      day: renameKey(this.day, key, newKey),
      settings: { streets: this.withStreet(found.street, b.street) },
    })
  }

  retryMissing() {
    for (const s of this.day.stops)
      if (!this.building(s.key)?.point && this.locating.get(s.key) !== 'missing') void this.locateBuilding(s.key)
  }

  placeByHand(oldKey: string, point: Point) {
    const key = this.resolve(oldKey)
    this.locating.delete(key)
    this.updateBuilding(key, { point, pointSource: 'manual', outline: null })
    this.setDay(this.withoutLegs(key))
  }
  private withoutLegs(key: string): Day {
    return { ...this.day, sectors: this.day.sectors.map((s) => (s.stops.includes(key) ? { ...s, legs: [] } : s)) }
  }

  /** Poprawia adres. Kody przechodzą na nowy adres; gdy taki blok już jest, wpisy się łączą. */
  renameBuilding(oldKey: string, street: string, number: string): string {
    const key = this.resolve(oldKey)
    const b = this.building(key)!
    const newKey = buildingKey(b.city, street, number)
    if (newKey === key) {
      this.updateBuilding(key, { street: street.trim() })
      return key
    }
    const target = this.exact(newKey)
    const next: Building = target
      ? { ...target, entrances: [...target.entrances, ...b.entrances], updatedAt: Date.now() }
      : { ...b, key: newKey, street: street.trim(), number: numberKey(number), point: null, pointSource: null, outline: null, updatedAt: Date.now() }
    this.alias(key, newKey)
    this.commit({
      buildings: [...this.buildings.filter((x) => x.key !== key && x.key !== newKey), next],
      day: renameKey(this.day, key, newKey),
      settings: { streets: this.withStreet(next.street) },
    })
    if (!next.point) void this.locateBuilding(newKey)
    return newKey
  }

  setStatus(oldKey: string, status: StopStatus) {
    const key = this.resolve(oldKey)
    this.setDay(withStatus(this.day, key, status))
  }
  removePile(oldKey: string) {
    const key = this.resolve(oldKey)
    this.setDay(removeStop(this.day, key))
  }
  deleteBuilding(oldKey: string) {
    const key = this.resolve(oldKey)
    this.commit({ day: removeStop(this.day, key), buildings: this.buildings.filter((b) => b.key !== key) })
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
    this.aliases.clear()
    await this.repo.close()
    this.buildings = []
    this.cache = {}
    this.day = emptyDay()
    this.settings = defaultSettings()
  }
}
