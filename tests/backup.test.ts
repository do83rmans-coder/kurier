import { expect, test } from 'vitest'
import { BackupFormatError, BackupPasswordError, exportBackup, importBackup } from '../src/data/backup'
import { mergeBuildings, type BackupContent, type Building } from '../src/model'

const PASSWORD = 'zmyślone długie hasło'
const b: Building = {
  key: 'miastko|zmyslona|7', city: 'Miastko', street: 'ul. Zmyślona', number: '7', point: null,
  pointSource: null, outline: null, updatedAt: 5,
  entrances: [{ id: '1', label: 'A', code: 'KOD-ZMYSLONY-77', note: 'od podwórka' }],
}
const content: BackupContent = { buildings: [b], city: null, streets: ['ul. Zmyślona'] }

test('eksport i import odtwarzają bazę, a plik nie zawiera niczego otwartym tekstem', async () => {
  const file = await exportBackup(content, PASSWORD)
  for (const s of ['KOD-ZMYSLONY', 'Zmy', 'Miastko', 'podw']) expect(file).not.toContain(s)
  expect(await importBackup(file, PASSWORD)).toEqual(content)
})

test('złe hasło i uszkodzony plik są odrzucane', async () => {
  const file = await exportBackup(content, PASSWORD)
  await expect(importBackup(file, 'inne długie hasło')).rejects.toBeInstanceOf(BackupPasswordError)
  const j = JSON.parse(file) as Record<string, string>
  const data = (j.data![0] === 'A' ? 'B' : 'A') + j.data!.slice(1)
  await expect(importBackup(JSON.stringify({ ...j, data }), PASSWORD)).rejects.toBeInstanceOf(BackupPasswordError)
  for (const bad of ['', '{}', 'null', '[]', '{"format":"inny"}', JSON.stringify({ ...j, iterations: 1 }),
    JSON.stringify({ ...j, iterations: 1e12 }), JSON.stringify({ ...j, salt: '%%%' })])
    await expect(importBackup(bad, PASSWORD)).rejects.toBeInstanceOf(BackupFormatError)
})

test('poprawnie zaszyfrowana, ale błędna zawartość też jest odrzucana', async () => {
  const evil = { ...content, buildings: [{ ...b, point: { lat: 999, lon: 0 } }] } as BackupContent
  await expect(importBackup(await exportBackup(evil, PASSWORD), PASSWORD)).rejects.toBeInstanceOf(BackupFormatError)
})

test('krótkie hasło jest odrzucane', async () => {
  await expect(exportBackup(content, 'krótkie')).rejects.toThrow('co najmniej')
  await expect(exportBackup(content, 'aaaaaaaaaaaaaaa')).rejects.toThrow('proste')
})

test('łączenie: nowszy zapis wygrywa, pusty nie kasuje kodów', () => {
  const newer = { ...b, updatedAt: 9, entrances: [{ id: '1', label: 'A', code: 'X-NOWY', note: '' }] }
  const empty = { ...b, updatedAt: 99, entrances: [] }
  expect(mergeBuildings([b], [newer])[0]!.entrances[0]!.code).toBe('X-NOWY')
  expect(mergeBuildings([newer], [b])).toEqual([newer])
  expect(mergeBuildings([b], [empty])).toEqual([b])
  expect(mergeBuildings([empty], [b])).toEqual([b])
})
