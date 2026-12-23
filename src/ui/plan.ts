import { activeSector, moveToSector, moveWithin, remaining, skipped, statusOf, unplanned } from '../logic/day'
import { distanceMeters, formatMeters } from '../logic/geo'
import type { Sector } from '../model'
import { buildSector, mapsLink, planRoute, replanFromCar } from '../services/planner'
import { addressOf, openBuilding } from './codes'
import type { Ctx } from './context'
import { ask, button, h, icon, iconButton, toast } from './dom'
import { piles } from './lists'
import { runView } from './run'

/** Linia trasy po ręcznych zmianach kolejności lub miejsca. */
export async function ensureLegs(ctx: Ctx, id: string): Promise<void> {
  const s = ctx.store.day.sectors.find((x) => x.id === id)
  if (!s || s.legs.length) return
  const before = s.stops.join('\n')
  const built = await buildSector(id, ctx.store.day.activeSector === id && ctx.store.day.car ? ctx.store.day.car : s.parking, ctx.store.places(s.stops))
  const now = ctx.store.day.sectors.find((x) => x.id === id)
  // W międzyczasie kolejność mogła się znów zmienić.
  if (now && now.stops.join('\n') === before) replace(ctx, { ...built, stops: now.stops })
}
const replace = (ctx: Ctx, s: Sector) =>
  ctx.store.setDay({ ...ctx.store.day, sectors: ctx.store.day.sectors.map((x) => (x.id === s.id ? s : x)) })

/** Zapisuje auto i liczy kolejność od niego, o ile sektor nie jest już zaczęty. */
export async function parkHere(ctx: Ctx, car: { lat: number; lon: number }): Promise<void> {
  ctx.store.setDay({ ...ctx.store.day, car: { lat: car.lat, lon: car.lon } })
  const s = activeSector(ctx.store.day)
  if (!s) return
  const started = s.stops.some((k) => statusOf(ctx.store.day, k) !== 'todo')
  const places = ctx.store.places(s.stops)
  const next = started || s.manual ? await buildSector(s.id, car, places) : await replanFromCar(s.id, car, places)
  const now = ctx.store.day.sectors.find((x) => x.id === s.id)
  if (!now || now.stops.length !== next.stops.length || now.stops.some((k) => !next.stops.includes(k))) return
  // Budynek zrobiony w trakcie liczenia: nie przestawiaj już kolejności.
  const touched = !started && now.stops.some((k) => statusOf(ctx.store.day, k) !== 'todo')
  if (!touched) replace(ctx, { ...next, manual: s.manual })
}

export function startSector(ctx: Ctx, s: Sector) {
  const { day } = ctx.store
  const near = day.car && ctx.store.places(s.stops).some((p) => distanceMeters(p.point, day.car!) < 600)
  ctx.store.setDay({ ...day, activeSector: s.id, car: near ? day.car : null })
}

let planWanted = false
/** „Ułóż trasę” z zakładki Listy: układanie rusza od razu po przejściu na Trasę. */
export const requestPlan = () => { planWanted = true }

export function routeView(ctx: Ctx) {
  const el = h('div', { class: 'view' })
  let inner: { cleanup(): void } | null = null
  const showPlan = () => {
    inner?.cleanup()
    ctx.setRunning(false)
    const v = planView(ctx, showRun)
    inner = v
    el.replaceChildren(v.el)
  }
  const showRun = () => {
    inner?.cleanup()
    ctx.setRunning(true)
    const v = runView(ctx, showPlan)
    inner = v
    el.replaceChildren(v.el)
  }
  if (activeSector(ctx.store.day) && !planWanted) showRun()
  else showPlan()
  return { el, cleanup: () => inner?.cleanup() }
}

