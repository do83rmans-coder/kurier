import { expect, test } from 'vitest'
import { addStop, moveToSector, moveWithin, nextSector, removeStop, renameKey, unplanned, withStatus } from '../src/logic/day'
import { remainingLine, type LonLat } from '../src/logic/geo'
import { emptyDay, type Day, type Sector } from '../src/model'

const sector = (id: string, stops: string[]): Sector => ({ id, stops, parking: { lat: 52, lon: 19 }, meters: 1, legs: [{ from: 'auto', to: 'auto', meters: 1, line: [] }], approximate: false })
const day: Day = { ...emptyDay(), stops: ['a', 'b', 'c'].map((key) => ({ key, status: 'todo' })), sectors: [sector('1', ['a', 'b']), sector('2', ['c'])], activeSector: '1' }

test('drugi skan tego samego bloku nie tworzy duplikatu', () => {
  const one = addStop(emptyDay(), 'x')
  expect(one.added).toBe(true)
  expect(addStop(one.day, 'x')).toEqual({ day: one.day, added: false })
})
test('ręczna zmiana kolejności i sektora', () => {
  expect(moveWithin(day, '1', 'a', 1).sectors[0]).toMatchObject({ stops: ['b', 'a'], legs: [] })
  expect(moveWithin(day, '1', 'a', -1).sectors[0]!.legs).toHaveLength(1)
  expect(moveToSector(day, 'c', '1').sectors.map((s) => s.stops)).toEqual([['a', 'b', 'c']])
  expect(removeStop(day, 'c').sectors).toHaveLength(1)
})
test('następny sektor to pierwszy z niezrobionymi budynkami', () => {
  expect(nextSector(day)?.id).toBe('2')
  expect(nextSector(withStatus(day, 'c', 'done'))).toBeNull()
})
test('poprawienie nazwy na już dodany blok łączy wpisy', () => {
  const d = renameKey(day, 'b', 'a')
  expect(d.stops.map((s) => s.key)).toEqual(['a', 'c'])
  expect(d.sectors[0]!.stops).toEqual(['a'])
})
test('budynki dodane po ułożeniu trasy są zgłaszane', () => {
  expect(unplanned(addStop(day, 'z').day)).toEqual(['z'])
})
test('przebyta część linii znika', () => {
  const line: LonLat[] = [[19, 52], [19.01, 52], [19.01, 52.01]]
  const r = remainingLine(line, { lat: 52.0001, lon: 19.005 })
  expect(r.line[0]![0]).toBeCloseTo(19.005, 4)
  expect(r.line).toHaveLength(3)
  expect(r.off).toBeCloseTo(11, 0)
})
