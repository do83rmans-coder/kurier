import { expect, type Browser, type BrowserContext, type Page } from '@playwright/test'

/** Zmyślone miasto w szczerym polu. Żaden adres ani kod nie jest prawdziwy. */
export const CENTER = { lat: 52.05, lon: 19.05 }
export const PIN = '402817'
export const PASSWORD = 'zmyślone długie hasło'
export const CODE = 'KOD-ZMYSLONY-77'
export const NOTE = 'zmyslona notatka od podworka'

const mx = 111_195 * Math.cos((CENTER.lat * Math.PI) / 180)
export const at = (x: number, y: number) => ({ lat: CENTER.lat + y / 111_195, lon: CENTER.lon + x / mx })

/** Dwa osiedla oddalone o 3 km: 6 bloków i 5 domów. */
export const PLACES: Record<string, { x: number; y: number; street: string; number: string }> = {}
const put = (street: string, number: string, x: number, y: number) => (PLACES[`${street} ${number}`] = { street, number, x, y })
put('Osiedle Słoneczne', '10', 0, 0)
put('Osiedle Słoneczne', '11', 160, 0)
put('Osiedle Słoneczne', '12', 320, 0)
put('Osiedle Słoneczne', '13', 320, 160)
put('Osiedle Słoneczne', '14', 160, 160)
put('Osiedle Słoneczne', '15', 0, 160)
put('Zmyślona', '1', 3000, 0)
put('Zmyślona', '3', 3100, 0)
put('Zmyślona', '5', 3200, 0)
put('Zmyślona', '7', 3200, 100)
put('Zmyślona', '9', 3100, 100)

export interface World { requests: { url: string; headers: Record<string, string>; body: string | null }[]; offline: Set<string>; console: string[] }

export async function openWorld(browser: Browser, opts: { denyCamera?: boolean } = {}): Promise<{ context: BrowserContext; page: Page; world: World }> {
  const context = await browser.newContext()
  const page = await context.newPage()
  const world: World = { requests: [], offline: new Set(), console: [] }
  page.on('console', (m) => world.console.push(m.text()))
  page.on('pageerror', (e) => world.console.push(`błąd: ${e.message}`))
  context.on('request', (r) => world.requests.push({ url: r.url(), headers: r.headers(), body: r.postData() }))
  await context.route(/^https:/, async (route) => {
    const url = new URL(route.request().url())
    if (world.offline.has(url.host)) return route.abort()
    const json = (body: unknown) => route.fulfill({ json: body, headers: { 'access-control-allow-origin': '*' } })
    if (url.host === 'services.gugik.gov.pl') {
      const q = url.searchParams.get('address')!
      if (q === 'Zmyślin') return json({ type: 'city', results: { 1: { city: 'Zmyślin', voivodeship: 'zmyślone', county: 'zmyślony', commune: 'Zmyślin', x: String(CENTER.lon), y: String(CENTER.lat) } } })
      const p = PLACES[q.replace('Zmyślin, ', '')]
      return json({ type: 'address', results: p ? { 1: { city: 'Zmyślin', street: p.street, number: p.number, x: String(at(p.x, p.y).lon), y: String(at(p.x, p.y).lat) } } : null })
    }
    if (url.host === 'photon.komoot.io') return json({ type: 'FeatureCollection', features: [] })
    if (url.host === 'routing.openstreetmap.de') {
      const pts = url.pathname.split('/').at(-1)!.split(';').map((c) => c.split(',').map(Number) as [number, number])
      const d = (a: [number, number], b: [number, number]) => (Math.abs(a[0] - b[0]) * mx + Math.abs(a[1] - b[1]) * 111_195)
      if (url.pathname.includes('/table/')) return json({ code: 'Ok', distances: pts.map((a) => pts.map((b) => d(a, b))) })
      if (url.pathname.includes('/nearest/')) return json({ code: 'Ok', waypoints: [{ location: [pts[0]![0], pts[0]![1] - 0.0001] }] })
      return json({ code: 'Ok', routes: [{ legs: pts.slice(1).map((b, i) => ({ steps: [{ geometry: { coordinates: [pts[i]!, [b[0], pts[i]![1]], b] } }] })) }] })
    }
    // Mapa: opis źródła działa, kafelki są puste. Obrysy bloków sprawdza test na prawdziwej mapie.
    if (url.pathname === '/planet') return json({ tiles: ['https://tiles.openfreemap.org/planet/x/{z}/{x}/{y}.pbf'] })
    return route.fulfill({ body: Buffer.alloc(0), headers: { 'access-control-allow-origin': '*' } })
  })
  await context.addInitScript((denyCamera) => {
    const w = window as unknown as Record<string, unknown>
    let watcher: ((p: unknown) => void) | null = null
    let last: unknown = null
    let time = Date.now()
    const geo = {
      watchPosition: (ok: (p: unknown) => void) => { watcher = ok; if (last) ok(last); return 1 },
      clearWatch: () => { watcher = null },
      getCurrentPosition: (ok: (p: unknown) => void, bad: (e: unknown) => void) => (last ? ok(last) : bad({ code: 2, PERMISSION_DENIED: 1 })),
    }
    Object.defineProperty(navigator, 'geolocation', { value: geo })
    w.gps = (lat: number, lon: number, accuracy = 6, dt = 1000) => {
      time += dt
      last = { coords: { latitude: lat, longitude: lon, accuracy, heading: null, speed: null }, timestamp: time }
      watcher?.(last)
    }
    if (!navigator.mediaDevices) Object.defineProperty(navigator, 'mediaDevices', { value: {} })
    navigator.mediaDevices.getUserMedia = async () => {
      if (denyCamera) throw new DOMException('nie', 'NotAllowedError')
      const c = document.createElement('canvas')
      c.width = 1080; c.height = 1440
      const g = c.getContext('2d')!
      setInterval(() => {
        g.fillStyle = '#e9e4d8'; g.fillRect(0, 0, c.width, c.height)
        if (w.envelope) g.drawImage(w.envelope as CanvasImageSource, 0, 0, c.width, c.height)
      }, 60)
      return c.captureStream(15)
    }
  }, opts.denyCamera ?? false)
  return { context, page, world }
}

