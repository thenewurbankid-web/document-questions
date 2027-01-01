import MiniSearch from "minisearch"
import { plural, readable } from "./ace.ts"
import { all, isGroup, type Query, type Rule, understood, type Vocab } from "./query.ts"

export interface Suggestion { readonly id: number; readonly text: string; readonly query: Query; readonly weight: number }
export const mainTypes = (v: Vocab) => [...v.types.values()].filter((t) => t.props.size > 1).sort((a, b) => b.props.size * Math.log(b.things.size + 1) - a.props.size * Math.log(a.things.size + 1))

/** Questions this data can answer, built from its own types, properties and values. */
export const suggestions = (v: Vocab) => {
  const out: Array<Suggestion> = [], add = (text: string, query: Query, weight: number) => out.push({ id: out.length, text, query, weight })
  mainTypes(v).slice(0, 8).forEach((t, rank) => {
    const T = readable(plural(t.name)), w = 10 - rank
    add(`How many ${T} are there?`, { find: t.name, want: "count", where: all() }, w)
    for (const p of t.props.values()) {
      const P = readable(p.name), Ps = readable(plural(p.name))
      if (p.kind === "num") for (const [word, want] of [["total", "sum"], ["average", "average"], ["largest", "max"]] as const) add(`What is the ${word} ${P} of the ${T}?`, { find: t.name, want, of: p.name, where: all() }, w - (want === "sum" ? 1 : 3))
      if (p.kind === "name") {
        if (p.values.size < p.things * 3) add(`How many different ${Ps} are in the ${T}?`, { find: p.name, via: t.name, want: "count", where: all() }, w - 3)
        const top = [...p.values].sort((a, b) => b[1] - a[1]).slice(0, 40)
        top.forEach(([x, n], i) => {
          const r: Rule = { field: p.name, operator: "=", value: x }
          add(`Which ${T} have ${readable(x)} as ${P}?`, { find: t.name, want: "list", where: all(r) }, w - 2 - i * 0.2 + Math.log(n + 1) * 0.3)
          if (i < 8) for (const q of t.props.values()) if (q !== p && q.kind === "name" && q.multi && n > 1) add(`How many ${readable(plural(q.name))} have ${readable(x)} as ${P}?`, { find: q.name, via: t.name, want: "count", where: all(r) }, w - 2 - i * 0.2)
        })
      }
      const lacks = t.things.size - p.things
      if (lacks > 0 && p.things > t.things.size * 0.3) add(`Which ${T} have no ${P}?`, { find: t.name, want: "list", where: all({ field: p.name, operator: "lacks", value: "" }) }, w - 1.5)
    }
    for (const [q, n] of t.qualities) if (n < t.things.size) { add(`How many ${T} are ${q}?`, { find: t.name, want: "count", where: all({ field: "quality", operator: "=", value: q }) }, w); for (const p of t.props.values()) if (p.kind === "num") add(`What is the total ${readable(p.name)} of the ${q} ${T}?`, { find: t.name, want: "sum", of: p.name, where: all({ field: "quality", operator: "=", value: q }) }, w - 0.5) }
  })
  const index = new MiniSearch<Suggestion>({ fields: ["text"], storeFields: ["id"], searchOptions: { prefix: true, fuzzy: 0.2, combineWith: "AND" } })
  index.addAll(out)
  const best = [...out].sort((a, b) => b.weight - a.weight)
  return (typed: string, limit = 6): Array<Suggestion> => {
    const words = typed.trim().replace(/\b(tell|me|the|a|an|is|are|by|how|many|what|which|calculate|of)\b/gi, " ").trim()
    if (!words) { const seen = new Map<string, number>(); return best.filter((s) => { const k = s.query.find + s.query.want; const n = seen.get(k) ?? 0; seen.set(k, n + 1); return n < 1 }).slice(0, limit) }
    let hits = index.search(words); if (!hits.length) hits = index.search(words, { combineWith: "OR" })
    return hits.slice(0, 60).map((h) => ({ s: out[h.id as number]!, r: h.score + out[h.id as number]!.weight * 0.4 })).sort((a, b) => b.r - a.r).map((x) => x.s).filter((s, i, l) => l.findIndex((o) => o.text === s.text) === i).slice(0, limit)
  }
}
export interface NextFilter { readonly label: string; readonly rule: Rule; readonly n: number }
/** Filters worth adding next, counted over the records that match now. */
export const nextFilters = (v: Vocab, q: Query, matching: ReadonlyArray<string>, limit = 8): Array<NextFilter> => {
  const t = v.types.get(q.via ?? q.find); if (!t) return []
  const set = matching.length ? matching : [...t.things], used = new Set<string>(); const walk = (g: Query["where"]) => g.rules.forEach((r) => isGroup(r) ? walk(r) : used.add(r.field + r.value)); walk(q.where)
  const counts = new Map<string, { rule: Rule; n: number; field: string }>(), has = new Map<string, number>()
  for (const x of set) for (const [, p, val] of new Map((v.byThing.get(x) ?? []).map((y) => [y[1] + y[2], y])).values()) {
    if (p === "type") continue
    const kind = p === "quality" ? "name" : t.props.get(p)?.kind
    if (kind === "name") { const k = p + val, c = counts.get(k) ?? { rule: { field: p, operator: "=", value: val }, n: 0, field: p }; c.n++; counts.set(k, c) }
  }
  for (const x of set) for (const p of new Set((v.byThing.get(x) ?? []).map((y) => y[1]))) has.set(p, (has.get(p) ?? 0) + 1)
  const out: Array<NextFilter & { s: number }> = []
  const perField = new Map<string, number>()
  for (const c of [...counts.values()].sort((a, b) => b.n - a.n)) {
    if (c.n >= set.length || c.n < 2 || used.has(c.rule.field + c.rule.value)) continue
    const k = perField.get(c.field) ?? 0; if (k >= 2) continue; perField.set(c.field, k + 1)
    out.push({ label: c.field === "quality" ? `are ${c.rule.value}` : `${readable(c.field)}: ${readable(String(c.rule.value))}`, rule: c.rule, n: c.n, s: Math.min(c.n, set.length - c.n) })
  }
  for (const [p, n] of has) if (n < set.length && n > set.length * 0.2 && p !== "type" && p !== "quality" && !used.has(p)) out.push({ label: `no ${readable(p)}`, rule: { field: p, operator: "lacks", value: "" }, n: set.length - n, s: Math.min(n, set.length - n) * 0.8 })
  return out.sort((a, b) => b.s - a.s).slice(0, limit)
}
/** Other questions over the same selection, so suggestions follow the filters. */
export const follow = (v: Vocab, q: Query): Array<{ readonly text: string; readonly query: Query }> => {
  const base = q.via ?? q.find, t = v.types.get(base); if (!t || !q.where.rules.length) return []
  const used = new Set<string>(); q.where.rules.forEach((r) => { if (!isGroup(r)) used.add(r.field) })
  const out: Array<Query> = [{ find: base, want: "count", where: q.where }]
  for (const p of t.props.values()) if (p.kind === "num" && p.things > t.things.size * 0.3) out.push({ find: base, want: "sum", of: p.name, where: q.where })
  for (const p of [...t.props.values()].filter((p) => p.kind === "name" && !used.has(p.name)).sort((a, b) => b.things - a.things).slice(0, 4)) out.push({ find: p.name, via: base, want: "list", where: q.where })
  return out.filter((x) => JSON.stringify([x.find, x.want, x.of]) !== JSON.stringify([q.find, q.want, q.of])).slice(0, 6).map((query) => ({ text: understood(query).replace(/^./, (c) => c.toUpperCase()).replace(/\.$/, ""), query }))
}
