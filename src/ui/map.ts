import 'maplibre-gl/dist/maplibre-gl.css'
import {
  addProtocol, GeoJSONSource, Map as GlMap, setWorkerUrl,
  type ExpressionSpecification, type LayerSpecification, type StyleSpecification,
} from 'maplibre-gl'
import workerUrl from 'maplibre-gl/dist/maplibre-gl-worker.mjs?url'
import { distanceToBuilding, insideRing, type LonLat, type Point } from '../logic/geo'
import type { Ring } from '../model'
import { h } from './dom'

setWorkerUrl(workerUrl)

const TILES = 'https://tiles.openfreemap.org/'
/** Wszystkie pliki mapy pobiera ta funkcja: bez nagłówka Referer i ciasteczek. */
addProtocol('ofm', async (req, abort) => {
  const res = await fetch(TILES + req.url.slice('ofm://'.length), {
    referrerPolicy: 'no-referrer', credentials: 'omit', signal: abort.signal,
  })
  if (!res.ok) throw new Error('Mapa nie odpowiada.')
  if (req.type !== 'json') return { data: await res.arrayBuffer() }
  const json = (await res.json()) as { tiles: string[]; maxzoom?: number }
  // Opis źródła z serwera zawiera HTML, więc bierzemy z niego tylko adresy kafelków.
  return {
    data: {
      tilejson: '3.0.0', maxzoom: 14,
      tiles: json.tiles.filter((t) => t.startsWith(TILES)).map((t) => t.replace(TILES, 'ofm://')),
    },
  }
})

const dark = () => matchMedia('(prefers-color-scheme: dark)').matches
const COLORS = {
  light: { bg: '#f3f1ec', green: '#dfead3', water: '#b9d9ee', road: '#ffffff', edge: '#cfcac0', path: '#c3b9a7', building: '#ddd8ce', text: '#2b2f38', halo: '#ffffff', rest: '#4b5b78', casing: '#10141c', todo: '#8ea2c9', done: '#a5a7ab' },
  dark: { bg: '#12161e', green: '#17231b', water: '#152a3b', road: '#333b49', edge: '#1d232e', path: '#4a5160', building: '#262d39', text: '#dbe2ee', halo: '#12161e', rest: '#a9bbde', casing: '#000000', todo: '#516694', done: '#565b64' },
}
export const NEXT = '#ff6a13'
export const NEAR = '#12b34c'
export const CAR_COLOR = '#1f7bff'

function style(): StyleSpecification {
  const c = COLORS[dark() ? 'dark' : 'light']
  const width = (k: number): ExpressionSpecification => ['interpolate', ['exponential', 1.6], ['zoom'], 13, k * 0.6, 16, k * 2.4, 19, k * 14]
  const road = (id: string, classes: string[], k: number): LayerSpecification[] => [
    { id: `${id}-edge`, type: 'line', source: 'omt', 'source-layer': 'transportation', filter: ['in', ['get', 'class'], ['literal', classes]], layout: { 'line-cap': 'round', 'line-join': 'round' }, paint: { 'line-color': c.edge, 'line-width': width(k * 1.25) } },
    { id, type: 'line', source: 'omt', 'source-layer': 'transportation', filter: ['in', ['get', 'class'], ['literal', classes]], layout: { 'line-cap': 'round', 'line-join': 'round' }, paint: { 'line-color': c.road, 'line-width': width(k) } },
  ]
  const font = ['Noto Sans Regular']
  return {
    version: 8,
    glyphs: 'ofm://fonts/{fontstack}/{range}.pbf',
    sources: { omt: { type: 'vector', url: 'ofm://planet' } },
    layers: [
      { id: 'bg', type: 'background', paint: { 'background-color': c.bg } },
      { id: 'green', type: 'fill', source: 'omt', 'source-layer': 'landcover', filter: ['in', ['get', 'class'], ['literal', ['grass', 'wood', 'farmland']]], paint: { 'fill-color': c.green } },
      { id: 'park', type: 'fill', source: 'omt', 'source-layer': 'park', paint: { 'fill-color': c.green } },
      { id: 'water', type: 'fill', source: 'omt', 'source-layer': 'water', paint: { 'fill-color': c.water } },
      { id: 'path', type: 'line', source: 'omt', 'source-layer': 'transportation', minzoom: 14, filter: ['in', ['get', 'class'], ['literal', ['path', 'track']]], paint: { 'line-color': c.path, 'line-width': ['interpolate', ['linear'], ['zoom'], 14, 1, 18, 4], 'line-dasharray': [2, 1] } },
      ...road('service', ['service'], 0.7),
      ...road('minor', ['minor'], 1.1),
      ...road('major', ['tertiary', 'secondary', 'primary', 'trunk', 'motorway'], 1.6),
      { id: 'rail', type: 'line', source: 'omt', 'source-layer': 'transportation', filter: ['==', ['get', 'class'], 'rail'], paint: { 'line-color': c.edge, 'line-width': 2 } },
      { id: 'building', type: 'fill', source: 'omt', 'source-layer': 'building', minzoom: 13, paint: { 'fill-color': c.building, 'fill-outline-color': c.edge } },
      { id: 'street-names', type: 'symbol', source: 'omt', 'source-layer': 'transportation_name', minzoom: 14.5, layout: { 'symbol-placement': 'line', 'text-field': ['get', 'name'], 'text-font': font, 'text-size': 13 }, paint: { 'text-color': c.text, 'text-halo-color': c.halo, 'text-halo-width': 1.5 } },
      { id: 'numbers', type: 'symbol', source: 'omt', 'source-layer': 'housenumber', minzoom: 16.5, layout: { 'text-field': ['get', 'housenumber'], 'text-font': font, 'text-size': 13 }, paint: { 'text-color': c.text, 'text-halo-color': c.halo, 'text-halo-width': 1.5 } },
      { id: 'places', type: 'symbol', source: 'omt', 'source-layer': 'place', maxzoom: 14.5, layout: { 'text-field': ['get', 'name'], 'text-font': font, 'text-size': 14 }, paint: { 'text-color': c.text, 'text-halo-color': c.halo, 'text-halo-width': 1.5 } },
    ],
  }
}

