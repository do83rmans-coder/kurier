/**
 * Jedyne wyjście do sieci dla danych. Zapytania idą po kolei, z odstępem wymaganym
 * przez usługę, bez ciasteczek i bez nagłówka Referer.
 */
export class ServiceError extends Error {}

const chains = new Map<string, Promise<unknown>>()
const sleep = (ms: number) => new Promise<void>((r) => setTimeout(r, ms))

export function getJson(url: URL, gapMs: number, timeoutMs = 12_000): Promise<unknown> {
  const run = async () => {
    try {
      const res = await fetch(url, {
        referrerPolicy: 'no-referrer',
        credentials: 'omit',
        redirect: 'error',
        signal: AbortSignal.timeout(timeoutMs),
      })
      if (!res.ok) throw new ServiceError('Usługa odpowiedziała błędem.')
      return (await res.json()) as unknown
    } catch (e) {
      throw e instanceof ServiceError ? e : new ServiceError('Brak odpowiedzi usługi.')
    }
  }
  const job = (chains.get(url.host) ?? Promise.resolve()).then(run)
  chains.set(url.host, job.catch(() => undefined).then(() => sleep(gapMs)))
  return job
}
