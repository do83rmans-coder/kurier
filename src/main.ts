import './ui/style.css'
import { Store } from './app/store'
import { LocalRepository } from './data/repository'
import { DamagedDataError, Vault } from './data/vault'
import { codesView } from './ui/codes'
import type { Ctx } from './ui/context'
import { ask, button, closeAllScreens, h, icon, iconButton, toast, type IconName } from './ui/dom'
import { listsView } from './ui/lists'
import { setupView, unlockView } from './ui/lock'
import { routeView } from './ui/plan'
import { openSettings } from './ui/settings'

type Tab = 'listy' | 'trasa' | 'kody'
const TABS: [Tab, string, IconName][] = [['listy', 'Listy', 'list'], ['trasa', 'Trasa', 'route'], ['kody', 'Kody', 'key']]

const root = document.querySelector<HTMLElement>('#app')!
let store: Store | null = null
let tab: Tab = 'listy'
let running = false
let lastActive = Date.now()
let cleanup: (() => void) | null = null
let waitingWorker: ServiceWorker | null = null
/** Ta karta trzyma dane; tylko ona może włączyć nową wersję. */
let holder = false
let updating = false
let reloadPending = false

const show = (el: HTMLElement) => root.replaceChildren(el)

function applyUpdate() {
  // Nową wersję włączamy tylko na ekranie blokady, nigdy w trakcie pracy.
  if (!waitingWorker || store || !holder) return
  updating = true
  setTimeout(() => (updating = false), 5000)
  waitingWorker.postMessage('aktualizuj')
}

async function start() {
  if (reloadPending) return location.reload()
  applyUpdate()
  try {
    show(await Vault.exists() ? unlockView(opened, start) : setupView(opened))
  } catch {
    cannotOpen()
  }
}
function cannotOpen() {
  show(h('main', { class: 'lock' }, h('h1', null, 'Nie udało się otworzyć bazy'),
    h('p', null, 'Dane są nadal w telefonie. Spróbuj ponownie, a jeśli to nie pomoże, zamknij aplikację i otwórz ją jeszcze raz.'),
    button('Spróbuj ponownie', () => void start(), { kind: 'primary big' })))
}

async function opened(vault: Vault) {
  if (updating) return location.reload()
  try {
    store = await Store.open(new LocalRepository(vault), () =>
      toast('Nie udało się zapisać zmian. Zwolnij miejsce w telefonie i spróbuj ponownie.'))
  } catch (e) {
    if (!(e instanceof DamagedDataError)) return cannotOpen()
    show(h('main', { class: 'lock' }, h('h1', null, 'Baza jest uszkodzona'),
      h('p', null, 'PIN jest dobry, ale zapisanych danych nie da się odczytać. Możesz je usunąć i wczytać kopię zapasową.'),
      button('Spróbuj ponownie', () => void start(), { kind: 'primary' }),
      button('Usuń dane i zacznij od nowa', async () => {
        if (await ask('Usunąć wszystkie dane?', 'Kody i budynki odzyskasz tylko z kopii zapasowej.', 'Usuń wszystko', true)) { await Vault.destroy(); await start() }
      }, { kind: 'danger' })))
    return
  }
  lastActive = Date.now()
  void navigator.storage?.persist?.().catch(() => false)
  navigator.serviceWorker?.ready.then((r) => r.active?.postMessage('odczyt')).catch(() => {})
  store.retryMissing()
  tab = store.day.activeSector ? 'trasa' : 'listy'
  render()
}

function render() {
  if (!store) return
  cleanup?.()
  const ctx: Ctx = {
    store,
    go: (t) => { tab = t; render() },
    lock,
    destroy: async () => {
      await teardown()
      await Vault.destroy()
      await start()
    },
    setRunning: (on) => {
      running = on
      document.documentElement.classList.toggle('running', on)
    },
  }
  const view = { listy: listsView, trasa: routeView, kody: codesView }[tab](ctx)
  cleanup = () => {
    view.cleanup()
    ctx.setRunning(false)
  }
  show(h('div', { class: 'shell' },
    h('header', { class: 'bar main-bar' }, h('h1', null, TABS.find((t) => t[0] === tab)![1]),
      iconButton('Zablokuj teraz', 'lock', () => void lock()),
      iconButton('Ustawienia', 'gear', () => openSettings(ctx))),
    view.el,
    h('nav', { class: 'tabs', 'aria-label': 'Główne' }, TABS.map(([id, label, i]) =>
      h('button', { type: 'button', 'aria-current': id === tab ? 'page' : undefined, onclick: () => ctx.go(id) }, icon(i), label)))))
}

