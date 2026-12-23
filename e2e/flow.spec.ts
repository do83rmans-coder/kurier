import { expect, test } from '@playwright/test'
import { addByHand, at, CENTER, CODE, dumpStorage, envelope, NOTE, openWorld, PASSWORD, PIN, run, setup, stay, unlock } from './world'

const SHOTS = process.env.SHOTS
const FORBIDDEN = [CODE, NOTE, 'Jan', PIN, PASSWORD]
const LOCAL = ['Słoneczne', 'Zmyślona', 'Zmyślin', String(CENTER.lat), ...FORBIDDEN]

test('cały dzień: skan, sektory, bieg, kody, odhaczanie, auto', async ({ browser, browserName }) => {
  const { page, world } = await openWorld(browser)
  const shot = async (n: string) => { if (SHOTS) { await page.waitForTimeout(400); await page.screenshot({ path: `${SHOTS}/${n}.png` }) } }
  await setup(page)
  const next = page.locator('.run-panel')

  // 1. Dwa budynki ze zdjęcia (plik i aparat), reszta ręcznie.
  await page.getByRole('button', { name: 'Skanuj list' }).click()
  await page.getByLabel('Zdjęcie listu').setInputFiles({ name: 'a.jpg', mimeType: 'image/jpeg', buffer: await envelope(browser, 'os. Słoneczne 10', '12') })
  await expect(page.locator('.found')).toHaveText('os. Słoneczne 10', { timeout: 30_000 })
  await shot('skan')
  await page.locator('dialog').getByRole('button', { name: 'Dodaj', exact: true }).click()
  const second = await envelope(browser, 'os. Słoneczne 11', '4')
  // Testowy WebKit nie odtwarza sztucznej kamery, więc tam drugi skan też jest z pliku.
  if (browserName === 'webkit') await page.getByLabel('Zdjęcie listu').setInputFiles({ name: 'b.jpg', mimeType: 'image/jpeg', buffer: second })
  else {
    await page.evaluate(async (b) => {
      const img = new Image()
      img.src = `data:image/jpeg;base64,${b}`
      await img.decode()
      ;(window as never as Record<string, unknown>).envelope = img
    }, second.toString('base64'))
    // Sztuczna kamera pokazuje kopertę z opóźnieniem; czekamy, aż ciemne tło stołu wejdzie w kadr.
    await page.waitForFunction(() => {
      const c = document.createElement('canvas')
      c.width = c.height = 20
      const g = c.getContext('2d')!
      g.drawImage(document.querySelector('video')!, 0, 0, 20, 20)
      const [r, , , a] = g.getImageData(10, 1, 1, 1).data
      return a === 255 && r! < 160 && r! > 20
    })
    await page.getByRole('button', { name: 'Odczytaj adres' }).click()
  }
  await expect(page.locator('.found')).toHaveText('os. Słoneczne 11', { timeout: 30_000 })
  await page.locator('dialog').getByRole('button', { name: 'Dodaj', exact: true }).click()
  await page.getByRole('button', { name: 'Zamknij' }).click()
  await addByHand(page, 'Słoneczne', ['12', '13', '14', '15', '15'])
  await expect(page.getByText('już jest na liście')).toBeVisible()
  await addByHand(page, 'ul. Zmyślona', ['1', '3', '5', '7', '9'])
  await expect(page.getByText('Dziś: 11 budynków')).toBeVisible()
  await expect(page.locator('.warn-text')).toHaveCount(0, { timeout: 20_000 })
  await shot('listy')

  // 2. Dwa sektory z krótkimi pętlami.
  await page.getByRole('button', { name: 'Ułóż trasę' }).click()
  await expect(page.getByRole('heading', { name: /^Sektor/ })).toHaveCount(2, { timeout: 30_000 })
  await expect(page.locator('.sector').filter({ hasText: 'Słoneczne 10' }).locator('.stop-row')).toHaveCount(6)
  await shot('sektory')

  // 3. Start i auto.
  const first = page.locator('.sector').filter({ hasText: 'Słoneczne 10' })
  await first.getByRole('button', { name: 'Zacznij trasę' }).click()
  await page.evaluate((p) => (window as never as { gps(a: number, b: number): void }).gps(p.lat, p.lon), at(-60, -20))
  await page.getByRole('button', { name: 'Tu zostawiłem auto' }).click()
  await expect(page.getByText('Auto zapisane')).toBeVisible()
  await expect(next).toContainText(/Słoneczne 1[05]/)
  await expect(page.locator('.marker')).toHaveCount(7)

  // Kolejność zależy od auta, więc czytamy ją z panelu i biegniemy według niej.
  const spots: Record<string, { x: number; y: number }> = { 10: { x: 0, y: 0 }, 11: { x: 160, y: 0 }, 12: { x: 320, y: 0 }, 13: { x: 320, y: 160 }, 14: { x: 160, y: 160 }, 15: { x: 0, y: 160 } }
  const current = async () => /(\d+)$/.exec((await next.locator('.address').textContent())!)![1]!
  let pos = { x: -60, y: -20 }
  const goto = async (n: string) => { await run(page, [pos, spots[n]!]); pos = spots[n]! }

  // 4. Przy bloku: brak kodu, dodanie kodu, odświeżenie strony.
  const a = await current()
  await page.waitForTimeout(1500)
  await shot('bieg')
  await goto(a)
  await expect(next).toContainText('Jesteś przy')
  await expect(next).toContainText('Nie mamy tu kodu')
  await next.getByRole('button', { name: 'Dodaj kod' }).click()
  await page.getByLabel('Kod', { exact: true }).fill(CODE)
  await page.getByLabel('Notatka').fill(NOTE)
  await page.getByRole('button', { name: 'Zapisz' }).click()
  await expect(next.locator('.code')).toHaveText(CODE)
  await expect(page.getByText('Zapisane.')).toBeVisible()
  await shot('przy-bloku')
  await page.reload()
  await expect(page.locator('body')).not.toContainText(CODE)
  await unlock(page)
  await expect(next.locator('.code')).toHaveText(CODE)

  // 5. Pobyt i odejście odhacza, przebiegnięcie obok nie.
  await stay(page, spots[a]!, 40)
  await expect(next).toContainText('zostało 6')
  const order = { 10: '11', 15: '14' }[a as '10' | '15']!
  await goto(order)
  await expect(page.getByText(`Odhaczone: os. Słoneczne ${a}`)).toBeVisible()
  await expect(next).toContainText('zostało 5')
  const beyond = order === '11' ? '12' : '13'
  await goto(beyond)
  await expect(next).toContainText('zostało 5')
  expect(await page.locator('.marker.done').count()).toBe(1)

  // Pomijanie, Zrobione, Cofnij.
  await page.getByRole('button', { name: 'Zrobione' }).click()
  await expect(next).toContainText('zostało 4')
  await next.getByRole('button', { name: 'Cofnij' }).click()
  await expect(next).toContainText('zostało 5')

  // 6. Powrót do auta w połowie.
  await page.getByRole('button', { name: 'Auto', exact: true }).click()
  await page.getByRole('button', { name: 'Wróć do auta' }).click()
  await expect(next).toContainText('Do auta')
  await expect(next.locator('.distance')).toHaveText(/\d+ m/)
  await shot('auto')
  await page.getByRole('button', { name: 'Wróć do listów' }).click()
  await page.getByRole('button', { name: 'Pomiń' }).click()
  for (let i = 0; i < 4; i++) await page.getByRole('button', { name: 'Zrobione' }).click()

  // Koniec sektora: pominięte, auto, następny sektor i nawigacja.
  await expect(next).toContainText('Sektor zrobiony')
  await expect(next).toContainText('Pominięte: os. Słoneczne')
  await expect(next.locator('.distance')).toHaveText(/\d/)
  await shot('koniec-sektora')
  const nav = next.getByRole('link', { name: 'Nawiguj autem' })
  await expect(nav).toHaveAttribute('href', /^https:\/\/www\.google\.com\/maps\/dir\/\?api=1&destination=52\.\d+,19\.\d+&travelmode=driving$/)
  await page.getByRole('button', { name: 'Wróć do pominiętych' }).click()
  await page.getByRole('button', { name: 'Zrobione' }).click()
  await page.getByRole('button', { name: /Zacznij sektor/ }).click()
  await expect(next).toContainText('Zmyślona')
  await expect(next).toContainText('zostało 5')

  // Trasa, kody i odhaczanie bez internetu.
  for (const h of ['services.gugik.gov.pl', 'photon.komoot.io', 'routing.openstreetmap.de', 'tiles.openfreemap.org']) world.offline.add(h)
  await page.getByRole('button', { name: 'Zrobione' }).click()
  await expect(next).toContainText('zostało 4')

  // 8. Nic nie wycieka: pamięć, zapytania, konsola.
  const stored = await dumpStorage(page)
  for (const s of LOCAL) expect(stored, `w pamięci: ${s}`).not.toContain(s)
  expect(stored).toContain('buildings')
  expect(stored).not.toContain('EKSPORTOWALNY')
  expect(stored).not.toMatch(/plik: https:/)
  const external = world.requests.filter((r) => r.url.startsWith('https:'))
  expect(external.length).toBeGreaterThan(10)
  for (const r of world.requests) {
    const all = decodeURIComponent(r.url) + (r.body ?? '') + JSON.stringify(r.headers)
    for (const s of FORBIDDEN) expect(all).not.toContain(s)
    if (r.url.startsWith('https:')) {
      expect(r.headers.referer, r.url).toBeUndefined()
      expect(r.headers.cookie).toBeUndefined()
      expect(['services.gugik.gov.pl', 'photon.komoot.io', 'routing.openstreetmap.de', 'tiles.openfreemap.org']).toContain(new URL(r.url).host)
    }
  }
  expect(world.console.join('\n')).not.toMatch(/Słoneczne|Zmyślona|KOD-|błąd|Content Security/)
})

