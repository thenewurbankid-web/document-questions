import nlp from "compromise"
import MiniSearch from "minisearch"
import { plural, readable, singular } from "./ace.ts"
import { distance } from "./names.ts"
import { all, type Query, type Rule, type Vocab, type Want } from "./query.ts"
import type { Guide } from "./types.ts"

export interface Choice { readonly label: string; readonly key: string; readonly value: string }
export type Reading =
  | { readonly kind: "query"; readonly query: Query; readonly notes: ReadonlyArray<string>; readonly skipped: ReadonlyArray<string> }
  | { readonly kind: "filter"; readonly rules: ReadonlyArray<Rule> }
  | { readonly kind: "clarify"; readonly ask: string; readonly choices: ReadonlyArray<Choice> }
  | { readonly kind: "unknown"; readonly why: string }

const stop = new Set("a an the of in on at by to for from with and or is are was were be been do does did done have has had tell me please show give list find get what which who whom whose how many much number no nos count total sum add up calculate compute all any each every there their its it i we you my our can could would should that this these those as per about then than more less after before since between without except excluding exclude not left only also same average mean highest lowest largest smallest biggest most least maximum minimum portion part details detail records record entries value values up nothing make made makes been happen happened all both only missing lacking numbers nos about".split(" "))
/** Letters only, with common spelling variants folded together (ksh/x, th/t, dh/d, ph/f, double letters). */
export const core = (s: string) => s.toUpperCase().replace(/[^A-Z0-9]/g, "").replace(/KSH/g, "X").replace(/PH/g, "F").replace(/([TDBGKC])H/g, "$1").replace(/EE/g, "I").replace(/OO/g, "U").replace(/([A-Z])\1/g, "$1")
interface Tok { t: string; used: boolean; root: string; typed: string }

const cache = new WeakMap<Vocab, { known: Set<string>; names: Array<string>; index: MiniSearch }>()
const vocabWords = (v: Vocab, phrases: NonNullable<Guide["phrases"]>) => {
  const had = cache.get(v); if (had) return had
  const known = new Set<string>(["without", "average", "largest", "smallest", "total", "count", "exclude", "remaining", "highest", "lowest"]), names = new Set<string>()
  const put = (s: string) => { for (const w of s.split(/[- ]/)) if (w.length > 2) { known.add(w); known.add(plural(w)) } }
  for (const t of v.types.values()) { put(t.name); for (const q of t.qualities.keys()) put(q); for (const p of t.props.values()) { put(p.name); if (p.kind === "name") for (const x of p.values.keys()) for (const w of x.toLowerCase().split("-")) if (w.length > 3) names.add(w) } }
  for (const p of phrases) p.say.forEach(put)
  const index = new MiniSearch({ fields: ["id"] }); index.addAll([...known].map((id) => ({ id })))
  const out = { known, names: [...names], index }; cache.set(v, out); return out
}