async function teardown() {
  cleanup?.()
  cleanup = null
  closeAllScreens()
  root.replaceChildren()
  const s = store
  store = null
  await s?.close()
}
async function lock() {
  await teardown()
  await start()
}

/* ---- Blokada po czasie i zasłanianie ---- */

const limitMs = () => (store ? (running ? store.settings.routeLockMinutes : store.settings.lockMinutes) * 60_000 : Infinity)
function lockIfIdle() {
  if (store && Date.now() - lastActive >= limitMs()) void lock()
}
for (const type of ['pointerdown', 'keydown']) addEventListener(type, () => {
  document.documentElement.classList.remove('veil')
  if (document.visibilityState === 'visible') { lockIfIdle(); lastActive = Date.now() }
}, { capture: true, passive: true })
setInterval(lockIfIdle, 15_000)

const cover = (on: boolean) => document.documentElement.classList.toggle('covered', on)
document.addEventListener('visibilitychange', () => {
  if (document.visibilityState === 'hidden') cover(true)
  else {
    lockIfIdle()
    lastActive = Date.now()
    document.documentElement.classList.remove('veil')
    cover(false)
  }
})
addEventListener('pagehide', () => cover(true))
addEventListener('pageshow', (e) => {
  if (e.persisted) lockIfIdle()
  cover(false)
})
// Podgląd ostatnich aplikacji w iPhonie powstaje, zanim strona uzna się za ukrytą.
addEventListener('blur', () => document.documentElement.classList.add('veil'))
addEventListener('focus', () => document.documentElement.classList.remove('veil'))
addEventListener('online', () => store?.retryMissing())

/* ---- Jedna otwarta karta naraz, żeby dwie nie nadpisywały sobie danych ---- */

function claimTab(steal = false): Promise<boolean> {
  if (!navigator.locks) return Promise.resolve((holder = true))
  return new Promise((resolve) => {
    navigator.locks.request('kurier', steal ? { steal: true } : { ifAvailable: true }, (l) => {
      holder = l !== null
      resolve(holder)
      return l ? new Promise<void>(() => {}) : undefined
    }).catch(async () => {
      holder = false
      await teardown()
      otherTab()
    })
  })
}
function otherTab() {
  show(h('main', { class: 'lock' }, h('h1', null, 'Kurier'), h('p', null, 'Kurier jest otwarty w innej karcie.'),
    button('Używaj tutaj', async () => { if (await claimTab(true)) await start() }, { kind: 'primary big' })))
}

/* ---- Praca bez internetu i aktualizacje ---- */

function registerWorker() {
  if (!import.meta.env.PROD || !('serviceWorker' in navigator)) return
  // Pierwsze przejęcie strony to instalacja, każde następne to nowa wersja.
  let controlled = !!navigator.serviceWorker.controller
  navigator.serviceWorker.addEventListener('controllerchange', () => {
    if (!controlled) controlled = true
    else if (store) reloadPending = true
    else location.reload()
  })
  void navigator.serviceWorker.register(`${import.meta.env.BASE_URL}sw.js`).then((reg) => {
    const found = (w: ServiceWorker | null) => {
      if (w && navigator.serviceWorker.controller) { waitingWorker = w; applyUpdate() }
    }
    found(reg.waiting)
    reg.addEventListener('updatefound', () => {
      const w = reg.installing
      w?.addEventListener('statechange', () => w.state === 'installed' && found(w))
    })
  }).catch(() => {})
}

async function boot() {
  // Nie działamy w cudzej ramce, bo ktoś mógłby podstawić nad nią fałszywe przyciski.
  if (window.top !== window.self) return show(h('p', null, 'Otwórz Kuriera bezpośrednio w przeglądarce.'))
  if (!window.isSecureContext || !crypto.subtle || !window.indexedDB)
    return show(h('main', { class: 'lock' }, h('h1', null, 'Kurier'), h('p', null, 'Ta przeglądarka nie obsługuje szyfrowania. Otwórz link w aktualnym Safari lub Chrome.')))
  registerWorker()
  if (await claimTab()) await start()
  else otherTab()
}
void boot()
