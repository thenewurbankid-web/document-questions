import { Effect } from "effect"
import { plural, readable } from "./ace.ts"
import { join, say } from "./english.ts"
import { distance } from "./names.ts"
import type { Triple } from "./types.ts"

export type Op = "=" | "!=" | "other" | "has" | "lacks" | "contains" | ">" | "<" | ">=" | "<=" | "between"
export interface Rule { readonly field: string; readonly operator: string; readonly value: any; readonly id?: string }
export interface Group { readonly combinator: string; readonly not?: boolean; readonly rules: ReadonlyArray<Rule | Group>; readonly id?: string }
export type Want = "list" | "count" | "sum" | "average" | "min" | "max"
export interface Query { readonly find: string; readonly via?: string; readonly want: Want; readonly of?: string; readonly where: Group; readonly similar?: boolean }
export const isGroup = (r: Rule | Group): r is Group => "rules" in r
export const all = (...rules: ReadonlyArray<Rule | Group>): Group => ({ combinator: "and", rules })

export type Kind = "name" | "num" | "date" | "text"
export interface Prop { readonly name: string; readonly kind: Kind; readonly values: Map<string, number>; readonly units: Set<string>; things: number; multi: boolean }
export interface TypeInfo { readonly name: string; readonly things: Set<string>; readonly props: Map<string, Prop>; readonly qualities: Map<string, number> }
export interface Vocab { readonly types: Map<string, TypeInfo>; readonly byThing: Map<string, Array<Triple>>; readonly rel: Map<string, string> }

export const amount = (s: string) => { const m = /^(-?[\d.]+(?:e[+-]?\d+)?)(?: (\S+))?$/.exec(s); return m ? { n: Number(m[1]), u: m[2] ?? "" } : null }
export const vocab = (triples: ReadonlyArray<Triple>): Vocab => {
  const byThing = new Map<string, Array<Triple>>(), types = new Map<string, TypeInfo>(), rel = new Map<string, string>()
  for (const t of triples) { const a = byThing.get(t[0]); if (a) a.push(t); else byThing.set(t[0], [t]) }
  for (const [thing, ts] of byThing) for (const [, p, ty] of ts) if (p === "type") {
    const info: TypeInfo = types.get(ty) ?? { name: ty, things: new Set(), props: new Map(), qualities: new Map() }
    types.set(ty, info); if (info.things.has(thing)) continue; info.things.add(thing)
    const n = new Map<string, number>()
    for (const [, prop, v] of ts) {
      if (prop === "type") continue
      if (prop === "quality") { info.qualities.set(v, (info.qualities.get(v) ?? 0) + 1); continue }
      const kind: Kind = /^"\d{4}-\d\d-\d\d"$/.test(v) ? "date" : v[0] === '"' ? "text" : amount(v) ? "num" : "name"
      const p: Prop = info.props.get(prop) ?? { name: prop, kind, values: new Map(), units: new Set(), things: 0, multi: false }
      info.props.set(prop, p); p.values.set(v, (p.values.get(v) ?? 0) + 1)
      if (kind === "num") p.units.add(amount(v)!.u)
      n.set(prop, (n.get(prop) ?? 0) + 1)
    }
    for (const [p, c] of n) { const x = info.props.get(p)!; x.things++; if (c > 1) x.multi = true }
  }
  // Types that exist only because something has a property of that name (a "seller") are roles, not records.
  for (const [n, t] of types) for (const [m, u] of types) if (n !== m && u.props.has(n) && t.props.size === 0) rel.set(n, rel.get(n) ?? m)
  return { types, byThing, rel }
}

