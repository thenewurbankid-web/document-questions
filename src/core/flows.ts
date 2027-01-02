import { plural, properName, readable, singular } from "./ace.ts"
import { type Option, matcher } from "./fuzzy.ts"
import { core, interpret } from "./interpret.ts"
import { distance } from "./names.ts"
import { factFrom, type Project } from "./project.ts"
import { plain, told as listed, understood, value as shown } from "./english.ts"
import { ruleAce, ruleSaid } from "./ruling.ts"
import { isQuestion, told } from "./telling.ts"
import { all, amount, convert, fmt, isGroup, mainUnit, plan, type Query, type Rule, type Vocab } from "./query.ts"
import { mainTypes, nextFilters, type Suggestion } from "./suggest.ts"
import { tidy } from "./tidy.ts"
import type { Doc, Fact, Src } from "./types.ts"
import { factAce, noun } from "./ace.ts"
import { areaAce, areaIn, areasOf, type Need, needFor, type NeedPart, partChoices, workOut, type Worked } from "./needs.ts"

/**
 * The chat without a model: a fixed menu of flows. Each flow asks for what it needs, one choice at a time,
 * and every choice comes from the loaded facts. Nothing outside the menu is attempted.
 */
export type FlowId = "count" | "total" | "list" | "lookup" | "compare" | "gaps" | "edit" | "group" | "find" | "tag" | "tell" | "rule" | "open" | "need"
export const menu: ReadonlyArray<{ readonly id: FlowId; readonly label: string; readonly hint: string }> = [
  // The first four are shown at once, the rest after "More".
  { id: "find", label: "Search the files", hint: "Where something is written" },
  { id: "count", label: "Count", hint: "How many records match" },
  { id: "list", label: "List or find", hint: "Show the records that match" },
  { id: "edit", label: "Add or fix a fact", hint: "You say it, I save it after your yes" },
  { id: "total", label: "Total", hint: "Add up, average, largest or smallest" },
  { id: "lookup", label: "Look up one record", hint: "Everything known about one thing" },
  { id: "compare", label: "Compare two", hint: "Two records or two names side by side" },
  { id: "group", label: "Group", hint: "Counts and totals for each name or year" },
  { id: "gaps", label: "Gaps and doubts", hint: "What is missing or uncertain" },
  { id: "tag", label: "Tag part of a file", hint: "Mark a region and add its facts" },
  { id: "rule", label: "Teach me a rule", hint: "Such as: orders with no date are incomplete" }
]
export type Slots = Readonly<Record<string, any>>
export interface Context { readonly v: Vocab; readonly project: Project; readonly memory: Readonly<Record<string, string>>; readonly standing: ReadonlyArray<Rule>; readonly suggest: (t: string, n?: number) => ReadonlyArray<Suggestion>; readonly docs?: ReadonlyArray<Doc>; /** The file the person is looking at. */ readonly here?: Src; /** Areas worked out from other areas, such as roads. */ readonly needs?: ReadonlyArray<Need> }
/** A file shown with a question, open for tagging, with the tag's name, kind and fact filled in. */
export type Shown = Src & { readonly tag: true; readonly need: { readonly name: string; readonly kind: string; readonly fact: string } }
export interface Ask { readonly slot: string; readonly text: string; readonly options: ReadonlyArray<Option>; readonly free?: boolean; readonly say?: ReadonlyArray<string>; readonly file?: Shown; /** The answer is kept under this key, so it is asked only once. */ readonly keep?: string }
export type Action =
  | { readonly do: "query"; readonly query: Query }
  | { readonly do: "record"; readonly thing: string; readonly asked?: string }
  | { readonly do: "compare"; readonly field: string; readonly a: string; readonly b: string }
  | { readonly do: "doubts" }
  | { readonly do: "save"; readonly facts: ReadonlyArray<Fact>; readonly replaces: ReadonlyArray<string>; /** Where the conversation goes on once it is saved. */ readonly then?: { readonly flow: FlowId; readonly slots: Slots }; readonly remember?: readonly [string, string] }
  | { readonly do: "worked"; readonly worked: Worked }
  | { readonly do: "group"; readonly query: Query; readonly by: string }
  | { readonly do: "search"; readonly text: string }
  | { readonly do: "file"; readonly src: Src; readonly tag: boolean }
  | { readonly do: "panel"; readonly panel: Panel }
  | { readonly do: "rule"; readonly text: string; readonly type: string; readonly then: string; readonly learn?: Learn; readonly rules?: ReadonlyArray<Rule> }
  | { readonly do: "nothing" }
/** A question that waits until the person has said what one of its words means. */
export interface Learn { readonly text: string; readonly query: Query; readonly not?: boolean }
export type Panel = "facts" | "table" | "suggested" | "doubts" | "files" | "history"
export type Step = { readonly ask: Ask } | { readonly say: ReadonlyArray<string>; readonly action: Action }

const NONE = "__none", o = (label: string, value: unknown, hint?: string): Option => hint ? { label, value, hint } : { label, value }
const cap = (s: string) => s[0]!.toUpperCase() + s.slice(1)
const subjects = (v: Vocab): Array<Option> => {
  const types = mainTypes(v), out = types.map((t) => o(cap(readable(plural(t.name))), { find: t.name }, `${t.things.size}`))
  for (const t of types) for (const p of t.props.values()) if (p.kind === "name" && p.values.size > 1) out.push(o(`${cap(readable(plural(p.name)))} in ${readable(plural(t.name))}`, { find: p.name, via: t.name }, `${p.values.size}`))
  return out
}
const filters = (v: Vocab, base: string): Array<Option> => {
  const t = v.types.get(base); if (!t) return []
  const out: Array<Option> = []
  for (const [q, n] of t.qualities) out.push(o(`are ${q}`, { field: "quality", operator: "=", value: q }, `${n}`))
  for (const p of t.props.values()) {
    if (p.kind === "name") for (const [x, n] of [...p.values].sort((a, b) => b[1] - a[1])) out.push(o(`${readable(p.name)}: ${readable(x)}`, { field: p.name, operator: "=", value: x }, `${n}`))
    if (p.kind === "date") for (const y of [...new Set([...p.values.keys()].map((d) => d.slice(1, 5)))].sort()) out.push(o(`${readable(p.name)}: in ${y}`, { field: p.name, operator: "between", value: [`${y}-01-01`, `${y}-12-31`] }))
    if (p.things < t.things.size) out.push(o(`no ${readable(p.name)}`, { field: p.name, operator: "lacks", value: "" }, `${t.things.size - p.things}`))
  }
  return out
}
const things = (v: Vocab): Array<Option> => { const seen = new Set<string>(), out: Array<Option> = []; for (const t of [...mainTypes(v), ...v.types.values()]) for (const x of t.things) if (!seen.has(x)) { seen.add(x); out.push(o(readable(x), x, readable(t.name))) } return out }

