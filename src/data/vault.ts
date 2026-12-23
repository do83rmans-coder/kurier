import { dbDestroy, dbGet, dbPut, dbUpdate } from './db'

/**
 * Sejf: wszystkie dane aplikacji leżą w telefonie jako AES-GCM.
 *
 * Losowy klucz danych (DEK) jest zawinięty kluczem, do którego odtworzenia trzeba naraz
 * PIN-u i nieeksportowalnego klucza urządzenia:
 *   KEK = HMAC(klucz urządzenia, PBKDF2(PIN, losowa sól))
 * Ani PIN, ani DEK nie są nigdzie zapisywane.
 */
export const PIN_ITERATIONS = 1_000_000
const PIN_PATTERN = /^\d{6,12}$/

interface Meta {
  v: 1
  salt: Uint8Array<ArrayBuffer>
  iterations: number
  iv: Uint8Array<ArrayBuffer>
  wrapped: ArrayBuffer
  deviceKey: CryptoKey
  failures: number
  lastFailureAt: number
}
interface Sealed {
  iv: Uint8Array<ArrayBuffer>
  data: ArrayBuffer
}

export class WrongPinError extends Error {
  constructor(readonly waitMs: number) {
    super('Nieprawidłowy PIN.')
  }
}
export class TooManyAttemptsError extends Error {
  constructor(readonly waitMs: number) {
    super('Za dużo prób.')
  }
}
export class DamagedDataError extends Error {
  constructor() {
    super('Zapisane dane są uszkodzone.')
  }
}

const enc = new TextEncoder()
const dec = new TextDecoder()
const random = (n: number) => crypto.getRandomValues(new Uint8Array(n))

/** Zwraca powód odrzucenia PIN-u albo null, gdy PIN jest dobry. */
export function pinProblem(pin: string): string | null {
  if (!PIN_PATTERN.test(pin)) return 'PIN musi mieć od 6 do 12 cyfr.'
  const steps = new Set([...pin].slice(1).map((c, i) => Number(c) - Number(pin[i])))
  if (steps.size === 1 && [0, 1, -1].includes([...steps][0]!))
    return 'Ten PIN jest zbyt łatwy do odgadnięcia.'
  return null
}

/** Ile trzeba odczekać po kolejnych błędnych próbach. */
export function waitAfter(failures: number): number {
  const s = [0, 0, 0, 5, 15, 30, 60, 300, 900]
  return (s[failures] ?? 3600) * 1000
}

function remainingWait(meta: Meta, now: number): number {
  const wait = waitAfter(meta.failures)
  // Cofnięcie zegara nie skraca czekania.
  const elapsed = Math.max(0, now - meta.lastFailureAt)
  return Math.max(0, wait - elapsed)
}

async function deriveKek(pin: string, meta: Pick<Meta, 'salt' | 'iterations' | 'deviceKey'>) {
  const base = await crypto.subtle.importKey('raw', enc.encode(pin), 'PBKDF2', false, ['deriveBits'])
  const bits = await crypto.subtle.deriveBits(
    { name: 'PBKDF2', hash: 'SHA-256', salt: meta.salt, iterations: meta.iterations },
    base,
    256,
  )
  const mixed = await crypto.subtle.sign('HMAC', meta.deviceKey, bits)
  return crypto.subtle.importKey('raw', mixed, 'AES-GCM', false, ['encrypt', 'decrypt'])
}

const WRAP_AAD = enc.encode('kurier/klucz/1')

async function wrap(dek: Uint8Array<ArrayBuffer>, pin: string, deviceKey: CryptoKey) {
  const salt = random(16)
  const iv = random(12)
  const iterations = PIN_ITERATIONS
  const kek = await deriveKek(pin, { salt, iterations, deviceKey })
  const wrapped = await crypto.subtle.encrypt({ name: 'AES-GCM', iv, additionalData: WRAP_AAD }, kek, dek)
  return { salt, iv, iterations, wrapped }
}

async function unwrap(pin: string): Promise<{ dek: Uint8Array<ArrayBuffer>; meta: Meta }> {
  const now = Date.now()
  let blocked = 0
  // Próba jest liczona PRZED sprawdzeniem, więc zamknięcie aplikacji jej nie cofa.
  const meta = await dbUpdate<Meta>('meta', 'vault', (m) => {
    if (!m) throw new Error('Brak sejfu.')
    // Zegar cofnięty: czekanie liczy się od teraz, żeby nie trwało bez końca.
    if (now < m.lastFailureAt) m = { ...m, lastFailureAt: now }
    blocked = remainingWait(m, now)
    return blocked > 0 ? m : { ...m, failures: m.failures + 1, lastFailureAt: now }
  })
  if (blocked > 0) throw new TooManyAttemptsError(blocked)
  const kek = await deriveKek(pin, meta)
  let raw: ArrayBuffer
  try {
    raw = await crypto.subtle.decrypt(
      { name: 'AES-GCM', iv: meta.iv, additionalData: WRAP_AAD },
      kek,
      meta.wrapped,
    )
  } catch {
    throw new WrongPinError(waitAfter(meta.failures))
  }
  await dbUpdate<Meta>('meta', 'vault', (m) => ({ ...m!, failures: 0, lastFailureAt: 0 }))
  return { dek: new Uint8Array(raw), meta }
}

