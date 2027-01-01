import { polygonArea } from "./project.ts"

type Points = ReadonlyArray<readonly [number, number]>
export interface Box { readonly x: number; readonly y: number; readonly w: number; readonly h: number }
export const boxOf = (p: Points): Box => { const a = p.map((q) => q[0]), b = p.map((q) => q[1]), x = Math.min(...a), y = Math.min(...b); return { x, y, w: Math.max(...a) - x, h: Math.max(...b) - y } }

/** Outlines that stand side by side, as rows from left to right. */
const rowsOf = (boxes: ReadonlyArray<Box>): Array<Array<number>> => {
  const next = boxes.map((a, i) => {
    let best = -1, gap = Infinity
    boxes.forEach((b, j) => { const g = Math.abs(b.x - a.x - a.w), both = Math.min(a.y + a.h, b.y + b.h) - Math.max(a.y, b.y); if (j !== i && b.x > a.x && g < a.w * 0.35 && both > a.h * 0.6 && g < gap) { best = j; gap = g } })
    return best
  })
  const after = new Set(next), seen = new Set<number>()
  return boxes.flatMap((_, i) => { if (after.has(i)) return []; const r: Array<number> = []; for (let k = i; k >= 0 && !seen.has(k); k = next[k]!) { seen.add(k); r.push(k) } return [r] })
}
/**
 * Numbers in a row usually go up or down by one. Every reading votes for the count it fits, and a row is filled
 * only when one count has at least two votes and two more than any other. Other rows stay blank: nothing is guessed.
 */
export const countAlong = (boxes: ReadonlyArray<Box>, readings: ReadonlyArray<ReadonlyArray<number>>): Map<number, number> => {
  const fill = (rows: ReadonlyArray<ReadonlyArray<number>>) => {
    const out = new Map<number, number>()
    for (const r of rows) {
      const votes = new Map<string, { a: number; d: number; n: number }>()
      for (const d of [1, -1]) r.forEach((k, i) => { for (const v of readings[k]!) { const a = v - d * i; if (a > 0 && a + d * (r.length - 1) > 0) votes.set(`${a} ${d}`, { a, d, n: r.filter((q, j) => readings[q]!.includes(a + d * j)).length }) } })
      const [one, two] = [...votes.values()].sort((x, y) => y.n - x.n)
      if (one && one.n >= 2 && one.n - (two?.n ?? 0) >= 2) r.forEach((k, j) => out.set(k, one.a + one.d * j))
    }
    return out
  }
  const across = fill(rowsOf(boxes)), down = fill(rowsOf(boxes.map((b) => ({ x: b.y, y: b.x, w: b.h, h: b.w }))))
  return across.size >= down.size ? across : down
}

/** "30 x 40, 40 x 40 ft" */
export const sizesIn = (s: string): Array<number> => [...s.matchAll(/(\d+(?:\.\d+)?)\s*(?:x|×|\*|by)\s*(\d+(?:\.\d+)?)/gi)].map((m) => Number(m[1]) * Number(m[2])).filter((n) => n > 0)
/**
 * Gives each outline the nearest of the sizes written on the picture. The scale that fits most outlines is used.
 * An outline far from every size keeps its measured area.
 */
export const fitSizes = (shapes: ReadonlyArray<Points>, sizes: ReadonlyArray<number>): { readonly perUnit: number; readonly areas: ReadonlyArray<number | null> } | null => {
  const px = shapes.map(polygonArea), off = (a: number) => Math.min(...sizes.map((z) => Math.abs(Math.log(a / z))))
  let best = { cost: Infinity, k: 0 }
  for (const p of px) for (const z of sizes) { const k = p / z, cost = px.reduce((s, q) => s + Math.min(0.3, off(q / k)), 0); if (cost < best.cost) best = { cost, k } }
  if (!best.k) return null
  return { perUnit: Math.sqrt(best.k), areas: px.map((q) => { const a = q / best.k; return off(a) > 0.3 ? null : [...sizes].sort((x, y) => Math.abs(Math.log(a / x)) - Math.abs(Math.log(a / y)))[0]! }) }
}