/** Before counting by a name: which spellings are in, and which similar names are not. */
const words = (n: string) => n.toLowerCase().split("-").filter((w) => w.length > 2)
export const spellings = (main: string, field: string, ctx: Context) => {
  const included = [...ctx.project.alias].filter(([, m]) => m === main).map(([a]) => a)
  const asked = ctx.project.doubts.filter((d) => d.kind === "same" && (d.a === main || d.b === main)).map((d) => (d.a === main ? d.b! : d.a!))
  const mine = words(main), others = new Set<string>()
  for (const t of ctx.v.types.values()) for (const x of t.props.get(field)?.values.keys() ?? []) if (x !== main && !included.includes(x) && !/\d/.test(x)) {
    const w = words(x), shared = mine.filter((a) => w.some((b) => distance(a, b, 1) <= (Math.min(a.length, b.length) > 4 ? 1 : 0))).length
    if (shared >= 2) others.add(x)
  }
  return { included, similar: [...new Set([...asked, ...others])].slice(0, 5) }
}
const checkNames = (q: Query, ctx: Context): Ask | null => {
  for (const r of q.where.rules) {
    if (isGroup(r) || r.operator === "lacks" || r.operator === "has" || typeof r.value !== "string" || !/^[A-Z]/.test(r.value) || /\d/.test(r.value) || ctx.memory[`spell:${r.value}`]) continue
    const s = spellings(r.value, r.field, ctx); if (!s.included.length && !s.similar.length) continue
    const n = s.included.length + 1
    return { slot: `spell:${r.value}`, text: s.included.length ? `I found ${n} spellings of ${readable(r.value)}: ${[r.value, ...s.included].map(readable).join("; ")}. Are they all the same?` : `I'll count only ${readable(r.value)}. Is that right?`,
      say: s.similar.length ? [`These look similar, but I left them out: ${s.similar.map(readable).join("; ")}.`] : [],
      options: [o(s.included.length ? n === 2 ? "Yes, both are the same" : `Yes, all ${n} are the same` : "Yes, only that one", "yes"), ...s.similar.map((x) => o(`Also include ${readable(x)}`, { include: x, main: r.value })), ...s.included.map((x) => o(`Leave out ${readable(x)}`, { leave: x, main: r.value, group: [r.value, ...s.included] }))] }
  }
  return null
}
export const withStanding = (q: Query, ctx: Context): Query => {
  const t = ctx.v.types.get(q.via ?? q.find), extra = ctx.standing.filter((s) => (s.field === "quality" ? t?.qualities.size : t?.props.has(s.field)) && !q.where.rules.some((r) => !isGroup(r) && r.field === s.field && r.value === s.value))
  return extra.length ? { ...q, where: { ...q.where, rules: [...q.where.rules, ...extra] } } : q
}
const lead = (q: Query, ctx: Context, notes: ReadonlyArray<string> = []) => [...notes, `You want to ${q.want === "list" ? "see" : "know"} ${understood(q)}. I'll ${plan(q, ctx.v).join(", then ")}.`]

const queryStep = (s: Slots, want: Query["want"], ctx: Context, of?: string): Step => {
  const base = s.find as { find: string; via?: string }, rules: ReadonlyArray<Rule> = s.rules ?? []
  // A name may have gained a new main spelling since it was picked.
  const fixed = rules.map((r) => (typeof r.value === "string" && ctx.project.alias.has(r.value) ? { ...r, value: ctx.project.alias.get(r.value)! } : r))
  const q = withStanding({ ...base, want, ...(of ? { of } : {}), where: all(...fixed) }, ctx)
  if (!s.ready) {
    const have = new Set(fixed.map((r) => r.field + JSON.stringify(r.value))), list = filters(ctx.v, base.via ?? base.find).filter((x) => !have.has((x.value as Rule).field + JSON.stringify((x.value as Rule).value)))
    const first = nextFilters(ctx.v, q, [], 6).map((n) => o(n.label, n.rule, `${n.n}`)), seen = new Set(first.map((f) => f.label))
    return { ask: { slot: "filter", text: fixed.length ? `So far I have ${understood(q)}. Do you want to narrow it further?` : "Do you want to narrow it down? Pick one, or type a name, number or year.", options: [o(fixed.length ? "No, answer now" : "No filter, use all", NONE), ...first, ...list.filter((x) => !seen.has(x.label))] } }
  }
  const c = checkNames(q, ctx); if (c) return { ask: c }
  return { say: lead(q, ctx, s.notes), action: { do: "query", query: q } }
}

