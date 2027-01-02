import nlp from "compromise"
import { plural, readable, singular } from "./ace.ts"
import { distance } from "./names.ts"
import { all, type Query, type Rule, type Vocab, type Want } from "./query.ts"
import { extreme, figure, type Found, type Size, sizeRule, sizes } from "./sizes.ts"
import type { Guide } from "./types.ts"

export interface Choice { readonly label: string; readonly key: string; readonly value: string }
export type Reading =
  | { readonly kind: "query"; readonly query: Query; readonly notes: ReadonlyArray<string>; readonly skipped: ReadonlyArray<string> }
  | { readonly kind: "filter"; readonly rules: ReadonlyArray<Rule> }
  | { readonly kind: "clarify"; readonly ask: string; readonly choices: ReadonlyArray<Choice> }
  | { readonly kind: "unknown"; readonly why: string; /** The figure that would settle it. */ readonly need?: { readonly kind: string; readonly prop?: string; readonly list?: boolean } }

const stop = new Set("a an the of in on at by to for from with and or is are was were be been do does did done have has had tell me please show give list find get what which who whom whose how many much number no nos count total sum add up calculate compute all any each every there their its it i we you my our can could would should that this these those as per about then than more less after before since between without except excluding exclude not left only also same average mean highest lowest largest smallest biggest most least maximum minimum portion part details detail records record entries value values up nothing just make made makes been happen happened please pls are from adding added all both only missing lacking numbers nos about altogether just".split(" "))
/** Letters only, with common spelling variants folded together (ksh/x, th/t, dh/d, ph/f, double letters). */
export const core = (s: string) => s.toUpperCase().replace(/[^A-Z0-9]/g, "").replace(/KSH/g, "X").replace(/PH/g, "F").replace(/([TDBGKC])H/g, "$1").replace(/EE/g, "I").replace(/OO/g, "U").replace(/([A-Z])\1/g, "$1")
interface Tok { t: string; used: boolean; root: string; typed: string }

