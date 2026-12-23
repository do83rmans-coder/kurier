/** Cienka warstwa nad IndexedDB. Trafiają tu wyłącznie szyfrogramy i metadane sejfu. */
const DB_NAME = 'kurier'
const STORES = ['meta', 'records'] as const
export type StoreName = (typeof STORES)[number]

let opening: Promise<IDBDatabase> | null = null

function open(): Promise<IDBDatabase> {
  opening ??= new Promise<IDBDatabase>((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, 1)
    req.onupgradeneeded = () => {
      for (const s of STORES) req.result.createObjectStore(s)
    }
    req.onsuccess = () => {
      const db = req.result
      // iOS potrafi zerwać połączenie w tle; następna operacja otworzy je ponownie.
      db.onclose = () => (opening = null)
      db.onversionchange = () => {
        db.close()
        opening = null
      }
      resolve(db)
    }
    req.onerror = () => {
      opening = null
      reject(req.error)
    }
  })
  return opening
}

async function transaction(store: StoreName, mode: IDBTransactionMode): Promise<IDBTransaction> {
  try {
    return (await open()).transaction(store, mode)
  } catch {
    opening = null
    return (await open()).transaction(store, mode)
  }
}

/** iOS po wznowieniu potrafi zgubić bazę w połowie operacji; druga próba otwiera ją od nowa. */
async function retry<T>(op: () => Promise<T>): Promise<T> {
  try {
    return await op()
  } catch (e) {
    if (!(e instanceof DOMException)) throw e
    opening = null
    return op()
  }
}

export const dbGet = <T>(store: StoreName, key: string) => retry(() => getOnce<T>(store, key))
async function getOnce<T>(store: StoreName, key: string): Promise<T | undefined> {
  const tx = await transaction(store, 'readonly')
  return new Promise((resolve, reject) => {
    const req = tx.objectStore(store).get(key)
    req.onsuccess = () => resolve(req.result as T | undefined)
    req.onerror = () => reject(req.error)
  })
}

/** Odczyt i zapis w jednej transakcji, żeby dwa równoległe wywołania się nie nadpisały. */
export const dbUpdate = <T>(store: StoreName, key: string, change: (old: T | undefined) => T) =>
  retry(() => updateOnce(store, key, change))
async function updateOnce<T>(
  store: StoreName,
  key: string,
  change: (old: T | undefined) => T,
): Promise<T> {
  const tx = await transaction(store, 'readwrite')
  return new Promise((resolve, reject) => {
    let next: T
    const os = tx.objectStore(store)
    const req = os.get(key)
    req.onsuccess = () => {
      try {
        next = change(req.result as T | undefined)
        os.put(next, key)
      } catch (e) {
        tx.abort()
        reject(e)
      }
    }
    tx.oncomplete = () => resolve(next)
    tx.onerror = () => reject(tx.error)
    tx.onabort = () => reject(tx.error)
  })
}

export const dbPut = <T>(store: StoreName, key: string, value: T) =>
  dbUpdate<T>(store, key, () => value)

export async function dbDestroy(): Promise<void> {
  if (opening) (await opening).close()
  opening = null
  await new Promise<void>((resolve, reject) => {
    const req = indexedDB.deleteDatabase(DB_NAME)
    req.onsuccess = () => resolve()
    req.onerror = () => reject(req.error)
    req.onblocked = () => reject(new Error('Baza jest otwarta w innej karcie.'))
  })
}