export const next = (flow: FlowId, s: Slots, ctx: Context): Step => {
  const { v } = ctx
  switch (flow) {
    case "count": case "list":
      if (!s.find) return { ask: { slot: "find", text: flow === "count" ? "What would you like me to count?" : "What would you like to see?", options: subjects(v) } }
      return queryStep(s, flow, ctx)
    case "total": {
      if (!s.of) { const opts = mainTypes(v).flatMap((t) => [...t.props.values()].filter((p) => p.kind === "num").map((p) => o(`${cap(readable(p.name))} of ${readable(plural(t.name))}`, { of: p.name, find: t.name }, `${p.things}`))); return { ask: { slot: "of", text: opts.length ? "Which number?" : "No numbers were read from these files yet.", options: opts } } }
      if (!s.want) return { ask: { slot: "want", text: `What should I do with the ${readable(s.of.of)}?`, options: [o("Add them up", "sum"), o("Average", "average"), o("Largest", "max"), o("Smallest", "min")] } }
      return queryStep({ ...s, find: s.find ?? { find: s.of.find } }, s.want, ctx, s.of.of)
    }
    case "lookup":
      if (!s.thing) return { ask: { slot: "thing", text: "Which record or name? Type part of it.", options: things(v) } }
      return { say: [...(s.notes ?? []), `${s.notes?.length ? "Here is the rest of what" : "Here is everything"} I know about ${readable(s.thing)}.`], action: { do: "record", thing: s.thing, ...(s.asked ? { asked: s.asked } : {}) } }
    case "compare": {
      if (!s.field) return { ask: { slot: "field", text: s.fields ? `Compare ${readable(s.a)} and ${readable(s.b)} as what?` : "What do you want to compare?", options: s.fields ?? [...mainTypes(v).map((t) => o(`Two ${readable(plural(t.name))}`, `type:${t.name}`)), ...mainTypes(v).flatMap((t) => [...t.props.values()].filter((p) => p.kind === "name" && p.values.size > 1).map((p) => o(`Two ${readable(plural(p.name))} in ${readable(plural(t.name))}`, `${t.name}:${p.name}`)))] } }
      const [t, p] = (s.field as string).split(":") as [string, string], opts = t === "type" ? [...(v.types.get(p)?.things ?? [])].map((x) => o(readable(x), x)) : [...(v.types.get(t)?.props.get(p)?.values ?? [])].sort((a, b) => b[1] - a[1]).map(([x, n]) => o(readable(x), x, `${n}`))
      if (!s.a) return { ask: { slot: "a", text: "The first one?", options: opts } }
      if (!s.b) return { ask: { slot: "b", text: `Compare ${readable(s.a)} with?`, options: opts.filter((x) => x.value !== s.a) } }
      if (t !== "type") for (const x of [s.a, s.b]) { const c = checkNames({ find: t, want: "list", where: all({ field: p, operator: "=", value: x }) }, ctx); if (c) return { ask: c } }
      return { say: [t === "type" ? `Here are ${readable(s.a)} and ${readable(s.b)} side by side.` : `To compare ${readable(s.a)} with ${readable(s.b)}, I'll take the ${readable(plural(t))} of each, count them and add up their numbers.`], action: { do: "compare", field: s.field, a: s.a, b: s.b } }
    }
    case "gaps": {
      if (!s.pick) {
        const opts: Array<Option> = ctx.project.doubts.length ? [o("Questions from reading the files", "doubts", `${ctx.project.doubts.length}`)] : []
        for (const t of mainTypes(v)) for (const p of t.props.values()) { const n = t.things.size - p.things; if (n > 0 && p.things > t.things.size * 0.2) opts.push(o(`${cap(readable(plural(t.name)))} with no ${readable(p.name)}`, { find: t.name, field: p.name }, `${n}`)) }
        return { ask: { slot: "pick", text: opts.length ? "Which gap or doubt?" : "I found no gaps and have no questions.", options: opts } }
      }
      if (s.pick === "doubts") return { say: ["These are the things I wasn't sure about. You can settle each one."], action: { do: "doubts" } }
      return queryStep({ find: { find: s.pick.find }, rules: [{ field: s.pick.field, operator: "lacks", value: "" }], ready: true }, "list", { ...ctx, standing: [] })
    }
    case "edit": {
      if (!s.thing) return { ask: { slot: "thing", text: "Which record is the fact about? Pick one, or type a new name.", options: things(v), free: true } }
      const own = v.byThing.get(s.thing) ?? [], ty = own.filter((t) => t[1] === "type").map((t) => t[2])
      if (!s.property) return { ask: { slot: "property", text: `Which fact about ${readable(s.thing)}?`, free: true, options: [...new Set([...(own.length ? [] : ["type"]), ...ty.flatMap((t) => [...(v.types.get(t)?.props.keys() ?? [])]), ...own.map((t) => t[1])])].filter((p) => p !== "quality").map((p) => o(readable(p), p, own.filter((t) => t[1] === p).map((t) => readable(t[2])).slice(0, 2).join(", ") || "not known")) } }
      const old = own.filter((t) => t[1] === s.property)
      if (!s.value) { const vals = [...v.types.values()].flatMap((t) => [...(t.props.get(s.property)?.values.keys() ?? [])]).filter((x) => /^[A-Z]/.test(x)); return { ask: { slot: "value", text: old.length ? `Now it says ${old.map((t) => readable(t[2])).join(", ")}. What should it say?` : `What is the ${readable(s.property)} of ${readable(s.thing)}?`, options: (s.property === "type" ? [...v.types.keys()] : [...new Set(vals)]).map((x) => o(readable(x), x)), free: true } } }
      const fact = factFrom(s.thing, s.property, s.value, [])
      if (old.length && !s.mode) return { ask: { slot: "mode", text: `Replace ${old.map((t) => readable(t[2])).join(", ")}, or keep it and add this one?`, options: [o("Replace it", "replace"), o("Keep both", "add")] } }
      if (!s.save) return { ask: { slot: "save", text: `${plain(factAce(fact))} ${s.mode === "replace" ? "Shall I save that in place of the old fact?" : "Shall I save that?"}`, options: [o("Yes, save it", "yes"), o("No", "no")] } }
      return { say: [], action: { do: "save", facts: [fact], replaces: s.mode === "replace" ? [...new Set(old.flatMap((t) => t[3]))].map((i) => ctx.project.sentences[i]!.text).filter((t) => t.includes(` ${s.property} of `)) : [] } }
    }
    case "tell": {
      const facts = s.facts as ReadonlyArray<Fact>, against = s.against as ReadonlyArray<Fact>
      if (!s.save) return { ask: { slot: "save", say: ["This is what I would save:", ...listed(facts)], text: against.length ? `Until now the files said: ${against.map((f) => plain(factAce(f))).join(" ")} Shall I replace that?` : "Shall I save it?", options: [o(against.length ? "Yes, replace it" : "Yes, save it", "yes"), ...(against.length ? [o("Keep both", "both")] : []), o("No", "no"), ...(s.asked ? [o("It was a question", "question")] : [])] } }
      return { say: [], action: { do: "save", facts, replaces: s.save === "yes" ? against.map(factAce) : [] } }
    }
    case "find":
      if (!s.text) return { ask: { slot: "text", text: "What should I look for?", options: [], free: true } }
      return { say: [], action: { do: "search", text: s.text } }
    case "open": return { say: [], action: s.panel ? { do: "panel", panel: s.panel } : { do: "file", src: s.src, tag: false } }
    case "tag": {
      if (!s.src) { const docs = ctx.docs ?? []; if (docs.length === 1) return { say: [], action: { do: "file", src: { doc: docs[0]!.id, page: 0, words: [] }, tag: true } }; return { ask: { slot: "src", text: docs.length ? "In which file?" : "There are no files yet. Add one first.", options: docs.map((d) => o(d.name, { doc: d.id, page: 0, words: [] })) } } }
      return { say: [], action: { do: "file", src: s.src, tag: true } }
    }
    case "group": {
      if (!s.by) return { ask: { slot: "by", text: "What should I group, and by what?", options: mainTypes(v).flatMap((t) => groupable(v, t.name).map((p) => o(`${cap(readable(plural(t.name)))} by ${readable(p)}`, { find: t.name, by: p }))) } }
      const q: Query = withStanding({ find: s.by.find, want: s.want ?? "count", ...(s.of ? { of: s.of } : {}), where: all(...(s.rules ?? [])) }, ctx)
      return { say: [...(s.notes ?? []), `Here are the ${readable(plural(q.find))} by ${readable(s.by.by)}.`], action: { do: "group", query: q, by: s.by.by } }
    }
    case "need": return needStep(s, ctx)
    case "rule": {
      const find = s.find?.find as string | undefined, rules: ReadonlyArray<Rule> = s.rules ?? []
      if (!find) return { ask: { slot: "find", say: s.when ? [`I couldn't tell which records "${s.when}" means, so please help me pick them.`] : ["A rule says something about every record that matches."], text: "Which records is the rule about?", options: mainTypes(v).map((t) => o(cap(readable(plural(t.name))), { find: t.name }, `${t.things.size}`)) } }
      if (!s.ready) { const have = new Set(rules.map((r) => r.field + JSON.stringify(r.value))), list = filters(v, find).filter((x) => { const r = x.value as Rule; return !have.has(r.field + JSON.stringify(r.value)) && r.operator !== "between" }); return { ask: { slot: "filter", ...(s.learn ? { free: true } : {}), text: s.learn ? `How do I tell if ${/^[aeiou]/.test(find) ? "an" : "a"} ${readable(find)} is ${readable(s.then)}? Pick one, or say it in your own words.` : rules.length ? "Anything else they must match?" : `Which ${readable(plural(find))}? Pick what they have in common, or type part of it.`, options: [...(rules.length ? [o("No, that is all", NONE)] : []), ...list] } } }
      if (!s.then) return { ask: { slot: "then", text: `What are these ${readable(plural(find))}? Pick a word, or type your own.`, options: [...(v.types.get(find)?.qualities.keys() ?? [])].map((q) => o(readable(q), q)), free: true } }
      const r = ruleAce(find, rules, s.then, v)
      return "cannot" in r ? { say: [`I can't keep a rule that depends on "${r.cannot}" yet. Rules can use names, numbers over or under a figure, what something is, and what is missing.`], action: { do: "nothing" } } : { say: [], action: { do: "rule", text: r.text, type: find, then: s.then, ...(s.learn ? { learn: s.learn, rules } : {}) } }
    }
  }
}