function planView(ctx: Ctx, run: () => void) {
  const el = h('main', { class: 'scroll' })
  const { store } = ctx
  let progress: string | null = null
  let alive = true

  const plan = async () => {
    if (progress !== null) return
    const open = store.day.stops.filter((s) => s.status !== 'done').map((s) => s.key)
    const places = store.places(open)
    progress = 'Układam trasę…'
    draw()
    try {
      const r = await planRoute(places, store.day.car, store.settings.maxLoopMeters, (t) => { progress = t; if (alive) draw() })
      if (!alive) return
      const still = new Set(store.day.stops.map((s) => s.key))
      store.setDay({
        ...store.day, activeSector: null,
        stops: store.day.stops.map((s) => (s.status === 'skipped' ? { ...s, status: 'todo' } : s)),
        sectors: r.sectors.map((s) => ({ ...s, stops: s.stops.filter((k) => still.has(k)) })).filter((s) => s.stops.length),
      })
    } catch {
      toast('Nie udało się ułożyć trasy. Spróbuj ponownie.')
    } finally {
      progress = null
      if (alive) draw()
    }
  }

  const change = (day: typeof store.day, ids: string[]) => {
    store.setDay({ ...day, sectors: day.sectors.map((s) => (ids.includes(s.id) ? { ...s, manual: true } : s)) })
  }

  const sectorCard = (s: Sector, i: number) => {
    const left = remaining(store.day, s).length
    return h('section', { class: 'sector' },
      h('div', { class: 'section-head' }, h('h2', null, `Sektor ${i + 1}`),
        h('span', null, `${piles(s.stops.length)}, ${s.legs.length ? formatMeters(s.meters) : 'długość po zmianach policzę na starcie'}`)),
      h('ol', { class: 'items' }, s.stops.map((key, j) => {
        const b = store.building(key)
        if (!b) return null
        const st = statusOf(store.day, key)
        return h('li', { class: 'stop-row' },
          h('span', { class: `num ${st}` }, st === 'done' ? icon('check') : String(j + 1)),
          h('button', { type: 'button', class: 'item grow', onclick: () => openBuilding(ctx, key) }, h('strong', null, addressOf(b)), st === 'skipped' && h('small', null, 'pominięty')),
          store.day.sectors.length > 1 && h('select', {
            'aria-label': `Sektor dla ${addressOf(b)}`,
            onchange: (e: Event) => {
              const to = (e.target as HTMLSelectElement).value
              change(moveToSector(store.day, key, to), [s.id, to])
            },
          }, store.day.sectors.map((x, k) => h('option', { value: x.id, selected: x.id === s.id }, `S${k + 1}`))),
          iconButton(`Wcześniej: ${addressOf(b)}`, 'up', () => change(moveWithin(store.day, s.id, key, -1), [s.id])),
          iconButton(`Później: ${addressOf(b)}`, 'down', () => change(moveWithin(store.day, s.id, key, 1), [s.id])))
      })),
      h('p', { class: 'muted' }, icon('car'), 'Proponowany postój: przy ', s.stops[0] && store.building(s.stops[0]) ? addressOf(store.building(s.stops[0])!) : 'pierwszym budynku'),
      h('div', { class: 'row' },
        h('a', { class: 'btn', href: mapsLink(s.parking), target: '_blank', rel: 'noopener noreferrer' }, icon('car'), 'Nawiguj autem'),
        button(left === 0 ? 'Zrobiony' : s.id === store.day.activeSector ? 'Wróć do trasy' : 'Zacznij trasę', () => {
          if (s.id !== store.day.activeSector) startSector(ctx, s)
          void ensureLegs(ctx, s.id)
          run()
        }, { kind: 'primary', disabled: left === 0 && skipped(store.day, s).length === 0 && s.id !== store.day.activeSector })))
  }

  const draw = () => {
    const { day } = store
    const open = day.stops.filter((s) => s.status !== 'done')
    const located = store.places(open.map((s) => s.key)).length
    const missing = open.length - located
    const fresh = unplanned(day).filter((k) => store.building(k)?.point).length
    if (!day.stops.length) {
      el.replaceChildren(h('p', { class: 'empty' }, 'Najpierw dodaj kupki w zakładce Listy.'), button('Przejdź do list', () => ctx.go('listy'), { kind: 'primary big' }))
      return
    }
    const again = async () => {
      if (!day.sectors.some((s) => s.manual) || await ask('Ułożyć trasę od nowa?', 'Twoje ręczne zmiany kolejności znikną.', 'Ułóż od nowa')) void plan()
    }
    el.replaceChildren(
      ...(missing ? [h('p', { class: 'warn-text' }, icon('warn'), `Bez miejsca na mapie: ${piles(missing)}. Wskaż je w zakładce Listy, inaczej nie wejdą do trasy.`)] : []),
      ...(progress !== null ? [h('p', { class: 'empty', role: 'status' }, progress)] : []),
      ...(day.sectors.some((s) => s.approximate) && progress === null ? [h('p', { class: 'warn-text' }, icon('warn'), 'Usługa tras pieszych nie odpowiedziała. Kolejność jest policzona w linii prostej.')] : []),
      ...(fresh && day.sectors.length && progress === null ? [h('p', { class: 'warn-text' }, icon('warn'), `Nowe na liście: ${piles(fresh)}. Ułóż trasę ponownie.`)] : []),
      ...(progress === null && day.sectors.length ? day.sectors.map(sectorCard) : []),
      ...(progress === null ? [button(day.sectors.length ? 'Ułóż trasę od nowa' : 'Ułóż trasę', () => void again(),
        { kind: `big ${day.sectors.length && !fresh ? '' : 'primary'}`, icon: 'route', disabled: located === 0 })] : []))
  }
  const off = store.onChange(draw)
  draw()
  if (planWanted && store.places(store.day.stops.filter((s) => s.status !== 'done').map((s) => s.key)).length) void plan()
  planWanted = false
  return { el, cleanup: () => { alive = false; off() } }
}