const a = (n: string) => (/^[aeiou]/.test(n) ? "an " : "a ") + n
/** The ACE clause for one filter, or null when ACE has no wording for it. */
const clause = (r: Rule, t: TypeInfo | undefined, similar?: boolean): string | null => {
  const p = t?.props.get(r.field), v = String(r.value ?? "")
  if (r.field === "quality") return r.operator === "=" ? `that is ${v}` : null
  if (r.operator === "has") return `that has ${a(r.field)}`
  if (r.operator === "lacks") return `that has no ${r.field}`
  if (similar) return null
  if (p?.kind === "name" || (!p && /^[A-Z]/.test(v))) { if (r.operator === "=") return `whose ${r.field} is ${v}`; if (r.operator === "other") return `whose ${r.field} is not ${v}` }
  if (p?.kind === "num" && p.units.size === 1 && amount(v)) { const n = amount(v)!.n; if (r.operator === ">") return `whose ${r.field} is greater than ${n}`; if (r.operator === "<") return `whose ${r.field} is smaller than ${n}` }
  return null
}
const factor: Record<string, number> = { sqft: 1, sqyd: 9, acre: 43560, cent: 435.6, gunta: 1089, sqm: 10.7639, hectare: 107639 }
const long: Record<string, number> = { ft: 1, foot: 1, feet: 1, inch: 1 / 12, yd: 3, yard: 3, m: 3.28084, metre: 3.28084, meter: 3.28084, cm: 0.0328084, mm: 0.00328084, km: 3280.84 }
export const convert = (n: number, from: string, to: string) => { if (from === to) return n; for (const f of [factor, long]) if (f[from] && f[to]) return n * f[from]! / f[to]!; return null }
/** The unit most values of a property use. Plain numbers in a filter are read in it. */
export const mainUnit = (p: Prop) => { const n = new Map<string, number>(); for (const [x, c] of p.values) { const u = amount(x)?.u; if (u) n.set(u, (n.get(u) ?? 0) + c) } return [...n].sort((a, b) => b[1] - a[1])[0]?.[0] ?? "" }
const unitName = (u: string) => ({ sqyd: "sq yd", sqft: "sq ft", acre: "acres", INR: "₹" }[u] ?? u)
const bare = (s: string) => s.replace(/^"|"$/g, "")
const like = (x: string, v: string) => { const n = (s: string) => s.toUpperCase().replace(/[^A-Z0-9]/g, ""); const p = n(x), q = n(v); return p.includes(q) || q.includes(p) && p.length > 4 || distance(p, q, 3) <= Math.max(1, Math.floor(Math.min(p.length, q.length) / 5)) }
const test = (r: Rule, kind: Kind | undefined, vals: ReadonlyArray<string>, unit: string, similar?: boolean) => {
  const v = String(r.value ?? "")
  const num = (s: string) => { const m = amount(s); return m ? convert(m.n, m.u, unit) ?? m.n : null }
  const cmp = (f: (x: any, y: any) => boolean, y: string) => vals.some((x) => kind === "num" ? num(x) !== null && f(num(x)!, Number(y)) : f(bare(x), y))
  switch (r.operator) {
    case "=": return vals.some((x) => similar ? like(bare(x), v) : bare(x) === bare(v) || (kind === "num" && num(x) === Number(v)))
    case "!=": return !vals.some((x) => similar ? like(bare(x), v) : bare(x) === bare(v) || (kind === "num" && num(x) === Number(v)))
    case "other": return vals.some((x) => bare(x) !== bare(v))
    case "contains": return vals.some((x) => readable(x).toLowerCase().includes(readable(v).toLowerCase()))
    case "has": return vals.length > 0
    case "lacks": return vals.length === 0
    case ">": return cmp((x, y) => x > y, v)
    case "<": return cmp((x, y) => x < y, v)
    case ">=": return cmp((x, y) => x >= y, v)
    case "<=": return cmp((x, y) => x <= y, v)
    case "between": { const [lo, hi] = Array.isArray(r.value) ? r.value : v.split(","); return vals.some((x) => { const n = kind === "num" ? num(x) : bare(x); return n !== null && n >= (kind === "num" ? Number(lo) : lo) && n <= (kind === "num" ? Number(hi) : hi) }) }
  }
  return true
}
export { say, understood } from "./english.ts"

