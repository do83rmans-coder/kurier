import 'fake-indexeddb/auto'
import { afterEach, beforeEach, expect, test, vi } from 'vitest'
import { LocalRepository } from '../src/data/repository'
import {
  DamagedDataError, TooManyAttemptsError, Vault, WrongPinError, pinProblem, waitAfter,
} from '../src/data/vault'
import { dbGet, dbPut } from '../src/data/db'
import { defaultSettings, emptyDay, type Building } from '../src/model'

const PIN = '402817'
const SECRETS = ['KOD-ZMYSLONY-77', 'Zmyślona', 'wejście od podwórka', '51.234567', PIN]
const building: Building = {
  key: 'zmyslin|zmyslona|7', city: 'Zmyślin', street: 'ul. Zmyślona', number: '7',
  point: { lat: 51.234567, lon: 17.7654321 }, pointSource: 'manual', outline: null,
  entrances: [{ id: 'a', label: 'A', code: 'KOD-ZMYSLONY-77', note: 'wejście od podwórka' }],
  updatedAt: 1,
}

beforeEach(() => Vault.destroy())
afterEach(() => vi.useRealTimers())

/** Zrzut całej bazy jako surowe bajty: także to, co leży w ArrayBufferach. */
async function dump(): Promise<string> {
  const db = await new Promise<IDBDatabase>((ok) => {
    const r = indexedDB.open('kurier')
    r.onsuccess = () => ok(r.result)
  })
  let out = ''
  const walk = (v: unknown): void => {
    if (v instanceof ArrayBuffer) out += Buffer.from(v).toString('utf8') + '\n'
    else if (ArrayBuffer.isView(v)) out += Buffer.from(v.buffer as ArrayBuffer).toString('utf8') + '\n'
    else if (v instanceof CryptoKey) out += `klucz eksportowalny=${v.extractable}\n`
    else if (v && typeof v === 'object') for (const [k, x] of Object.entries(v)) { out += k + '='; walk(x) }
    else out += String(v) + '\n'
  }
  for (const s of db.objectStoreNames) {
    const os = db.transaction(s).objectStore(s)
    for (const r of [os.getAllKeys(), os.getAll()])
      walk(await new Promise((ok) => (r.onsuccess = () => ok(r.result))))
  }
  db.close()
  return out
}

test('w pamięci przeglądarki nie ma danych ani PIN-u otwartym tekstem', async () => {
  const repo = new LocalRepository(await Vault.create(PIN))
  await repo.saveBuildings([building])
  await repo.saveDay({ ...emptyDay(), car: building.point })
  await repo.saveSettings({ ...defaultSettings(), streets: ['ul. Zmyślona'] })
  await repo.saveCache({ 'Zmyślona 7': building.point })
  const raw = await dump()
  expect(raw).toContain('buildings')
  for (const s of SECRETS) expect(raw).not.toContain(s)
  expect(raw).toContain('eksportowalny=false')
  expect(raw).not.toContain('eksportowalny=true')
})

test('dobry PIN otwiera dane po ponownym uruchomieniu, zły nie', async () => {
  const repo = new LocalRepository(await Vault.create(PIN))
  await repo.saveBuildings([building])
  await repo.close()
  await expect(Vault.unlock('111222')).rejects.toBeInstanceOf(WrongPinError)
  const again = new LocalRepository(await Vault.unlock(PIN))
  expect((await again.load()).buildings).toEqual([building])
})

test('każdy zapis ma nowy IV i inny szyfrogram', async () => {
  const v = await Vault.create(PIN)
  type S = { iv: Uint8Array; data: ArrayBuffer }
  await v.write('x', { a: 1 })
  const one = (await dbGet<S>('records', 'x'))!
  await v.write('x', { a: 1 })
  const two = (await dbGet<S>('records', 'x'))!
  expect(Buffer.from(one.iv)).not.toEqual(Buffer.from(two.iv))
  expect(Buffer.from(one.data)).not.toEqual(Buffer.from(two.data))
})

test('zmieniony lub podmieniony zapis jest odrzucany', async () => {
  const v = await Vault.create(PIN)
  await v.write('a', { t: 1 })
  await v.write('b', { t: 2 })
  await dbPut('records', 'b', await dbGet('records', 'a'))
  await expect(v.read('b')).rejects.toBeInstanceOf(DamagedDataError)
})

test('po zablokowaniu nie da się czytać, a trwający zapis się kończy', async () => {
  const v = await Vault.create(PIN)
  void v.write('a', { t: 5 })
  await v.lock()
  await expect(v.read('a')).rejects.toThrow('zablokowany')
  expect(await (await Vault.unlock(PIN)).read('a')).toEqual({ t: 5 })
})

test('szybkie zapisy: zostaje ostatni stan, a obietnica czeka na utrwalenie', async () => {
  const v = await Vault.create(PIN)
  const jobs = Array.from({ length: 50 }, (_, i) => v.write('a', i))
  await jobs[3]
  expect(await v.read('a')).toBe(49)
})

test('błędne próby wydłużają czekanie i blokują nawet dobry PIN', async () => {
  await Vault.create(PIN)
  for (let i = 0; i < 3; i++) await expect(Vault.unlock('111222')).rejects.toBeInstanceOf(WrongPinError)
  await expect(Vault.unlock(PIN)).rejects.toBeInstanceOf(TooManyAttemptsError)
  expect(await Vault.waitMs()).toBeGreaterThan(0)
  vi.useFakeTimers({ toFake: ['Date'], now: Date.now() + 6000 })
  await Vault.unlock(PIN)
  expect(await Vault.waitMs()).toBe(0)
  for (let i = 1; i < 12; i++) expect(waitAfter(i + 1)).toBeGreaterThanOrEqual(waitAfter(i))
})

test('zmiana PIN-u wymaga starego i zachowuje dane', async () => {
  const v = await Vault.create(PIN)
  await v.write('a', 1)
  await expect(v.changePin('111222', '905518')).rejects.toBeInstanceOf(WrongPinError)
  await v.changePin(PIN, '905518')
  await expect(Vault.unlock(PIN)).rejects.toBeInstanceOf(WrongPinError)
  expect(await (await Vault.unlock('905518')).read('a')).toBe(1)
})

test('słabe PIN-y są odrzucane', () => {
  for (const p of ['12345', '000000', '123456', '987654', '12ab56', '']) expect(pinProblem(p)).not.toBeNull()
  expect(pinProblem(PIN)).toBeNull()
})
