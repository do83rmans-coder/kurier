import { parseLine, splitPrefix, suggestStreets } from '../logic/address'
import { isOld, unplanned } from '../logic/day'
import { emptyDay, type City } from '../model'
import { findCities } from '../services/geocode'
import { addressOf, byAddress, openBuilding } from './codes'
import type { Ctx } from './context'
import { ask, button, field, h, icon, toast } from './dom'
import { requestPlan } from './plan'
import { openScan } from './scan'

export const piles = (n: number) => {
  const few = n % 10 >= 2 && n % 10 <= 4 && (n % 100 < 12 || n % 100 > 14)
  return `${n} ${n === 1 ? 'budynek' : few ? 'budynki' : 'budynków'}`
}

export function listsView(ctx: Ctx) {
  const el = h('main', { class: 'scroll' })
  let off = () => {}
  const draw = () => {
    off()
    if (!ctx.store.settings.city) {
      el.replaceChildren(cityForm(ctx, draw))
      return
    }
    const list = h('div')
    const actions = h('div', { class: 'dock' })
    const refresh = () => {
      list.replaceChildren(pileList(ctx))
      actions.replaceChildren(...dock(ctx))
    }
    off = ctx.store.onChange(refresh)
    refresh()
    el.replaceChildren(
      h('p', { class: 'city' }, ctx.store.settings.city.name, h('button', { type: 'button', class: 'link', onclick: () => el.replaceChildren(cityForm(ctx, draw)) }, 'Zmień')),
      addForm(ctx), list, actions)
  }
  draw()
  return { el, cleanup: () => off() }
}

function dock(ctx: Ctx): Node[] {
  const { day } = ctx.store
  const ready = day.sectors.length > 0 && !unplanned(day).some((k) => ctx.store.building(k)?.point)
  return [
    button('Skanuj list', () => openScan(ctx), { kind: day.stops.length ? 'big' : 'primary big', icon: 'camera' }),
    ...(day.stops.length ? [button(ready ? 'Zobacz trasę' : 'Ułóż trasę', () => { if (!ready) requestPlan(); ctx.go('trasa') }, { kind: 'primary big', icon: 'route' })] : []),
  ]
}

/** Ulica i numer z podpowiedziami; po dodaniu ulica zostaje, bo kupki idą ulicami. */
function addForm(ctx: Ctx): HTMLElement {
  const street = field('Ulica lub osiedle', { placeholder: 'np. os. Słoneczne', maxlength: 150 })
  const number = field('Numer', { placeholder: '10', maxlength: 12, enterkeyhint: 'done' })
  const chips = h('div', { class: 'chips' })
  const suggest = () => chips.replaceChildren(...suggestStreets(street.input.value, ctx.store.settings.streets).map((s) =>
    h('button', { type: 'button', onclick: () => { street.input.value = s; suggest(); number.input.focus() } }, s)))
  street.input.addEventListener('input', suggest)
  suggest()
  return h('form', {
    class: 'add',
    onsubmit: (e: Event) => {
      e.preventDefault()
      let s = street.input.value.trim()
      let n = number.input.value.trim()
      if (!n) {
        const parsed = parseLine(s)
        if (parsed) [s, n] = [parsed.street, parsed.number]
      }
      if (!splitPrefix(s).name || !/^\d/.test(n)) return toast(s ? 'Wpisz numer budynku.' : 'Wpisz ulicę lub osiedle.')
      const r = ctx.store.addPile(s, n)
      street.input.value = ctx.store.building(r.key)?.street ?? s
      number.input.value = ''
      suggest()
      number.input.focus()
      if (!r.added) toast('Ten budynek już jest na liście.')
    },
  }, h('div', { class: 'two wide-first' }, street.el, number.el), chips, button('Dodaj', () => {}, { type: 'submit', kind: 'big' }))
}

function pileList(ctx: Ctx): HTMLElement {
  const { store } = ctx
  if (!store.day.stops.length)
    return h('p', { class: 'empty' }, 'Dodaj pierwszą kupkę: zeskanuj wierzchni list albo wpisz adres. Jedna kupka to cały blok ze wszystkimi klatkami.')
  const status = new Map(store.day.stops.map((s) => [s.key, s.status]))
  const rows = store.buildings.filter((b) => status.has(b.key)).sort(byAddress)
  return h('section', null,
    isOld(store.day) && h('p', { class: 'note warn' }, 'Ta lista jest z poprzedniego dnia. Dotknij „Wyczyść”, żeby zacząć nową. Kody zostaną.'),
    h('div', { class: 'section-head' }, h('h2', null, `Dziś: ${piles(rows.length)}`),
      h('button', {
        type: 'button', class: 'link', onclick: async () => {
          if (await ask('Wyczyścić dzisiejszą listę?', 'Znikną kupki i trasa. Budynki i kody zostaną w bazie.', 'Wyczyść', true)) store.setDay(emptyDay())
        },
      }, 'Wyczyść')),
    h('ul', { class: 'items' }, rows.map((b) => {
      const state = store.locating.get(b.key)
      const done = status.get(b.key) === 'done'
      return h('li', null, h('button', { type: 'button', class: `item ${done ? 'done' : ''}`, onclick: () => openBuilding(ctx, b.key) },
        h('span', { class: 'grow' }, h('strong', null, addressOf(b)),
          !b.point && h('small', { class: 'warn-text' }, icon('warn'),
            state === 'busy' ? 'Szukam na mapie…' : state === 'offline' ? 'Brak połączenia z wyszukiwarką adresów' : 'Nie ma na mapie. Dotknij i wskaż miejsce.')),
        done && icon('check'), icon('next')))
    })))
}

function cityForm(ctx: Ctx, done: () => void): HTMLElement {
  const name = field('Miejscowość', { value: ctx.store.settings.city?.name ?? '', placeholder: 'np. nazwa miasta', autocapitalize: 'words', maxlength: 100 })
  const results = h('div')
  const choose = (c: City) => { ctx.store.setCity(c); done() }
  return h('form', {
    onsubmit: async (e: Event) => {
      e.preventDefault()
      const typed = name.input.value.trim()
      if (!typed) return
      results.replaceChildren(h('p', { role: 'status' }, 'Szukam…'))
      try {
        const found = await findCities(typed)
        if (found.length === 1) return choose(found[0]!)
        results.replaceChildren(found.length
          ? h('div', null, h('p', null, 'Jest kilka takich miejscowości. Wybierz swoją:'),
              h('ul', { class: 'items' }, found.map((c) => h('li', null, h('button', { type: 'button', class: 'item', onclick: () => choose(c) },
                h('span', { class: 'grow' }, h('strong', null, c.name), h('small', null, c.region)), icon('next'))))))
          : h('p', { class: 'error' }, 'Nie ma takiej miejscowości. Sprawdź pisownię i polskie znaki.'))
      } catch {
        results.replaceChildren(h('p', { class: 'error' }, 'Wyszukiwarka adresów nie odpowiada.'),
          button('Zapisz bez sprawdzania', () => choose({ name: typed, region: '', point: null })))
      }
    },
  }, h('h2', null, 'Gdzie roznosisz listy?'), name.el, button('Dalej', () => {}, { kind: 'primary big', type: 'submit' }), results,
    ctx.store.settings.city && button('Anuluj', done))
}
