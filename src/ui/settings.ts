import { BackupFormatError, BackupPasswordError, exportBackup, importBackup, MAX_BACKUP_BYTES, passwordProblem } from '../data/backup'
import { pinProblem, TooManyAttemptsError, WrongPinError } from '../data/vault'
import type { Ctx } from './context'
import { ask, button, field, h, icon, openScreen, screenHeader, toast } from './dom'

const formatDate = (t: number) => new Date(t).toLocaleDateString('pl-PL', { day: 'numeric', month: 'long', year: 'numeric' })

export function openSettings(ctx: Ctx) {
  const { store } = ctx
  const body = h('div', { class: 'scroll' })
  const choice = (label: string, value: number, options: [number, string][], set: (v: number) => void) =>
    h('label', { class: 'field inline' }, h('span', null, label),
      h('select', { onchange: (e: Event) => set(Number((e.target as HTMLSelectElement).value)) },
        options.map(([v, t]) => h('option', { value: v, selected: v === value }, t))))
  const draw = () => {
    const s = store.settings
    body.replaceChildren(
      h('h2', null, 'Trasa'),
      choice('Najdłuższa pętla od auta', s.maxLoopMeters, [1000, 1500, 2000, 2500, 3000, 4000, 5000, 7000, 10000].map((m) => [m, `${String(m / 1000).replace('.', ',')} km`]),
        (v) => { store.setSettings({ maxLoopMeters: v }); toast('Zadziała przy następnym układaniu trasy.') }),
      h('h2', null, 'Kopia zapasowa'),
      h('p', null, 'Wyczyszczenie przeglądarki albo zgubienie telefonu kasuje bazę kodów. Kopia to plik zaszyfrowany osobnym hasłem.'),
      h('p', { class: 'muted' }, s.lastBackupAt ? `Ostatnia kopia: ${formatDate(s.lastBackupAt)}.` : 'Nie masz jeszcze kopii.'),
      h('div', { class: 'row' }, button('Zrób kopię', () => backup(ctx, draw), { kind: 'primary' }), button('Wczytaj kopię', () => restore(ctx))),
      h('h2', null, 'Blokada'),
      choice('Blokuj po czasie bez używania', s.lockMinutes, [[1, '1 min'], [5, '5 min'], [15, '15 min'], [30, '30 min']], (v) => store.setSettings({ lockMinutes: v })),
      choice('Podczas trasy, od ostatniego dotknięcia', s.routeLockMinutes, [[30, '30 min'], [60, '1 godz.'], [120, '2 godz.'], [240, '4 godz.'], [480, '8 godz.']], (v) => store.setSettings({ routeLockMinutes: v })),
      h('div', { class: 'stack' },
        button('Zablokuj teraz', () => void ctx.lock(), { icon: 'lock' }),
        button('Zmień PIN', () => changePin(ctx))),
      h('h2', null, 'Dane'),
      h('div', { class: 'stack' },
        button('Prywatność', openPrivacy),
        button('Usuń wszystkie dane', async () => {
          if (await ask('Usunąć wszystko z tego telefonu?', 'Znikną kody, budynki, trasy i PIN. Odzyskasz je tylko z kopii zapasowej.', 'Usuń wszystko', true)) await ctx.destroy()
        }, { kind: 'danger' })))
  }
  draw()
  openScreen('full', 'Ustawienia', (close) => [screenHeader('Ustawienia', close), body])
}

const secret = (label: string, props = {}) => field(label, { type: 'password', autocomplete: 'new-password', ...props })

