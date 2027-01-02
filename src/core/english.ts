import { factAce, plural, readable, valueAce } from "./ace.ts"
import type { Fact } from "./types.ts"
import { amount, fmt, isGroup, type Query, type Rule, type Group } from "./query.ts"

/** Plain English for what the tool stores as strict ACE. Names and figures stay exactly as they are. */
const months = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"]
export const niceDate = (s: string) => { const m = /^(\d{4})-(\d\d)-(\d\d)$/.exec(s); return m ? `${Number(m[3])} ${months[Number(m[2]) - 1] ?? m[2]} ${m[1]}` : s }
export const value = (x: string): string => { const m = amount(x); if (m) return fmt(m.n, m.u); return x[0] === '"' ? niceDate(x.slice(1, -1)) : readable(x) }
const an = (s: string) => `${/^[aeiou]/i.test(s) && !/^(uni|use|eu|one)/i.test(s) ? "an" : "a"} ${s}`
const text = (s: string) => readable(s).replace(/\bnot /, "not ")
export const join = (l: ReadonlyArray<string>, and = "and") => l.length < 2 ? l.join("") : `${l.slice(0, -1).join(", ")} ${and} ${l.at(-1)}`

const condition = (c: string, t: string): string | null => {
  let m = /^(?:there is )?an? (\S+) X$/.exec(c); if (m) return ""
  c = c.replace(/\b(?:an?|the) \S+ X\b/g, "X")
  if ((m = /^(\S+|"[^"]*") is (not )?an? (\S+) of X$/.exec(c))) return `its ${text(m[3]!)} is ${m[2] ?? ""}${value(m[1]!)}`
  if ((m = /^the (\S+) of X is (.+)$/i.exec(c))) return `its ${text(m[1]!)} is ${value(m[2]!)}`
  if ((m = /^(?:X has|there is) no (\S+)(?: of X)?$/.exec(c)) || (m = /^X does not have an? (\S+)$/.exec(c))) return `it has no ${text(m[1]!)}`
  if ((m = /^X has an? (\S+) that is (greater|smaller) than (.+)$/.exec(c))) return `its ${text(m[1]!)} is ${m[2] === "greater" ? "more" : "less"} than ${value(m[3]!)}`
  if ((m = /^X has an? (\S+)$/.exec(c))) return `it has ${an(text(m[1]!))}`
  if ((m = /^X is (an? )?(\S+)$/.exec(c)) || (m = /^X is (not )(\S+)$/.exec(c))) return `it is ${m[1] === "not " ? "not " : m[1] ?? ""}${text(m[2]!)}`
  void t; return null
}
const rule = (s: string): string | null => {
  const m = /^(?:If|Every) (.+?) then X is (?:an? )?(\S+)\.$/.exec(s), t = m && /\ban? ([a-z][\w-]*) X\b/.exec(m[1]!)?.[1]; if (!m || !t) return null
  const cs = m[1]!.split(" and ").map((c) => condition(c, t)); if (cs.includes(null)) return null
  const said = cs.filter(Boolean) as Array<string>; if (!said.length) return `Every ${text(t)} is ${text(m[2]!)}.`
  return `For ${an(text(t))}: if ${join(said)}, then it is ${/ is an? \S+\.$/.test(s) ? an(text(m[2]!)) : text(m[2]!)}.`
}
/** One stored sentence in plain English. */
export const plain = (ace: string): string => {
  const s = ace.trim(); let m
  if (/^(If|Every) /.test(s)) return rule(s) ?? readable(s).replace(/ X\b/g, "")
  if ((m = /^(\S+) is an? (\S+) of (\S+)\.$/.exec(s))) return `The ${text(m[2]!)} of ${readable(m[3]!)} is ${value(m[1]!)}.`
  if ((m = /^The (\S+) of (\S+) is ("[^"]*"|.+)\.$/.exec(s))) return `The ${text(m[1]!)} of ${readable(m[2]!)} is ${value(m[3]!)}.`
  if ((m = /^(\S+) is (an?) (\S+)\.$/.exec(s))) return `${readable(m[1]!)} is ${m[2]} ${text(m[3]!)}.`
  if ((m = /^([A-Z]\S*) is ([A-Z]\S*)\.$/.exec(s))) return `${readable(m[1]!)} is another spelling of ${readable(m[2]!)}.`
  if ((m = /^(\S+) is ([a-z]\S*)\.$/.exec(s))) return `${readable(m[1]!)} is ${text(m[2]!)}.`
  return s.split(/("[^"]*")/).map((x) => x[0] === '"' ? x : x.replace(/(\p{L}|\d)-(?=\p{L}|\d)/gu, "$1 ")).join("")
}

export const roles: Record<string, string> = { doer: "who", object: "what", recipient: "to whom" }
/** New facts as a short list. What happened in one event stays on one line. */
export const told = (facts: ReadonlyArray<Fact>): ReadonlyArray<string> => {
  const events = new Map(facts.filter((f) => f.property === "type" && f.value.k === "name" && f.value.v.endsWith("-event")).map((f) => [f.thing, (f.value as { v: string }).v.replace(/-event$/, "")])), seen = new Set<string>()
  return facts.flatMap((f) => { const e = events.get(f.thing); if (!e) return [plain(factAce(f))]; if (seen.has(f.thing)) return []; seen.add(f.thing); return [`${e[0]!.toUpperCase()}${readable(e).slice(1)}: ${facts.filter((x) => x.thing === f.thing && x.property !== "type").map((x) => `${roles[x.property] ?? readable(x.property)} ${value(valueAce(x.value))}`).join("; ")}.`] })
}

const bare = (x: unknown) => value(String(x ?? "").replace(/^"?(\d{4}-\d\d-\d\d)"?$/, '"$1"'))
const span = (r: Rule): string | null => {
  const [a, b] = Array.isArray(r.value) ? r.value.map(String) : String(r.value).split(","), m = /^(\d{4})-(\d\d)-01$/.exec(a ?? ""); if (!m) return null
  return b === `${m[1]}-12-31` && m[2] === "01" ? m[1]! : b?.startsWith(`${m[1]}-${m[2]}-`) && Number(b.slice(8)) > 27 ? `${months[Number(m[2]) - 1]} ${m[1]}` : null
}
/** One filter, as in "where the customer is Asha Traders". */
export const say = (r: Rule | Group): string => {
  if (isGroup(r)) { const s = r.rules.map(say).filter(Boolean).join(r.combinator === "or" ? " or " : " and "); return s && r.not ? `but not (${s})` : r.rules.length > 1 && r.combinator === "or" ? `(${s})` : s }
  const f = readable(r.field), v = Array.isArray(r.value) ? "" : bare(r.value)
  if (r.operator !== "has" && r.operator !== "lacks" && (r.value === "" || r.value === undefined || r.value === null || r.operator === "~")) return ""
  if (r.field === "itself") { const xs = r.value as ReadonlyArray<string>; return xs.length === 1 ? `for ${readable(xs[0]!)}` : "from my last answer" }
  if (r.field === "quality") return r.operator === "=" ? `that are ${text(String(r.value))}` : `that are not ${text(String(r.value))}`
  switch (r.operator) {
    case "has": return `with ${an(f)}`
    case "lacks": return `with no ${f}`
    case "other": return `leaving out those whose only ${f} is ${v}`
    case "!=": return `where the ${f} is not ${v}`
    case "contains": return `where the ${f} contains ${v}`
    case ">": return /^\d{4}-/.test(String(r.value)) ? `with ${an(f)} after ${v}` : `with ${an(f)} over ${v}`
    case "<": return /^\d{4}-/.test(String(r.value)) ? `with ${an(f)} before ${v}` : `with ${an(f)} under ${v}`
    case ">=": return /^\d{4}-/.test(String(r.value)) ? `with ${an(f)} from ${v} on` : `with ${an(f)} of at least ${v}`
    case "<=": return `with ${an(f)} of at most ${v}`
    case "between": { const s = span(r), [a, b] = Array.isArray(r.value) ? r.value : String(r.value).split(","); return s ? `with ${an(f)} in ${s}` : `with ${an(f)} between ${bare(a)} and ${bare(b)}` }
  }
  return `where the ${f} is ${v}`
}
const which = (q: Query, many = true) => { const w = say(q.where), name = (n: string) => readable(many ? plural(n) : n); return `${name(q.find)}${q.via ? ` in ${readable(plural(q.via))}` : ""}${w ? ` ${w}` : ""}` }
const figure: Partial<Record<Query["want"], string>> = { sum: "total", average: "average", min: "smallest", max: "largest" }
/** What a question asks for, as in "how many orders there are where the customer is Asha Traders". */
export const understood = (q: Query) => q.want === "count" ? `how many ${readable(plural(q.find))} there are${q.via ? ` in ${readable(plural(q.via))}` : ""}${say(q.where) ? ` ${say(q.where)}` : ""}` : q.want === "list" ? `the ${which(q)}` : `the ${figure[q.want]} ${readable(q.of ?? "")} of the ${which(q)}`
/** The answer as one sentence around the figure: text before it, the figure, text after it. */
export const reply = (q: Query, headline: string, n: number): readonly [string, string, string] => {
  const many = say(q.where), w = n === 1 && !q.via ? many.replace(/\bthat are\b/g, "that is") : many, after = `${q.via ? ` in the ${readable(plural(q.via))}` : ""}${w ? ` ${w}` : ""}.`
  if (q.want === "list" || q.want === "count") return n ? [q.want === "count" ? (n === 1 ? "There is " : "There are ") : "I found ", headline, after] : ["I found no ", readable(plural(q.find)), after]
  return /^No /.test(headline) ? ["", headline, ` for the ${which(q)}.`] : [`The ${figure[q.want]} ${readable(q.of ?? "")} of the ${which(q)} is `, headline, "."]
}
