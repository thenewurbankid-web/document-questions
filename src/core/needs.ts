import { Schema } from "effect"
import { plural, readable, singular } from "./ace.ts"
import { amount, convert, fmt, type Vocab } from "./query.ts"

/**
 * A need says how to work out an area that no file states: what is left of a whole once its parts are taken out,
 * such as the roads of a layout. It is data, like a reading guide, so the tool knows nothing about roads or plots.
 * Every number comes from a fact. What is missing is asked for, once, and the sum is done here in code.
 */
const Part = Schema.Struct({
  /** The record type that holds it, such as "land". A tag of this kind, or a typed answer, becomes such a record. */
  type: Schema.String,
  /** How the chat names it: "the total area of the land". */
  label: Schema.String,
  /** What a tag made for it is called by default: "Land". */
  name: Schema.optional(Schema.String),
  /** Record types that usually hold it, best first, when the person is asked to pick. */
  like: Schema.optional(Schema.Array(Schema.String)),
  /** Count one area for each value of this property, so a plot sold twice is counted once. */
  per: Schema.optional(Schema.String)
})
export const Need = Schema.Struct({
  name: Schema.String,
  /** Words in a question that mean it, such as "road" and "roads". */
  say: Schema.Array(Schema.String),
  /** What is worked out, as the answer names it: "roads". */
  what: Schema.String,
  whole: Part,
  parts: Part,
  /** Also taken out, when there are any. The person can say there are none. */
  others: Schema.optional(Part)
})
export type Need = typeof Need.Type
export type NeedPart = typeof Part.Type

/** Area units as people write them, to the units the tool converts between. */
const units: ReadonlyArray<readonly [RegExp, string]> = [
  [/^(sq|square)[-. ]?(yd|yds|yard|yards)$|^sqyds?$|^gaj(am|ams|a)?$/, "sqyd"],
  [/^(sq|square)[-. ]?(ft|feet|foot)$|^sqft$|^sft$/, "sqft"],
  [/^(sq|square)[-. ]?(m|metre|metres|meter|meters)$|^sqm$|^m2$/, "sqm"],
  [/^(acre|acres|ac)$/, "acre"], [/^(cent|cents)$/, "cent"], [/^(gunta|guntas|guntha|gunthas)$/, "gunta"], [/^(hectare|hectares|ha)$/, "hectare"]
]
export const areaUnit = (u: string): string | null => { const s = u.toLowerCase().trim(); return units.find(([r]) => r.test(s))?.[1] ?? null }
/** "4.2 acres", "20,328 sq yd". Null when there is no number or no area unit: a bare number is never guessed at. */
export const areaIn = (typed: string): { readonly n: number; readonly u: string } | null => {
  const m = /^\s*(\d[\d,]*(?:\.\d+)?|\.\d+)\s*([a-z][a-z. ]*?)\s*\.?\s*$/i.exec(typed), u = m && areaUnit(m[2]!)
  return m && u ? { n: Number(m[1]!.replace(/,/g, "")), u } : null
}
/** The ACE value of an area: "20328 sqyd". */
export const areaAce = (a: { n: number; u: string }) => `${a.n} ${a.u}`

export interface Item { readonly thing: string; readonly n: number; readonly u: string; readonly proof: ReadonlyArray<number> }
export interface Found { readonly type: string; readonly prop: string; readonly items: ReadonlyArray<Item>; readonly notes: ReadonlyArray<string> }

const areaValue = (v: string) => { const a = amount(v), u = a && areaUnit(a.u); return a && u ? { n: a.n, u } : null }
/** Number properties of a record type whose values are areas. */
export const areaProps = (v: Vocab, type: string) => [...(v.types.get(type)?.props.values() ?? [])].filter((p) => p.kind === "num" && [...p.values.keys()].some((x) => areaValue(x)))
  .sort((a, b) => b.things - a.things).map((p) => p.name)
/**
 * The area of every record of a type. With `per`, records that share a value of that property (the same plot)
 * give one area, and records without it each count on their own. Both cases are said in the notes.
 */
export const areasOf = (v: Vocab, type: string, per?: string): Found | null => {
  const t = v.types.get(type), prop = areaProps(v, type)[0]; if (!t || !prop) return null
  const all: Array<Item & { key?: string }> = [], notes: Array<string> = []
  for (const x of t.things) {
    const own = v.byThing.get(x) ?? [], f = own.find((q) => q[1] === prop && areaValue(q[2])); if (!f) continue
    const a = areaValue(f[2])!, key = per ? own.find((q) => q[1] === per)?.[2] : undefined, typed = own.find((q) => q[1] === "type" && q[2] === type)
    all.push({ thing: x, n: a.n, u: a.u, proof: [...f[3], ...(typed?.[3] ?? [])], ...(key ? { key } : {}) })
  }
  if (!per) return { type, prop, items: all, notes }
  const by = new Map<string, Array<Item & { key?: string }>>(), loose: Array<Item> = []
  for (const i of all) if (i.key) by.set(i.key, [...(by.get(i.key) ?? []), i]); else loose.push(i)
  const items: Array<Item> = [], differ: Array<string> = []
  for (const [k, list] of by) {
    const counts = new Map<string, number>(); for (const i of list) { const s = `${i.n} ${i.u}`; counts.set(s, (counts.get(s) ?? 0) + 1) }
    const main = [...counts].sort((a, b) => b[1] - a[1])[0]![0], pick = list.find((i) => `${i.n} ${i.u}` === main)!
    if (counts.size > 1) differ.push(readable(k))
    items.push({ thing: k, n: pick.n, u: pick.u, proof: list.flatMap((i) => i.proof) })
  }
  const twice = [...by.values()].filter((l) => l.length > 1).length
  if (twice) notes.push(`${twice} ${readable(twice === 1 ? per : plural(per))} ${twice === 1 ? "appears" : "appear"} in more than one ${readable(type)}, so I counted each once.`)
  if (differ.length) notes.push(`These have different areas in different records, so I took the one most records give: ${differ.slice(0, 6).join(", ")}${differ.length > 6 ? ` and ${differ.length - 6} more` : ""}.`)
  if (loose.length) notes.push(`${loose.length} ${readable(loose.length === 1 ? type : plural(type))} ${loose.length === 1 ? "names" : "name"} no ${readable(per)}, so each counts on its own. If two of them are the same land, it is counted twice.`)
  return { type, prop, items: [...items, ...loose], notes }
}

