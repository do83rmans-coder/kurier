import type { Fix } from '../logic/visit'

export type GpsProblem = 'denied' | 'unavailable' | 'unsupported'

/** Ciągła pozycja. Po powrocie z tła zaczyna od nowa, bo przeglądarka wstrzymuje GPS. */
export function watchGps(onFix: (f: Fix, heading: number | null) => void, onProblem: (p: GpsProblem | null) => void): () => void {
  if (!('geolocation' in navigator)) {
    onProblem('unsupported')
    return () => {}
  }
  let id: number | null = null
  let failed = false
  const options = { enableHighAccuracy: true, maximumAge: 1000, timeout: 20_000 }
  const ok = (p: GeolocationPosition) => {
    if (failed) onProblem(null)
    failed = false
    const { latitude: lat, longitude: lon, accuracy, heading, speed } = p.coords
    onFix({ lat, lon, accuracy, time: p.timestamp }, heading !== null && Number.isFinite(heading) && (speed ?? 0) > 0.8 ? heading : null)
  }
  const bad = (e: GeolocationPositionError) => {
    failed = true
    onProblem(e.code === e.PERMISSION_DENIED ? 'denied' : 'unavailable')
  }
  const start = () => {
    if (id !== null) navigator.geolocation.clearWatch(id)
    id = navigator.geolocation.watchPosition(ok, bad, options)
  }
  const visible = () => document.visibilityState === 'visible' && start()
  document.addEventListener('visibilitychange', visible)
  start()
  return () => {
    document.removeEventListener('visibilitychange', visible)
    if (id !== null) navigator.geolocation.clearWatch(id)
  }
}

/** Jednorazowa pozycja, np. do „Tu zostawiłem auto”. */
export function currentPosition(): Promise<Fix> {
  return new Promise((resolve, reject) => {
    if (!('geolocation' in navigator)) return reject(new Error('unsupported'))
    navigator.geolocation.getCurrentPosition(
      (p) => resolve({ lat: p.coords.latitude, lon: p.coords.longitude, accuracy: p.coords.accuracy, time: p.timestamp }),
      (e) => reject(new Error(e.code === e.PERMISSION_DENIED ? 'denied' : 'unavailable')),
      { enableHighAccuracy: true, maximumAge: 3000, timeout: 15_000 },
    )
  })
}

const ios = () => /iPhone|iPad/.test(navigator.userAgent)
export function gpsHelp(p: GpsProblem | string): string {
  if (p === 'denied')
    return ios()
      ? 'Brak zgody na lokalizację. Włącz ją: Ustawienia iPhone’a → Prywatność i ochrona → Usługi lokalizacji → Witryny Safari → Podczas używania. Potem otwórz Kuriera ponownie.'
      : 'Brak zgody na lokalizację. Włącz ją: ikona obok adresu strony → Uprawnienia → Lokalizacja → Zezwól. W aplikacji z ekranu początkowego: przytrzymaj ikonę → Informacje → Uprawnienia.'
  if (p === 'unsupported') return 'Ta przeglądarka nie podaje lokalizacji.'
  return 'Szukam sygnału GPS… Trasa i kody działają dalej.'
}
export function cameraHelp(): string {
  return ios()
    ? 'Brak zgody na aparat. Włącz ją: Ustawienia iPhone’a → Aplikacje → Safari → Aparat → Zezwól. Możesz też użyć przycisku ze zdjęciem albo wpisać adres.'
    : 'Brak zgody na aparat. Włącz ją: ikona obok adresu strony → Uprawnienia → Aparat → Zezwól. Możesz też użyć przycisku ze zdjęciem albo wpisać adres.'
}

/** Nie pozwala ekranowi zgasnąć. Zwraca funkcję wyłączającą. */
export function keepAwake(onUnsupported: () => void): () => void {
  let lock: WakeLockSentinel | null = null
  let active = true
  let warned = false
  const request = async () => {
    if (!active || document.visibilityState !== 'visible' || (lock && !lock.released)) return
    try {
      const l = await navigator.wakeLock.request('screen')
      if (active) lock = l
      else void l.release()
    } catch {
      if (!warned) onUnsupported()
      warned = true
    }
  }
  const visible = () => void request()
  document.addEventListener('visibilitychange', visible)
  void request()
  return () => {
    active = false
    document.removeEventListener('visibilitychange', visible)
    void lock?.release()
  }
}