function backup(ctx: Ctx, done: () => void) {
  const a = secret('Hasło do kopii (co najmniej 12 znaków)')
  const b = secret('Powtórz hasło')
  const error = h('p', { class: 'error', role: 'alert' })
  const box = h('div')
  openScreen('sheet', 'Kopia zapasowa', (close) => {
    const submit = button('Zaszyfruj', () => {}, { kind: 'primary', type: 'submit' })
    box.append(h('form', {
      onsubmit: async (e: Event) => {
        e.preventDefault()
        const problem = passwordProblem(a.input.value) ?? (a.input.value !== b.input.value ? 'Hasła się różnią.' : null)
        error.textContent = problem ?? 'Szyfruję…'
        if (problem) return
        submit.disabled = true
        const text = await exportBackup(ctx.store.backupContent(), a.input.value)
        a.input.value = b.input.value = ''
        const file = new File([text], `kurier-kopia-${new Date().toLocaleDateString('sv')}.json`, { type: 'application/json' })
        const saved = () => { ctx.store.setSettings({ lastBackupAt: Date.now() }); close(); done(); toast('Kopia gotowa. Sprawdź, czy plik jest na miejscu.') }
        box.replaceChildren(h('h2', null, 'Kopia jest zaszyfrowana'), h('p', null, 'Zapisz plik poza tym telefonem, na przykład na swoim dysku w chmurze lub komputerze.'),
          h('div', { class: 'stack' },
            navigator.canShare?.({ files: [file] }) && button('Udostępnij lub zapisz w Plikach', () => navigator.share({ files: [file] }).then(saved, () => {}), { kind: 'primary big' }),
            button('Pobierz plik', () => {
              const url = URL.createObjectURL(file)
              const link = h('a', { href: url, download: file.name })
              box.append(link)
              link.click()
              link.remove()
              setTimeout(() => URL.revokeObjectURL(url), 60_000)
              saved()
            }, { kind: 'big' })))
      },
    }, h('h2', null, 'Zrób kopię zapasową'), h('p', { class: 'note warn' }, 'Zapisz hasło w bezpiecznym miejscu. Bez niego kopii nie da się otworzyć.'),
      a.el, b.el, error, h('div', { class: 'row' }, button('Anuluj', close), submit)))
    return [box]
  })
}

function restore(ctx: Ctx) {
  const file = h('input', { type: 'file', accept: '.json,application/json', 'aria-label': 'Plik kopii' })
  const password = field('Hasło do kopii', { type: 'password', autocomplete: 'off' })
  const error = h('p', { class: 'error', role: 'alert' })
  openScreen('sheet', 'Wczytaj kopię', (close) => {
    const submit = button('Wczytaj', () => {}, { kind: 'primary', type: 'submit' })
    return [h('form', {
      onsubmit: async (e: Event) => {
        e.preventDefault()
        const f = file.files?.[0]
        if (!f) return void (error.textContent = 'Wybierz plik kopii.')
        if (f.size > MAX_BACKUP_BYTES) return void (error.textContent = new BackupFormatError().message)
        submit.disabled = true
        error.textContent = 'Odszyfrowuję…'
        try {
          const content = await importBackup(await f.text(), password.input.value)
          const before = ctx.store.buildings.length
          ctx.store.restore(content)
          close()
          toast(`Wczytane. Budynki w bazie: ${ctx.store.buildings.length}, w tym nowe: ${ctx.store.buildings.length - before}.`)
        } catch (x) {
          error.textContent = x instanceof BackupFormatError || x instanceof BackupPasswordError ? x.message : 'Nie udało się wczytać pliku. Nic nie zostało zmienione.'
          submit.disabled = false
        }
      },
    }, h('h2', null, 'Wczytaj kopię'), h('p', null, 'Budynki z kopii dołączą do bazy w telefonie. Przy tym samym adresie zostaje nowszy zapis.'),
      h('label', { class: 'field' }, h('span', null, 'Plik kopii'), file), password.el, error,
      h('div', { class: 'row' }, button('Anuluj', close), submit))]
  })
}

