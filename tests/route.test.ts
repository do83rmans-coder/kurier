import { expect, test } from 'vitest'
import { distanceMeters, type Point } from '../src/logic/geo'
import { loopLength, planSectors, solveLoop, type Matrix } from '../src/logic/route'

const matrix = (ps: Point[]): Matrix => ps.map((a) => ps.map((b) => distanceMeters(a, b)))
/** Punkt w metrach od zmyślonego środka. */
const at = (x: number, y: number): Point => ({ lat: 52 + y / 111_195, lon: 19 + x / (111_195 * Math.cos((52 * Math.PI) / 180)) })
function rng(seed: number) {
  return () => ((seed = (seed * 48271) % 2147483647) / 2147483647)
}

function brute(m: Matrix): number {
  let best = Infinity
  const go = (order: number[], left: number[]) => {
    if (!left.length) best = Math.min(best, loopLength(m, order))
    for (const x of left) go([...order, x], left.filter((y) => y !== x))
  }
  go([0], m.map((_, i) => i).slice(1))
  return best
}

test('kolejność jest optymalna dla małych zestawów', () => {
  const r = rng(7)
  for (let k = 0; k < 15; k++) {
    const m = matrix(Array.from({ length: 7 }, () => at(r() * 1000, r() * 1000)))
    expect(loopLength(m, solveLoop(m, [0, 1, 2, 3, 4, 5, 6]))).toBeLessThanOrEqual(brute(m) * 1.001)
  }
})

test('dwa oddalone osiedla dają dwa sektory i nic nie ginie', () => {
  const a = [0, 1, 2, 3, 4, 5].map((i) => at((i % 3) * 120, Math.floor(i / 3) * 120))
  const b = [0, 1, 2, 3, 4].map((i) => at(3000 + (i % 3) * 120, Math.floor(i / 3) * 120))
  const s = planSectors(matrix([...a, ...b]), 3000)
  expect(s).toHaveLength(2)
  expect(s.map((x) => [...x.order].sort((p, q) => p - q)).sort((p, q) => p[0]! - q[0]!)).toEqual([[0, 1, 2, 3, 4, 5], [6, 7, 8, 9, 10]])
})

test('żadna pętla nie przekracza limitu, duża lista liczy się szybko', () => {
  const r = rng(3)
  const m = matrix(Array.from({ length: 80 }, () => at(r() * 2500, r() * 2500)))
  const t = performance.now()
  const s = planSectors(m, 3000)
  expect(performance.now() - t).toBeLessThan(5000)
  for (const x of s) {
    expect(x.meters).toBeLessThanOrEqual(3000)
    expect(loopLength(m, x.order)).toBeCloseTo(x.meters)
  }
  expect(s.flatMap((x) => x.order).sort((p, q) => p - q)).toEqual(m.map((_, i) => i))
})

test('przypadki brzegowe', () => {
  expect(planSectors([], 3000)).toEqual([])
  expect(planSectors([[0]], 3000)).toEqual([{ order: [0], meters: 0 }])
  expect(planSectors(matrix([at(0, 0), at(0, 0), at(0, 0), at(0, 0)]), 3000)).toHaveLength(1)
})
