/** Rozpoznawanie adresu budynku w tekście z koperty lub wpisanym ręcznie. */
export interface Address {
  street: string
  number: string
}
export interface TextLine {
  text: string
  /** Położenie na zdjęciu w ułamkach 0–1; brak przy zwykłym tekście. */
  box?: { x0: number; y0: number; x1: number; y1: number }
}
export interface Candidate extends Address {
  /** Nazwa z koperty, jeśli została poprawiona na znaną ulicę. */
  read?: string
  score: number
}
export interface Context {
  city?: string
  streets?: string[]
}

export function normalize(s: string): string {
  return s
    .toLowerCase()
    .replace(/ł/g, 'l')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9]+/g, ' ')
    .trim()
}

const PREFIXES: [RegExp, string][] = [
  [/^(?:ulica|u[l1i]\.|ul(?=\s))\s*/i, 'ul.'],
  [/^(?:osiedle|[o0]s\.|os(?=\s))\s*/i, 'os.'],
  [/^(?:aleje|aleja|a[l1i]\.|al(?=\s))\s*/i, 'al.'],
  [/^(?:plac|p[l1i]\.|pl(?=\s))\s*/i, 'pl.'],
]
const PREFIX_ANYWHERE =
  /(?:^|[\s,;:.])((?:ulica|osiedle|aleje|aleja|plac)\s|(?:u[l1i]|[o0]s|a[l1i]|p[l1i])\.\s*|(?:ul|os|al)\s)/i

export function splitPrefix(street: string): { prefix: string; name: string } {
  const s = street.trim()
  for (const [re, prefix] of PREFIXES) {
    const m = re.exec(s)
    if (m && m[0].length < s.length) return { prefix, name: s.slice(m[0].length).trim() }
  }
  return { prefix: '', name: s }
}

export const streetKey = (street: string) => normalize(splitPrefix(street).name)
export const numberKey = (n: string) => n.toUpperCase().replace(/\s+/g, '')
export const buildingKey = (city: string, street: string, number: string) =>
  `${normalize(city)}|${streetKey(street)}|${numberKey(number)}`

/** Numer budynku bez mieszkania i klatki: „10/12” → 10, „12/14 m. 5” → 12/14, „5a m 3” → 5A. */
export function buildingNumber(raw: string): string | null {
  const m =
    /^([1-9]\d{0,3})(?:\s?([A-Za-z])(?![A-Za-z0-9.])(?!\s*\.?\s*\d))?(?:\s*\/\s*(\d{1,4})([A-Za-z])?(?![A-Za-z0-9]))?(.*)$/.exec(raw.trim())
  if (!m) return null
  const [, digits, letter, second, secondLetter, rest = ''] = m
  if (/^\d/.test(rest) || /^[-.,]\d/.test(rest)) return null
  const base = digits! + (letter && !/m/i.test(letter) ? letter.toUpperCase() : '')
  const hasFlat = /^\s*(?:[/]\s*\d|,?\s*(?:m|lok|mieszk\w*)\b\.?\s*\d)/i.test(rest)
  return second && hasFlat ? `${base}/${second}${(secondLetter ?? '').toUpperCase()}` : base
}

const POSTCODE = /\b\d{2}\s?[-–—]\s?\d{3}\b/

