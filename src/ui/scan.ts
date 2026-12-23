import { findAddresses, isAmbiguous, type Address, type Candidate } from '../logic/address'
import { cameraHelp } from '../services/gps'
import { readLines, stopOcr, warmUp } from '../services/ocr'
import type { Ctx } from './context'
import { button, field, h, openScreen, screenHeader, toast } from './dom'
import { piles } from './lists'

export function openScan(ctx: Ctx) {
  const video = h('video', { playsinline: true, muted: true, autoplay: true, 'aria-label': 'Podgląd z aparatu' })
  video.muted = true
  const view = h('div', { class: 'camera' }, video, h('div', { class: 'frame' }, 'Adres odbiorcy w ramce'))
  const panel = h('div', { class: 'scan-panel' })
  const file = h('input', { type: 'file', accept: 'image/*', class: 'hidden', 'aria-label': 'Zdjęcie listu' })
  let stream: MediaStream | null = null
  let open = true
  let busy = false

  const stopCamera = () => {
    stream?.getTracks().forEach((t) => t.stop())
    stream = null
    video.srcObject = null
  }
  const startCamera = async () => {
    if (stream || !open || document.visibilityState !== 'visible') return
    try {
      const s = await navigator.mediaDevices.getUserMedia({
        audio: false, video: { facingMode: { ideal: 'environment' }, width: { ideal: 1920 }, height: { ideal: 1080 } },
      })
      if (!open) return s.getTracks().forEach((t) => t.stop())
      stream = s
      video.srcObject = s
      void video.play().catch(() => {})
      view.classList.remove('off')
    } catch (e) {
      view.classList.add('off')
      view.querySelector('.frame')!.textContent =
        (e as Error).name === 'NotAllowedError' ? cameraHelp() : 'Aparat jest niedostępny. Użyj przycisku ze zdjęciem albo wpisz adres.'
    }
    if (!busy) ready()
  }
  const visibility = () => (document.visibilityState === 'visible' ? void startCamera() : stopCamera())
  document.addEventListener('visibilitychange', visibility)

  const count = () => h('p', { class: 'muted center' }, ctx.store.day.stops.length ? `Na liście: ${piles(ctx.store.day.stops.length)}` : 'Skanuj tylko wierzchni list z kupki.')

  /** Gotowość na następną kupkę. */
  function ready() {
    busy = false
    panel.replaceChildren(count(),
      ...(stream ? [button('Odczytaj adres', shoot, { kind: 'primary huge', icon: 'camera' })] : []),
      h('div', { class: 'row' },
        button(stream ? 'Dodaj zdjęcie' : 'Zrób lub dodaj zdjęcie', () => file.click(), { kind: stream ? '' : 'primary' }),
        button('Wpisz adres', () => edit({ street: ctx.store.settings.streets[0] ?? '', number: '' }))))
  }

  async function read(source: CanvasImageSource, w: number, ht: number) {
    busy = true
    panel.replaceChildren(h('p', { class: 'center', role: 'status' }, 'Odczytuję adres…'))
    try {
      const lines = await readLines(source, w, ht)
      if (!open) return
      const found = findAddresses(lines, { city: ctx.store.settings.city?.name, streets: ctx.store.settings.streets })
      if (!found.length) failed('Nie widzę tu adresu. Przybliż telefon, popraw światło albo wpisz adres.')
      else if (isAmbiguous(found)) choose(found.slice(0, 3))
      else confirm(found[0]!)
    } catch {
      if (open) failed('Odczyt nie zadziałał. Spróbuj ponownie albo wpisz adres.')
    }
  }
  function shoot() {
    if (busy || !video.videoWidth) return
    // Wycina to, co widać w podglądzie (obraz jest przycięty do ekranu).
    const r = video.getBoundingClientRect()
    const s = Math.max(r.width / video.videoWidth, r.height / video.videoHeight)
    const w = r.width / s, ht = r.height / s
    const c = document.createElement('canvas')
    c.width = Math.round(w)
    c.height = Math.round(ht)
    c.getContext('2d')!.drawImage(video, (video.videoWidth - w) / 2, (video.videoHeight - ht) / 2, w, ht, 0, 0, c.width, c.height)
    void read(c, c.width, c.height).finally(() => (c.width = c.height = 0))
  }
  file.addEventListener('change', async () => {
    const f = file.files?.[0]
    file.value = ''
    if (!f || busy) return
    try {
      const bmp = await createImageBitmap(f, { imageOrientation: 'from-image' })
      await read(bmp, bmp.width, bmp.height).finally(() => bmp.close())
    } catch {
      failed('Tego zdjęcia nie da się otworzyć.')
    }
  })

  function failed(text: string) {
    ready()
    panel.prepend(h('p', { class: 'error center', role: 'alert' }, text))
  }
  const big = (a: Address) => `${a.street} ${a.number}`
  function confirm(a: Address & { read?: string }) {
    panel.replaceChildren(h('p', { class: 'found', role: 'status' }, big(a)),
      ...(a.read ? [h('button', { type: 'button', class: 'link', onclick: () => confirm({ street: a.read!, number: a.number }) }, `Na kopercie odczytane: ${a.read}. Użyj tej nazwy`)] : []),
      h('div', { class: 'row' }, button('Popraw', () => edit(a)), button('Dodaj', () => add(a), { kind: 'primary' })),
      button('Skanuj jeszcze raz', ready, { kind: 'quiet' }))
  }
  function choose(list: Candidate[]) {
    panel.replaceChildren(h('p', { class: 'center' }, 'Na kopercie są różne adresy. Który jest odbiorcy?'),
      h('div', { class: 'stack' }, list.map((a) => button(big(a), () => confirm(a), { kind: 'big' }))),
      button('Żaden, wpiszę sam', () => edit({ street: '', number: '' }), { kind: 'quiet' }))
  }
  function edit(a: Address) {
    busy = true
    const street = field('Ulica lub osiedle', { value: a.street, maxlength: 150 })
    const number = field('Numer', { value: a.number, maxlength: 12 })
    panel.replaceChildren(h('form', {
      onsubmit: (e: Event) => {
        e.preventDefault()
        if (!street.input.value.trim() || !/^\s*\d/.test(number.input.value)) return toast('Wpisz ulicę i numer.')
        add({ street: street.input.value, number: number.input.value })
      },
    }, h('div', { class: 'two wide-first' }, street.el, number.el),
      h('div', { class: 'row' }, button('Anuluj', ready), button('Dodaj', () => {}, { kind: 'primary', type: 'submit' }))))
  }
  function add(a: Address) {
    const r = ctx.store.addPile(a.street, a.number)
    toast(r.added ? `Dodane: ${big(a)}` : 'Ten budynek już jest na liście.')
    ready()
  }

  openScreen('full', 'Skanowanie listu', (close) => [screenHeader('Skanuj list', close), view, panel, file], () => {
    open = false
    stopCamera()
    document.removeEventListener('visibilitychange', visibility)
    void stopOcr()
  })
  ready()
  void startCamera()
  warmUp().catch(() => {})
}
