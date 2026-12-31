/** Finds different spellings of the same name. Close matches are merged; less certain ones become questions. */
const parts = (n: string) => {
  const t = n.toUpperCase().split(/[^A-Z0-9]+/).filter(Boolean)
  const initials: Array<string> = []
  while (t.length > 1 && t[0]!.length === 1) initials.push(t.shift()!)
  return { initials, words: t, core: t.join("") }
}
/** Edit distance where swapping two neighbouring letters counts as one change. */
export const distance = (a: string, b: string, max = 3): number => {
  if (Math.abs(a.length - b.length) > max) return max + 1
  const d = Array.from({ length: a.length + 1 }, (_, i) => [i, ...Array(b.length).fill(0)] as Array<number>)
  for (let j = 0; j <= b.length; j++) d[0]![j] = j
  for (let i = 1; i <= a.length; i++) for (let j = 1; j <= b.length; j++) {
    const c = a[i - 1] === b[j - 1] ? 0 : 1
    d[i]![j] = Math.min(d[i - 1]![j]! + 1, d[i]![j - 1]! + 1, d[i - 1]![j - 1]! + c)
    if (i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1]) d[i]![j] = Math.min(d[i]![j]!, d[i - 2]![j - 2]! + 1)
  }
  return d[a.length]![b.length]!
}
type P = ReturnType<typeof parts>
const close = (a: string, b: string) => a === b ? a.length >= 5 : Math.min(a.length, b.length) >= 10 && !/\d/.test(a + b) && distance(a, b, 1) <= 1
const verdict = (a: P, b: P): "same" | "maybe" | "no" => {
  const ia = a.initials[0], ib = b.initials[0]
  if (ia && ib) return ia !== ib ? "no" : close(a.core, b.core) ? "same" : near(a.core, b.core) ? "maybe" : "no"
  for (const [x, y] of [[a, b], [b, a]] as const)
    if (x.initials[0] && !y.initials.length && y.words.length > 1 && y.words[0]![0] === x.initials[0] && close(x.core, y.words.slice(1).join(""))) return "same"
  if (!ia && !ib) return a.core === b.core || (a.words.length > 1 && close(a.core, b.core)) ? "same" : near(a.core, b.core) ? "maybe" : "no"
  return a.core === b.core && a.core.length >= 5 ? "maybe" : "no"
}
const near = (a: string, b: string) => Math.min(a.length, b.length) >= 7 && !/\d/.test(a + b) && distance(a, b, 2) <= (Math.min(a.length, b.length) >= 10 ? 2 : 1)

export const matchNames = (counts: ReadonlyMap<string, number>, apart: ReadonlySet<string>) => {
  const names = [...counts.keys()].filter((n) => /[A-Za-z]{3}/.test(n)), ps = names.map(parts)
  const root = names.map((_, i) => i)
  const find = (i: number): number => (root[i] === i ? i : (root[i] = find(root[i]!)))
  const maybe: Array<[number, number]> = []
  for (let i = 0; i < names.length; i++) for (let j = i + 1; j < names.length; j++) {
    if (apart.has([names[i], names[j]].sort().join("|"))) continue
    const v = verdict(ps[i]!, ps[j]!)
    if (v === "same") root[find(i)] = find(j)
    else if (v === "maybe") maybe.push([i, j])
  }
  const groups = new Map<number, Array<string>>()
  names.forEach((n, i) => { const r = find(i); groups.set(r, [...(groups.get(r) ?? []), n]) })
  const alias = new Map<string, string>()
  for (const g of groups.values()) if (g.length > 1) {
    const main = [...g].sort((a, b) => parts(b).words.length - parts(a).words.length || parts(a).initials.length - parts(b).initials.length || counts.get(b)! - counts.get(a)!)[0]!
    for (const n of g) if (n !== main) alias.set(n, main)
  }
  const seen = new Set<string>(), questions: Array<[string, string]> = []
  for (const [i, j] of maybe) {
    if (find(i) === find(j)) continue
    const k = [find(i), find(j)].sort().join(); if (seen.has(k)) continue
    seen.add(k); questions.push([alias.get(names[i]!) ?? names[i]!, alias.get(names[j]!) ?? names[j]!])
  }
  return { alias, questions }
}