export async function setup(page: Page) {
  await page.goto('./')
  await page.getByLabel('Wymyśl PIN').fill(PIN)
  await page.getByLabel('Powtórz PIN').fill(PIN)
  await page.getByRole('button', { name: 'Ustaw PIN' }).click()
  await page.getByLabel('Miejscowość').fill('Zmyślin')
  await page.getByRole('button', { name: 'Dalej' }).click()
  await expect(page.getByLabel('Ulica lub osiedle')).toBeVisible()
}
export async function unlock(page: Page, pin = PIN) {
  await page.getByLabel('PIN', { exact: true }).fill(pin)
  await page.getByRole('button', { name: 'Odblokuj' }).click()
}
export async function addByHand(page: Page, street: string, numbers: string[]) {
  await page.getByLabel('Ulica lub osiedle').fill(street)
  for (const n of numbers) {
    await page.getByLabel('Numer', { exact: true }).fill(n)
    await page.getByRole('button', { name: 'Dodaj', exact: true }).click()
  }
}

/** Zdjęcie zmyślonej koperty: nadawca u góry, adresat niżej, lekki obrót i cień. */
export async function envelope(browser: Browser, street: string, flat: string): Promise<Buffer> {
  const page = await browser.newPage({ viewport: { width: 1080, height: 1440 }, deviceScaleFactor: 1, isMobile: false, hasTouch: false })
  await page.setContent(`<body style="margin:0;background:#8b7a66"><div style="position:absolute;inset:180px 20px;background:linear-gradient(100deg,#fbf7ee,#cfc8b8);transform:rotate(-1.2deg);font-family:Arial;color:#222">
    <div style="position:absolute;left:40px;top:40px;font-size:24px;line-height:1.35">Nadawca:<br>Zmyślona Spółka z o.o.<br>ul. Fikcyjna 3/4<br>00-000 Inne</div>
    <div style="position:absolute;right:60px;top:560px;font-size:44px;line-height:1.35">Sz. P. Jan Zmyślony<br>${street}/${flat}<br>00-000 Zmyślin</div></div>`)
  const shot = await page.screenshot({ type: 'jpeg', quality: 70 })
  await page.close()
  return shot
}

/** Bieg z odczytem co sekundę czasu GPS (bez czekania w rzeczywistości). */
export async function run(page: Page, points: { x: number; y: number }[], speed = 3) {
  for (let i = 1; i < points.length; i++) {
    const a = points[i - 1]!, b = points[i]!
    const n = Math.max(1, Math.round(Math.hypot(b.x - a.x, b.y - a.y) / speed))
    for (let k = 1; k <= n; k++) {
      const p = at(a.x + ((b.x - a.x) * k) / n, a.y + ((b.y - a.y) * k) / n)
      await page.evaluate((q) => (window as never as { gps(a: number, b: number): void }).gps(q.lat, q.lon), p)
    }
  }
}
export async function stay(page: Page, p: { x: number; y: number }, seconds: number) {
  await page.evaluate(({ q, seconds }) => {
    const w = window as never as { gps(a: number, b: number): void }
    for (let i = 0; i < seconds; i++) w.gps(q.lat + (i % 3) * 0.000005, q.lon)
  }, { q: at(p.x, p.y), seconds })
}

/** Wszystko, co strona trzyma w telefonie, jako tekst. */
export function dumpStorage(page: Page): Promise<string> {
  return page.evaluate(async () => {
    let out = JSON.stringify({ ...localStorage }) + JSON.stringify({ ...sessionStorage }) + document.cookie + location.href + document.title + JSON.stringify(history.state)
    const dec = new TextDecoder('utf-8')
    const walk = (v: unknown) => {
      if (v instanceof ArrayBuffer) out += dec.decode(v)
      else if (ArrayBuffer.isView(v)) out += dec.decode(v as Uint8Array)
      else if (v instanceof CryptoKey) out += v.extractable ? 'EKSPORTOWALNY' : ''
      else if (v && typeof v === 'object') for (const [k, x] of Object.entries(v)) { out += k; walk(x) }
      else out += String(v)
    }
    for (const { name } of await indexedDB.databases()) {
      const db = await new Promise<IDBDatabase>((ok) => { const r = indexedDB.open(name!); r.onsuccess = () => ok(r.result) })
      for (const s of db.objectStoreNames) {
        const os = db.transaction(s).objectStore(s)
        walk(await new Promise((ok) => { const r = os.getAllKeys(); r.onsuccess = () => ok(r.result) }))
        const os2 = db.transaction(s).objectStore(s)
        walk(await new Promise((ok) => { const r = os2.getAll(); r.onsuccess = () => ok(r.result) }))
      }
      db.close()
    }
    for (const k of await caches.keys()) for (const r of await (await caches.open(k)).keys()) out += `\nplik: ${r.url}`
    return out
  })
}
