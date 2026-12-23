import { afterEach, beforeEach, expect, test, vi } from 'vitest'
import { Store } from '../src/app/store'
import type { AppData, Repository } from '../src/data/repository'
import { defaultSettings, emptyDay, type Building } from '../src/model'

let registry: Record<string, string> = {}
beforeEach(() => {
  vi.useFakeTimers()
  registry = {}
  vi.stubGlobal('fetch', async (u: URL) => {
    const name = Object.keys(registry).find((k) => u.searchParams.get('address') === `Zmyślin, ${k}`)
    const m = /^(.*) (\S+)$/.exec(name ?? '')
    return new Response(JSON.stringify({ features: [], results: m ? { 1: { city: 'Zmyślin', street: registry[name!], number: m[2], x: '19', y: '52' } } : null }))
  })
})
afterEach(() => { vi.unstubAllGlobals(); vi.useRealTimers() })

async function open(data: Partial<AppData> = {}) {
  const nothing = async () => {}
  const repo: Repository = {
    load: async () => ({ buildings: [], day: emptyDay(), settings: { ...defaultSettings(), city: { name: 'Zmyślin', region: '', point: { lat: 52, lon: 19 } } }, ...data }),
    saveBuildings: nothing, saveDay: nothing, saveSettings: nothing, saveCache: nothing, loadCache: async () => ({}), changePin: nothing, close: nothing,
  }
  return Store.open(repo, () => { throw new Error('zapis') })
}
const entrance = { id: '1', label: 'A', code: 'KOD-ZMYSLONY-77', note: '' }

test('kod wpisany w chwili zmiany nazwy ulicy na urzędową nie ginie', async () => {
  registry['Kowala 5'] = 'Generała Zmyślonego Kowala'
  const s = await open()
  const { key } = s.addPile('ul. Kowala', '5')
  await vi.runAllTimersAsync()
  expect(s.buildings[0]!.street).toBe('ul. Generała Zmyślonego Kowala')
  expect(s.buildings[0]!.key).not.toBe(key)
  // Okno edycji trzyma jeszcze stary klucz.
  expect(s.building(key)).toBe(s.buildings[0])
  s.updateBuilding(key, { entrances: [entrance] })
  expect(s.buildings[0]!.entrances).toEqual([entrance])
  s.setStatus(key, 'done')
  expect(s.day.stops).toEqual([{ key: s.buildings[0]!.key, status: 'done' }])
})

test('krótka nazwa znanego bloku od razu trafia w ten sam blok', async () => {
  registry['Kowala 5'] = 'Generała Zmyślonego Kowala'
  const s = await open()
  s.addPile('Kowala', '5')
  await vi.runAllTimersAsync()
  const again = s.addPile('Kowala', '5')
  expect(again.added).toBe(false)
  expect(s.building(again.key)).toBeDefined()
  expect(s.buildings).toHaveLength(1)
  expect(s.day.stops).toHaveLength(1)
})

test('podobna nazwa nie zamienia się w inną ulicę', async () => {
  registry['Lipna 5'] = 'Lipna'
  const s = await open()
  s.addPile('Lipna', '5')
  await vi.runAllTimersAsync()
  registry['Lipka 5'] = 'Lipna'
  s.addPile('Lipka', '5')
  await vi.runAllTimersAsync()
  expect(s.buildings.map((b) => [b.street, b.point !== null])).toEqual([['Lipna', true], ['Lipka', false]])
})

test('poprawienie adresu na istniejący łączy kody i działa w obie strony', async () => {
  const s = await open()
  const a = s.addPile('Lipna', '5').key
  const b = s.addPile('Lipna', '6').key
  s.updateBuilding(a, { entrances: [entrance] })
  s.renameBuilding(a, 'Lipna', '6')
  expect(s.buildings).toHaveLength(1)
  expect(s.building(a)!.entrances).toEqual([entrance])
  s.renameBuilding(b, 'Lipna', '5')
  expect(s.building(a)!.number).toBe('5')
  expect(s.building(b)!.number).toBe('5')
})

test('po poprawieniu numeru stary adres można dodać od nowa jako osobny blok', async () => {
  const s = await open()
  const a = s.addPile('Lipna', '5').key
  s.renameBuilding(a, 'Lipna', '6')
  expect(s.building(s.addPile('Lipna', '5').key)!.number).toBe('5')
  expect(s.buildings.map((b) => b.number).sort()).toEqual(['5', '6'])
})

test('ekrany nie widzą listy z budynkiem, którego nie ma w bazie', async () => {
  const s = await open()
  const { key } = s.addPile('Lipna', '5')
  s.onChange(() => { for (const x of s.day.stops) expect(s.building(x.key)).toBeDefined() })
  s.renameBuilding(key, 'Klonowa', '1')
  s.deleteBuilding(key)
  expect(s.day.stops).toEqual([])
})

test('zrobiony blok można dodać ponownie, a wczorajsza skończona lista znika', async () => {
  const s = await open()
  const { key } = s.addPile('Lipna', '5')
  s.setStatus(key, 'done')
  expect(s.addPile('Lipna', '5').added).toBe(true)
  expect(s.day.stops[0]!.status).toBe('todo')
  const old = { ...emptyDay(), date: '2020-01-01' }
  expect((await open({ day: { ...old, stops: [{ key, status: 'done' }] } })).day.stops).toEqual([])
  expect((await open({ day: { ...old, stops: [{ key, status: 'todo' }] }, buildings: [{ key } as Building] })).day.stops).toHaveLength(1)
})
