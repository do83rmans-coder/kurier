import { normalize, splitPrefix } from '../logic/address'
import { statusOf } from '../logic/day'
import type { Building, Entrance } from '../model'
import type { Ctx } from './context'
import { ask, button, field, h, icon, openScreen, screenHeader, toast } from './dom'
import { pickPoint } from './picker'

export const addressOf = (b: Building) => `${b.street} ${b.number}`
const natural = new Intl.Collator('pl', { numeric: true })
export const byAddress = (a: Building, b: Building) =>
  natural.compare(splitPrefix(a.street).name, splitPrefix(b.street).name) || natural.compare(a.number, b.number)

/** Karty z kodami klatek; `large` na czas stania przy bloku. */
export function codeCards(b: Building, large: boolean, edit?: (e: Entrance) => void): HTMLElement {
  if (!b.entrances.length) return h('p', { class: 'no-code' }, 'Nie mamy tu kodu')
  return h('ul', { class: `codes ${large ? 'large' : ''}` }, b.entrances.map((e) => {
    const inner = [
      e.label && h('span', { class: 'label' }, e.label),
      h('span', { class: 'code' }, e.code || 'brak kodu'),
      e.note && h('span', { class: 'note-text' }, e.note),
    ]
    return h('li', null, edit
      ? h('button', { type: 'button', 'aria-label': `Edytuj klatkę ${e.label}`, onclick: () => edit(e) }, inner)
      : inner)
  }))
}

/** Następna litera lub cyfra po ostatniej klatce. */
export function nextLabel(entrances: Entrance[]): string {
  const last = entrances.at(-1)?.label.trim() ?? ''
  if (/^\d{1,3}$/.test(last)) return String(Number(last) + 1)
  if (/^[A-Ya-y]$/.test(last)) return String.fromCharCode(last.charCodeAt(0) + 1)
  return entrances.length ? '' : 'A'
}

export function editEntrance(ctx: Ctx, key: string, entrance?: Entrance) {
  const b = ctx.store.building(key)
  if (!b) return
  const label = field('Klatka', { value: entrance?.label ?? nextLabel(b.entrances), maxlength: 30, autocapitalize: 'characters' })
  const code = field('Kod', { value: entrance?.code ?? '', maxlength: 60, class: 'code-input' })
  const note = field('Notatka (niekonieczna)', { value: entrance?.note ?? '', maxlength: 300, placeholder: 'np. wejście od podwórka' })
  openScreen('sheet', 'Kod do klatki', (close) => {
    setTimeout(() => code.input.focus(), 50)
    return [h('form', {
      onsubmit: (e: Event) => {
        e.preventDefault()
        const current = ctx.store.building(key)
        const next: Entrance = { id: entrance?.id ?? crypto.randomUUID(), label: label.input.value.trim(), code: code.input.value.trim(), note: note.input.value.trim() }
        if (!current) return toast('Tego budynku nie ma już w bazie. Przepisz kod i dodaj budynek ponownie.')
        if (!next.code && !next.note) return toast('Wpisz kod albo notatkę.')
        ctx.store.updateBuilding(key, {
          entrances: entrance ? current.entrances.map((x) => (x.id === entrance.id ? next : x)) : [...current.entrances, next],
        })
        close()
        void ctx.store.saved().then((ok) => ok && toast('Zapisane.'))
      },
    },
      h('h2', null, addressOf(b)), h('div', { class: 'two' }, label.el, code.el), note.el,
      h('div', { class: 'row' },
        entrance ? button('Usuń', async () => {
          if (!(await ask('Usunąć ten kod?', `Klatka ${entrance.label || 'bez nazwy'}, ${addressOf(b)}.`, 'Usuń', true))) return
          const current = ctx.store.building(key)
          if (current) ctx.store.updateBuilding(key, { entrances: current.entrances.filter((x) => x.id !== entrance.id) })
          close()
        }, { kind: 'danger' }) : button('Anuluj', close),
        button('Zapisz', () => {}, { kind: 'primary', type: 'submit' })))]
  })
}