/**
 * An area no file states, worked out from ones they do. It asks for one missing thing at a time: the whole first,
 * then which records are the parts, then the others. A file is shown with the question so the person can tag the answer.
 */
const needStep = (slots: Slots, ctx: Context): Step => {
  const need = ctx.needs?.find((n) => n.name === slots.need), { v } = ctx
  if (!need) return { say: ["I don't know how to work that out."], action: { do: "nothing" } }
  let s = slots
  for (const k of ["whole", "others"]) if (s[k]?.file) s = { ...s, file: s[k].file, [k]: undefined }
  const key = (k: string) => `need:${need.name}:${k}`, docs = ctx.docs ?? [], kept = (k: string) => s[k] ?? ctx.memory[key(k)]
  const pictures = [...docs].sort((a, b) => Number(b.kind === "image") - Number(a.kind === "image")), file = (s.file as string | undefined) ?? (pictures.filter((d) => d.kind === "image").length === 1 || docs.length === 1 ? pictures[0]?.id : undefined)
  const show = (p: NeedPart, fact: string): Shown | undefined => file ? { doc: file, page: 0, words: [], tag: true, need: { name: p.name ?? readable(p.type).replace(/^./, (c) => c.toUpperCase()), kind: readable(p.type), fact } } : undefined
  const elsewhere = pictures.filter((d) => d.id !== file).slice(0, 4).map((d) => o(`Show ${d.name}`, { file: d.id }))
  const src = file ? [{ doc: file, page: 0, words: [] }] : []
  /** A typed area: read it, ask once whether it was read right, then keep it as a fact of the file on show. */
  const typed = (slot: "whole" | "others", p: NeedPart, thing: string): Step | null => {
    const t = s[slot]; if (typeof t !== "string" || t === NONE || t === "done") return null
    const a = areaIn(t)
    if (!a) return { ask: { slot, text: `I couldn't read an area in "${t}". Please write a number and a unit, such as 4.2 acres or 20,328 sq yd.`, options: elsewhere, free: true, ...(show(p, "area") ? { file: show(p, "area")! } : {}) } }
    const ok = `${slot}-ok`
    if (!s[ok]) return { ask: { slot: ok, text: `Is ${p.label} ${fmt(a.n, a.u)}?`, options: [o("Yes", "yes"), o("No", "no")] } }
    if (s[ok] === "no") return needStep({ ...s, [slot]: undefined, [ok]: undefined }, ctx)
    const facts: Array<Fact> = [{ thing, property: "type", value: { k: "name", v: noun(p.type) }, src, by: "you" }, { ...factFrom(thing, "area", areaAce(a), src), thing }]
    return { say: [], action: { do: "save", facts, replaces: [], then: { flow: "need", slots: { ...s, [slot]: slot === "others" ? "done" : undefined, [ok]: undefined } }, ...(slot === "others" ? { remember: [key("others"), "done"] as const } : {}) } }
  }
  const whole = areasOf(v, need.whole.type)?.items ?? [], choices = partChoices(v, need), has = (n: number, t: string) => `${n} ${readable(n === 1 ? t : plural(t))}`
  if (!whole.length) {
    const t = typed("whole", need.whole, need.whole.name ?? properName(need.whole.type)); if (t) return t
    const lead = [`To work out the area of the ${need.what}, I need ${need.whole.label} and ${need.parts.label}.`, choices.length ? `I found areas in ${has(v.types.get(choices[0]!)!.things.size, choices[0]!)} in your files. I don't have ${need.whole.label}.` : `I don't have ${need.whole.label} yet.`]
    if (!file && docs.length > 1) return { ask: { slot: "whole", say: lead, text: `Which file shows ${need.whole.label}? Or type it here, such as 4.2 acres.`, options: pictures.map((d) => o(d.name, { file: d.id })), free: true } }
    const f = show(need.whole, "area")
    return { ask: { slot: "whole", say: lead, text: f ? "Where does it say it? Draw a box around it, fill in the area, and save. Or type the area here, such as 4.2 acres." : "Please type it here, such as 4.2 acres.", options: elsewhere, free: true, ...(f ? { file: f } : {}) } }
  }
  const have = `I have ${need.whole.label}: ${whole.map((i) => fmt(i.n, i.u)).join(" and ")}.`
  const type = kept("parts") as string | undefined
  if (!type || !choices.includes(type)) {
    if (!choices.length) return { say: [have, `But I found no records with an area for ${need.parts.label}. Tag them in a file first, then ask again.`], action: { do: "nothing" } }
    return { ask: { slot: "parts", keep: key("parts"), say: [have], text: `Which records hold ${need.parts.label}?`, options: choices.map((t) => { const f = areasOf(v, t, need.parts.per)!; return o(cap(readable(plural(t))), t, `${f.items.length} ${f.items.length === 1 ? "area" : "areas"}`) }) } }
  }
  const parts = areasOf(v, type, need.parts.per)!
  let others = need.others ? areasOf(v, need.others.type)?.items ?? [] : []
  if (need.others && !kept("others")) {
    const t = typed("others", need.others, `${need.others.name ?? properName(need.others.type)}-${others.length + 1}`); if (t) return t
    const f = show(need.others, "area")
    return { ask: { slot: "others", keep: key("others"), text: `Are there ${need.others.label} too? ${f ? "Tag each one in the file, or type their total area here." : "Type their total area here."} When that is done, or if there are none, press a button.`, options: [o(others.length ? `That is all (${others.length})` : "There are none", "done"), ...elsewhere], free: true, ...(f ? { file: f } : {}) } }
  }
  if (!need.others) others = []
  return { say: [], action: { do: "worked", worked: workOut(need, whole, parts, others) } }
}