export interface AskRow { readonly values: ReadonlyArray<string>; readonly proof: ReadonlyArray<number> }
export interface AskResult { readonly status: string; readonly message?: string; readonly kind?: string; readonly yes?: boolean; readonly rows?: ReadonlyArray<AskRow> }
export type Ask<E> = (ace: string) => Effect.Effect<AskResult, E>
export interface Answer {
  readonly query: Query
  readonly headline: string; readonly failed?: boolean; readonly detail: ReadonlyArray<string>
  readonly things: ReadonlyArray<{ readonly name: string; readonly from: ReadonlyArray<string> }>
  readonly records: ReadonlyArray<string>
  /** The one with the largest or smallest figure. */
  readonly top?: string
  readonly ace: ReadonlyArray<string>; readonly steps: ReadonlyArray<string>; readonly proof: ReadonlyArray<number>
}
export const plan = (q: Query, v: Vocab): Array<string> => {
  const t = v.types.get(q.via ?? q.find), rules = q.where.rules
  const n = t?.things.size ?? 0, all = n === 1 ? `the only ${readable(q.via ?? q.find)}` : `all ${n} ${readable(plural(q.via ?? q.find))}`, steps = [rules.length ? `go through ${all} and keep the ones that match` : `take ${all}`]
  if (q.via) steps.push(`collect the different ${readable(plural(q.find))} they name`)
  if (q.want === "count") steps.push("count them")
  if (["sum", "average", "min", "max"].includes(q.want)) steps.push(`${{ sum: "add up", average: "average", min: "compare", max: "compare" }[q.want as "sum"]} the ${readable(q.of!)} of each`)
  return steps
}
export const fmt = (n: number, u = "") => u === "INR" ? `₹${n.toLocaleString("en-IN", { maximumFractionDigits: 2 })}` : `${n.toLocaleString("en-IN", { maximumFractionDigits: 2 })}${u ? " " + ({ sqyd: "sq yd", sqft: "sq ft", acre: "acres", percent: "%" }[u] ?? u) : ""}`