export function openBuilding(ctx: Ctx, startKey: string) {
  let key = startKey
  const body = h('div', { class: 'scroll' })
  const title = h('h1')
  const draw = () => {
    // Po znalezieniu urzędowej nazwy klucz mógł się zmienić.
    const b = ctx.store.building(key)
    if (!b) return
    title.textContent = addressOf(b)
    key = b.key
    const today = ctx.store.day.stops.some((s) => s.key === key)
    const state = ctx.store.locating.get(key)
    body.replaceChildren(
      h('p', { class: 'muted' }, b.city),
      codeCards(b, true, (e) => editEntrance(ctx, key, e)),
      button('Dodaj kod', () => editEntrance(ctx, key), { kind: 'primary big' }),
      h('h2', null, 'Miejsce'),
      b.point
        ? h('p', { class: 'muted' }, b.pointSource === 'manual' ? 'Wskazane na mapie przez Ciebie.' : 'Znalezione w rejestrze adresów.')
        : h('p', { class: 'warn-text' }, icon('warn'), state === 'busy' ? 'Szukam na mapie…' : state === 'offline' ? 'Usługa adresowa nie odpowiada.' : 'Nie ma tego adresu na mapie. Wskaż go palcem.'),
      h('div', { class: 'stack' },
        button(b.point ? 'Popraw miejsce na mapie' : 'Wskaż na mapie', async () => {
          const p = await pickPoint(addressOf(b), b.point ?? ctx.store.day.car ?? ctx.store.settings.city?.point ?? null)
          if (p && ctx.store.building(key)) ctx.store.placeByHand(key, p)
        }, { icon: 'target' }),
        !b.point && state !== 'busy' && button('Szukaj ponownie', () => void ctx.store.locateBuilding(key)),
        button('Popraw adres', () => editAddress(ctx, key, (k) => { key = k; draw() })),
        today && button('Usuń z dzisiejszej listy', () => { ctx.store.removePile(key); toast('Usunięte z dzisiejszej listy.') }),
        button('Usuń budynek i kody', async () => {
          if (await ask('Usunąć budynek na stałe?', `${addressOf(b)} i wszystkie jego kody znikną z bazy.`, 'Usuń', true)) {
            ctx.store.deleteBuilding(key)
            close()
          }
        }, { kind: 'danger' })))
  }
  const off = ctx.store.onChange(() => {
    if (!ctx.store.building(key)) return
    draw()
  })
  const close = openScreen('full', 'Budynek', (c) => {
    const head = screenHeader('', c)
    head.querySelector('h1')!.replaceWith(title)
    draw()
    return [head, body]
  }, off)
}

function editAddress(ctx: Ctx, key: string, done: (key: string) => void) {
  const b = ctx.store.building(key)!
  const street = field('Ulica lub osiedle', { value: b.street, maxlength: 150 })
  const number = field('Numer', { value: b.number, maxlength: 12 })
  openScreen('sheet', 'Popraw adres', (close) => [h('form', {
    onsubmit: (e: Event) => {
      e.preventDefault()
      if (!street.input.value.trim() || !number.input.value.trim()) return
      const k = ctx.store.renameBuilding(key, street.input.value, number.input.value)
      close()
      done(k)
    },
  }, h('h2', null, 'Popraw adres'), h('div', { class: 'two wide-first' }, street.el, number.el),
    h('div', { class: 'row' }, button('Anuluj', close), button('Zapisz', () => {}, { kind: 'primary', type: 'submit' })))])
}

export function codesView(ctx: Ctx) {
  const search = field('Szukaj adresu', { type: 'search', placeholder: 'np. Słoneczne 10' })
  const listEl = h('div')
  const draw = () => {
    const words = normalize(search.input.value).split(' ').filter(Boolean)
    const all = [...ctx.store.buildings].sort(byAddress)
    const found = all.filter((b) => {
      const text = ` ${normalize(`${addressOf(b)} ${b.city}`)}`
      return words.every((w) => text.includes(` ${w}`))
    })
    listEl.replaceChildren(found.length
      ? h('ul', { class: 'items' }, found.map((b) => h('li', null, h('button', { type: 'button', class: 'item', onclick: () => openBuilding(ctx, b.key) },
          h('span', { class: 'grow' }, h('strong', null, addressOf(b)),
            h('small', null, b.entrances.length ? `Klatki: ${b.entrances.map((e) => e.label || '–').join(', ')}` : 'Nie mamy tu kodu')),
          statusOf(ctx.store.day, b.key) === 'done' && icon('check'), icon('next')))))
      : h('p', { class: 'empty' }, all.length ? 'Nie ma takiego adresu w bazie.' : 'Baza jest pusta. Budynki trafiają tu same, gdy dodajesz kupki.'))
  }
  search.input.addEventListener('input', draw)
  const off = ctx.store.onChange(draw)
  draw()
  return {
    el: h('main', { class: 'scroll' }, search.el, listEl,
      button('Dodaj budynek do bazy', () => addToBase(ctx), { kind: 'big' })),
    cleanup: off,
  }
}

function addToBase(ctx: Ctx) {
  if (!ctx.store.settings.city) return toast('Najpierw ustaw miejscowość w zakładce Listy.')
  const street = field('Ulica lub osiedle', { maxlength: 150 })
  const number = field('Numer', { maxlength: 12 })
  openScreen('sheet', 'Dodaj budynek', (close) => [h('form', {
    onsubmit: (e: Event) => {
      e.preventDefault()
      if (!street.input.value.trim() || !number.input.value.trim()) return toast('Wpisz ulicę i numer.')
      const key = ctx.store.addToBase(street.input.value, number.input.value)
      close()
      openBuilding(ctx, key)
    },
  }, h('h2', null, 'Dodaj budynek do bazy'), h('div', { class: 'two wide-first' }, street.el, number.el),
    h('div', { class: 'row' }, button('Anuluj', close), button('Dodaj', () => {}, { kind: 'primary', type: 'submit' })))])
}