/** Fields that split the records into a readable number of groups. */
export const groupable = (v: Vocab, type: string) => [...(v.types.get(type)?.props.values() ?? [])].filter((p) => p.kind === "date" || p.kind === "name" && p.values.size > 1 && p.values.size < (v.types.get(type)!.things.size) * 0.9).sort((a, b) => b.things - a.things).map((p) => p.name)
/** Counts, and a total when asked, for each value of one field. */
export const grouped = (q: Query, by: string, things: ReadonlyArray<string>, v: Vocab): { readonly head: ReadonlyArray<string>; readonly rows: ReadonlyArray<ReadonlyArray<string>> } => {
  const t = v.types.get(q.find)!, p = t.props.get(by), of = q.of ? t.props.get(q.of) : undefined, unit = of ? mainUnit(of) : "", out = new Map<string, { n: number; sum: number }>()
  for (const x of things) {
    const facts = v.byThing.get(x) ?? [], keys = new Set(facts.filter((f) => f[1] === by).map((f) => p?.kind === "date" ? f[2].slice(1, 5) : readable(f[2]))), m = amount(facts.find((f) => f[1] === q.of)?.[2] ?? ""), n = m ? convert(m.n, m.u, unit) ?? 0 : 0
    for (const k of keys.size ? keys : ["Not known"]) { const had = out.get(k) ?? { n: 0, sum: 0 }; out.set(k, { n: had.n + 1, sum: had.sum + n }) }
  }
  const last = (k: string) => Number(k === "Not known"), list = [...out].sort(([a, x], [b, y]) => last(a) - last(b) || (p?.kind === "date" ? a.localeCompare(b) : (of ? y.sum - x.sum : y.n - x.n) || a.localeCompare(b)))
  return { head: [cap(readable(by)), cap(readable(plural(q.find))), ...(of ? [`${q.want === "average" ? "Average" : "Total"} ${readable(q.of!)}`] : [])], rows: list.map(([k, x]) => [k, x.n.toLocaleString("en-IN"), ...(of ? [fmt(q.want === "average" ? x.sum / x.n : x.sum, unit)] : [])]) }
}

export type Heard =
  | { readonly kind: "menu" }
  | { readonly kind: "flow"; readonly flow: FlowId; readonly slots: Slots }
  | { readonly kind: "keep"; readonly rules: ReadonlyArray<Rule> }
  | { readonly kind: "clarify"; readonly ask: string; readonly key: string; readonly options: ReadonlyArray<Option> }
  | { readonly kind: "none"; readonly why: string; readonly close: ReadonlyArray<Suggestion> }
