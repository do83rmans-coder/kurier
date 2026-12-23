import type { Map as GlMap, Marker as GlMarker } from 'maplibre-gl'
import { activeSector, nextSector, remaining, skipped, statusOf } from '../logic/day'
import { bearing, distanceMeters, distanceToBuilding, formatMeters, remainingLine, toLonLat, type LonLat, type Point } from '../logic/geo'
import { LEAVE_METERS, VisitTracker, type Fix } from '../logic/visit'
import type { Building, Leg, StopStatus } from '../model'
import { currentPosition, gpsHelp, keepAwake, watchGps, type GpsProblem } from '../services/gps'
import { CAR, mapsLink, pathTo, straightPath, type Place } from '../services/planner'
import { addressOf, codeCards, editEntrance, openBuilding } from './codes'
import type { Ctx } from './context'
import { button, h, icon, iconButton, openScreen, toast } from './dom'
import { piles } from './lists'
import type { RouteLayers, Shape } from './map'
import { pickPoint } from './picker'
import { parkHere, startSector } from './plan'

const nodes = (...list: unknown[]) => list.filter((x): x is Node => x instanceof Node)
const OFF_ROUTE = 40
const REROUTE_GAP = 15_000

export function runView(ctx: Ctx, exit: () => void) {
  const { store } = ctx
  const mapBox = h('div', { class: 'run-map' })
  const panel = h('section', { class: 'run-panel', 'aria-label': 'Następny budynek' })
  const banner = h('p', { class: 'banner', role: 'status' })
  const recenter = iconButton('Pokaż moją pozycję', 'target', () => { follow = true; recenter.hidden = true; moveCamera(true) }, 'float recenter')
  recenter.hidden = true
  const top = h('div', { class: 'run-top' }, iconButton('Lista budynków', 'list', exit, 'float'), banner,
    iconButton('Auto', 'car', () => carMenu(), 'float'))
  const el = h('main', { class: 'run' }, mapBox, top, recenter, panel)

  const tracker = new VisitTracker()
  let alive = true
  let fix: Fix | null = null
  let course: number | null = null
  let anchor: Fix | null = null
  let near: string | null = null
  let alsoNear: string[] = []
  let manual: string | null = null
  let toCar = false
  let follow = true
  let live: Leg | null = null
  let requested = 0
  let requesting = false
  let offCount = 0
  let history: { key: string; status: StopStatus }[] = []
  let gps: GpsProblem | null = 'unavailable'
  let map: GlMap | null = null
  let layers: RouteLayers | null = null
  let MarkerClass: typeof GlMarker | null = null
  const markers = new Map<string, { m: GlMarker; look: string }>()
  let me: GlMarker | null = null
  let pathMeters = 0

  const sector = () => activeSector(store.day)
  const left = () => { const s = sector(); return s ? remaining(store.day, s).filter((k) => store.building(k)) : [] }
  const carPoint = (): Point => store.day.car ?? sector()!.parking
  const target = (): Place => {
    const next = left()[0]
    const p = next && !toCar ? store.places([next])[0] : undefined
    return p ?? { key: CAR, point: carPoint() }
  }

  /* ---- Linia do celu ---- */

  function path(): { line: LonLat[]; meters: number } {
    const t = target()
    const stored = sector()!.legs.find((l) => l.to === t.key && (t.key !== CAR || !toCar))
    if (!fix) return stored && stored.from !== CAR ? { line: [], meters: 0 } : { line: stored?.line ?? [], meters: stored?.meters ?? 0 }
    let off = Infinity
    for (const leg of [live, stored]) {
      if (!leg || leg.to !== t.key) continue
      const r = remainingLine(leg.line, fix)
      if (r.off <= Math.max(OFF_ROUTE, fix.accuracy)) { offCount = 0; return r }
      off = Math.min(off, r.off)
    }
    // Zboczenie potwierdzają trzy odczyty; przy braku jakiejkolwiek linii pytamy od razu.
    if (off === Infinity || ++offCount >= 3) void reroute(t)
    return straightPath(fix, t)
  }
  async function reroute(t: Place) {
    if (requesting || !fix || Date.now() - requested < REROUTE_GAP || distanceMeters(fix, t.point) < 25) return
    requesting = true
    requested = Date.now()
    try {
      const leg = await pathTo(fix, t)
      if (alive && target().key === t.key) { live = leg; offCount = 0 }
    } catch {
      requested = Date.now() + REROUTE_GAP
    }
    requesting = false
    if (alive) drawPath()
  }
  function drawPath() {
    if (!alive || !sector()) return
    const t = target()
    const p = path()
    pathMeters = p.meters
    layers?.setPath(p.line, p.meters, t.key === CAR)
    const legs = sector()!.legs
    const between = (a: Place, b: Place): LonLat[] =>
      legs.find((l) => l.from === a.key && l.to === b.key)?.line ?? [toLonLat(a.point), toLonLat(b.point)]
    const places = store.places(left())
    const rest: LonLat[] = []
    const car = { key: CAR, point: carPoint() }
    if (!toCar) for (let i = 1; i < places.length; i++) rest.push(...between(places[i - 1]!, places[i]!))
    layers?.setRest(rest, !toCar && places.length ? between(places.at(-1)!, car) : [])
    updateDistance()
  }

  /* ---- Mapa ---- */

  async function initMap() {
    try {
      const [lib, gl] = await Promise.all([import('./map'), import('maplibre-gl')])
      if (!alive) return
      const created = lib.createMap(fix ?? target().point, 17)
      map = created.map
      MarkerClass = gl.Marker
      mapBox.replaceChildren(created.el)
      layers = new lib.RouteLayers(map, () => redrawMap())
      map.on('dragstart', () => { follow = false; recenter.hidden = false })
      map.on('idle', () => {
        const found = new Map<string, Building['outline']>()
        for (const s of store.day.stops) {
          const b = store.building(s.key)
          if (!b?.point || b.outline || !map) continue
          const o = lib.findOutline(map, b.point)
          if (o) found.set(b.key, o)
        }
        store.setOutlines(found)
      })
      redrawMap()
    } catch {
      mapBox.replaceChildren(h('p', { class: 'empty' }, 'Mapa nie działa na tym telefonie. Trasa i kody działają dalej.'))
    }
  }
  function redrawMap() {
    const s = sector()
    if (!alive || !map || !MarkerClass || !s) return
    const next = left()[0]
    const shapes: Shape[] = []
    const wanted = new Map<string, { p: Point; look: string; el: () => HTMLElement }>()
    s.stops.forEach((key, i) => {
      const b = store.building(key)
      if (!b?.point) return
      const st = statusOf(store.day, key)
      const state = st === 'done' ? 'done' : key === near ? 'near' : key === next ? 'next' : 'todo'
      if (b.outline) shapes.push({ rings: b.outline, state })
      const look = `${state} ${st} ${b.outline ? '' : 'alone'}`
      wanted.set(key, { p: b.point, look: `${look}${i}`, el: () => h('button', { type: 'button', class: `marker ${look}`, 'aria-label': `${i + 1}. ${addressOf(b)}`, onclick: () => { manual = key; draw() } }, st === 'done' ? icon('check') : String(i + 1)) })
    })
    wanted.set(CAR, { p: carPoint(), look: store.day.car ? 'car' : 'car guess', el: () => h('div', { class: `marker car ${store.day.car ? '' : 'guess'}` }, icon('car')) })
    for (const [k, v] of markers) if (wanted.get(k)?.look !== v.look) { v.m.remove(); markers.delete(k) }
    for (const [k, w] of wanted) {
      const old = markers.get(k)
      if (old) old.m.setLngLat([w.p.lon, w.p.lat])
      else markers.set(k, { look: w.look, m: new MarkerClass({ element: w.el() }).setLngLat([w.p.lon, w.p.lat]).addTo(map) })
    }
    layers?.setShapes(shapes)
    drawPath()
  }
  function moveCamera(jump = false) {
    if (!map || !fix) return
    if (!me && MarkerClass) me = new MarkerClass({ element: h('div', { class: 'me' }, h('i')), rotationAlignment: 'map' })
    me?.setLngLat([fix.lon, fix.lat]).setRotation(course ?? 0).addTo(map)
    me?.getElement().classList.toggle('moving', course !== null)
    if (!follow) return
    // Ja w dolnej części mapy, żeby więcej było widać z przodu.
    map.easeTo({ center: [fix.lon, fix.lat], bearing: course ?? map.getBearing(), zoom: jump ? 17 : map.getZoom(), offset: [0, mapBox.clientHeight * 0.18], duration: jump ? 0 : 900, easing: (t) => t })
  }

  /* ---- GPS ---- */

  function onFix(f: Fix, heading: number | null) {
    if (!alive || !sector()) return
    const first = !fix
    fix = f
    if (!anchor) anchor = f
    const moved = distanceMeters(anchor, f)
    if (moved > Math.max(8, Math.min(f.accuracy, 25) * 0.6)) {
      course = heading ?? bearing(anchor, f)
      anchor = f
    }
    const keys = left()
    const u = tracker.update(f, keys.map((k) => store.building(k)!))
    if (u.near && u.near !== near) navigator.vibrate?.(120)
    near = u.near
    alsoNear = u.alsoNear
    const m = manual && store.building(manual)
    if (m && manual !== near && distanceToBuilding(f, m) > LEAVE_METERS && near) manual = null
    for (const k of u.visited) {
      mark(k, 'done')
      toast(`Odhaczone: ${addressOf(store.building(k)!)}`, { label: 'Cofnij', run: () => undo(k) })
    }
    moveCamera(first)
    draw()
    redrawMap()
  }
  function mark(key: string, status: StopStatus) {
    history.push({ key, status: statusOf(store.day, key) })
    if (history.length > 50) history = history.slice(-50)
    manual = null
    live = null
    requested = 0
    if (key === near) near = null
    store.setStatus(key, status)
  }
  function undo(key?: string) {
    const i = key ? history.map((x) => x.key).lastIndexOf(key) : history.length - 1
    const [last] = i < 0 ? [] : history.splice(i, 1)
    if (!last) return
    tracker.forget(last.key)
    live = null
    requested = 0
    store.setStatus(last.key, last.status)
  }

  /* ---- Panel ---- */

  let signature = ''
  const distance = h('span', { class: 'distance' })
  const shown = () => {
    const keys = left()
    if (manual && store.building(manual)) return manual
    if (toCar) return null
    return near && keys.includes(near) ? near : keys[0] ?? null
  }
  function updateDistance() {
    const key = shown()
    const next = left()[0]
    if (!fix) distance.textContent = ''
    else if (key && key === near) distance.textContent = 'Jesteś przy bloku'
    else if (key && key !== next) distance.textContent = formatMeters(distanceToBuilding(fix, store.building(key)!))
    else distance.textContent = formatMeters(pathMeters)
  }

  function draw() {
    const s = sector()
    if (!alive || !s) return
    banner.textContent = gps && !(gps === 'unavailable' && fix) ? gpsHelp(gps) : ''
    const key = shown()
    const keys = left()
    const b = key ? store.building(key)! : null
    const others = alsoNear.filter((k) => k !== key && store.building(k))
    if (near && near !== key) others.unshift(near)
    const sig = JSON.stringify([key, near === key, keys.length, others, toCar, b?.updatedAt, !!store.day.car, skipped(store.day, s).length, history.length > 0, s.id, key && statusOf(store.day, key)])
    if (sig !== signature) {
      signature = sig
      panel.classList.toggle('near', !!key && key === near)
      panel.replaceChildren(...(b ? stopPanel(b, keys, others) : carPanel()))
    }
    updateDistance()
  }

  function stopPanel(b: Building, keys: string[], others: string[]): Node[] {
    const at = b.key === near
    const st = statusOf(store.day, b.key)
    const title = at ? 'Blok' : b.key === keys[0] ? 'Następny' : 'Wybrany'
    return nodes(
      h('div', { class: 'panel-head' },
        h('div', { class: 'grow' }, h('small', null, `${title}, zostało ${keys.length}`),
          h('button', { type: 'button', class: 'address', onclick: () => openBuilding(ctx, b.key) }, addressOf(b))), distance),
      h('div', { class: 'panel-codes', 'aria-live': 'polite' }, codeCards(b, at, (e) => editEntrance(ctx, b.key, e)),
        h('button', { type: 'button', class: 'link', onclick: () => editEntrance(ctx, b.key) }, 'Dodaj kod')),
      others.length > 0 && h('div', { class: 'chips' }, others.slice(0, 3).map((k) =>
        h('button', { type: 'button', onclick: () => { manual = k; draw() } }, `Obok: ${addressOf(store.building(k)!)}`))),
      manual && h('button', { type: 'button', class: 'link', onclick: () => { manual = null; draw() } }, 'Wróć do następnego'),
      !store.day.car && button('Tu zostawiłem auto', () => void park(), { icon: 'car', kind: 'car' }),
      h('div', { class: 'run-actions' },
        iconButton('Cofnij', 'undo', () => undo(), history.length ? 'side' : 'side off'),
        st === 'done'
          ? button('Przywróć', () => mark(b.key, 'todo'), { kind: 'huge' })
          : button('Zrobione', () => mark(b.key, 'done'), { kind: 'primary huge', icon: 'check' }),
        st === 'todo' ? button('Pomiń', () => mark(b.key, 'skipped'), { kind: 'side' }) : h('span', { class: 'side' })),
    )
  }

  function carPanel(): Node[] {
    const s = sector()!
    const finished = left().length === 0
    const omitted = skipped(store.day, s).filter((k) => store.building(k))
    const next = finished ? nextSector(store.day) : null
    const n = next ? store.day.sectors.indexOf(next) + 1 : 0
    return nodes(
      h('div', { class: 'panel-head' }, h('div', { class: 'grow' }, h('small', null, finished ? 'Sektor zrobiony' : 'Powrót'), h('p', { class: 'address' }, 'Do auta')), distance),
      !store.day.car && h('p', { class: 'muted' }, 'Miejsce auta nie jest zapisane. Prowadzę do proponowanego postoju.'),
      omitted.length > 0 && h('div', { class: 'stack' }, h('p', { class: 'warn-text' }, icon('warn'), `Pominięte: ${omitted.map((k) => addressOf(store.building(k)!)).join(', ')}`),
        button('Wróć do pominiętych', () => { toCar = false; omitted.forEach((k) => mark(k, 'todo')) }, { kind: finished ? 'primary' : '' })),
      next && h('div', { class: 'stack' }, h('p', null, `Dalej sektor ${n}: ${piles(remaining(store.day, next).length)}, ${formatMeters(next.meters)}`),
        h('div', { class: 'row' }, h('a', { class: 'btn', href: mapsLink(next.parking), target: '_blank', rel: 'noopener noreferrer' }, icon('car'), 'Nawiguj autem'),
          button(`Zacznij sektor ${n}`, () => {
            near = manual = null
            toCar = false
            live = null
            requested = 0
            history = []
            startSector(ctx, next)
          }, { kind: 'primary' }))),
      h('div', { class: 'row' },
        history.length > 0 && button('Cofnij', () => undo(), { icon: 'undo' }),
        !finished && button('Wróć do listów', () => { toCar = false; live = null; requested = 0; refresh() }, { kind: 'primary' }),
        finished && !next && button('Zakończ trasę', () => { store.setDay({ ...store.day, activeSector: null }); exit() }, { kind: 'primary' })),
    )
  }

  /* ---- Auto ---- */

  async function park() {
    try {
      const p = await currentPosition()
      if (!alive) return
      if (p.accuracy > 60) toast('GPS jest teraz niedokładny. Sprawdź auto na mapie.')
      else toast('Auto zapisane.')
      live = null
      await parkHere(ctx, p)
    } catch (e) {
      toast(gpsHelp((e as Error).message))
    }
  }
  function carMenu() {
    openScreen('sheet', 'Auto', (close) => [
      h('h2', null, 'Auto'),
      h('div', { class: 'stack' },
        button('Wróć do auta', () => { close(); toCar = true; manual = null; live = null; requested = 0; refresh() }, { kind: 'primary big', icon: 'car' }),
        button('Tu zostawiłem auto', () => { close(); void park() }, { kind: 'big' }),
        button('Popraw auto na mapie', async () => {
          close()
          const p = await pickPoint('Gdzie stoi auto?', store.day.car ?? fix ?? carPoint(), true)
          if (p && alive) { live = null; await parkHere(ctx, p) }
        }, { kind: 'big' })),
    ])
  }

  const refresh = () => {
    if (!sector()) return
    draw()
    redrawMap()
  }
  const off = store.onChange(refresh)
  const stopGps = watchGps(onFix, (p) => { gps = p; draw() })
  const stopAwake = keepAwake(() => toast('Ten telefon może wygasić ekran. Wydłuż czas blokady ekranu w ustawieniach telefonu.', { label: 'OK', run: () => {} }))
  draw()
  void initMap()

  return {
    el,
    cleanup: () => {
      alive = false
      off()
      stopGps()
      stopAwake()
      layers?.stop()
      map?.remove()
    },
  }
}
