import { createHash } from 'node:crypto'
import { readFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { dirname, join } from 'node:path'
import type { Plugin } from 'vite'
import { defineConfig } from 'vitest/config'

/** Jedyne adresy, z którymi aplikacja może się łączyć. */
const SERVICES = [
  'https://services.gugik.gov.pl',
  'https://photon.komoot.io',
  'https://routing.openstreetmap.de',
  'https://tiles.openfreemap.org',
]
const csp = (dev: boolean) =>
  [
    "default-src 'none'",
    // wasm-unsafe-eval pozwala tylko na WebAssembly, którego wymaga odczyt tekstu.
    "script-src 'self' 'wasm-unsafe-eval'",
    `style-src 'self'${dev ? " 'unsafe-inline'" : ''}`,
    "img-src 'self' blob: data:",
    "media-src 'self' blob:",
    `connect-src 'self' ${SERVICES.join(' ')}${dev ? ' ws:' : ''}`,
    "worker-src 'self'",
    "manifest-src 'self'",
    "base-uri 'none'",
    "form-action 'none'",
    "object-src 'none'",
  ].join('; ')

const require = createRequire(import.meta.url)
const tesseract = dirname(require.resolve('tesseract.js/package.json'))
const core = dirname(createRequire(join(tesseract, 'package.json')).resolve('tesseract.js-core/package.json'))
const pol = dirname(require.resolve('@tesseract.js-data/pol/package.json'))
/** Pliki odczytu tekstu są częścią aplikacji, nic nie jest pobierane z CDN. */
const OCR: Record<string, string> = {
  'ocr/worker.min.js': join(tesseract, 'dist/worker.min.js'),
  'ocr/core.wasm.js': join(core, 'tesseract-core-simd-lstm.wasm.js'),
  'ocr/pol.traineddata.gz': join(pol, '4.0.0_best_int/pol.traineddata.gz'),
}

function kurier(): Plugin {
  let dev = false
  return {
    name: 'kurier',
    configResolved(c) {
      dev = c.command === 'serve' && !c.isProduction
    },
    transformIndexHtml: () => [
      { tag: 'meta', attrs: { 'http-equiv': 'Content-Security-Policy', content: csp(dev) }, injectTo: 'head-prepend' },
    ],
    configureServer(server) {
      server.middlewares.use((req, res, next) => {
        const file = OCR[(req.url ?? '').replace('/kurier/', '')]
        if (!file) return next()
        res.setHeader('Content-Type', file.endsWith('.js') ? 'text/javascript' : 'application/octet-stream')
        res.end(readFileSync(file))
      })
    },
    generateBundle: {
      order: 'post',
      handler(_, bundle) {
        const ocrHash = createHash('sha256')
        for (const [fileName, path] of Object.entries(OCR)) {
          const source = readFileSync(path)
          ocrHash.update(source)
          this.emitFile({ type: 'asset', fileName, source })
        }
        const files = Object.keys(bundle).filter((f) => !f.endsWith('.map') && !f.startsWith('ocr/') && f !== 'index.html')
        const html = bundle['index.html']
        const version = createHash('sha256').update(files.join())
        if (html?.type === 'asset') version.update(html.source)
        const fixed = ['manifest.webmanifest', 'icon-192.png', 'icon-512.png', 'icon-maskable.png', 'apple-touch-icon.png']
        const sw = readFileSync(join(import.meta.dirname, 'src/sw.js'), 'utf8')
        version.update(sw)
        this.emitFile({
          type: 'asset',
          fileName: 'sw.js',
          source: sw
            .replaceAll('__VERSION__', JSON.stringify(version.digest('hex').slice(0, 12)))
            .replace('__OCR_VERSION__', JSON.stringify(ocrHash.digest('hex').slice(0, 12)))
            .replace('__CORE__', JSON.stringify(['./', ...files, ...fixed]))
            .replace('__OCR__', JSON.stringify(Object.keys(OCR)))
            .replace('__CSP__', JSON.stringify(`${csp(false)}; frame-ancestors 'none'`)),
        })
      },
    },
  }
}

// Aplikacja działa pod adresem https://<konto>.github.io/kurier/
export default defineConfig({
  base: '/kurier/',
  plugins: [kurier()],
  build: { target: 'es2022', chunkSizeWarningLimit: 1500 },
  test: { include: ['tests/**/*.test.ts'] },
})
