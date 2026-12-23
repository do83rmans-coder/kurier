import { TooManyAttemptsError, Vault, WrongPinError, pinProblem } from '../data/vault'
import { ask, button, field, h, icon } from './dom'

const pinProps = { type: 'password', inputmode: 'numeric', maxlength: 12, class: 'pin' }
const seconds = (ms: number) => {
  const s = Math.ceil(ms / 1000)
  return s < 60 ? `${s} s` : `${Math.ceil(s / 60)} min`
}

/** Pierwsze uruchomienie: założenie PIN-u. */
export function setupView(done: (v: Vault) => void): HTMLElement {
  const a = field('Wymyśl PIN (co najmniej 6 cyfr)', { ...pinProps, autocomplete: 'new-password' })
  const b = field('Powtórz PIN', { ...pinProps, autocomplete: 'new-password' })
  const error = h('p', { class: 'error', role: 'alert' })
  const submit = button('Ustaw PIN', () => {}, { kind: 'primary big', type: 'submit' })
  const installed = matchMedia('(display-mode: standalone)').matches
  return h('main', { class: 'lock' },
    h('form', {
      onsubmit: async (e: Event) => {
        e.preventDefault()
        const problem = pinProblem(a.input.value) ?? (a.input.value !== b.input.value ? 'PIN-y się różnią.' : null)
        error.textContent = problem ?? ''
        if (problem) return
        submit.disabled = true
        try {
          const vault = await Vault.create(a.input.value)
          a.input.value = b.input.value = ''
          done(vault)
        } catch {
          error.textContent = 'Nie udało się założyć zaszyfrowanej bazy. Wyłącz tryb prywatny przeglądarki i spróbuj ponownie.'
          submit.disabled = false
        }
      },
    },
      h('h1', null, icon('lock'), 'Kurier'),
      h('p', null, 'PIN szyfruje kody, adresy i trasy w tym telefonie.'),
      !installed && h('p', { class: 'note' }, 'Najpierw dodaj Kuriera do ekranu początkowego i otwórz go stamtąd. Na iPhonie aplikacja z ekranu początkowego ma osobną bazę niż Safari.'),
      a.el, b.el,
      h('p', { class: 'note warn' }, 'Zapamiętaj PIN. Nikt nie może go odzyskać ani zresetować. Bez PIN-u i bez kopii zapasowej danych nie da się odczytać.'),
      error, submit))
}

/** Odblokowanie. Po błędnych próbach trzeba czekać coraz dłużej. */
export function unlockView(done: (v: Vault) => void, destroyed: () => void): HTMLElement {
  const pin = field('PIN', { ...pinProps, autocomplete: 'current-password' })
  const error = h('p', { class: 'error', role: 'alert' })
  const submit = button('Odblokuj', () => {}, { kind: 'primary big', type: 'submit' })
  let timer = 0
  const wait = (ms: number, prefix = '') => {
    clearInterval(timer)
    const end = Date.now() + ms
    const tick = () => {
      const left = end - Date.now()
      submit.disabled = left > 0
      error.textContent = left > 0 ? `${prefix}Następna próba za ${seconds(left)}.` : prefix
      if (left <= 0) clearInterval(timer)
    }
    tick()
    if (ms > 0) timer = window.setInterval(tick, 500)
  }
  void Vault.waitMs().then((ms) => ms > 0 && wait(ms, 'Za dużo błędnych prób. '))
  setTimeout(() => pin.input.focus(), 50)
  return h('main', { class: 'lock' },
    h('form', {
      onsubmit: async (e: Event) => {
        e.preventDefault()
        if (submit.disabled || !pin.input.value) return
        submit.disabled = true
        error.textContent = 'Sprawdzam…'
        const value = pin.input.value
        pin.input.value = ''
        try {
          done(await Vault.unlock(value))
        } catch (err) {
          if (err instanceof WrongPinError) wait(err.waitMs, 'Zły PIN. ')
          else if (err instanceof TooManyAttemptsError) wait(err.waitMs, 'Za dużo błędnych prób. ')
          else wait(0, 'Nie udało się odczytać bazy. Zamknij aplikację i otwórz ją ponownie.')
          pin.input.focus()
        }
      },
    },
      h('h1', null, icon('lock'), 'Kurier'), pin.el, error, submit,
      button('Nie pamiętam PIN-u', async () => {
        if (await ask('Usunąć wszystko i zacząć od nowa?', 'Bez PIN-u danych nie da się odczytać. Możesz je usunąć z tego telefonu, założyć nowy PIN i wczytać kopię zapasową, jeśli ją masz.', 'Usuń dane', true)) {
          await Vault.destroy()
          destroyed()
        }
      }, { kind: 'quiet' })))
}