test('kopia: eksport, usunięcie wszystkiego i import odtwarzają kody', async ({ browser }) => {
  const { page } = await openWorld(browser)
  await setup(page)
  await addByHand(page, 'os. Słoneczne', ['10'])
  await page.getByRole('button', { name: 'os. Słoneczne 10' }).click()
  await page.getByRole('button', { name: 'Dodaj kod' }).click()
  await page.getByLabel('Kod', { exact: true }).fill(CODE)
  await page.getByRole('button', { name: 'Zapisz' }).click()
  await page.getByRole('button', { name: 'Zamknij' }).click()
  await page.getByRole('button', { name: 'Ustawienia' }).click()
  await page.getByRole('button', { name: 'Zrób kopię' }).click()
  await page.getByLabel('Hasło do kopii').fill(PASSWORD)
  await page.getByLabel('Powtórz hasło').fill(PASSWORD)
  await page.getByRole('button', { name: 'Zaszyfruj' }).click()
  const download = page.waitForEvent('download')
  await page.getByRole('button', { name: 'Pobierz plik' }).click()
  const path = (await (await download).path())!
  const { readFileSync } = await import('node:fs')
  const file = readFileSync(path, 'utf8')
  for (const s of LOCAL) expect(file).not.toContain(s)

  await page.getByRole('button', { name: 'Usuń wszystkie dane' }).click()
  await page.getByRole('button', { name: 'Usuń wszystko' }).click()
  await expect(page.getByLabel('Wymyśl PIN')).toBeVisible()
  await setup(page)
  await page.getByRole('button', { name: 'Kody', exact: true }).click()
  await expect(page.getByText('Baza jest pusta')).toBeVisible()
  await page.getByRole('button', { name: 'Ustawienia' }).click()
  await page.getByRole('button', { name: 'Wczytaj kopię' }).click()
  await page.getByLabel('Plik kopii').setInputFiles(path)
  await page.getByLabel('Hasło do kopii').fill('złe długie hasło')
  await page.getByRole('button', { name: 'Wczytaj', exact: true }).click()
  await expect(page.getByRole('alert')).toContainText('Złe hasło')
  await page.getByLabel('Hasło do kopii').fill(PASSWORD)
  await page.getByRole('button', { name: 'Wczytaj', exact: true }).click()
  await page.getByRole('button', { name: 'Zamknij' }).click()
  await page.getByRole('button', { name: /os. Słoneczne 10/ }).click()
  await expect(page.locator('.code')).toHaveText(CODE)
})