/** The record types that could hold the parts, best first: those the need names, then any other type with areas. */
export const partChoices = (v: Vocab, need: Need) => {
  const skip = new Set([need.whole.type, need.others?.type]), like = need.parts.like ?? [need.parts.type]
  return [...v.types.keys()].filter((t) => !skip.has(t) && areaProps(v, t).length).sort((a, b) => rank(like, a) - rank(like, b) || (v.types.get(b)!.things.size - v.types.get(a)!.things.size))
}
const rank = (like: ReadonlyArray<string>, t: string) => { const i = like.indexOf(t); return i < 0 ? like.length : i }

/** A question about a need: it mentions an area and one of its words, and no records of that kind already have an area. */
export const needFor = (text: string, needs: ReadonlyArray<Need>, v: Vocab): Need | undefined => {
  const ws = text.toLowerCase().split(/[^a-z]+/).filter(Boolean)
  if (!ws.some((w) => /^(area|areas|size|space|extent)$/.test(w))) return undefined
  return needs.find((n) => n.say.some((s) => ws.includes(s.toLowerCase())) && !n.say.some((s) => areaProps(v, singular(s.toLowerCase())).length))
}

export interface Line { readonly label: string; readonly figure: string; readonly n: number; readonly proof: ReadonlyArray<number>; readonly count?: number }
export interface Worked { readonly title: string; readonly how: string; readonly lines: ReadonlyArray<Line>; readonly result?: Line; readonly also: ReadonlyArray<string>; readonly notes: ReadonlyArray<string> }
const total = (items: ReadonlyArray<Item>, unit: string) => { let n = 0, odd = 0; for (const i of items) { const c = convert(i.n, i.u, unit); if (c === null) odd++; else n += c } return { n, odd } }
const round = (n: number) => Math.round(n * 100) / 100
/** Whole less parts less others, in the unit most parts use. Nothing here is read by a model. */
export const workOut = (need: Need, whole: ReadonlyArray<Item>, parts: Found, others: ReadonlyArray<Item>): Worked => {
  const us = new Map<string, number>(); for (const i of parts.items) us.set(i.u, (us.get(i.u) ?? 0) + 1)
  const unit = [...us].sort((a, b) => b[1] - a[1])[0]?.[0] ?? whole[0]?.u ?? "sqft"
  const w = total(whole, unit), p = total(parts.items, unit), o = total(others, unit), notes = [...parts.notes]
  if (whole.length > 1) notes.push(`There are ${whole.length} facts for ${need.whole.label}. I added them up. If they are the same land told twice, remove one.`)
  if (w.odd + p.odd + o.odd) notes.push(`${w.odd + p.odd + o.odd} areas are in a unit I can't convert, so they are left out.`)
  const said = (items: ReadonlyArray<Item>, n: number) => items.length === 1 && items[0]!.u !== unit ? `${fmt(items[0]!.n, items[0]!.u)} = ${fmt(round(n), unit)}` : fmt(round(n), unit)
  const lines: Array<Line> = [
    { label: cap(need.whole.label.replace(/^the /, "")), figure: said(whole, w.n), n: w.n, proof: whole.flatMap((i) => i.proof) },
    { label: `${cap(need.parts.label.replace(/^the /, ""))}, ${parts.items.length} from ${readable(plural(parts.type))}`, figure: `− ${fmt(round(p.n), unit)}`, n: p.n, proof: parts.items.flatMap((i) => i.proof), count: parts.items.length },
    ...(need.others ? [{ label: others.length ? `${cap(need.others.label)}, ${others.length}` : cap(need.others.label), figure: others.length ? `− ${said(others, o.n)}` : "none", n: o.n, proof: others.flatMap((i) => i.proof), count: others.length }] : [])
  ]
  const left = w.n - p.n - o.n, how = `${cap(need.what)} = ${need.whole.label} − ${need.parts.label}${need.others ? ` − ${need.others.label}` : ""}.`
  if (left < 0) return { title: `This doesn't add up`, how, lines, also: [], notes: [`The parts come to ${fmt(round(p.n + o.n - w.n), unit)} more than ${need.whole.label}. Some records may be the same land counted twice, or the total may be wrong.`, ...notes] }
  const also = [...new Set(["sqyd", "sqft", "acre"].filter((u) => u !== unit).map((u) => fmt(round(convert(left, unit, u) ?? 0), u)))]
  return { title: `${cap(need.what)}: about ${fmt(round(left), unit)}`, how, lines, result: { label: cap(need.what), figure: fmt(round(left), unit), n: left, proof: [] }, also, notes }
}
const cap = (s: string) => s ? s[0]!.toUpperCase() + s.slice(1) : s