/** Talk about the conversation itself. */
export const aside = (t: string): "why" | "asked" | "thanks" | "mind" | undefined => { const s = t.trim().toLowerCase().replace(/[?.!]+$/, ""); return /^(why|how come|are you sure|how (did|do) you (get|know|work|find|count).*|where (did|does) (that|this|it) come from)$/.test(s) ? "why" : /^(what did i (just )?(ask|say)|what (have|did) i asked?( before| so far)?|(what was )?my (last|previous|earlier) (question|message)s?)$/.test(s) ? "asked" : /^(thanks?|thank you|thx|ty|great|nice|cool|perfect)( (a lot|so much|you))?$/.test(s) ? "thanks" : /^(what do you (understand|know|remember)( so far)?|what are we talking about)$/.test(s) ? "mind" : undefined }
/** Words that leave the choice to the tool, so they are not searched for. */
export const anything = (t: string) => /^(any ?thing|any|every ?thing|all|all of (it|them)|some ?thing|what ?ever|not sure|no idea|idk|i (do not|don'?t) know|you (choose|pick|decide))$/i.test(t.trim().replace(/[.!?]+$/, ""))
/** Reads typed text only as a way into one of the flows. */
export const hear = (typed: string, ctx: Context, question = false): Heard => {
  const { text, read } = tidy(typed, ctx.v), h = heard(typed.trim(), text, ctx, question)
  return read.length && h.kind === "flow" && h.slots["ready"] ? { ...h, slots: { ...h.slots, notes: [`I read ${[...new Map(read)].map(([a, b]) => `"${a}" as "${b}"`).join(", ")}.`, ...(h.slots["notes"] ?? [])] } } : h
}
const heard = (typed: string, text: string, ctx: Context, question: boolean): Heard => {
  const low = text.trim().toLowerCase().replace(/[?.!]+$/, ""), { v } = ctx
  if (/^(help|menu|hi+|hey+|hello|hi there|good (?:morning|afternoon|evening)|start|options|what can you do.*)$/.test(low)) return { kind: "menu" }
  const pick = menu.find((m) => m.label.toLowerCase() === low || m.id === low); if (pick) return { kind: "flow", flow: pick.id, slots: {} }
  const need = ctx.needs && needFor(text, ctx.needs, v); if (need) return { kind: "flow", flow: "need", slots: { need: need.name } }
  if (/^(gaps?|doubts?|questions?|(show|list|find|any)( me)?( the| all)? (gaps|doubts|questions)|what('s| is) (missing|unclear|uncertain))/.test(low)) return { kind: "flow", flow: "gaps", slots: {} }
  const show = /^(?:open|show|see|go to|view)(?: me)?(?: (?:my|the|all|your))* (facts?|records|files?|documents|table|suggestions?|history|past chats|chats)$/.exec(low)
  if (show) return { kind: "flow", flow: "open", slots: { panel: /^(fact|record)/.test(show[1]!) ? "facts" : /^(file|doc)/.test(show[1]!) ? "files" : show[1] === "table" ? "table" : /^sugg/.test(show[1]!) ? "suggested" : "history" } }
  // Commands may be mistyped too, but a file's name stays as it was typed.
  const verb = typed.replace(/^\S+/, text.trim().split(/\s+/)[0]!)
  const fileOf = (s: string): Src | undefined => { const docs = ctx.docs ?? [], m = matcher(docs.map((d) => o(d.name, d.id)))(s.replace(/\b(the|my|file|document|picture|image)\b/gi, " ").trim(), 3), hit = m.exact ?? (m.close.length === 1 && !m.weak ? m.close[0] : undefined); return hit ? { doc: hit.value as string, page: 0, words: [] } : undefined }
  const opened = /^(?:open|show|see|view)(?: me)?(?: the)? (.+?)(?:,? (?:on )?page (\d+))?$/i.exec(verb.replace(/[?.!]+$/, "")), file = opened && fileOf(opened[1]!)
  if (file && opened) return { kind: "flow", flow: "open", slots: { src: { ...file, page: Math.min(Math.max(0, Number(opened[2] ?? 1) - 1), ctx.docs!.find((d) => d.id === file.doc)!.pages.length - 1) } } }
  const tag = /^(?:tag|annotate|mark|highlight)(?:(?: something| a region| a part| part| an area| regions?| parts?)(?: (?:in|on|of|from))?| in| on)?(?:\s+(.+))?$/i.exec(verb)
  if (tag && !/\b(as|to be)\b|=/.test(typed)) { const at = tag[1] ? /^(this|it|this (file|page|picture))$/i.test(tag[1]) ? ctx.here : fileOf(tag[1]) : ctx.here; if (at || !tag[1] || /\b(file|picture|region|document)\b/i.test(typed)) return { kind: "flow", flow: "tag", slots: at ? { src: at } : {} } }
  const look4 = /^(?:please )?(?:(?:search|look)(?: (?:in|through|all|my|the|files?|documents?|sources?|everything|everywhere))*(?: for)?|where (?:does it say|is it written|do they say|is there|do(?:es)? (?:the|my) (?:files?|documents?) (?:say|mention))(?: about| that)?|(?:which|what) (?:files?|documents?|pages?) (?:says?|mentions?|has|have|talks? about|contains?|is about)|find (?:in|through)(?: (?:my|the|all))* (?:files?|documents?)(?: for)?)\s+(.+)$/i.exec(text.trim().replace(/[?.!]+$/, ""))
  if (look4 && !/^up\b/i.test(look4[1]!)) return { kind: "flow", flow: "find", slots: { text: look4[1]!.replace(/^(?:anything|something|stuff)(?: (?:about|on|like))? /i, "") } }
  if (!v.types.size) return { kind: "none", why: "I have no facts yet. Add a file first, and then ask me again.", close: [] }
  // "open plots" describes the plots; "open plot 12" opens one.
  const openMany = /^open (.+)$/.exec(low)?.[1]; if (openMany && [...v.types.keys()].some((t) => readable(plural(t)).toLowerCase() === openMany)) return heard(`find ${typed}`, `find ${text}`, ctx, question)
  const all_ = things(v), thingOf = (s: string) => { const m = matcher(all_)(s.replace(/\b(the|record|details?|number|no)\b/gi, " ").trim(), 4); return m.exact ?? (m.close.length === 1 && !m.weak ? m.close[0] : undefined) }, fresh = (s: string) => { const m = matcher(all_)(s, 4); return m.weak || !m.close.length ? { thing: properName(s) } : {} }
  const of1 = /^(?:what|who|when|where|whats|which)(?: is| are| was| were)? (?:the )?(.+?) (?:of|for|in) (.+)$/.exec(low), ofThing = of1 && thingOf(of1[2]!)
  if (of1 && ofThing) {
    const name = singular(of1[1]!.trim()).replace(/ /g, "-"), got = (v.byThing.get(ofThing.value as string) ?? []).filter((t) => t[1] === name || t[1].endsWith(`-${name}`))
    if (got.length) return { kind: "flow", flow: "lookup", slots: { thing: ofThing.value, asked: low.replace(of1[2]!, "{}"), notes: [`The ${readable(got[0]![1])} of ${ofThing.label} is ${[...new Set(got.map((t) => shown(t[2])))].join(", ")}.`] } }
  }
  if (/^(is|was|are|were|has|did) /.test(low)) { const ws = low.split(/\s+/).slice(1); for (let i = ws.length - 1; i > 0; i--) {
    const neg = ws[i] === "not", th = thingOf(ws.slice(0, i).join(" ")), w = ws.slice(neg ? i + 1 : i).filter((x) => !/^(an?|the|been)$/.test(x)).join("-"), own = th && (v.byThing.get(th.value as string) ?? []); if (!own || !w) continue
    if (![...v.types.values()].some((t) => t.name === w || t.qualities.has(w))) break
    const yes = own.some((t) => /^(type|quality)$/.test(t[1]) && t[2] === w)
    return { kind: "flow", flow: "lookup", slots: { thing: th.value, asked: `${low.split(" ")[0]} {} ${ws.slice(i).join(" ")}`, notes: [yes ? `Yes, ${th.label} is ${v.types.has(w) ? "a " : ""}${readable(w)}.` : `No. Nothing I have says that ${th.label} is ${v.types.has(w) ? "a " : ""}${readable(w)}.`] } }
  } }
  if (!question) {
    const said = ruleSaid(text), firm = said && /^(if|when|whenever|every|any|all|each|(add |make |new |save )?(a |the |this )?rule)\b|\b(means?|counts? as|considered|treated as)\b/i.test(text.trim())
    const t = isQuestion(text) ? null : told(typed, v, thingOf, ctx.here && (() => { const d = ctx.docs?.find((x) => x.id === ctx.here!.doc); return d && { thing: fileThing(d.name), src: ctx.here! } })(), (s) => { const f = fileOf(s), d = f && ctx.docs!.find((x) => x.id === f.doc); return f && d ? { thing: fileThing(d.name), src: f } : undefined })
    if (said && (firm || !t)) {
      const when = said.when.replace(/\b(?:(?:does|do|did|has|have) not|cannot)(?: (?:have|got))?(?: an?| any)?\b/gi, "no"), r = interpret(when, v, ctx.project.phrases, ctx.project.alias, ctx.memory)
      const rules = r.kind === "query" && !r.skipped.length ? r.query.where.rules : r.kind === "filter" ? r.rules : [], flat = rules.filter((x): x is Rule => !isGroup(x)), fits = r.kind === "query" ? [r.query.via ?? r.query.find] : mainTypes(v).filter((x) => flat.every((q) => q.field === "quality" ? x.qualities.size : x.props.has(q.field))).map((x) => x.name)
      const word = v.types.has(said.then) ? `a ${said.then}` : said.then
      if (flat.length && flat.length === rules.length && fits.length) return { kind: "flow", flow: "rule", slots: { then: word, rules: flat, ready: true, ...(fits.length === 1 ? { find: { find: fits[0] } } : {}) } }
      if (firm) return { kind: "flow", flow: "rule", slots: { then: word, when: said.when } }
    }
    const clean = t?.loose && interpret(text, v, ctx.project.phrases, ctx.project.alias, ctx.memory)
    if (t && !(clean && clean.kind === "query" && !clean.skipped.length)) return { kind: "flow", flow: "tell", slots: { ...t, asked: true } }
  }
  const per = /^(?:(?:show|list|count|group|split|sort|give me|how many)\s+)?(.+?)\s+(?:are there\s+)?(?:grouped by|group by|split by|by|per|for each|in each|for every)\s+(?:the\s+|each\s+)?([a-z][a-z -]*)$/.exec(low)
  if (per) {
    const r = interpret(per[1]!, v, ctx.project.phrases, ctx.project.alias, ctx.memory), q = r.kind === "query" && !r.skipped.length ? r.query : undefined, base = q && (q.via ?? q.find), t = base ? v.types.get(base) : undefined, want = singular(per[2]!.trim()).replace(/ /g, "-")
    const p = t && ([...t.props.values()].find((x) => x.name === want) ?? (/^(year|date|month)$/.test(want) ? [...t.props.values()].find((x) => x.kind === "date") : undefined) ?? [...t.props.values()].find((x) => x.name.endsWith(`-${want}`) && x.kind !== "num"))
    if (q && base && p && p.kind !== "num") return { kind: "flow", flow: "group", slots: { by: { find: base, by: p.name }, rules: q.where.rules, ...(q.of ? { of: q.of, want: q.want } : {}) } }
  }
  const ed = /^(?:please )?(?:(add|set|change|fix|correct|update|edit)\s+)?(?:the )?(.+?) of (.+?) (?:is|to|as|=|should be) (.+)$/i.exec(typed.trim().replace(/[.!]+$/, ""))
  if (ed && !/^(what|which|who|how|where|when)\b/.test(low)) { const th = thingOf(ed[3]!); return { kind: "flow", flow: "edit", slots: { property: ed[2]!.toLowerCase().replace(/ /g, "-"), value: ed[4]!, ...(th ? { thing: th.value } : fresh(ed[3]!)) } } }
  if (/^(add|edit|fix|correct|change|update)\b/.test(low)) { const th = thingOf(low.replace(/^(add|edit|fix|correct|change|update)\s*(a |the )?(fact)?( about| for| to| of)?/, "")); return { kind: "flow", flow: "edit", slots: th ? { thing: th.value } : {} } }
  const cmp = /^compare\b\s*(.*)$/.exec(low) ?? (/\b(vs|versus)\b/.test(low) ? [low, low] : null)
  if (cmp) {
    const apart = cmp[1]!.split(/\s+(?:with|to|vs\.?|versus)\s+/), two = apart.length === 2 ? apart : cmp[1]!.split(/\s+and\s+/), fits = new Map<string, { field: string; a: string; b: string; label: string }>()
    if (two.length === 2) for (const t of [...mainTypes(v)].sort((x, y) => x.things.size - y.things.size))
      for (const [p, opts] of [["", [...t.things]] as const, ...[...t.props.values()].filter((p) => p.kind === "name").map((p) => [p.name, [...p.values.keys()]] as const)]) {
        const m = matcher(opts.map((x) => o(readable(x), x))), a = m(two[0]!), b = m(two[1]!), x = a.exact ?? a.close[0], y = b.exact ?? b.close[0]
        if (x && y && x.value !== y.value && (a.exact || a.close.length === 1) && (b.exact || b.close.length === 1) && !fits.has(p || "type")) fits.set(p || "type", { field: p ? `${t.name}:${p}` : `type:${t.name}`, a: x.value as string, b: y.value as string, label: p ? `As ${readable(p)} in ${readable(plural(t.name))}` : `As ${readable(plural(t.name))}` })
      }
    const f = [...fits.values()]
    if (f.length === 1) return { kind: "flow", flow: "compare", slots: { field: f[0]!.field, a: f[0]!.a, b: f[0]!.b } }
    if (f.length) return { kind: "flow", flow: "compare", slots: { a: f[0]!.a, b: f[0]!.b, fields: f.map((x) => o(x.label, x.field)) } }
    return { kind: "flow", flow: "compare", slots: {} }
  }
  const look = /^(?:(?:look ?up|show|open|about|what is|who is|tell me about|find|give|get)\s+)?(?:me\s+)?(?:the\s+|details (?:of|about|for)\s+)*(.+)$/.exec(low)![1]!, m = matcher(all_)(look)
  if (m.exact) return { kind: "flow", flow: "lookup", slots: { thing: m.exact.value } }
  if (m.close.length === 1 && !m.weak && /^look ?up\b/.test(low)) return { kind: "flow", flow: "lookup", slots: { thing: m.close[0]!.value } }
  if (/^(look ?up|open|tell me about|who is)\b/.test(low)) return m.close.length ? { kind: "clarify", ask: "Which one do you mean?", key: "lookup", options: [...m.close, ...(m.weak ? [o("None of these", "")] : [])] } : { kind: "none", why: `I couldn't find anything called "${look}".`, close: ctx.suggest(look, 3) }
  const r = interpret(text, v, ctx.project.phrases, ctx.project.alias, ctx.memory)
  if (r.kind === "filter") return { kind: "keep", rules: r.rules }
  if (r.kind === "clarify") return { kind: "clarify", ask: r.ask, key: r.choices[0]?.key ?? "", options: r.choices.map((c) => o(c.label, c.value)) }
  if (r.kind === "unknown") return { kind: "none", why: r.why, close: ctx.suggest(text, 3) }
  const q = r.query, notes = [...r.notes, ...(r.skipped.length ? [`I left out ${r.skipped.map((x) => `"${x}"`).join(", ")}, because I don't know what it means here.`] : [])]
  if (r.skipped.length) {
    const names = new Set([...v.types.values()].flatMap((t) => [...t.props.values()].filter((p) => p.kind === "name").flatMap((p) => [...p.values.keys()])).filter((x) => !/\d/.test(x)))
    const said = r.skipped.join(" "), near = matcher([...names].map((x) => o(readable(x), x)))(said, 5).close
    if (near.length && said.length > 3) return { kind: "clarify", ask: `I don't know "${said}" as a name. Did you mean one of these?`, key: "name:" + core(said), options: near }
  }
  // A describing word nobody has explained, as in "open plots", is worth asking about.
  // So is one that the facts only use for another kind of record.
  const at1 = v.types.has(q.find) ? q.find : q.via, foreign = (x: unknown): x is Rule => { const y = x as Rule; return !!at1 && !isGroup(x as Rule) && y.field === "quality" && !v.types.get(at1)?.qualities.has(String(y.value)) }
  const odd = r.skipped.length ? undefined : q.where.rules.find(foreign) as Rule | undefined, told1 = r.skipped.length === 1 ? r.skipped[0]!.toLowerCase() : odd ? String(odd.value) : ""
  if (told1 && /^[a-z]{3,}$/.test(told1) && at1 && new RegExp(`\\b${told1} (?:${readable(plural(at1))}|${readable(at1)})\\b|\\b(?:are|is|were|was|be)(?: not| still| now)* ${told1}$`).test(low)) return { kind: "flow", flow: "rule", slots: { find: { find: at1 }, then: told1, learn: { text, query: odd ? { ...q, where: { ...q.where, rules: q.where.rules.filter((x) => x !== odd) } } : q, ...(new RegExp(`\\bnot(?: still| now)* ${told1}\\b`).test(low) ? { not: true } : {}) } satisfies Learn } }
  // A total that ignores part of the question would mislead, so stop instead.
  if (r.skipped.length && (!q.where.rules.length || r.skipped.some((x) => /\d/.test(x)))) return { kind: "none", why: `I don't have "${r.skipped.join(" ")}" among the facts, so I can't work that out exactly.`, close: ctx.suggest(text, 3) }
  const base = { find: q.find, ...(q.via ? { via: q.via } : {}) }, slots = { rules: q.where.rules, notes, ready: true, find: base }
  return q.want === "count" || q.want === "list" ? { kind: "flow", flow: q.want, slots } : { kind: "flow", flow: "total", slots: { ...slots, want: q.want, of: { of: q.of, find: q.via ?? q.find } } }
}
export const fileThing = (name: string) => properName(name.replace(/\.\w+$/, ""))
/** Puts one choice into a flow. */
export const fill = (s: Slots, slot: string, value: any): Slots =>
  slot === "filter" ? (s.learn ? { ...s, ready: true, rules: [value] } : value === NONE ? { ...s, ready: true } : { ...s, rules: [...(s.rules ?? []), value] }) : { ...s, [slot]: value }

/** What the person says to explain a word, as filters: "not sold", "no buyer", "price over 2000". */
export const explained = (said: string, type: string, ctx: Context): ReadonlyArray<Rule> => {
  const v = ctx.v, t = clean1(said), many = readable(plural(type)), r = interpret(`${many} ${t}`, v, ctx.project.phrases, ctx.project.alias, { ...ctx.memory, find: type })
  if (r.kind !== "query" || r.skipped.length || (r.query.via ?? r.query.find) !== type) return []
  return r.query.where.rules.filter((x): x is Rule => !isGroup(x))
}
const clean1 = (s: string) => s.trim().replace(/[.!?]+$/, "").replace(/^(?:if|when|because|the ones?|those|that|which|and)\s+/i, "").replace(/^(?:it|they|there|this|the [a-z]+)\s+(?:is|are|has|have|was|were)\s+/i, (m) => /ha(?:s|ve)/i.test(m) ? "with " : "").replace(/\b(?:does|do|did|has|have) not (?:have|got)?\b|\bwithout\b/gi, "with no").replace(/\bwith (?:an?|the) no\b/gi, "with no")