test('zły PIN nie otwiera, próby wydłużają czekanie, inny telefon jest pusty', async ({ browser }) => {
  const { page } = await openWorld(browser)
  await setup(page)
  await page.getByRole('button', { name: 'Zablokuj teraz' }).click()
  for (let i = 0; i < 3; i++) {
    await unlock(page, '111222')
    await expect(page.getByRole('alert')).toContainText('Zły PIN')
  }
  await expect(page.getByRole('button', { name: 'Odblokuj' })).toBeDisabled()
  await expect(page.getByRole('button', { name: 'Odblokuj' })).toBeEnabled({ timeout: 8000 })
  await unlock(page)
  await expect(page.getByLabel('Ulica lub osiedle')).toBeVisible()
  const other = await openWorld(browser)
  await other.page.goto('./')
  await expect(other.page.getByLabel('Wymyśl PIN')).toBeVisible()
})

test('awarie: brak aparatu, usługi tras i adresu na mapie, praca bez sieci', async ({ browser }) => {
  const { page, context, world } = await openWorld(browser, { denyCamera: true })
  await setup(page)
  await page.getByRole('button', { name: 'Skanuj list' }).click()
  await expect(page.getByText('Brak zgody na aparat')).toBeVisible()
  await page.getByRole('button', { name: 'Zamknij' }).click()
  world.offline.add('routing.openstreetmap.de')
  await addByHand(page, 'os. Słoneczne', ['10', '11', '99'])
  await expect(page.getByText('Nie ma na mapie')).toBeVisible({ timeout: 15_000 })
  // Wskazanie palcem.
  await page.getByRole('button', { name: /Słoneczne 99/ }).click()
  await page.getByRole('button', { name: 'Wskaż na mapie' }).click()
  await page.locator('.map canvas').click({ position: { x: 200, y: 200 } })
  await page.getByRole('button', { name: 'Zapisz to miejsce' }).click()
  await expect(page.getByText('Wskazane na mapie przez Ciebie')).toBeVisible()
  await page.getByRole('button', { name: 'Zamknij' }).click()
  await page.getByRole('button', { name: 'Ułóż trasę' }).click()
  await expect(page.getByText('policzona w linii prostej')).toBeVisible({ timeout: 30_000 })
  // Tekst z notatki jest tekstem, nie HTML-em.
  await page.getByRole('button', { name: /^os. Słoneczne 10/ }).click()
  await page.getByRole('button', { name: 'Dodaj kod' }).click()
  await page.getByLabel('Notatka').fill('<img src=x onerror=alert(1)>')
  await page.getByRole('button', { name: 'Zapisz' }).click()
  await expect(page.locator('.note-text')).toHaveText('<img src=x onerror=alert(1)>')
  await page.goBack()
  await expect(page.locator('dialog')).toHaveCount(0)
  await expect(page.getByText('policzona w linii prostej')).toBeVisible()
  // Bez internetu aplikacja otwiera się z pamięci telefonu.
  await page.evaluate(() => navigator.serviceWorker.ready)
  await context.setOffline(true)
  await page.reload()
  await unlock(page)
  await expect(page.getByText('Dziś: 3 budynki')).toBeVisible()
})
