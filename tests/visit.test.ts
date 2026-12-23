import { expect, test } from 'vitest'
import type { LonLat, Point } from '../src/logic/geo'
import { VisitTracker, type Fix, type Target } from '../src/logic/visit'

const at = (x: number, y = 0): Point => ({ lat: 52 + y / 111_195, lon: 19 + x / (111_195 * Math.cos((52 * Math.PI) / 180)) })
const target = (key: string, x: number, y = 0): Target => ({ key, point: at(x, y), outline: null })

/** Bieg po linii prostej z odczytem co sekundę i szumem GPS. */
class Runner {
  t = 0
  visited: string[] = []
  near: (string | null)[] = []
  private left: Target[]
  constructor(targets: Target[], private tracker = new VisitTracker(), private accuracy = 8) { this.left = targets }
  step(x: number, y = 0, dt = 1000) {
    this.t += dt
    const n = ((this.t / 1000) % 3) - 1
    const fix: Fix = { ...at(x + n * 1.5, y - n), accuracy: this.accuracy, time: this.t }
    const u = this.tracker.update(fix, this.left)
    this.near.push(u.near)
    this.visited.push(...u.visited)
    this.left = this.left.filter((l) => !u.visited.includes(l.key))
    return u
  }
  run(from: number, to: number, speed = 3, y = 0) {
    const dir = Math.sign(to - from)
    for (let x = from; dir * (to - x) > 0; x += dir * speed) this.step(x, y)
    return this
  }
  stay(x: number, seconds: number, y = 0) {
    for (let i = 0; i < seconds; i++) this.step(x, y)
    return this
  }
}

test('wizyta i odejście odhacza budynek dopiero po oddaleniu', () => {
  const r = new Runner([target('A', 200)]).run(0, 200).stay(200, 40)
  expect(r.near.at(-1)).toBe('A')
  expect(r.visited).toEqual([])
  expect(r.run(200, 400).visited).toEqual(['A'])
})
test.each([2, 2.5, 3, 4])('przebiegnięcie obok z prędkością %s m/s nie odhacza', (v) => {
  expect(new Runner([target('A', 200)]).run(0, 500, v).visited).toEqual([])
})
test('przebiegnięcie wzdłuż długiego bloku nie odhacza', () => {
  const outline: LonLat[][] = [[at(100, 10), at(220, 10), at(220, 22), at(100, 22), at(100, 10)].map((p) => [p.lon, p.lat])]
  expect(new Runner([{ key: 'A', point: at(160, 16), outline }]).run(0, 500, 2.5).visited).toEqual([])
})
test('krótki przystanek, np. zawiązanie buta, nie odhacza', () => {
  expect(new Runner([target('A', 200)]).run(0, 200).stay(200, 10).run(200, 400).visited).toEqual([])
})
test('dalsza klatka długiego bloku liczy się jako ten budynek', () => {
  const outline: LonLat[][] = [[at(100, 10), at(220, 10), at(220, 22), at(100, 22), at(100, 10)].map((p) => [p.lon, p.lat])]
  const r = new Runner([{ key: 'A', point: at(105, 16), outline }]).run(0, 215).stay(215, 40)
  expect(r.near.at(-1)).toBe('A')
  expect(r.run(215, 420).visited).toEqual(['A'])
})
test('gdy blisko są dwa, pierwszeństwo ma następny na trasie', () => {
  const r = new Runner([target('N', 220), target('B', 200)]).run(100, 205)
  const u = r.step(205)
  expect(u.near).toBe('N')
  expect(u.alsoNear).toEqual(['B'])
})
test('pobyt przy bloku nie odhacza przebiegniętego sąsiada', () => {
  const r = new Runner([target('N', 220), target('B', 270)]).run(100, 220).stay(220, 60).run(220, 500)
  expect(r.visited).toEqual(['N'])
})
test('przejście do gęsto stojącego sąsiada odhacza poprzedni', () => {
  const r = new Runner([target('A', 200), target('B', 240)]).run(100, 200).stay(200, 40).run(200, 245).stay(245, 40)
  expect(r.visited).toEqual(['A'])
  expect(r.run(245, 500).visited).toEqual(['A', 'B'])
})
test('przerwa w GPS w klatce liczy się, a przerwa z odejściem nie', () => {
  const inside = new Runner([target('A', 200)]).run(100, 200).stay(200, 6)
  inside.step(203, 0, 90_000)
  expect(inside.run(200, 400).visited).toEqual(['A'])
  const gone = new Runner([target('A', 200)]).run(100, 200).stay(200, 3)
  gone.step(600, 0, 90_000)
  expect(gone.run(600, 700).visited).toEqual([])
})
test('niedokładny GPS i pojedynczy skok nie odhaczają', () => {
  const r = new Runner([target('A', 200)]).run(100, 200).stay(200, 40)
  r.step(420)
  r.stay(200, 5)
  expect(r.visited).toEqual([])
  const poor = new Runner([target('A', 200)], new VisitTracker(), 120).run(100, 200).stay(200, 60).run(200, 500)
  expect(poor.visited).toEqual([])
})