function parseAfterPrefix(textIn: string): Address | null {
  const text = textIn.replace(/[|_*"„”]/g, ' ').replace(/\s+/g, ' ').trim()
  const { prefix, name } = splitPrefix(text)
  const tokens = name.split(' ')
  for (let i = 1; i < tokens.length; i++) {
    const before = tokens.slice(0, i).join(' ').replace(/[,;:]+$/, '')
    if (!/[A-Za-zĄĆĘŁŃÓŚŹŻąćęłńóśźż]/.test(before)) continue
    // „5A/7” bywa czytane jako „SA/7”; ukośnik i cyfra zdradzają, że to numer.
    if (/^[SOIlB]\w?\/\d/.test(tokens[i]!)) tokens[i] = tokens[i]!.replace(/^[SOIlB]/, (c) => ({ S: '5', O: '0', I: '1', l: '1', B: '8' })[c]!)
    if (!/^\d/.test(tokens[i]!)) continue
    const number = buildingNumber(tokens.slice(i).join(' ').replace(POSTCODE, ' '))
    if (!number || normalize(before).length < 2) return null
    return { street: prefix ? `${prefix} ${before}` : before, number }
  }
  return null
}

/** Adres z jednej linijki. Bez „ul./os./al./pl.” wynik jest mniej pewny. */
export function parseLine(line: string): (Address & { certain: boolean }) | null {
  const m = PREFIX_ANYWHERE.exec(line)
  if (m) {
    const at = m.index + m[0].length - m[1]!.length
    const a = parseAfterPrefix(line.slice(at))
    if (a) return { ...a, certain: true }
  }
  if (POSTCODE.test(line.trim().slice(0, 8))) return null
  const a = parseAfterPrefix(line)
  return a && { ...a, certain: false }
}

export function levenshtein(a: string, b: string): number {
  let prev = Array.from({ length: b.length + 1 }, (_, i) => i)
  for (let i = 1; i <= a.length; i++) {
    const row = [i]
    for (let j = 1; j <= b.length; j++)
      row[j] = Math.min(prev[j]! + 1, row[j - 1]! + 1, prev[j - 1]! + (a[i - 1] === b[j - 1] ? 0 : 1))
    prev = row
  }
  return prev[b.length]!
}

/**
 * Jak dobrze pasują nazwy: 3 identyczne, 2 skrót („Bema” i „Generała Józefa Bema”),
 * 1 literówka, 0 inna ulica. Krótkie człony muszą się zgadzać, więc „Centrum A” ≠ „Centrum C”.
 */
export function streetMatch(a: string, b: string): 0 | 1 | 2 | 3 {
  const x = streetKey(a)
  const y = streetKey(b)
  if (!x || !y) return 0
  if (x === y) return 3
  const xs = x.split(' ')
  const ys = y.split(' ')
  const [short, long] = xs.length <= ys.length ? [xs, ys] : [ys, xs]
  if (
    short.at(-1) === long.at(-1) &&
    short.at(-1)!.length > 2 &&
    short.every((t) => long.some((l) => l === t || (t.length <= 3 && l.startsWith(t))))
  )
    return 2
  if (xs.length !== ys.length) return 0
  const close = xs.every((t, i) => {
    const u = ys[i]!
    if (t === u) return true
    if (Math.min(t.length, u.length) < 5 || /\d/.test(t + u)) return false
    return levenshtein(t, u) <= (t.length >= 9 ? 2 : 1)
  })
  return close ? 1 : 0
}

/** Zamienia odczytaną nazwę na znaną ulicę, gdy różni się tylko drobną literówką. */
export function correctStreet(street: string, known: string[]): string {
  let best: string | null = null
  let rank = 0
  for (const k of known) {
    const m = streetMatch(street, k)
    if (m === 2) continue
    if (m > rank) [best, rank] = [k, m]
    else if (m === rank && m === 1 && best !== k) best = null
  }
  return best ?? street
}

const RECIPIENT = /\b(adresat|odbiorca|sz\.?\s?p|szanown\w+|pani?|panstwo)\b/
const SENDER = /\b(nadawca|nad|zwrot|zwroty)\b/
const COMPANY = /\b(sp z o o|s a|bank|urzad|sad|spolka|zaklad|oddzial|centrala|skr poczt)\b/

/** Adresy z koperty, najlepszy pierwszy. */
export function findAddresses(lines: TextLine[], ctx: Context = {}): Candidate[] {
  const known = ctx.streets ?? []
  const city = normalize(ctx.city ?? '')
  const found = new Map<string, Candidate>()
  const maxHeight = Math.max(0.0001, ...lines.map((l) => (l.box ? l.box.y1 - l.box.y0 : 0)))
  const overlaps = (a: TextLine, b: TextLine) =>
    !a.box || !b.box || (a.box.x0 < b.box.x1 && b.box.x0 < a.box.x1 && Math.abs(a.box.y0 - b.box.y0) < 0.35)

  lines.forEach((line, i) => {
    const parsed = parseLine(line.text)
    if (!parsed) return
    const street = correctStreet(parsed.street, known)
    const isKnown = known.some((k) => streetKey(k) === streetKey(street))
    const near = lines.filter((l, j) => j > i && j <= i + 4 && overlaps(line, l)).slice(0, 2)
    const postcode = [line, ...near].some((l) => POSTCODE.test(l.text))
    if (!parsed.certain && !isKnown && !postcode) return

    let score = (parsed.certain ? 1 : 0) + (isKnown ? 1.5 : 0) + (postcode ? 0.5 : 0)
    if (line.box) {
      const { x0, x1, y0, y1 } = line.box
      // Adresat jest zwykle niżej, bardziej na prawo i większą czcionką niż nadawca.
      score += ((y0 + y1) / 2) * 2.5 + ((x0 + x1) / 2) * 1.5 + (y1 - y0) / maxHeight
    }
    if (city && [line, ...near].some((l) => ` ${normalize(l.text)} `.includes(` ${city} `))) score += 1.5
    const above = lines.filter((l, j) => j <= i && j >= i - 5 && overlaps(line, l)).slice(-4).reverse()
    for (const l of above) {
      const t = normalize(l.text)
      if (SENDER.test(t)) { score -= 4; break }
      if (RECIPIENT.test(t)) { score += 3; break }
    }
    if (above.some((l) => COMPANY.test(normalize(l.text)))) score -= 1

    const key = `${streetKey(street)}|${parsed.number}`
    const old = found.get(key)
    if (!old || old.score < score) found.set(key, { street, number: parsed.number, score, ...(streetKey(street) !== streetKey(parsed.street) && { read: parsed.street }) })
  })
  return [...found.values()].sort((a, b) => b.score - a.score)
}

/** Czy pokazać wybór zamiast jednego adresu. */
export const isAmbiguous = (c: Candidate[]) => c.length > 1 && c[0]!.score - c[1]!.score < 2.5

/** Podpowiedzi ulic przy wpisywaniu: najpierw zaczynające się od wpisanego tekstu. */
export function suggestStreets(typed: string, known: string[], limit = 4): string[] {
  const q = streetKey(typed)
  if (!q) return known.slice(0, limit)
  const rank = (s: string) => {
    const k = streetKey(s)
    if (k === q) return 0
    return k.startsWith(q) ? 1 : k.split(' ').some((t) => t.startsWith(q)) ? 2 : streetMatch(q, k) === 1 ? 3 : 9
  }
  return known
    .map((s, i) => ({ s, r: rank(s), i }))
    .filter((x) => x.r < 9 && x.s !== typed)
    .sort((a, b) => a.r - b.r || a.i - b.i)
    .slice(0, limit)
    .map((x) => x.s)
}
