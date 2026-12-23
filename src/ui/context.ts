import type { Store } from '../app/store'

/** To, czego ekrany potrzebują od powłoki aplikacji. */
export interface Ctx {
  store: Store
  go(tab: 'listy' | 'trasa' | 'kody'): void
  lock(): Promise<void>
  destroy(): Promise<void>
  setRunning(on: boolean): void
  touch(): void
}
