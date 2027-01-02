import { plural, readable, singular } from "./ace.ts"
import { convert, fmt, mainUnit, type Prop, type Rule, type TypeInfo, type Vocab } from "./query.ts"

/** Which figure a size word speaks of. "Big" can mean any of them. */
const dims: ReadonlyArray<readonly [name: string, words: string, most: string, least: string, fields: RegExp]> = [
  ["width", "wide|wider|width|broad|broader|narrow|narrower", "widest|broadest", "narrowest", /^(width|breadth)$/],
  ["length", "long|longer|length|short|shorter", "longest", "shortest", /^length$/],
  ["height", "tall|taller|high|height", "tallest", "", /^height$/],
  ["depth", "deep|deeper|depth", "deepest", "shallowest", /^depth$/],
  ["weight", "heavy|heavier|lighter|weight", "heaviest", "lightest", /^(weight|load)$/],
  ["age", "old|older|younger", "oldest", "youngest", /^age$/],
  ["price", "expensive|costlier|pricier|dearer|cheaper", "costliest|priciest|dearest|most expensive", "cheapest|least expensive", /^(price|cost|amount|value|rent|fee|total)$/],
  ["size", "big|bigger|large|larger|small|smaller|sized|size", "", "", /^(area|size)$/]
]
const unitWords: Record<string, string> = { ft: "ft|feets?|foots?", inch: "inch|inches", yd: "yds?|yards?", m: "m|mtrs?|met(?:er|re)s?", cm: "cms?|centimet(?:er|re)s?", mm: "mms?", km: "kms?|kilomet(?:er|re)s?", sqft: "sq\\.? ?f(?:ee|oo)?t|square f(?:ee|oo)t|sft", sqyd: "sq\\.? ?(?:yds?|yards?)|square yards?", sqm: "sq\\.? ?(?:m|mts?|mtrs?|met(?:er|re)s?)|square met(?:er|re)s?", acre: "acres?", cent: "cents?", gunta: "guntas?", hectare: "hectares?", INR: "rupees?|rs\\.?|inr", USD: "dollars?|usd", EUR: "euros?|eur", GBP: "pounds?|gbp", kg: "kgs?|kilos?|kilograms?", percent: "percent|%" }
const signs: Record<string, string> = { "₹": "INR", rs: "INR", inr: "INR", $: "USD", usd: "USD", "€": "EUR", "£": "GBP" }
const times: Record<string, number> = { k: 1e3, thousand: 1e3, lakh: 1e5, lac: 1e5, crore: 1e7 }
const flip: Record<string, string> = { ">": "<=", "<": ">=", ">=": "<", "<=": ">", "=": "!=" }

/** One figure a message names, such as "40 ft wide" or "over 2000 rupees". */
export interface Size { readonly op: string; readonly n: number; readonly to?: number; readonly unit?: string; readonly dim?: string; readonly said: string }
const esc = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")
const money = (u: string) => /^[A-Z]{3}$/.test(u)
const fits = (u: string, p: Prop) => [...p.units].some((x) => x === u || convert(1, u, x) !== null)
const figures = (t: TypeInfo | undefined) => [...(t?.props.values() ?? [])].filter((p) => p.kind === "num")
const dimOf = (w: string) => dims.find(([, words]) => new RegExp(`^(?:${words})$`).test(w))?.[0]

/** Takes the figures out of a message and leaves a mark for each, so that the rest can be read on its own. */
export const sizes = (low: string, v: Vocab): { readonly text: string; readonly sizes: ReadonlyArray<Size> } => {
  const own = [...new Set([...v.types.values()].flatMap((t) => figures(t).flatMap((p) => [...p.units])))].filter((u) => u && !unitWords[u] && !money(u)), all = [...v.types.values()].flatMap(figures)
  const unit = [...Object.values(unitWords), ...own.map((u) => `${esc(u)}s?`)].join("|"), named = (s?: string) => s ? Object.entries(unitWords).find(([, w]) => new RegExp(`^(?:${w})$`).test(s))?.[0] ?? own.find((u) => s === u || s === `${u}s`) : undefined
  const dim = dims.map((d) => d[1]).join("|"), num = String.raw`(?:(₹|\$|€|£|rs\.?|inr|usd) ?)?(\d[\d,]*(?:\.\d+)?)(?: ?(k|thousand|lakh|lac|crore)s?\b)?`
  const tail = `(?: ?(${unit})(?![a-z0-9]))?`, end = "(?:,? (or|and) (more|over|above|bigger|larger|wider|longer|less|under|below|smaller|narrower|shorter))?"
  const out: Array<Size> = [], value = (n: string, k?: string) => Number(n.replace(/,/g, "")) * (k ? times[k]! : 1)
  const put = (s: Size) => { out.push(s); return ` qqsize${out.length - 1} ` }
  let text = low.replace(new RegExp(`\\b(?:(${dim}) )?between ${num}${tail} and ${num}${tail}(?: (?:in )?(${dim})\\b)?`, "g"), (said, d1, s1, a, k1, u1, s2, b, k2, u2, d2) => {
    const u = named(u2 ?? u1) ?? signs[(s1 ?? s2 ?? "").replace(".", "")], d = dimOf(d2 ?? d1 ?? "")
    if (!u && !d && /^(19|20)\d\d$/.test(a)) return said
    const [lo, hi] = [value(a, k1 ?? k2), value(b, k2)].sort((x, y) => x - y); return put({ op: "between", n: lo!, to: hi!, ...(u ? { unit: u } : {}), ...(d ? { dim: d } : {}), said: said.trim() })
  })
  const up = "not less than|no less than|at least|minimum of|minimum", down = "not (?:more|greater|bigger|larger|wider|longer|over|above)(?: than)?|no more than|at most|up ?to|maximum of|maximum", comp = "more|greater|higher|less|fewer|lower|" + dim, fields = [...new Set(all.map((p) => readable(p.name)))].filter((n) => !dimOf(n)).sort((x, y) => y.length - x.length).map(esc).join("|") || "(?!)"
  text = text.replace(new RegExp(`(?:\\b(${up}|${down}|(?:${comp}) than|over|above|exceeding|under|below|exactly|equal to|(?:${dim}|${fields}) (?:of|is)|(?:${dim}))\\s+)?(?<![\\w./-])${num}${tail}${end}(?: (?:in )?(${dim})\\b)?(?![\\w/-])`, "g"), (said, c: string | undefined, sign, n, k, u0, _join, e, d2) => {
    const u = named(u0) ?? signs[(sign ?? "").replace(".", "")], word = c?.replace(/ (?:than|of|is)$/, ""), d = dimOf(d2 ?? "") ?? dimOf(word ?? ""), less = (w?: string) => /^(?:less|fewer|lower|under|below|smaller|narrower|shorter|lighter|younger|cheaper)$/.test(w ?? "")
    const op = c && new RegExp(`^(?:${down})$`).test(c) ? "<=" : c && new RegExp(`^(?:${up})$`).test(c) ? ">=" : / than$/.test(c ?? "") || /^(?:over|above|exceeding|under|below)$/.test(c ?? "") ? (less(word) ? "<" : ">") : e ? (less(e) ? "<=" : ">=") : "="
    // A bare number may be a plot or a survey, and "40 ft" counts only where the files measure in something like it.
    if (!c && !e && !d && !(u && all.some((p) => fits(u, p)))) return said
    return `${c && / (?:of|is)$/.test(c) && !d ? word : ""}` + put({ op, n: value(n, k), ...(u ? { unit: u } : {}), ...(d ? { dim: d } : {}), said: said.trim() })
  })
  return { text: text.replace(/\s+/g, " "), sizes: out }
}
/** "Widest", "cheapest" and the like: which figure to compare, and which end of it. */
export const extreme = (low: string): { readonly want: "max" | "min"; readonly dim: string; readonly word: string } | undefined => {
  for (const [dim, , most, least] of dims) for (const [want, words] of [["max", most], ["min", least]] as const) { const m = words && new RegExp(`\\b(?:${words})\\b`).exec(low); if (m) return { want, dim, word: m[0] } }
  return undefined
}

