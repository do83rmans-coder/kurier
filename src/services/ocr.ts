import type { Worker } from 'tesseract.js'
import type { TextLine } from '../logic/address'

/** Odczyt tekstu w telefonie. Zdjęcie istnieje tylko w pamięci i jest czyszczone po odczycie. */
let worker: Promise<Worker> | null = null
const base = new URL(`${import.meta.env.BASE_URL}ocr/`, location.origin).href

export function warmUp(): Promise<Worker> {
  worker ??= (async () => {
    const { createWorker, OEM, PSM } = await import('tesseract.js')
    const w = await createWorker('pol', OEM.LSTM_ONLY, {
      workerPath: `${base}worker.min.js`,
      corePath: `${base}core.wasm.js`,
      langPath: base.replace(/\/$/, ''),
      workerBlobURL: false,
      cacheMethod: 'none',
      gzip: true,
      logger: () => {},
      errorHandler: () => {},
    })
    await w.setParameters({ tessedit_pageseg_mode: PSM.SPARSE_TEXT, user_defined_dpi: '200' })
    return w
  })()
  worker.catch(() => (worker = null))
  return worker
}
export async function stopOcr() {
  const w = worker
  worker = null
  await w?.then((x) => x.terminate()).catch(() => {})
}

const LONG_SIDE = 1800

/** Zmniejsza zdjęcie, usuwa kolor i wyrównuje cienie, żeby litery odcięły się od koperty. */
export function prepare(source: CanvasImageSource, w: number, h: number): HTMLCanvasElement {
  const scale = Math.min(2, LONG_SIDE / Math.max(w, h))
  const canvas = document.createElement('canvas')
  canvas.width = Math.round(w * scale)
  canvas.height = Math.round(h * scale)
  const g = canvas.getContext('2d', { willReadFrequently: true })!
  g.drawImage(source, 0, 0, canvas.width, canvas.height)
  const img = g.getImageData(0, 0, canvas.width, canvas.height)
  flatten(img.data, canvas.width, canvas.height)
  g.putImageData(img, 0, 0)
  return canvas
}

/** Dzieli jasność przez jasność okolicy (średnia z kwadratów siatki). */
export function flatten(d: Uint8ClampedArray, w: number, h: number) {
  const cell = 40
  const cw = Math.ceil(w / cell), ch = Math.ceil(h / cell)
  const sum = new Float64Array(cw * ch), count = new Float64Array(cw * ch)
  const grey = new Uint8ClampedArray(w * h)
  for (let y = 0, i = 0; y < h; y++)
    for (let x = 0; x < w; x++, i++) {
      const v = 0.3 * d[i * 4]! + 0.59 * d[i * 4 + 1]! + 0.11 * d[i * 4 + 2]!
      grey[i] = v
      const c = Math.floor(y / cell) * cw + Math.floor(x / cell)
      sum[c]! += v
      count[c]! += 1
    }
  const mean = sum.map((s, i) => s / count[i]!)
  const at = (cx: number, cy: number) => mean[Math.max(0, Math.min(ch - 1, cy)) * cw + Math.max(0, Math.min(cw - 1, cx))]!
  for (let y = 0, i = 0; y < h; y++) {
    const fy = y / cell - 0.5, y0 = Math.floor(fy), ty = fy - y0
    for (let x = 0; x < w; x++, i++) {
      const fx = x / cell - 0.5, x0 = Math.floor(fx), tx = fx - x0
      const m = (at(x0, y0) * (1 - tx) + at(x0 + 1, y0) * tx) * (1 - ty) + (at(x0, y0 + 1) * (1 - tx) + at(x0 + 1, y0 + 1) * tx) * ty
      const v = Math.min(255, (grey[i]! / Math.max(40, m)) * 215)
      d[i * 4] = d[i * 4 + 1] = d[i * 4 + 2] = v
      d[i * 4 + 3] = 255
    }
  }
}

export async function readLines(source: CanvasImageSource, w: number, h: number): Promise<TextLine[]> {
  const canvas = prepare(source, w, h)
  try {
    const { data } = await (await warmUp()).recognize(canvas, {}, { text: false, blocks: true })
    const lines = (data.blocks ?? []).flatMap((b) => b.paragraphs.flatMap((p) => p.lines))
    return joinRows(lines.map((l) => ({
      text: l.text.trim(),
      box: { x0: l.bbox.x0 / canvas.width, y0: l.bbox.y0 / canvas.height, x1: l.bbox.x1 / canvas.width, y1: l.bbox.y1 / canvas.height },
    })))
  } finally {
    canvas.width = canvas.height = 0
  }
}

/** Składa w jedną linijkę kawałki leżące obok siebie, np. „os. Słoneczne” i „10/12”. */
export function joinRows(lines: Required<TextLine>[]): Required<TextLine>[] {
  const out: Required<TextLine>[] = []
  for (const l of lines.filter((x) => x.text).sort((a, b) => a.box.x0 - b.box.x0)) {
    const height = l.box.y1 - l.box.y0
    const row = out.find((o) => {
      const overlap = Math.min(o.box.y1, l.box.y1) - Math.max(o.box.y0, l.box.y0)
      const smaller = Math.min(height, o.box.y1 - o.box.y0)
      const gap = l.box.x0 - o.box.x1
      return overlap > smaller * 0.5 && gap > -0.02 && gap < Math.max(height, o.box.y1 - o.box.y0) * 2.5
    })
    if (!row) out.push({ text: l.text, box: { ...l.box } })
    else {
      row.text += ` ${l.text}`
      row.box = { x0: row.box.x0, y0: Math.min(row.box.y0, l.box.y0), x1: Math.max(row.box.x1, l.box.x1), y1: Math.max(row.box.y1, l.box.y1) }
    }
  }
  return out.sort((a, b) => a.box.y0 - b.box.y0)
}