export const interpret = (text: string, v: Vocab, phrases: NonNullable<Guide["phrases"]>, aliases: ReadonlyMap<string, string>, memory: Readonly<Record<string, string>>): Reading => {
  if (!v.types.size) return { kind: "unknown", why: "I have no facts yet. Add a file first, and then ask me again." }
  const cut = sizes(text.toLowerCase().replace(/[’']/g, ""), v), low = cut.text, end = extreme(low)
  const toks: Array<Tok> = low.split(/[^a-z0-9./-]+/).map((t) => t.replace(/^[.\-/]+|[.\-/]+$/g, "")).filter(Boolean).map((t) => ({ t, used: /^qqsize\d+$/.test(t) || (!!end && end.word.split(" ").includes(t)), root: t, typed: t }))
  // compromise supplies dictionary forms, so "selling", "sells" and "sold" are one word.
  const roots = new Map<string, string>()
  for (const s of nlp(low).compute("root").json() as Array<any>) for (const t of s.terms) if (t.root) roots.set(t.normal || t.text, t.root)
  for (const t of toks) t.root = roots.get(t.t) ?? t.t
  const rules: Array<Rule> = [], notes: Array<string> = []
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
      const score = d <= (c.length >= 9 ? 2 : c.length >= 6 ? 1 : 0) ? d : n === 1 && words.some((w) => core(w) === c) ? 1.5 : n > 1 && c.length >= 7 && full.includes(c) ? 1.2 : 9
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

  // "mark X", "grade B": a single letter right after the name of a field.
  toks.forEach((x, i) => { const p = props.get(singular(toks[i - 1]?.t ?? "")); if (x.used || !/^[a-z]$/.test(x.t) || p?.kind !== "name") return; const hit = [...valueOf(p.name)].find((y) => y.toLowerCase() === x.t); if (hit) { rules.push({ field: p.name, operator: negAt(i - 1) ? "!=" : "=", value: hit }); x.used = true; if ([...v.types.values()].some((t) => t.props.has(p.name) && t.things.size) && !v.types.has(p.name)) toks[i - 1]!.used = true } })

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
    if (!free) {
      const kind = nouns.find((n) => v.types.has(n.name))?.name, many = kind ? readable(plural(kind)) : "ones", prop = nouns.find((n) => props.get(n.name)?.kind === "num")?.name ?? (/\b(area|size|extent)\b/.test(low) ? "area" : undefined)
      return { kind: "unknown", why: `Your files don't say which ${many} are still for sale, so I can't work out what is left. I need a list of all the ${many} that says which are available${prop ? `, with the ${readable(prop)} of each` : ""}.`, need: { kind: kind ?? "", ...(prop ? { prop } : {}), list: true } }
    }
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

  const want: Want = end ? end.want : /\b(average|mean)\b/.test(low) ? "average" : /\b(highest|largest|biggest|most|maximum|max)\b/.test(low) ? "max" : /\b(lowest|smallest|least|minimum|min)\b/.test(low) ? "min" : /\b(how many|count|number of)\b/.test(low) ? "count" : /\b(total|sum|calculate|compute|how much|add(?:ing|ed)? up|add|adding)\b/.test(low) ? "sum" : "list"
  const numeric = (n: string) => props.get(n)?.kind === "num"
  // "How much did they spend" asks for the amount of money, whatever the files call it.
  toks.forEach((x, i) => { if (x.used || !/^(spend|spends|spent|cost|costs|paid|pay|pays|worth|money|amount|price|value)$/.test(x.t) || nouns.some((n) => numeric(n.name))) return; const p = [...props.values()].filter((p) => p.kind === "num" && [...p.units].some((u) => /^[A-Z]{3}$/.test(u))).sort((a, b) => b.things - a.things)[0]; if (p) { nouns.push({ name: p.name, at: i }); x.used = true; notes.push(`I took "${x.typed}" to mean the ${readable(p.name)}.`) } })
  let of: string | undefined
  if (["sum", "average", "min", "max"].includes(want)) {
    // "total" can be the operation or a column. It is the column only when no other number is named.
    const nums = nouns.filter((n) => numeric(n.name)), others = nums.filter((n) => !stop.has(n.name)); of = (others[0] ?? nums[0])?.name
    if (others.length) for (const n of nums) if (stop.has(n.name)) nouns.splice(nouns.indexOf(n), 1)
  }
  // "40 ft wide", "over 2000 rupees", "the widest": the word and the unit decide which figure is meant.
  const sizable = (() => {
    const has = (t?: string) => !!t && [...(v.types.get(t)?.props.values() ?? [])].some((p) => p.kind === "num"), by = nouns.filter((n) => !v.types.has(n.name) && !numeric(n.name)).flatMap((n) => [...v.types.values()].filter((t) => t.props.has(n.name)).map((t) => t.name))
    const said = [type, ...nouns.map((n) => n.name), ...by].filter(has) as Array<string>, named = nouns.some((n) => v.types.has(n.name)) ? said : [...said, memory["find"]].filter(has) as Array<string>
    return [...new Set(named.length ? named : nouns.some((n) => v.types.has(n.name)) ? nouns.filter((n) => v.types.has(n.name)).map((n) => n.name) : [...v.types.keys()].filter(has))]
  })()
  const settle = (s: Pick<Size, "said" | "dim" | "unit"> & Partial<Size>, named?: string): { t: string; got: Found } | undefined => { const tried = sizable.map((t) => ({ t, got: figure(s, v.types.get(t)!, named, memory) })); return tried.find((x) => "prop" in x.got && typeof x.got.prop === "object") ?? tried.find((x) => "ask" in x.got) ?? tried[0] }
  const unsettled = (x: { t: string; got: Found } | undefined): Reading | undefined => !x ? { kind: "unknown", why: "I have no figures to compare yet." } : "ask" in x.got ? { kind: "clarify", ask: x.got.ask, choices: x.got.among.map((p) => ({ label: readable(p.name), key: (x.got as { key: string }).key, value: p.name })) } : "missing" in x.got ? { kind: "unknown", why: x.got.missing, need: { kind: x.t, ...(x.got.prop ? { prop: x.got.prop } : {}) } } : undefined
  let sizedType: string | undefined
  for (const [k, s] of cut.sizes.entries()) {
    const at = toks.findIndex((x) => x.t === `qqsize${k}`), after = toks[at + 1], noun = nouns.filter((n) => numeric(n.name) && (n.at < at && at - n.at <= 3 || n.at === at + 1) && (n.name !== of || Math.abs(n.at - at) === 1)).sort((a, b) => Math.abs(a.at - at) - Math.abs(b.at - at))[0]
    if (after && !s.unit && s.op !== "=" && !noun) {
      if (nouns.some((n) => n.at === at + 1)) return { kind: "unknown", why: `I can't yet pick records by how many ${after.t} they have.` }
      if (!after.used && !stop.has(after.t)) return { kind: "unknown", why: `I don't know what "${s.said} ${after.typed}" measures in these files.` }
    }
    const x = settle(s, noun?.name), bad = unsettled(x); if (bad) return bad
    const g = x!.got as { prop: { name: string }; note?: string }; rules.push(sizeRule(s, v.types.get(x!.t)!.props.get(g.prop.name)!, negAt(at))); if (g.note) notes.push(g.note); sizedType ??= x!.t
    if (noun && noun.name !== of) nouns.splice(nouns.indexOf(noun), 1)
  }
  if (end && !of) { const x = settle({ dim: end.dim, said: end.word }), bad = unsettled(x); if (bad) return bad; of = (x!.got as { prop: { name: string } }).prop.name; sizedType ??= x!.t }
  const finds = nouns.filter((n) => n.name !== of && !(numeric(n.name) && want !== "list")).map((n) => n.name)
  let find = finds.find((n) => v.types.has(n)) ?? finds[0]
  if (!find && lack.length) find = lack[0]!.name
  if (!find && type) find = type
  if (!find && sizedType && !/\b(exclud\w*|except|without|ignor\w*|skip|omit)\b/.test(low)) find = memory["find"] && v.types.has(memory["find"]) ? memory["find"] : sizedType

  const months = "january|february|march|april|may|june|july|august|september|october|november|december", month = new RegExp(`\\b(?:in|during|for|of) (${months})(?: ((?:19|20)\\d\\d))?\\b`).exec(low)
  const years = month ? null : /\b(in|during|after|since|before|from)\s+((?:19|20)\d\d)\b/.exec(low)
  const holds = (t: string, p: string) => p === "quality" ? (v.types.get(t)?.qualities.size ?? 0) > 0 : v.types.get(t)?.props.has(p)
  const need = [...rules.map((r) => r.field), ...lack.map((l) => l.name)]
  if (!find && !years && !month && rules.length && want === "list" && (/\b(exclud\w*|except|only|without|ignor\w*|leave|skip|omit)\b/.test(low) || !toks.some((x) => !x.used && !stop.has(x.t)))) return { kind: "filter", rules }
  if (!find && of) find = [...v.types.values()].filter((t) => t.props.has(of!)).sort((a, b) => b.things.size - a.things.size)[0]?.name
  if (!find && memory["find"] && (v.types.has(memory["find"]) || props.has(memory["find"]))) find = memory["find"]
  const strange = toks.filter((x) => !x.used && !stop.has(x.t)).map((x) => x.typed)
  if (!find && strange.length) return { kind: "unknown", why: `I have no facts about "${strange.join(" ")}".` }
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
  if (month) {
    // Without a year, a month means every year the files cover.
    const d = [...(base?.props.values() ?? [])].find((p) => p.kind === "date"), m = String(months.split("|").indexOf(month[1]!) + 1).padStart(2, "0")
    if (d) { const ys = month[2] ? [month[2]] : [...new Set([...d.values.keys()].filter((x) => x.slice(6, 8) === m).map((x) => x.slice(1, 5)))].sort(), span = (y: string): Rule => ({ field: d.name, operator: "between", value: [`${y}-${m}-01`, `${y}-${m}-31`] }); rules.push(...(ys.length > 1 ? [all(...ys.map(span))].map((g) => ({ ...g, combinator: "or" }) as unknown as Rule) : [span(ys[0] ?? "0000")])); toks.forEach((x) => { if (x.t === month[1] || x.t === month[2]) x.used = true }) }
  }
  if (["sum", "average", "min", "max"].includes(want) && !of) of = [...(v.types.get(find)?.props.values() ?? []), ...(base?.props.values() ?? [])].find((p) => p.kind === "num")?.name
  // Something measured on a picture has an estimated area, not an area.
  if (of) { const has = (x?: string) => x && (v.types.get(find!)?.props.has(x) || base?.props.has(x)); if (!has(of)) { const est = `estimated-${of}`; if (has(est)) { of = est; notes.push("These figures are estimates, measured on a picture.") } } }
  const skipped = toks.filter((x) => !x.used && !stop.has(x.t)).map((x) => x.typed)
  return { kind: "query", query: { find, ...(via ? { via } : {}), want: of || want === "count" || want === "list" ? want : "count", ...(of ? { of } : {}), where: all(...rules) }, notes, skipped }
}