function changePin(ctx: Ctx) {
  const props = { inputmode: 'numeric', maxlength: 12, class: 'pin' }
  const old = field('Obecny PIN', { type: 'password', autocomplete: 'current-password', ...props })
  const a = secret('Nowy PIN (co najmniej 6 cyfr)', props)
  const b = secret('Powtórz nowy PIN', props)
  const error = h('p', { class: 'error', role: 'alert' })
  openScreen('sheet', 'Zmień PIN', (close) => {
    const submit = button('Zmień', () => {}, { kind: 'primary', type: 'submit' })
    return [h('form', {
      onsubmit: async (e: Event) => {
        e.preventDefault()
        const problem = pinProblem(a.input.value) ?? (a.input.value !== b.input.value ? 'Nowe PIN-y się różnią.' : null)
        error.textContent = problem ?? 'Zmieniam…'
        if (problem) return
        submit.disabled = true
        try {
          await ctx.store.changePin(old.input.value, a.input.value)
          close()
          toast('PIN zmieniony.')
        } catch (x) {
          error.textContent = x instanceof WrongPinError ? 'Obecny PIN jest zły.'
            : x instanceof TooManyAttemptsError ? `Za dużo prób. Poczekaj ${Math.ceil(x.waitMs / 1000)} s.` : 'Nie udało się zmienić PIN-u.'
          submit.disabled = false
        }
      },
    }, h('h2', null, 'Zmień PIN'), old.el, a.el, b.el, error, h('div', { class: 'row' }, button('Anuluj', close), submit))]
  })
}

function openPrivacy() {
  const item = (who: string, what: string) => h('li', null, h('strong', null, who), h('span', null, what))
  openScreen('full', 'Prywatność', (close) => [screenHeader('Prywatność', close), h('div', { class: 'scroll prose' },
    h('h2', null, 'Zostaje w telefonie'),
    h('p', null, 'Kody, notatki, adresy, trasy, postęp i miejsce auta są zapisane tylko w tym telefonie i zaszyfrowane Twoim PIN-em. Zdjęcia listów są czytane w telefonie i od razu usuwane. Nazwisk i numerów mieszkań aplikacja nie zapisuje.'),
    h('h2', null, 'Wychodzi z telefonu'),
    h('p', null, 'Mapa i trasa wymagają zapytań do kilku usług. Każda widzi treść zapytania i adres IP Twojego telefonu. Kody, notatki i zdjęcia nigdy nie są wysyłane.'),
    h('ul', { class: 'services' },
      item('GUGiK (państwowy rejestr adresów)', 'Ulica, numer budynku i miejscowość.'),
      item('Photon, komoot', 'To samo, tylko gdy GUGiK nie znajdzie adresu.'),
      item('routing.openstreetmap.de, FOSSGIS', 'Współrzędne budynków i auta. Gdy zboczysz z trasy, także Twoja pozycja zaokrąglona do około 10 m. Usługa zapisuje zapytania w dzienniku.'),
      item('OpenFreeMap', 'Fragment mapy, który oglądasz.'),
      item('Mapy Google', 'Miejsce postoju, dopiero gdy dotkniesz „Nawiguj autem”.'),
      item('GitHub', 'Pobranie samej aplikacji.')),
    h('h2', null, 'Czego to nie zabezpiecza'),
    h('p', null, 'Kto trzyma telefon z odblokowaną aplikacją, widzi wszystko. Krótki PIN jest słabszy niż długi. Zablokuj aplikację, zanim komuś dasz telefon.'),
    h('h2', null, 'Źródła'),
    h('p', null, 'Mapa i trasy: © współtwórcy ', h('a', { href: 'https://www.openstreetmap.org/copyright', target: '_blank', rel: 'noopener noreferrer' }, 'OpenStreetMap'),
      ', OpenMapTiles, OpenFreeMap. Błąd na mapie możesz ', h('a', { href: 'https://www.openstreetmap.org/fixthemap', target: '_blank', rel: 'noopener noreferrer' }, 'zgłosić tutaj'), '. Adresy: GUGiK.'),
    h('p', { class: 'muted' }, icon('lock'), 'Aplikacja nie ma analityki, reklam ani kont.'))])
}
