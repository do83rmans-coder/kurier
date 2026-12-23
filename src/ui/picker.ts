import type { Point } from '../logic/geo'
import { currentPosition, gpsHelp } from '../services/gps'
import { button, h, icon, openScreen, screenHeader, session, toast } from './dom'

const POLAND = { lat: 52.1, lon: 19.4 }

/** Wskazanie miejsca palcem na mapie. */
export async function pickPoint(title: string, start: Point | null, car = false): Promise<Point | null> {
  const started = session
  const [{ createMap }, { Marker }] = await Promise.all([import('./map'), import('maplibre-gl')])
  if (session !== started) return null
  return new Promise((resolve) => {
    let picked: Point | null = car ? start : null
    const { el, map } = createMap(start ?? POLAND, start ? 17 : 9)
    const pin = new Marker({ element: h('div', { class: `pin ${car ? 'car' : ''}` }, car ? icon('car') : icon('target')), draggable: true })
    const save = button('Zapisz to miejsce', () => close(), { kind: 'primary big' })
    save.disabled = !picked
    const set = (p: Point) => {
      picked = p
      save.disabled = false
      pin.setLngLat([p.lon, p.lat]).addTo(map)
    }
    if (picked) set(picked)
    map.on('click', (e) => set({ lat: e.lngLat.lat, lon: e.lngLat.lng }))
    pin.on('dragend', () => { const l = pin.getLngLat(); set({ lat: l.lat, lon: l.lng }) })
    let saved = false
    save.addEventListener('click', () => (saved = true), { capture: true })
    const close = openScreen('full', title, (c) => [screenHeader(title, c), el,
      h('div', { class: 'scan-panel' }, h('p', { class: 'center' }, 'Dotknij miejsca na mapie.'),
        h('div', { class: 'row' }, button('Tu, gdzie stoję', async () => {
          try {
            const p = await currentPosition()
            set({ lat: p.lat, lon: p.lon })
            map.jumpTo({ center: [p.lon, p.lat], zoom: 17.5 })
          } catch (e) { toast(gpsHelp((e as Error).message)) }
        }), save))],
    () => { map.remove(); resolve(saved ? picked : null) })
  })
}
