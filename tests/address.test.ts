import { expect, test } from 'vitest'
import {
  buildingKey, buildingNumber, correctStreet, findAddresses, isAmbiguous, parseLine, streetMatch, suggestStreets,
  type TextLine,
} from '../src/logic/address'

test.each([
  ['os. Słoneczne 10/12', 'os. Słoneczne', '10'],
  ['Osiedle Słoneczne 10 m. 12', 'os. Słoneczne', '10'],
  ['OS. SŁONECZNE 10', 'os. SŁONECZNE', '10'],
  ['0s. Słoneczne 10/3', 'os. Słoneczne', '10'],
  ['ul. Długa 5A m. 3', 'ul. Długa', '5A'],
  ['ul. Długa 5 a/3', 'ul. Długa', '5A'],
  ['ul.Długa 5 m 3', 'ul. Długa', '5'],
  ['ul. 3 Maja 5/7', 'ul. 3 Maja', '5'],
  ['ul. 11 Listopada 20 lok. 4', 'ul. 11 Listopada', '20'],
  ['al. Jana Pawła II 12/14 m. 5', 'al. Jana Pawła II', '12/14'],
  ['os. Centrum A 1/20', 'os. Centrum A', '1'],
  ['os. Słoneczne 10 kl. B m. 5', 'os. Słoneczne', '10'],
  ['ul. Zażółta SA/7', 'ul. Zażółta', '5A'],
  ['Adres: ul. Gen. J. Bema 14, 00-000 Miastko', 'ul. Gen. J. Bema', '14'],
])('%s', (line, street, number) => {
  expect(parseLine(line)).toMatchObject({ street, number, certain: true })
})

test('zwykły tekst, kod pocztowy, data i kwota nie są adresem', () => {
  for (const s of ['00-000 Miastko 1', 'Jan Zmyślony', 'NIP 1234567890', 'ul. Długa', 'Miastko, 12.03.2026', 'Zmyślona Spółka z 0.0.', ''])
    expect(findAddresses([{ text: s }])).toEqual([])
})

test('numer mieszkania nigdy nie trafia do numeru budynku', () => {
  expect(buildingNumber('7/15')).toBe('7')
  expect(buildingNumber('7B/15')).toBe('7B')
  expect(buildingNumber('7 m.15')).toBe('7')
  expect(buildingNumber('7/9/15')).toBe('7/9')
})

const envelope: TextLine[] = [
  { text: 'Nadawca:', box: { x0: 0.05, y0: 0.05, x1: 0.2, y1: 0.08 } },
  { text: 'Zmyślona Spółka z o.o.', box: { x0: 0.05, y0: 0.09, x1: 0.4, y1: 0.12 } },
  { text: 'ul. Fikcyjna 3', box: { x0: 0.05, y0: 0.13, x1: 0.3, y1: 0.16 } },
  { text: '00-000 Inne', box: { x0: 0.05, y0: 0.17, x1: 0.3, y1: 0.2 } },
  { text: 'Sz. P. Jan Zmyślony', box: { x0: 0.5, y0: 0.6, x1: 0.9, y1: 0.65 } },
  { text: 'os. Słoneczne 10/12', box: { x0: 0.5, y0: 0.67, x1: 0.9, y1: 0.72 } },
  { text: '00-000 Miastko', box: { x0: 0.5, y0: 0.74, x1: 0.9, y1: 0.79 } },
]
test('z koperty wybierany jest adresat, nie nadawca, i bez nazwiska', () => {
  const r = findAddresses(envelope, { city: 'Miastko' })
  expect(r[0]).toMatchObject({ street: 'os. Słoneczne', number: '10' })
  expect(isAmbiguous(r)).toBe(false)
  expect(JSON.stringify(r)).not.toContain('Jan')
})
test('dwa podobne adresy bez wskazówek dają wybór', () => {
  const r = findAddresses([{ text: 'ul. Fikcyjna 3' }, { text: '00-000 Miastko' }, { text: 'ul. Długa 5' }, { text: '00-000 Miastko' }])
  expect(r).toHaveLength(2)
  expect(isAmbiguous(r)).toBe(true)
})
test('nazwa bez „ul.” wystarczy, gdy obok jest kod pocztowy', () => {
  expect(findAddresses([{ text: 'Długa 5/3' }, { text: '00-000 Miastko' }])[0]).toMatchObject({ street: 'Długa', number: '5' })
})

test('literówki z odczytu są poprawiane do znanych ulic', () => {
  const known = ['os. Słoneczne', 'ul. Długa', 'os. Centrum A', 'os. Centrum C']
  expect(correctStreet('os. Słoneezne', known)).toBe('os. Słoneczne')
  expect(correctStreet('Sloneczne', known)).toBe('os. Słoneczne')
  expect(correctStreet('os. Centrum B', known)).toBe('os. Centrum B')
  expect(streetMatch('os. Centrum A', 'Osiedle Centrum C')).toBe(0)
  expect(streetMatch('ul. Gen. J. Bema', 'Generała Józefa Bema')).toBe(2)
})

test('ten sam blok ma ten sam klucz niezależnie od zapisu', () => {
  const k = buildingKey('Miastko', 'os. Słoneczne', '10a')
  expect(buildingKey('MIASTKO', 'Osiedle SŁONECZNE', '10 A')).toBe(k)
  expect(buildingKey('Miastko', 'sloneczne', '10A')).toBe(k)
})

test('podpowiedzi ulic', () => {
  const known = ['ul. Długa', 'os. Słoneczne', 'ul. Słowicza']
  expect(suggestStreets('sł', known)).toEqual(['os. Słoneczne', 'ul. Słowicza'])
  expect(suggestStreets('', known)).toHaveLength(3)
})