export const interpret = (text: string, v: Vocab, phrases: NonNullable<Guide["phrases"]>, aliases: ReadonlyMap<string, string>, memory: Readonly<Record<string, string>>): Reading => {
  if (!v.types.size) return { kind: "unknown", why: "There are no facts yet. Add a file first." }
  const low = text.toLowerCase().replace(/[’']/g, "")
  const toks: Array<Tok> = low.split(/[^a-z0-9./-]+/).map((t) => t.replace(/^[.\-/]+|[.\-/]+$/g, "")).filter(Boolean).map((t) => ({ t, used: false, root: t, typed: t }))
  // compromise supplies dictionary forms, so "selling", "sells" and "sold" are one word.
  const roots = new Map<string, string>()
  for (const s of nlp(low).compute("root").json() as Array<any>) for (const t of s.terms) if (t.root) roots.set(t.normal || t.text, t.root)
  for (const t of toks) t.root = roots.get(t.t) ?? t.t
  const rules: Array<Rule> = [], notes: Array<string> = []
  // Mistyped everyday words ("plts", "solld") go to the nearest word the data uses, unless they look like part of a name.
  const words = vocabWords(v, phrases)
  for (const t of toks) if (t.t.length >= 4 && !/\d/.test(t.t) && !stop.has(t.t) && !words.known.has(t.t) && !words.known.has(singular(t.t)) && !words.known.has(t.root) && !words.names.some((n) => distance(n, t.t, 1) <= 1)) {
    const near = words.index.search(t.t, { fuzzy: 0.25, prefix: false })[0]?.id as string | undefined
    if (near && distance(near, t.t, 2) <= (t.t.length >= 7 ? 2 : 1)) { notes.push(`I read "${t.t}" as "${near}".`); t.t = near; t.root = near }
  }
  const seq = (i: number, words: ReadonlyArray<string>) => words.every((w, k) => toks[i + k] && !toks[i + k]!.used && (toks[i + k]!.t === w || (words.length === 1 && toks[i + k]!.root === w) || singular(toks[i + k]!.t) === singular(w)))
  const use = (i: number, n: number) => { for (let k = 0; k < n; k++) toks[i + k]!.used = true }
  let type: string | undefined, role: { property: string; at: number } | undefined, before: { property: string; at: number } | undefined
  const nouns: Array<{ name: string; at: number }> = []

  // Phrases that a reading guide teaches, longest first.
  for (const p of phrases.flatMap((p) => p.say.map((s) => ({ ...p, words: s.split(" ") }))).sort((a, b) => b.words.length - a.words.length))
    for (let i = 0; i < toks.length; i++) if (seq(i, p.words)) {
      if (p.type && v.types.has(p.type)) type ??= p.type
      if (p.property && p.type) { role = { property: p.property, at: i }; if (p.words.length === 1) nouns.push({ name: p.property, at: i }) }
      else if (p.property) nouns.push({ name: p.property, at: i })
      if (p.before) before = { property: p.before, at: i }
      if (p.quality) rules.push({ field: "quality", operator: "=", value: p.quality })
      use(i, p.words.length)
    }

  if (before && /\bwho\b/.test(low.split(/\s+/).slice(0, before.at).join(" "))) nouns.push({ name: before.property, at: 0 })

  // Numbered things: "survey 268", "268 survey number", "plot no 23".
  const props = new Map([...v.types.values()].flatMap((t) => [...t.props.values()].map((p) => [p.name, p] as const)))
  const negAt = (i: number) => toks.slice(Math.max(0, i - 4), i).some((x) => /^(without|except|excluding|exclude|not|no|minus|ignore|skip|omit)$/.test(x.t))
  const valueOf = (p: string) => new Set([...v.types.values()].flatMap((t) => [...(t.props.get(p)?.values.keys() ?? [])]))
  for (let i = 0; i < toks.length; i++) if (/^\d[\w/-]*$/.test(toks[i]!.t) && !toks[i]!.used) { let missing = ""; for (const p of props.values()) {
    if (p.kind !== "name" || (/^(19|20)\d\d$/.test(toks[i]!.t) && /^(in|during|after|since|before|from|between|and|to)$/.test(toks[i - 1]?.t ?? ""))) continue
    const last = p.name.split("-").pop()!, near = [i - 3, i - 2, i - 1, i + 1, i + 2].find((k) => toks[k] && (singular(toks[k]!.t) === last || singular(toks[k]!.t) === p.name) && Math.abs(k - i) <= 3)
      ?? (nouns.some((n) => n.name === p.name && Math.abs(n.at - i) <= 3) ? i : undefined)
    if (near === undefined) continue
    const hit = [...valueOf(p.name)].find((x) => x.toLowerCase().endsWith("-" + toks[i]!.t.replace(/\//g, "-")))
    if (!hit) { missing ||= `No ${readable(p.name)} ${toks[i]!.t} appears in the files.`; continue }
    const neg = negAt(Math.min(i, near)); const multi = [...v.types.values()].some((t) => t.props.get(p.name)?.multi)
    rules.push({ field: p.name, operator: neg ? (multi ? "other" : "!=") : "=", value: hit })
    use(i, 1); toks[near]!.used = true; const drop = nouns.findIndex((n) => n.name === p.name); if (drop >= 0) nouns.splice(drop, 1)
    for (const k of [near - 1, near + 1, i + 1]) if (toks[k] && /^(no|nos|number|numbers)$/.test(toks[k]!.t)) toks[k]!.used = true
    break
  } if (missing && !toks[i]!.used) notes.push(missing) }

  // Names, allowing for spelling. Every known spelling counts, and leads to the main one.
  const known = new Map<string, Set<string>>()
  for (const t of v.types.values()) for (const p of t.props.values()) if (p.kind === "name") for (const x of p.values.keys()) known.set(x, (known.get(x) ?? new Set()).add(p.name))
  const spell = [...known.keys()].map((n) => [n, n] as const).concat([...aliases].filter(([, m]) => known.has(m)))
  const vocabWord = (w: string) => stop.has(w) || v.types.has(singular(w)) || props.has(singular(w)) || [...v.types.values()].some((t) => t.qualities.has(w))
  for (let n = 5; n >= 1; n--) for (let i = 0; i + n <= toks.length; i++) {
    const span = toks.slice(i, i + n)
    if (span.some((x) => x.used) || span.some((x) => stop.has(x.t)) || (n === 1 && vocabWord(span[0]!.t))) continue
    const c = core(span.map((x) => x.t).join("")); if (c.length < 4 || /^\d+$/.test(c)) continue
    const hits = new Map<string, number>()
    for (const [s, main] of spell) {
      const words = s.split("-"), full = core(s), short = core(words.filter((w) => w.length > 1).join("")), tail = core(words.filter((w) => w.length > 1).slice(1).join(""))
      const d = Math.min(...[full, short, tail].filter((x) => x.length >= 4).map((x) => distance(x, c, 2)), 9)
      const score = d <= (c.length >= 9 ? 2 : c.length >= 6 ? 1 : 0) ? d : n === 1 && c.length >= 5 && words.some((w) => core(w) === c) ? 1.5 : n > 1 && c.length >= 7 && full.includes(c) ? 1.2 : 9
      if (score < 9) hits.set(main, Math.min(score, hits.get(main) ?? 9))
    }
    const told = memory["name:" + c]; if (told && known.has(told)) { hits.clear(); hits.set(told, 0) }
    if (!hits.size) continue
    const best = Math.min(...hits.values()), top = [...hits].filter(([, s]) => s === best).map(([h]) => h), key = "name:" + c
    let who = memory[key] && known.has(memory[key]!) ? memory[key]! : top[0]!
    if (top.length > 1 && !memory[key]) return { kind: "clarify", ask: `Which "${span.map((x) => x.t).join(" ")}" do you mean?`, choices: top.slice(0, 8).map((x) => ({ label: readable(x), key, value: x })) }
    const roles = [...known.get(who)!], neg = negAt(i)
    let r = role && roles.includes(role.property) && role.at <= i ? role.property : before && i < before.at ? (roles.includes(before.property) ? before.property : undefined) : undefined
    const wanted = role && role.at <= i ? role.property : before && i < before.at ? before.property : undefined
    if (!r && wanted) return { kind: "unknown", why: `${readable(who)} appears in the files as ${roles.map(readable).join(" and ")}, but never as ${readable(wanted)}.` }
    if (!r) { const rk = `role:${who}`; const cand = roles.filter((x) => !type || v.types.get(type)?.props.get(x)?.values.has(who)); r = memory[rk] ?? nouns.find((x) => cand.includes(x.name))?.name ?? (cand.length <= 1 ? cand[0] ?? roles[0] : undefined)
      if (!r) return { kind: "clarify", ask: `${readable(who)} appears in more than one role. Which do you mean?`, choices: cand.map((x) => ({ label: `As ${readable(x)}`, key: rk, value: x })) } }
    rules.push({ field: r!, operator: neg ? "!=" : "=", value: who }); use(i, n)
    const di = nouns.findIndex((x) => x.name === r); if (di >= 0) nouns.splice(di, 1)
  }

  // "What did Asha sell?" asks for the object, not for the event.
  if (type && /^\s*(what|whom)\b/.test(low) && !/^\s*what (is|are|was)\b/.test(low) && !nouns.length && !rules.some((r) => r.field === "object") && v.types.get(type)?.props.has("object")) nouns.push({ name: "object", at: 0 })

  // Nouns the data uses: record types, then properties.
  const names = [...new Set([...v.types.keys(), ...props.keys()])].sort((a, b) => b.length - a.length)
  for (const n of names) { const w = n.split("-"); for (let i = 0; i < toks.length; i++) if (seq(i, w)) { nouns.push({ name: n, at: i }); use(i, w.length) } }
  // "area" also reaches "estimated area", when nothing is called just "area".
  toks.forEach((x, i) => { if (x.used || stop.has(x.t)) return; const p = [...props.values()].filter((p) => p.name.endsWith("-" + singular(x.t))).sort((a, b) => b.things - a.things)[0]; if (p) { nouns.push({ name: p.name, at: i }); x.used = true } })
  nouns.sort((a, b) => a.at - b.at)
  const qualities = new Set([...v.types.values()].flatMap((t) => [...t.qualities.keys()]))
  toks.forEach((x, i) => { if (!x.used && qualities.has(x.t)) { rules.push({ field: "quality", operator: negAt(i) ? "!=" : "=", value: x.t }); x.used = true } })
  if (/\b(left|remaining|unsold|for sale|balance)\b/.test(low)) {
    const free = ["available", "unsold", "vacant", "free"].find((q) => qualities.has(q))
    if (!free) return { kind: "unknown", why: "Nothing in the files says which ones are still available. Add a list of everything that was for sale, and I can work out what is left." }
    type = undefined; rules.push({ field: "quality", operator: "=", value: free }); toks.forEach((x) => { if (/^(left|remaining|unsold|balance|sale)$/.test(x.t)) x.used = true })
  }

  // "without plot numbers", "with no buyer", "that have a price"
  const lack: Array<{ name: string; at: number }> = []
  for (const n of [...nouns]) {
    const prev = toks.slice(Math.max(0, n.at - 3), n.at).map((x) => x.t), neg = prev.lastIndexOf("without") >= 0 || prev.includes("missing") || prev.includes("lacking") || (prev.at(-1) === "no" && prev.length > 1)
    if (!neg) continue
    nouns.splice(nouns.indexOf(n), 1)
    if (props.has(n.name)) lack.push(n)
    else notes.push(`${readable(plural(n.name))[0]!.toUpperCase()}${readable(plural(n.name)).slice(1)} are kept as their own kind of record, so they were never part of this total.`)
  }

  const want: Want = /\b(average|mean)\b/.test(low) ? "average" : /\b(highest|largest|biggest|most|maximum|max)\b/.test(low) ? "max" : /\b(lowest|smallest|least|minimum|min)\b/.test(low) ? "min" : /\b(how many|count|number of)\b/.test(low) ? "count" : /\b(total|sum|calculate|compute|how much|add up)\b/.test(low) ? "sum" : "list"
  const numeric = (n: string) => props.get(n)?.kind === "num"
  let of: string | undefined
  if (["sum", "average", "min", "max"].includes(want)) {
    // "total" can be the operation or a column. It is the column only when no other number is named.
    const nums = nouns.filter((n) => numeric(n.name)), others = nums.filter((n) => !stop.has(n.name)); of = (others[0] ?? nums[0])?.name
    if (others.length) for (const n of nums) if (stop.has(n.name)) nouns.splice(nouns.indexOf(n), 1)
  }
  const finds = nouns.filter((n) => n.name !== of && !(numeric(n.name) && want !== "list")).map((n) => n.name)
  let find = finds.find((n) => v.types.has(n)) ?? finds[0]
  if (!find && lack.length) find = lack[0]!.name
  if (!find && type) find = type

  const years = /\b(in|during|after|since|before|from)\s+((?:19|20)\d\d)\b/.exec(low)
  const holds = (t: string, p: string) => p === "quality" ? (v.types.get(t)?.qualities.size ?? 0) > 0 : v.types.get(t)?.props.has(p)
  const need = [...rules.map((r) => r.field), ...lack.map((l) => l.name)]
  if (!find && !years && rules.length && want === "list" && (/\b(exclud\w*|except|only|without|ignor\w*|leave|skip|omit)\b/.test(low) || !toks.some((x) => !x.used && !stop.has(x.t)))) return { kind: "filter", rules }
  if (!find && of) find = [...v.types.values()].filter((t) => t.props.has(of!)).sort((a, b) => b.things.size - a.things.size)[0]?.name
  if (!find && memory["find"] && (v.types.has(memory["find"]) || props.has(memory["find"]))) find = memory["find"]
  const strange = toks.filter((x) => !x.used && !stop.has(x.t)).map((x) => x.typed)
  if (!find && strange.length) return { kind: "unknown", why: `I found nothing about "${strange.join(" ")}" in these files.` }
  if (!find) return { kind: "clarify", ask: "What should I look for?", choices: [...v.types.values()].filter((t) => t.props.size).sort((a, b) => b.things.size - a.things.size).slice(0, 6).map((t) => ({ label: readable(plural(t.name)), key: "find", value: t.name })) }

  // "Sale deeds" is narrower than "deeds", so the narrower kind wins.
  if (type && type !== find && v.types.has(find) && v.types.get(type) && [...v.types.get(type)!.things].every((x) => v.types.get(find!)!.things.has(x))) find = type

  // Decide which records hold the thing asked about.
  let via: string | undefined
  if (type && type !== find && v.types.get(type)?.props.has(find)) via = type
  else if (v.types.has(find) && need.every((p) => holds(find!, p)) && !(v.rel.has(find) && !v.types.get(find)!.props.size && need.length)) via = undefined
  else {
    const c = [...v.types.values()].filter((t) => t.props.has(find!) && need.every((p) => holds(t.name, p))).sort((a, b) => b.things.size - a.things.size)
    via = c[0]?.name
    if (!via && !v.types.has(find)) return { kind: "unknown", why: `I know "${readable(find)}", but no record in the files has it together with ${need.map(readable).join(" and ")}.` }
  }
  for (const l of lack) {
    if (l.name === find) { find = via ?? type ?? [...v.types.values()].filter((t) => t.props.has(l.name)).sort((a, b) => b.things.size - a.things.size)[0]!.name; via = undefined; notes.push(`These ${readable(plural(find))} name no ${readable(l.name)}, so I count the ${readable(plural(find))}. One of them may cover more than one ${readable(l.name)}.`) }
    rules.push({ field: l.name, operator: "lacks", value: "" })
  }
  const base = v.types.get(via ?? find)
  if (years) { const d = [...(base?.props.values() ?? [])].find((p) => p.kind === "date"); if (d) { const y = years[2]!; rules.push({ field: d.name, operator: years[1] === "after" ? ">" : years[1] === "before" ? "<" : years[1] === "since" || years[1] === "from" ? ">=" : "between", value: years[1] === "after" ? `${y}-12-31` : /in|during/.test(years[1]!) ? [`${y}-01-01`, `${y}-12-31`] : `${y}-01-01` }); toks.forEach((x) => { if (x.t === y) x.used = true }) } }
  const cmp = /\b(more than|over|above|greater than|at least|less than|under|below|at most)\s+([\d,.]+)/.exec(low)
  if (cmp) { const p = nouns.find((n) => numeric(n.name))?.name ?? [...(base?.props.values() ?? [])].find((x) => x.kind === "num")?.name; if (p) { rules.push({ field: p, operator: { "at least": ">=", "at most": "<=" }[cmp[1]!] ?? (/less|under|below/.test(cmp[1]!) ? "<" : ">"), value: cmp[2]!.replace(/,/g, "").replace(/\.$/, "") }); of = want === "sum" ? of : of; toks.forEach((x) => { if (x.t === cmp[2]!.replace(/,/g, "") || /^(over|above|under|below|greater)$/.test(x.t)) x.used = true }) } }
  if (["sum", "average", "min", "max"].includes(want) && !of) of = [...(v.types.get(find)?.props.values() ?? []), ...(base?.props.values() ?? [])].find((p) => p.kind === "num")?.name
  // Something measured on a picture has an estimated area, not an area.
  if (of) { const has = (x?: string) => x && (v.types.get(find!)?.props.has(x) || base?.props.has(x)); if (!has(of)) { const est = `estimated-${of}`; if (has(est)) { of = est; notes.push("These figures are estimates, measured on a picture.") } } }
  const skipped = toks.filter((x) => !x.used && !stop.has(x.t)).map((x) => x.typed)
  return { kind: "query", query: { find, ...(via ? { via } : {}), want: of || want === "count" || want === "list" ? want : "count", ...(of ? { of } : {}), where: all(...rules) }, notes, skipped }
}
