import { parseBackupContent, type BackupContent } from '../model'

/** Kopia zapasowa: zawsze zaszyfrowana osobnym hasłem, niezależnie od PIN-u i telefonu. */
export const BACKUP_ITERATIONS = 1_000_000
export const MIN_PASSWORD = 12
export const MAX_BACKUP_BYTES = 20_000_000
const FORMAT = 'kurier-kopia'

export class BackupFormatError extends Error {
  constructor() {
    super('To nie jest prawidłowa kopia zapasowa Kuriera albo plik jest uszkodzony.')
  }
}
export class BackupPasswordError extends Error {
  constructor() {
    super('Złe hasło albo uszkodzony plik. Nic nie zostało zmienione.')
  }
}

const enc = new TextEncoder()

function toBase64(bytes: Uint8Array): string {
  let s = ''
  for (let i = 0; i < bytes.length; i += 0x8000)
    s += String.fromCharCode(...bytes.subarray(i, i + 0x8000))
  return btoa(s)
}
function fromBase64(s: unknown): Uint8Array<ArrayBuffer> {
  if (typeof s !== 'string') throw new BackupFormatError()
  try {
    return Uint8Array.from(atob(s), (c) => c.charCodeAt(0))
  } catch {
    throw new BackupFormatError()
  }
}

async function deriveKey(password: string, salt: Uint8Array<ArrayBuffer>, iterations: number) {
  const base = await crypto.subtle.importKey(
    'raw',
    enc.encode(password.normalize('NFC')),
    'PBKDF2',
    false,
    ['deriveKey'],
  )
  return crypto.subtle.deriveKey(
    { name: 'PBKDF2', hash: 'SHA-256', salt, iterations },
    base,
    { name: 'AES-GCM', length: 256 },
    false,
    ['encrypt', 'decrypt'],
  )
}
const aad = (iterations: number) => enc.encode(`${FORMAT}/1/${iterations}`)

export function passwordProblem(password: string): string | null {
  if (password.length < MIN_PASSWORD) return `Hasło musi mieć co najmniej ${MIN_PASSWORD} znaków.`
  if (new Set(password).size < 5) return 'Hasło jest zbyt proste.'
  return null
}

export async function exportBackup(content: BackupContent, password: string): Promise<string> {
  const problem = passwordProblem(password)
  if (problem) throw new Error(problem)
  const salt = crypto.getRandomValues(new Uint8Array(16))
  const iv = crypto.getRandomValues(new Uint8Array(12))
  const key = await deriveKey(password, salt, BACKUP_ITERATIONS)
  const data = await crypto.subtle.encrypt(
    { name: 'AES-GCM', iv, additionalData: aad(BACKUP_ITERATIONS) },
    key,
    enc.encode(JSON.stringify(content)),
  )
  return JSON.stringify({
    format: FORMAT,
    version: 1,
    iterations: BACKUP_ITERATIONS,
    salt: toBase64(salt),
    iv: toBase64(iv),
    data: toBase64(new Uint8Array(data)),
  })
}

/** Zwraca sprawdzoną zawartość. Niczego nie zapisuje; o połączeniu z bazą decyduje wywołujący. */
export async function importBackup(file: string, password: string): Promise<BackupContent> {
  if (file.length > MAX_BACKUP_BYTES) throw new BackupFormatError()
  let j: Record<string, unknown>
  try {
    j = JSON.parse(file) as Record<string, unknown>
  } catch {
    throw new BackupFormatError()
  }
  const iterations = j?.iterations
  if (
    j?.format !== FORMAT ||
    j.version !== 1 ||
    typeof iterations !== 'number' ||
    !Number.isInteger(iterations) ||
    iterations < 100_000 ||
    iterations > 10_000_000
  )
    throw new BackupFormatError()
  const salt = fromBase64(j.salt)
  const iv = fromBase64(j.iv)
  const data = fromBase64(j.data)
  if (salt.length !== 16 || iv.length !== 12 || data.length < 16) throw new BackupFormatError()
  const key = await deriveKey(password, salt, iterations)
  let plain: ArrayBuffer
  try {
    plain = await crypto.subtle.decrypt(
      { name: 'AES-GCM', iv, additionalData: aad(iterations) },
      key,
      data,
    )
  } catch {
    throw new BackupPasswordError()
  }
  try {
    return parseBackupContent(JSON.parse(new TextDecoder().decode(plain)))
  } catch {
    throw new BackupFormatError()
  }
}