const importDek = (raw: Uint8Array<ArrayBuffer>) =>
  crypto.subtle.importKey('raw', raw, 'AES-GCM', false, ['encrypt', 'decrypt'])

export class Vault {
  private queue: Promise<unknown> = Promise.resolve()
  private waiting = new Map<string, { plain: Uint8Array<ArrayBuffer>; job: Promise<void> }>()
  private constructor(private key: CryptoKey | null) {}

  static async exists(): Promise<boolean> {
    return (await dbGet<Meta>('meta', 'vault')) !== undefined
  }

  /** Ile jeszcze trzeba czekać przed następną próbą PIN-u. */
  static async waitMs(): Promise<number> {
    const m = await dbGet<Meta>('meta', 'vault')
    return m ? remainingWait(m, Date.now()) : 0
  }

  static async create(pin: string): Promise<Vault> {
    const problem = pinProblem(pin)
    if (problem) throw new Error(problem)
    if (await Vault.exists()) throw new Error('Sejf już istnieje.')
    const deviceKey = (await crypto.subtle.generateKey(
      { name: 'HMAC', hash: 'SHA-256' },
      false,
      ['sign'],
    )) as CryptoKey
    const dek = random(32)
    const wrapped = await wrap(dek, pin, deviceKey)
    const key = await importDek(dek)
    dek.fill(0)
    await dbUpdate<Meta>('meta', 'vault', (old) => {
      if (old) throw new Error('Sejf już istnieje.')
      return { v: 1, deviceKey, failures: 0, lastFailureAt: 0, ...wrapped }
    })
    return new Vault(key)
  }

  static async unlock(pin: string): Promise<Vault> {
    const { dek } = await unwrap(pin)
    const key = await importDek(dek)
    dek.fill(0)
    return new Vault(key)
  }

  async changePin(oldPin: string, newPin: string): Promise<void> {
    const problem = pinProblem(newPin)
    if (problem) throw new Error(problem)
    const { dek, meta } = await unwrap(oldPin)
    const wrapped = await wrap(dek, newPin, meta.deviceKey)
    dek.fill(0)
    await dbUpdate<Meta>('meta', 'vault', (m) => ({ ...m!, ...wrapped }))
  }

  async read<T>(id: string): Promise<T | undefined> {
    const key = this.requireKey()
    const sealed = await dbGet<Sealed>('records', id)
    if (!sealed) return undefined
    try {
      const plain = await crypto.subtle.decrypt(
        { name: 'AES-GCM', iv: sealed.iv, additionalData: enc.encode(id) },
        key,
        sealed.data,
      )
      return JSON.parse(dec.decode(plain)) as T
    } catch {
      throw new DamagedDataError()
    }
  }

  /**
   * Zapisy idą po kolei, więc starszy stan nigdy nie nadpisze nowszego. Gdy zapis tego samego
   * dokumentu jeszcze czeka, przejmuje nowszą treść. Obietnica spełnia się po utrwaleniu w bazie.
   */
  write(id: string, value: unknown): Promise<void> {
    const key = this.requireKey()
    const plain = enc.encode(JSON.stringify(value))
    const waiting = this.waiting.get(id)
    if (waiting) {
      waiting.plain = plain
      return waiting.job
    }
    const entry = { plain, job: Promise.resolve() }
    this.waiting.set(id, entry)
    entry.job = this.queue.then(async () => {
      this.waiting.delete(id)
      const iv = random(12)
      const data = await crypto.subtle.encrypt(
        { name: 'AES-GCM', iv, additionalData: enc.encode(id) },
        key,
        entry.plain,
      )
      await dbPut<Sealed>('records', id, { iv, data })
    })
    this.queue = entry.job.catch(() => undefined)
    return entry.job
  }

  /** Czeka na trwające zapisy i zapomina klucz. */
  async lock(): Promise<void> {
    const pending = this.queue
    this.key = null
    await pending
  }

  static destroy(): Promise<void> {
    return dbDestroy()
  }

  private requireKey(): CryptoKey {
    if (!this.key) throw new Error('Sejf jest zablokowany.')
    return this.key
  }
}