export function createMap(center: Point, zoom: number): { el: HTMLElement; map: GlMap } {
  const canvas = h('div', { class: 'map-canvas' })
  const link = (label: string, href: string) => h('a', { href, target: '_blank', rel: 'noopener noreferrer' }, label)
  const el = h('div', { class: 'map' }, canvas, h('p', { class: 'attribution' },
    link('© OpenStreetMap', 'https://www.openstreetmap.org/copyright'), ' ', link('OpenMapTiles', 'https://openmaptiles.org/'), ' ', link('OpenFreeMap', 'https://openfreemap.org/')))
  const map = new GlMap({
    container: canvas, style: style(), center: [center.lon, center.lat], zoom,
    attributionControl: false, minZoom: 9, maxZoom: 19.5, maxPitch: 0, pitchWithRotate: false, fadeDuration: 0,
    locale: { 'Map.Title': 'Mapa' },
  })
  // Brak internetu nie jest błędem aplikacji; nic nie trafia do konsoli.
  map.on('error', () => {})
  const observer = new ResizeObserver(() => map.resize())
  observer.observe(canvas)
  map.once('remove', () => observer.disconnect())
  return { el, map }
}

/** Obrys bloku z danych mapy: ten, w którym leży adres, albo najbliższy do 20 m. */
export function findOutline(map: GlMap, p: Point): Ring[] | null {
  if (!map.getSource('omt')) return null
  const rings: { ring: LonLat[]; id: unknown }[] = []
  for (const f of map.querySourceFeatures('omt', { sourceLayer: 'building' })) {
    const polygons = f.geometry.type === 'Polygon' ? [f.geometry.coordinates] : f.geometry.type === 'MultiPolygon' ? f.geometry.coordinates : []
    for (const poly of polygons) {
      const ring = poly[0] as LonLat[] | undefined
      if (ring && Math.abs(ring[0]![0] - p.lon) < 0.01 && Math.abs(ring[0]![1] - p.lat) < 0.006) rings.push({ ring, id: f.id })
    }
  }
  let best: (typeof rings)[number] | null = null
  let bestD = 20
  for (const r of rings) {
    const d = insideRing(p, r.ring) ? 0 : distanceToBuilding(p, { point: null, outline: [r.ring] })
    if (d < bestD) [best, bestD] = [r, d]
  }
  if (!best) return null
  // Blok przecięty granicą kafelka ma w obu ten sam identyfikator.
  const same = best.id === undefined ? [best] : rings.filter((r) => r.id === best!.id)
  const unique = new Map(same.map((r) => [r.ring.map((c) => c.map((x) => x.toFixed(6)).join()).join(';'), r.ring]))
  return [...unique.values()].slice(0, 6)
}

const empty = { type: 'FeatureCollection' as const, features: [] }
const lineOf = (line: LonLat[]) =>
  line.length > 1 ? { type: 'Feature' as const, properties: {}, geometry: { type: 'LineString' as const, coordinates: line } } : empty

/** Światło płynące po linii: jasne pasma przesuwają się w kierunku biegu. */
export function flowGradient(phase: number, bands: number, base: string, glow: string): ExpressionSpecification {
  const stops: [number, string][] = [[0, base]]
  const w = 0.3 / bands
  for (let k = -1; k <= bands; k++) {
    const c = (k + phase) / bands
    for (const [p, color] of [[c - w, base], [c, glow], [c + w * 0.25, base]] as [number, string][])
      if (p > stops.at(-1)![0] + 1e-4 && p < 1) stops.push([p, color])
  }
  if (stops.length < 2) stops.push([1, base])
  return ['interpolate', ['linear'], ['line-progress'], ...stops.flat()] as unknown as ExpressionSpecification
}

export interface Shape { rings: Ring[]; state: 'done' | 'todo' | 'next' | 'near' }

