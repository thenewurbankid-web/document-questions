import type { Cell, Page, Word } from "./types.ts"

/** Text of some words, with a map from every character back to the word it came from. */
export interface Text { readonly s: string; readonly at: ReadonlyArray<number> }

export const linesText = (page: Page, cell: Cell, join: (a: string, b: string) => string = () => "\n"): Text => {
  let s = ""; const at: Array<number> = []
  for (const line of cell ?? []) {
    const l = line.map((i) => page.words[i]!.t).join(" ")
    if (s) { const gap = join(s, l); s += gap; for (let i = 0; i < gap.length; i++) at.push(line[0]!) }
    line.forEach((i, n) => { const t = (n ? " " : "") + page.words[i]!.t; s += t; for (let k = 0; k < t.length; k++) at.push(i) })
  }
  return { s, at }
}
export const wordsIn = (t: Text, from: number, to: number) => [...new Set(t.at.slice(from, to))]

/** Lines of the words that are in no table. */
export const looseLines = (page: Page): Array<Array<number>> => {
  const inTable = new Set(page.tables.flat(3).flatMap((l) => l ?? []) as Array<number>)
  const out: Array<Array<number>> = []
  page.words.forEach((w, i) => {
    if (inTable.has(i)) return
    const last = out.at(-1), p = last && page.words[last.at(-1)!]!
    if (last && p && !w.br && (page.layout === "flow" || (Math.abs(p.y - w.y) < Math.max(2, w.h * 0.5) && w.x - (p.x + p.w) < w.h * 2.5))) last.push(i)
    else out.push([i])
  })
  return out
}
export const pageText = (page: Page) => {
  let s = "", py = NaN
  for (const w of page.words) { s += (s ? (w.br || (page.layout !== "flow" && Math.abs(w.y - py) > Math.max(2, w.h * 0.5)) ? "\n" : " ") : "") + w.t; py = w.y }
  return s
}

/** Some tables wrap in the middle of a word. Words seen whole elsewhere decide whether a line end hides a space. */
export const wordJoiner = (texts: Iterable<string>) => {
  const seen = new Map<string, number>()
  for (const t of texts) for (const line of t.split("\n")) for (const w of line.split(/[^A-Za-z]+/).slice(1, -1)) if (w.length > 1) seen.set(w.toUpperCase(), (seen.get(w.toUpperCase()) ?? 0) + 1)
  return (a: string, b: string) => {
    if (/[,\]:&]$/.test(a) || /^[\[&(]/.test(b)) return " "
    const l = /([A-Za-z]+)$/.exec(a)?.[1]?.toUpperCase(), r = /^([A-Za-z]+)/.exec(b)?.[1]?.toUpperCase()
    return l && r && !seen.has(l + r) && seen.has(l) && seen.has(r) ? " " : ""
  }
}

/** Plain text and plain rows as pages. */
export const flow = (s: string): Page => ({ w: 0, h: 0, layout: "flow", tables: [], words: s.split(/\r?\n/).filter((l) => l.trim()).flatMap((l) => l.trim().split(/\s+/).map((t, i): Word => ({ x: 0, y: 0, w: 0, h: 0, t, ...(i ? {} : { br: true }) }))) })
export const grid = (rows: ReadonlyArray<ReadonlyArray<string>>): Page => {
  const words: Array<Word> = []
  const table = rows.filter((r) => r.some((c) => c.trim())).map((r) => r.map((c): Cell => c.trim() ? c.trim().split(/\n/).map((l) => l.trim().split(/\s+/).map((t) => words.push({ x: 0, y: 0, w: 0, h: 0, t }) - 1)) : []))
  return { w: 0, h: 0, layout: "grid", words, tables: [table] }
}