export const run = Effect.fn("query.run")(function* <E>(q: Query, v: Vocab, ask: Ask<E>) {
  const base = q.via ?? q.find, t = v.types.get(base), ace: Array<string> = [], steps: Array<string> = [], proof = new Set<number>()
  const vals = (thing: string, p: string) => (v.byThing.get(thing) ?? []).filter((x) => x[1] === p)
  const question = Effect.fn("question")(function* (cs: ReadonlyArray<string>, subject = base, of?: string) {
    const text = of ? `Which ${of} is ${a(of)} of ${a(subject)}${cs.length ? " " + cs.join(" and ") : ""}?` : `Which ${subject} is ${a(subject)}${cs.length ? " " + cs.join(" and ") : ""}?`
    ace.push(text)
    return yield* ask(text)
  })
  let failed = "", top: string | undefined; const compared: Array<string> = []
  const evalSet = (g: Group): Effect.Effect<Map<string, ReadonlyArray<number>>, E> => Effect.gen(function* () {
    const parts: Array<Map<string, ReadonlyArray<number>>> = []
    const usable = g.rules.filter((r) => isGroup(r) || r.operator === "has" || r.operator === "lacks" || (r.value !== "" && r.value !== undefined && r.value !== null))
    const leaf = usable.filter((r): r is Rule => !isGroup(r)), cl = leaf.map((r) => [r, clause(r, t, q.similar)] as const)
    const and = g.combinator !== "or"
    const groups = and ? [cl.filter((c) => c[1]).map((c) => c[1]!)] : cl.filter((c) => c[1]).map((c) => [c[1]!])
    for (const cs of groups) if (cs.length || (and && !usable.length)) {
      const r = yield* question(cs)
      if (r.status !== "ok") failed = r.message ?? "The reasoner could not answer."
      parts.push(new Map((r.rows ?? []).map((x) => [x.values[0]!, x.proof])))
    }
    for (const [r, c] of cl) if (!c) {
      if (r.field === "itself") { const only = new Set(r.value as ReadonlyArray<string>); parts.push(new Map([...(t?.things ?? [])].filter((x) => only.has(x)).map((x) => [x, []]))); continue }
      const p = t?.props.get(r.field), unit = p?.kind === "num" ? mainUnit(p) : ""
      steps.push(`I kept the ${readable(plural(base))} ${say(r)}${q.similar && r.operator === "=" ? ", close spellings included" : ""}.`)
      if (unit && r.operator !== "has" && r.operator !== "lacks") compared.push(`The ${readable(r.field)} in the filter is read in ${unitName(unit)}.`)
      parts.push(new Map([...(t?.things ?? [])].filter((x) => test(r, p?.kind, vals(x, r.field).map((y) => y[2]), unit, q.similar)).map((x) => [x, vals(x, r.field).flatMap((y) => y[3])])))
    }
    for (const r of usable) if (isGroup(r)) parts.push(yield* evalSet(r))
    let out = parts[0] ?? new Map([...(t?.things ?? [])].map((x) => [x, []] as const))
    for (const p of parts.slice(1)) out = and ? new Map([...out].filter(([k]) => p.has(k)).map(([k, s]) => [k, [...s, ...p.get(k)!]])) : new Map([...out, ...p])
    if (g.not) { const had = out; out = new Map([...(t?.things ?? [])].filter((x) => !had.has(x)).map((x) => [x, []])) }
    return out
  })
  const records = yield* evalSet(q.where)
  if (failed) return { query: q, headline: failed, failed: true, detail: [], things: [], records: [], ace, steps, proof: [] } satisfies Answer
  for (const p of records.values()) for (const s of p) proof.add(s)
  const things = new Map<string, Array<string>>()
  if (q.via) { for (const r of records.keys()) for (const x of vals(r, q.find)) { things.set(x[2], [...(things.get(x[2]) ?? []), r]); for (const s of x[3]) proof.add(s) } } else for (const r of records.keys()) things.set(r, [])
  const detail: Array<string> = [...new Set(compared)], label = (n: number, s: string) => `${n.toLocaleString("en-IN")} ${readable(n === 1 ? s : plural(s))}`
  let headline = label(things.size, q.find)
  if (q.via) detail.push(`${things.size === 1 ? "It appears" : "They appear"} in ${label(records.size, q.via)}.`)
  if (q.of && q.want !== "list" && q.want !== "count") {
    // A plot may carry its own area; otherwise the record that names it does.
    const own = [...things.keys()].filter((x) => vals(x, q.of!).length), subjects = own.length ? own : [...records.keys()]
    const found = subjects.flatMap((x) => vals(x, q.of!).slice(0, 1).map((y) => ({ x, m: amount(y[2]), s: y[3] }))).filter((y) => y.m)
    for (const f of found) for (const s of f.s) proof.add(s)
    const known = found.filter((f) => f.m!.u), units = new Map<string, number>(); for (const f of known) units.set(f.m!.u, (units.get(f.m!.u) ?? 0) + 1)
    const main = [...units].sort((x, y) => y[1] - x[1])[0]?.[0] ?? "", ns: Array<number> = []; let odd = 0
    for (const f of found) { const c = !f.m!.u && main ? null : convert(f.m!.n, f.m!.u, main); if (c === null) odd++; else ns.push(c) }
    const total = ns.reduce((x, y) => x + y, 0)
    const n = q.want === "sum" ? total : q.want === "average" ? total / ns.length : q.want === "min" ? Math.min(...ns) : Math.max(...ns)
    headline = ns.length ? fmt(n, main) : `No ${readable(q.of)} found`
    if (ns.length && main === "sqyd") detail.push(`That is ${fmt(n * 9, "sqft")}.`); else if (ns.length && main === "sqft") detail.push(`That is ${fmt(n / 9, "sqyd")}.`)
    if (ns.length) detail.push(`I ${{ sum: "added up", average: "averaged", min: "compared", max: "compared" }[q.want]} ${label(ns.length, own.length ? q.find : base)}.`)
    if (q.want === "min" || q.want === "max") { const tied = [...new Set(found.filter((f) => convert(f.m!.n, f.m!.u, main) === n).map((f) => f.x))]; if (tied.length === 1) top = tied[0]; if (tied.length) detail.push(`It belongs to ${tied.length > 5 ? `${tied.length} of them, such as ${readable(tied[0]!)}` : join(tied.map(readable))}.`) }
    const missing = subjects.length - found.length
    if (missing) detail.push(`${label(missing, own.length ? q.find : base)} had no ${readable(q.of)}, so ${missing === 1 ? "it is" : "they are"} not in this figure.`)
    if (odd) detail.push(`${label(odd, base)} left out, because the unit is missing or can't be converted.`)
  }
  return { query: q, headline, detail, things: [...things].map(([name, from]) => ({ name, from })), records: [...records.keys()], ...(top ? { top } : {}), ace, steps, proof: [...proof].sort((x, y) => x - y) } satisfies Answer
})