/** Warstwy trasy nad mapą. */
export class RouteLayers {
  private frame = 0
  private lastDraw = 0
  private ready = false
  private data = { shapes: empty as object, next: empty as object, rest: empty as object, car: empty as object }
  private meters = 100
  private toCar = false

  constructor(private map: GlMap, private onReady: () => void) {
    // „load” czeka na kafelki, a trasa ma być widoczna także bez internetu.
    if (map.isStyleLoaded()) this.add()
    else map.once('style.load', () => this.add())
  }
  private add() {
    if (this.ready) return
    const c = COLORS[dark() ? 'dark' : 'light']
    const m = this.map
    for (const id of ['shapes', 'rest', 'car'] as const) m.addSource(id, { type: 'geojson', data: this.data[id] as never })
    m.addSource('next', { type: 'geojson', data: this.data.next as never, lineMetrics: true })
    const by = (done: string, todo: string, next: string, near: string): ExpressionSpecification =>
      ['match', ['get', 'state'], 'done', done, 'todo', todo, 'near', near, next]
    const under = m.getLayer('street-names') ? 'street-names' : undefined
    const round = { 'line-cap': 'round', 'line-join': 'round' } as const
    m.addLayer({ id: 'shape-fill', type: 'fill', source: 'shapes', paint: { 'fill-color': by(c.done, c.todo, NEXT, NEAR), 'fill-opacity': ['match', ['get', 'state'], 'done', 0.55, 'todo', 0.45, 0.6] } }, under)
    m.addLayer({ id: 'shape-glow', type: 'line', source: 'shapes', filter: ['in', ['get', 'state'], ['literal', ['next', 'near']]], paint: { 'line-color': by(c.done, c.todo, NEXT, NEAR), 'line-width': 18, 'line-blur': 14, 'line-opacity': 0.8 } }, under)
    m.addLayer({ id: 'shape-line', type: 'line', source: 'shapes', layout: round, paint: { 'line-color': by(c.done, c.todo, NEXT, NEAR), 'line-width': ['match', ['get', 'state'], 'done', 1, 'todo', 1.5, 4] } }, under)
    m.addLayer({ id: 'rest-line', type: 'line', source: 'rest', layout: round, paint: { 'line-color': c.rest, 'line-width': 3.5, 'line-opacity': 0.6 } }, under)
    m.addLayer({ id: 'car-line', type: 'line', source: 'car', layout: round, paint: { 'line-color': CAR_COLOR, 'line-width': 3.5, 'line-opacity': 0.7, 'line-dasharray': [1, 1.8] } }, under)
    m.addLayer({ id: 'next-casing', type: 'line', source: 'next', layout: round, paint: { 'line-color': c.casing, 'line-width': 15, 'line-opacity': 0.9 } }, under)
    m.addLayer({ id: 'next-line', type: 'line', source: 'next', layout: round, paint: { 'line-width': 10, 'line-gradient': flowGradient(0, 1, NEXT, '#fff3b0') } }, under)
    this.ready = true
    this.onReady()
    this.frame = requestAnimationFrame(this.tick)
  }

  setShapes(shapes: Shape[]) {
    this.put('shapes', {
      type: 'FeatureCollection',
      features: shapes.flatMap((s) => s.rings.map((ring) => ({ type: 'Feature', properties: { state: s.state }, geometry: { type: 'Polygon', coordinates: [ring] } }))),
    })
  }
  setPath(next: LonLat[], meters: number, toCar: boolean) {
    this.meters = meters
    this.toCar = toCar
    this.put('next', lineOf(next))
  }
  setRest(rest: LonLat[], car: LonLat[]) {
    this.put('rest', lineOf(rest))
    this.put('car', lineOf(car))
  }
  private put(id: keyof typeof this.data, data: object) {
    this.data[id] = data
    if (this.ready) (this.map.getSource(id) as GeoJSONSource).setData(data as never)
  }

  private tick = (t: number) => {
    this.frame = requestAnimationFrame(this.tick)
    // Kilkanaście klatek na sekundę wystarcza oku i oszczędza baterię.
    if (t - this.lastDraw < 70 || document.visibilityState !== 'visible') return
    this.lastDraw = t
    const still = matchMedia('(prefers-reduced-motion: reduce)').matches
    const bands = Math.max(1, Math.min(8, Math.round(this.meters / 45)))
    this.map.setPaintProperty('next-line', 'line-gradient',
      flowGradient(still ? 0.5 : (t / 1600) % 1, bands, this.toCar ? CAR_COLOR : NEXT, this.toCar ? '#c9e2ff' : '#fff3b0'))
    const pulse = still ? 0.5 : (Math.sin(t / 380) + 1) / 2
    this.map.setPaintProperty('shape-glow', 'line-opacity', ['match', ['get', 'state'], 'near', 0.35 + pulse * 0.65, 0.75])
    this.map.setPaintProperty('shape-fill', 'fill-opacity', ['match', ['get', 'state'], 'done', 0.55, 'todo', 0.45, 'near', 0.45 + pulse * 0.35, 0.6])
  }
  stop() {
    cancelAnimationFrame(this.frame)
  }
}
