import { defaultSettings, emptyDay, type Building, type Day, type Settings } from '../model'
import { Vault } from './vault'

/**
 * Jedyne miejsce, przez które aplikacja czyta i zapisuje dane.
 * Konta i wspólna baza w przyszłości to druga implementacja tego interfejsu.
 */
export interface Repository {
  load(): Promise<AppData>
  saveBuildings(b: Building[]): Promise<void>
  saveDay(d: Day): Promise<void>
  saveSettings(s: Settings): Promise<void>
  loadCache(): Promise<Record<string, unknown>>
  saveCache(c: Record<string, unknown>): Promise<void>
  changePin(oldPin: string, newPin: string): Promise<void>
  close(): Promise<void>
}
export interface AppData {
  buildings: Building[]
  day: Day
  settings: Settings
}

export class LocalRepository implements Repository {
  constructor(private vault: Vault) {}

  async load(): Promise<AppData> {
    const [buildings, day, settings] = await Promise.all([
      this.vault.read<Building[]>('buildings'),
      this.vault.read<Day>('day'),
      this.vault.read<Settings>('settings'),
    ])
    return {
      buildings: buildings ?? [],
      day: { ...emptyDay(), ...day },
      settings: { ...defaultSettings(), ...settings },
    }
  }
  saveBuildings = (b: Building[]) => this.vault.write('buildings', b)
  saveDay = (d: Day) => this.vault.write('day', d)
  saveSettings = (s: Settings) => this.vault.write('settings', s)
  loadCache = async () => (await this.vault.read<Record<string, unknown>>('cache')) ?? {}
  saveCache = (c: Record<string, unknown>) => this.vault.write('cache', c)
  changePin = (a: string, b: string) => this.vault.changePin(a, b)
  close = () => this.vault.lock()
}
