/* Praca bez internetu. W pamięci podręcznej są wyłącznie pliki aplikacji:
   nigdy adresy, trasy, kafelki map ani odpowiedzi usług. */
const CORE_CACHE = 'kurier-app-' + __VERSION__
const OCR_CACHE = 'kurier-ocr-' + __OCR_VERSION__
const CORE = __CORE__
const OCR = __OCR__
const HEADERS = {
  'Content-Security-Policy': __CSP__,
  'Referrer-Policy': 'no-referrer',
  'X-Content-Type-Options': 'nosniff',
}
const scope = new URL(self.registration.scope)
const urlOf = (f) => new URL(f, scope).href

self.addEventListener('install', (e) => {
  e.waitUntil(
    caches.open(CORE_CACHE).then(async (c) => {
      // Serwer pośredni może jeszcze oddawać starą stronę; taka instalacja ma się nie udać.
      const html = await fetch(urlOf('./?v=' + __VERSION__), { cache: 'reload' })
      const text = await html.clone().text()
      if (!html.ok || !CORE.some((f) => f.startsWith('assets/index-') && f.endsWith('.js') && text.includes(f))) throw new Error('Stara wersja strony.')
      await c.put(urlOf('./'), html)
      await c.addAll(CORE.filter((f) => f !== './').map((f) => new Request(urlOf(f), { cache: 'reload' })))
    }),
  )
})
self.addEventListener('activate', (e) => {
  e.waitUntil(
    caches.keys().then((keys) =>
      Promise.all(
        keys.filter((k) => k.startsWith('kurier-') && k !== CORE_CACHE && k !== OCR_CACHE).map((k) => caches.delete(k)),
      ),
    ).then(() => self.clients.claim()),
  )
})
self.addEventListener('message', (e) => {
  if (e.data === 'aktualizuj') self.skipWaiting()
  if (e.data === 'odczyt')
    e.waitUntil(
      caches.open(OCR_CACHE).then(async (c) => {
        for (const f of OCR) if (!(await c.match(urlOf(f)))) await c.add(urlOf(f))
      }).catch(() => {}),
    )
})

function secured(res) {
  if (res.type === 'opaque' || res.type === 'error' || res.redirected) return res
  const headers = new Headers(res.headers)
  for (const [k, v] of Object.entries(HEADERS)) headers.set(k, v)
  return new Response(res.body, { status: res.status, statusText: res.statusText, headers })
}
self.addEventListener('fetch', (e) => {
  const url = new URL(e.request.url)
  if (e.request.method !== 'GET' || url.origin !== scope.origin || !url.pathname.startsWith(scope.pathname)) return
  const key = e.request.mode === 'navigate' ? urlOf('./') : url.origin + url.pathname
  e.respondWith(caches.match(key).then((hit) => hit || fetch(e.request)).then(secured))
})
