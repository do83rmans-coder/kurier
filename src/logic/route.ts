/** Kolejność budynków i podział na sektory. Wejście to macierz odległości w metrach. */
export type Matrix = number[][]

export interface PlannedSector {
  /** Indeksy budynków w kolejności obiegu. */
  order: number[]
  meters: number
}

const at = (m: Matrix, a: number, b: number) => (m[a]![b]! + m[b]![a]!) / 2

export function loopLength(m: Matrix, order: number[]): number {
  let sum = 0
  for (let i = 0; i < order.length; i++) sum += at(m, order[i]!, order[(i + 1) % order.length]!)
  return order.length < 2 ? 0 : sum
}

function improve(m: Matrix, order: number[]): number[] {
  const n = order.length
  let better = n > 3
  while (better) {
    better = false
    // 2-opt: odwrócenie odcinka usuwa skrzyżowania.
    for (let i = 0; i < n - 1; i++)
      for (let j = i + 1; j < n; j++) {
        const a = order[(i - 1 + n) % n]!, b = order[i]!, c = order[j]!, d = order[(j + 1) % n]!
        if (a === c || b === d) continue
        if (at(m, a, c) + at(m, b, d) < at(m, a, b) + at(m, c, d) - 0.01) {
          for (let l = i, r = j; l < r; l++, r--) [order[l], order[r]] = [order[r]!, order[l]!]
          better = true
        }
      }
    // Or-opt: przeniesienie 1–3 sąsiednich budynków w lepsze miejsce.
    for (let size = 1; size <= Math.min(3, n - 3); size++)
      for (let i = 0; i + size <= n; i++) {
        const seg = order.slice(i, i + size)
        const rest = [...order.slice(0, i), ...order.slice(i + size)]
        const prev = rest[(i - 1 + rest.length) % rest.length]!, next = rest[i % rest.length]!
        const gain = at(m, prev, seg[0]!) + at(m, seg.at(-1)!, next) - at(m, prev, next)
        let best = { cost: gain - 0.01, k: -1, flip: false }
        for (let k = 0; k < rest.length; k++) {
          const a = rest[k]!, b = rest[(k + 1) % rest.length]!
          for (const flip of [false, true]) {
            const [s, e] = flip ? [seg.at(-1)!, seg[0]!] : [seg[0]!, seg.at(-1)!]
            const cost = at(m, a, s) + at(m, e, b) - at(m, a, b)
            if (cost < best.cost) best = { cost, k, flip }
          }
        }
        if (best.k >= 0) {
          rest.splice(best.k + 1, 0, ...(best.flip ? seg.reverse() : seg))
          order.splice(0, n, ...rest)
          better = true
        }
      }
  }
  return order
}

/** Krótka pętla przez podane punkty, zaczynająca się w `nodes[0]`. */
export function solveLoop(m: Matrix, nodes: number[]): number[] {
  if (nodes.length < 4) return [...nodes]
  let best: number[] = []
  let bestLength = Infinity
  const starts = nodes.length <= 12 ? nodes : nodes.filter((_, i) => i % Math.ceil(nodes.length / 12) === 0)
  for (const s of starts) {
    const left = new Set(nodes)
    left.delete(s)
    const order = [s]
    while (left.size) {
      const last = order.at(-1)!
      let next = -1
      for (const c of left) if (next < 0 || at(m, last, c) < at(m, last, next)) next = c
      order.push(next)
      left.delete(next)
    }
    improve(m, order)
    const len = loopLength(m, order)
    if (len < bestLength - 0.01) [best, bestLength] = [order, len]
  }
  const i = best.indexOf(nodes[0]!)
  return [...best.slice(i), ...best.slice(0, i)]
}

/** Przestawienie auta kosztuje czas, jakby dołożyć tyle metrów biegu. */
export const MOVE_CAR_COST = 600

export function planSectors(m: Matrix, maxLoop: number): PlannedSector[] {
  const n = m.length
  if (n === 0) return []
  const tour = solveLoop(m, m.map((_, i) => i))
  let bestCuts: number[][] = []
  let bestCost = Infinity
  const step = Math.max(1, Math.ceil(n / 60))
  for (let r = 0; r < n; r += step) {
    const t = [...tour.slice(r), ...tour.slice(0, r)]
    // Najtańszy podział obiegu na kolejne odcinki, z których każdy jest pętlą od auta do auta.
    const cost = [0, ...Array<number>(n).fill(Infinity)]
    const from = Array<number>(n + 1).fill(0)
    for (let i = 0; i < n; i++) {
      let path = 0
      for (let j = i; j < n; j++) {
        if (j > i) path += at(m, t[j - 1]!, t[j]!)
        const loop = j > i ? path + at(m, t[j]!, t[i]!) : 0
        if (path > maxLoop) break
        if (loop > maxLoop) continue
        const c = cost[i]! + loop + MOVE_CAR_COST
        if (c < cost[j + 1]!) [cost[j + 1], from[j + 1]] = [c, i]
      }
    }
    if (cost[n]! < bestCost - 0.01) {
      bestCost = cost[n]!
      bestCuts = []
      for (let e = n; e > 0; e = from[e]!) bestCuts.unshift(t.slice(from[e]!, e))
    }
  }
  const sectors = bestCuts.map((nodes) => {
    const order = solveLoop(m, nodes)
    return { order, meters: loopLength(m, order) }
  })
  // Połącz sektory, jeśli wspólna pętla mieści się w limicie i oszczędza postój.
  for (let merged = true; merged; ) {
    merged = false
    outer: for (let a = 0; a < sectors.length; a++)
      for (let b = a + 1; b < sectors.length; b++) {
        const order = solveLoop(m, [...sectors[a]!.order, ...sectors[b]!.order])
        const meters = loopLength(m, order)
        if (meters <= maxLoop && meters < sectors[a]!.meters + sectors[b]!.meters + MOVE_CAR_COST) {
          sectors[a] = { order, meters }
          sectors.splice(b, 1)
          merged = true
          break outer
        }
      }
  }
  return sectors
}