export type Found = { readonly prop: Prop; readonly note?: string } | { readonly ask: string; readonly key: string; readonly among: ReadonlyArray<Prop> } | { readonly missing: string; readonly prop?: string }
/** Finds the figure that is meant among those a kind of record has. It never picks between two that fit. */
export const figure = (s: { readonly n?: number; readonly to?: number; readonly dim?: string; readonly unit?: string; readonly said: string }, t: TypeInfo, named: string | undefined, memory: Readonly<Record<string, string>>): Found => {
  const all = figures(t), many = readable(plural(t.name)), dim = dims.find((d) => d[0] === s.dim), last = (p: Prop) => p.name.split("-").pop()!, own = named ? all.filter((p) => p.name === named) : []
  const byWord = own.length ? own : dim ? all.filter((p) => dim[4].test(last(p)) || (dim[0] === "price" && [...p.units].some(money))) : all, pool = !byWord.length && s.dim === "size" ? all : byWord
  const sure = own.length > 0 || (!!dim && byWord.length > 0), none = (p: Prop) => ![...p.units].some(Boolean), fit = s.unit ? pool.filter((p) => fits(s.unit!, p) || (sure && none(p))) : pool
  const what = s.dim && s.dim !== "size" ? s.dim : undefined
  if (!pool.length) return { missing: `My facts about ${many} don't give ${what ? `a ${what}` : "a figure like that"}, so I can't tell which ones fit "${s.said}".`, ...(what ? { prop: what } : {}) }
  if (!fit.length) return { missing: `None of the figures I have for ${many} can be compared with "${s.said}". I have the ${pool.map((p) => `${readable(p.name)}${mainUnit(p) ? ` in ${unitSaid(mainUnit(p))}` : ""}`).join(", ")}.`, ...(what ? { prop: what } : {}) }
  const key = `size:${t.name} ${s.dim ?? s.unit ?? "over or under"}`, told = fit.find((p) => p.name === memory[key])
  if (fit.length > 1 && !told) return { ask: `Which figure do you mean by "${s.said}"?`, key, among: fit }
  const prop = told ?? fit[0]!
  const main = mainUnit(prop)
  return { prop, ...(s.unit && main && main !== s.unit && s.n !== undefined && convert(1, s.unit, main) !== null ? { note: `${s.to !== undefined ? "The figures are" : `${fmt(s.n, s.unit)} is ${fmt(convert(s.n, s.unit, main)!, main)}, and the filter is`} in ${unitSaid(main)}, as in your files.` } : s.unit && !fits(s.unit, prop) ? { note: `Your files give no unit for the ${readable(prop.name)}, so I take it to be in ${unitSaid(s.unit)}.` } : {}) }
}
const unitSaid = (u: string) => ({ sqft: "sq ft", sqyd: "sq yd", sqm: "sq m", INR: "rupees", percent: "percent" }[u] ?? u)
/** The filter for a figure, in the unit the files use. */
export const sizeRule = (s: Size, p: Prop, not: boolean): Rule => {
  const u = mainUnit(p), to = (n: number) => String(Number(((s.unit && u ? convert(n, s.unit, u) : null) ?? n).toFixed(4)))
  return s.op === "between" ? { field: p.name, operator: "between", value: [to(s.n), to(s.to!)] } : { field: p.name, operator: not ? flip[s.op]! : s.op, value: to(s.n) }
}
