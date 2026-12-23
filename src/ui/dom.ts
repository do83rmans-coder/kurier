/**
 * Budowanie interfejsu bez HTML-a w tekstach: każdy napis trafia do strony jako
 * węzeł tekstowy, więc treść z kopert, usług i kopii nie może stać się kodem.
 */
type Child = Node | string | number | false | null | undefined
type Props = Record<string, unknown> & { class?: string }

export function h<K extends keyof HTMLElementTagNameMap>(
  tag: K, props: Props | null = null, ...children: (Child | Child[])[]
): HTMLElementTagNameMap[K] {
  const el = document.createElement(tag)
  for (const [k, v] of Object.entries(props ?? {})) {
    if (v === undefined || v === null || v === false) continue
    if (k === 'class') el.className = String(v)
    else if (k.startsWith('on') && typeof v === 'function') el.addEventListener(k.slice(2), v as EventListener)
    else if (k === 'value' && 'value' in el) (el as HTMLInputElement).value = String(v)
    else el.setAttribute(k, v === true ? '' : String(v))
  }
  for (const c of children.flat()) if (c !== false && c !== null && c !== undefined) el.append(c instanceof Node ? c : String(c))
  return el
}

const ICONS = {
  list: 'M4 6h16M4 12h16M4 18h10',
  route: 'M6 19a2 2 0 1 0 0-4 2 2 0 0 0 0 4zM18 9a2 2 0 1 0 0-4 2 2 0 0 0 0 4zM8 17h7a3 3 0 0 0 0-6H9a3 3 0 0 1 0-6h7',
  key: 'M8 19a4 4 0 1 0 0-8 4 4 0 0 0 0 8zM11 12l8-8M16 7l3 3',
  gear: 'M4 7h9M17 7h3M4 17h3M11 17h9M15 9.5a2.5 2.5 0 1 0 0-5 2.5 2.5 0 0 0 0 5zM9 19.5a2.5 2.5 0 1 0 0-5 2.5 2.5 0 0 0 0 5z',
  camera: 'M4 8h3l2-3h6l2 3h3v11H4zM12 16.5a3.5 3.5 0 1 0 0-7 3.5 3.5 0 0 0 0 7z',
  check: 'M5 12.5l4.5 4.5L19 7.5',
  close: 'M6 6l12 12M18 6L6 18',
  up: 'M12 19V6M6 12l6-6 6 6',
  down: 'M12 5v13M6 12l6 6 6-6',
  car: 'M4 16v-4l2-5h12l2 5v4zM4 12h16M7 16v2M17 16v2',
  target: 'M12 18a6 6 0 1 0 0-12 6 6 0 0 0 0 12zM12 2v4M12 18v4M2 12h4M18 12h4',
  undo: 'M9 6L4 11l5 5M4 11h10a5 5 0 0 1 0 10h-2',
  lock: 'M6 11h12v9H6zM8.5 11V8a3.5 3.5 0 0 1 7 0v3',
  warn: 'M12 4l9 16H3zM12 10v4M12 17v.5',
  next: 'M9 6l6 6-6 6',
}
export type IconName = keyof typeof ICONS
export function icon(name: IconName): SVGSVGElement {
  const ns = 'http://www.w3.org/2000/svg'
  const svg = document.createElementNS(ns, 'svg')
  svg.setAttribute('viewBox', '0 0 24 24')
  svg.setAttribute('class', 'icon')
  svg.setAttribute('aria-hidden', 'true')
  const path = document.createElementNS(ns, 'path')
  path.setAttribute('d', ICONS[name])
  svg.append(path)
  return svg
}

export function button(label: string, onclick: () => void, opts: { kind?: string; icon?: IconName; type?: string; disabled?: boolean } = {}) {
  return h('button', { type: opts.type ?? 'button', class: `btn ${opts.kind ?? ''}`, onclick, disabled: opts.disabled },
    opts.icon && icon(opts.icon), h('span', null, label))
}
export function iconButton(label: string, name: IconName, onclick: () => void, kind = '') {
  return h('button', { type: 'button', class: `icon-btn ${kind}`, 'aria-label': label, title: label, onclick }, icon(name))
}

/** Pole bez podpowiadania i sprawdzania pisowni, bo te potrafią wysłać treść poza telefon. */
export function field(label: string, props: Props = {}, hint?: string) {
  const input = h('input', {
    type: 'text', autocomplete: 'off', autocorrect: 'off', autocapitalize: 'off', spellcheck: 'false', ...props,
  })
  const el = h('label', { class: 'field' }, h('span', null, label), input, hint && h('small', null, hint))
  return { el, input }
}

let toastTimer = 0
export function toast(text: string, action?: { label: string; run: () => void }) {
  document.querySelector('.toast')?.remove()
  clearTimeout(toastTimer)
  const el = h('div', { class: 'toast', role: 'status' }, h('span', null, text),
    action && h('button', { type: 'button', onclick: () => { el.remove(); action.run() } }, action.label))
  // Okna <dialog> leżą nad stroną, więc komunikat trafia do najwyższego z nich.
  ;([...document.querySelectorAll('dialog[open]')].at(-1) ?? document.body).append(el)
  toastTimer = window.setTimeout(() => el.remove(), action ? 8000 : 3500)
}

interface Screen { el: HTMLDialogElement; onclose?: () => void }
const stack: Screen[] = []
/** Jeden wpis w historii na wszystkie okna: „wstecz” zamyka okno, a nie aplikację. */
let sentinel = false
function guardBack() {
  if (!sentinel) history.pushState(null, '')
  sentinel = true
}

export function openScreen(kind: 'full' | 'sheet', label: string, content: (close: () => void) => Node[], onclose?: () => void): () => void {
  const el = h('dialog', { class: kind, 'aria-label': label })
  const screen: Screen = { el, onclose }
  const close = () => { if (stack.includes(screen)) drop(screen) }
  el.append(...content(close))
  el.addEventListener('cancel', (e) => { e.preventDefault(); close() })
  if (kind === 'sheet') el.addEventListener('click', (e) => { if (e.target === el) close() })
  document.body.append(el)
  el.showModal()
  stack.push(screen)
  guardBack()
  return close
}
function drop(s: Screen) {
  stack.splice(stack.indexOf(s), 1)
  s.el.close()
  s.el.remove()
  s.onclose?.()
}
window.addEventListener('popstate', () => {
  sentinel = false
  if (stack.length) drop(stack.at(-1)!)
  if (stack.length) guardBack()
})
/** Zmienia się przy blokadzie; okno otwierane po czekaniu sprawdza, czy sesja jeszcze trwa. */
export let session = 0
export function closeAllScreens() {
  session++
  while (stack.length) drop(stack.at(-1)!)
  document.querySelector('.toast')?.remove()
}

export function screenHeader(title: string, close: () => void) {
  return h('header', { class: 'bar' }, h('h1', null, title), iconButton('Zamknij', 'close', close))
}

export function ask(title: string, text: string, yes: string, danger = false): Promise<boolean> {
  return new Promise((resolve) => {
    let answer = false
    openScreen('sheet', title, (close) => [
      h('h2', null, title), h('p', null, text),
      h('div', { class: 'row' }, button('Anuluj', close),
        button(yes, () => { answer = true; close() }, { kind: danger ? 'danger' : 'primary' })),
    ], () => resolve(answer))
  })
}
