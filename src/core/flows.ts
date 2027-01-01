import { plural, properName, readable } from "./ace.ts"
import { type Option, matcher } from "./fuzzy.ts"
import { core, interpret } from "./interpret.ts"
import { distance } from "./names.ts"
import { factFrom, type Project } from "./project.ts"
import { all, isGroup, plan, type Query, type Rule, understood, type Vocab } from "./query.ts"
import { mainTypes, nextFilters, type Suggestion } from "./suggest.ts"
import type { Fact } from "./types.ts"
import { factAce } from "./ace.ts"

/**
 * The chat without a model: a fixed menu of flows. Each flow asks for what it needs, one choice at a time,
 * and every choice comes from the loaded facts. Nothing outside the menu is attempted.
 */
export type FlowId = "count" | "total" | "list" | "lookup" | "compare" | "gaps" | "edit"
export const menu: ReadonlyArray<{ readonly id: FlowId; readonly label: string; readonly hint: string }> = [
  { id: "count", label: "Count", hint: "How many records match" },
  { id: "total", label: "Total", hint: "Add up, average, largest or smallest" },
  { id: "list", label: "List or find", hint: "Show the records that match" },
  { id: "lookup", label: "Look up one record", hint: "Everything known about one thing" },
  { id: "compare", label: "Compare two", hint: "Two records or two names side by side" },
  { id: "gaps", label: "Gaps and doubts", hint: "What is missing or uncertain" },
  { id: "edit", label: "Add or fix a fact", hint: "Change the knowledge base" }
]
export type Slots = Readonly<Record<string, any>>
export interface Context { readonly v: Vocab; readonly project: Project; readonly memory: Readonly<Record<string, string>>; readonly standing: ReadonlyArray<Rule>; readonly suggest: (t: string, n?: number) => ReadonlyArray<Suggestion> }
export interface Ask { readonly slot: string; readonly text: string; readonly options: ReadonlyArray<Option>; readonly free?: boolean; readonly say?: ReadonlyArray<string> }
export type Action =
  | { readonly do: "query"; readonly query: Query }
  | { readonly do: "record"; readonly thing: string }
  | { readonly do: "compare"; readonly field: string; readonly a: string; readonly b: string }
  | { readonly do: "doubts" }
  | { readonly do: "save"; readonly fact: Fact; readonly replaces: ReadonlyArray<string> }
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
    return { slot: `spell:${r.value}`, text: s.included.length ? `For ${readable(r.value)} I include ${n} spellings: ${[r.value, ...s.included].map(readable).join("; ")}. Is that right?` : `I use only ${readable(r.value)}. Is that right?`,
      say: s.similar.length ? [`Not included, though similar: ${s.similar.map(readable).join("; ")}.`] : [],
      options: [o(s.included.length ? n === 2 ? "Yes, both are the same" : `Yes, all ${n} are the same` : "Yes, only that one", "yes"), ...s.similar.map((x) => o(`Also include ${readable(x)}`, { include: x, main: r.value })), ...s.included.map((x) => o(`Leave out ${readable(x)}`, { leave: x, main: r.value, group: [r.value, ...s.included] }))] }
  }
  return null
}
export const withStanding = (q: Query, ctx: Context): Query => {
  const t = ctx.v.types.get(q.via ?? q.find), extra = ctx.standing.filter((s) => (s.field === "quality" ? t?.qualities.size : t?.props.has(s.field)) && !q.where.rules.some((r) => !isGroup(r) && r.field === s.field && r.value === s.value))
  return extra.length ? { ...q, where: { ...q.where, rules: [...q.where.rules, ...extra] } } : q
}
const lead = (q: Query, ctx: Context, notes: ReadonlyArray<string> = []) => [`I understood: ${understood(q)}`, ...notes, `What I will do: ${plan(q, ctx.v).map((s, i) => (i ? s[0]!.toLowerCase() + s.slice(1) : s)).join(", then ")}.`]

const queryStep = (s: Slots, want: Query["want"], ctx: Context, of?: string): Step => {
  const base = s.find as { find: string; via?: string }, rules: ReadonlyArray<Rule> = s.rules ?? []
  // A name may have gained a new main spelling since it was picked.
  const fixed = rules.map((r) => (typeof r.value === "string" && ctx.project.alias.has(r.value) ? { ...r, value: ctx.project.alias.get(r.value)! } : r))
  const q = withStanding({ ...base, want, ...(of ? { of } : {}), where: all(...fixed) }, ctx)
  if (!s.ready) {
    const have = new Set(fixed.map((r) => r.field + JSON.stringify(r.value))), list = filters(ctx.v, base.via ?? base.find).filter((x) => !have.has((x.value as Rule).field + JSON.stringify((x.value as Rule).value)))
    const first = nextFilters(ctx.v, q, [], 6).map((n) => o(n.label, n.rule, `${n.n}`)), seen = new Set(first.map((f) => f.label))
    return { ask: { slot: "filter", text: fixed.length ? `So far: ${understood(q)} Add another filter?` : "Any filter? Pick one, or type a name, number or year.", options: [o(fixed.length ? "No, answer now" : "No filter, use all", NONE), ...first, ...list.filter((x) => !seen.has(x.label))] } }
  }
  const c = checkNames(q, ctx); if (c) return { ask: c }
  return { say: lead(q, ctx, s.notes), action: { do: "query", query: q } }
}

export const next = (flow: FlowId, s: Slots, ctx: Context): Step => {
  const { v } = ctx
  switch (flow) {
    case "count": case "list":
      if (!s.find) return { ask: { slot: "find", text: flow === "count" ? "What should I count?" : "What should I list?", options: subjects(v) } }
      return queryStep(s, flow, ctx)
    case "total": {
      if (!s.of) { const opts = mainTypes(v).flatMap((t) => [...t.props.values()].filter((p) => p.kind === "num").map((p) => o(`${cap(readable(p.name))} of ${readable(plural(t.name))}`, { of: p.name, find: t.name }, `${p.things}`))); return { ask: { slot: "of", text: opts.length ? "Which number?" : "No numbers were read from these files yet.", options: opts } } }
      if (!s.want) return { ask: { slot: "want", text: `What should I do with the ${readable(s.of.of)}?`, options: [o("Add them up", "sum"), o("Average", "average"), o("Largest", "max"), o("Smallest", "min")] } }
      return queryStep({ ...s, find: s.find ?? { find: s.of.find } }, s.want, ctx, s.of.of)
    }
    case "lookup":
      if (!s.thing) return { ask: { slot: "thing", text: "Which record or name? Type part of it.", options: things(v) } }
      return { say: [`I understood: look up ${readable(s.thing)}.`, "What I will do: show every fact that mentions it."], action: { do: "record", thing: s.thing } }
    case "compare": {
      if (!s.field) return { ask: { slot: "field", text: s.fields ? `Compare ${readable(s.a)} and ${readable(s.b)} as what?` : "What do you want to compare?", options: s.fields ?? [...mainTypes(v).map((t) => o(`Two ${readable(plural(t.name))}`, `type:${t.name}`)), ...mainTypes(v).flatMap((t) => [...t.props.values()].filter((p) => p.kind === "name" && p.values.size > 1).map((p) => o(`Two ${readable(plural(p.name))} in ${readable(plural(t.name))}`, `${t.name}:${p.name}`)))] } }
      const [t, p] = (s.field as string).split(":") as [string, string], opts = t === "type" ? [...(v.types.get(p)?.things ?? [])].map((x) => o(readable(x), x)) : [...(v.types.get(t)?.props.get(p)?.values ?? [])].sort((a, b) => b[1] - a[1]).map(([x, n]) => o(readable(x), x, `${n}`))
      if (!s.a) return { ask: { slot: "a", text: "The first one?", options: opts } }
      if (!s.b) return { ask: { slot: "b", text: `Compare ${readable(s.a)} with?`, options: opts.filter((x) => x.value !== s.a) } }
      if (t !== "type") for (const x of [s.a, s.b]) { const c = checkNames({ find: t, want: "list", where: all({ field: p, operator: "=", value: x }) }, ctx); if (c) return { ask: c } }
      return { say: [`I understood: compare ${readable(s.a)} with ${readable(s.b)}.`, t === "type" ? "What I will do: put their facts side by side." : `What I will do: find the ${readable(plural(t))} of each, then count them and add up their numbers.`], action: { do: "compare", field: s.field, a: s.a, b: s.b } }
    }
    case "gaps": {
      if (!s.pick) {
        const opts: Array<Option> = ctx.project.doubts.length ? [o("Questions from reading the files", "doubts", `${ctx.project.doubts.length}`)] : []
        for (const t of mainTypes(v)) for (const p of t.props.values()) { const n = t.things.size - p.things; if (n > 0 && p.things > t.things.size * 0.2) opts.push(o(`${cap(readable(plural(t.name)))} with no ${readable(p.name)}`, { find: t.name, field: p.name }, `${n}`)) }
        return { ask: { slot: "pick", text: opts.length ? "Which gap or doubt?" : "I found no gaps and have no questions.", options: opts } }
      }
      if (s.pick === "doubts") return { say: ["I understood: go through the open questions.", "What I will do: show them, so you can settle each one."], action: { do: "doubts" } }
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
      if (!s.save) return { ask: { slot: "save", text: `I understood: ${factAce(fact)} I will ${s.mode === "replace" ? "write that in place of the old fact" : "add that sentence"}. Save it?`, options: [o("Save", "yes"), o("Cancel", "no")] } }
      return { say: [], action: { do: "save", fact, replaces: s.mode === "replace" ? [...new Set(old.flatMap((t) => t[3]))].map((i) => ctx.project.sentences[i]!.text).filter((t) => t.includes(` ${s.property} of `)) : [] } }
    }
  }
}

export type Heard =
  | { readonly kind: "menu" }
  | { readonly kind: "flow"; readonly flow: FlowId; readonly slots: Slots }
  | { readonly kind: "keep"; readonly rules: ReadonlyArray<Rule> }
  | { readonly kind: "clarify"; readonly ask: string; readonly key: string; readonly options: ReadonlyArray<Option> }
  | { readonly kind: "none"; readonly why: string; readonly close: ReadonlyArray<Suggestion> }
/** Reads typed text only as a way into one of the flows. */
export const hear = (text: string, ctx: Context): Heard => {
  const low = text.trim().toLowerCase().replace(/[?.!]+$/, ""), { v } = ctx
  if (/^(help|menu|hi|hello|start|options|what can you do.*)$/.test(low)) return { kind: "menu" }
  const pick = menu.find((m) => m.label.toLowerCase() === low || m.id === low); if (pick) return { kind: "flow", flow: pick.id, slots: {} }
  if (/^(gaps?|doubts?|questions?|(show|list|find|any)( me)?( the| all)? (gaps|doubts|questions)|what('s| is) (missing|unclear|uncertain))/.test(low)) return { kind: "flow", flow: "gaps", slots: {} }
  if (!v.types.size) return { kind: "none", why: "There are no facts yet. Add a file first.", close: [] }
  const all_ = things(v), thingOf = (s: string) => { const m = matcher(all_)(s.replace(/\b(the|record|details?|number|no)\b/gi, " ").trim(), 4); return m.exact ?? (m.close.length === 1 && !m.weak ? m.close[0] : undefined) }, fresh = (s: string) => { const m = matcher(all_)(s, 4); return m.weak || !m.close.length ? { thing: properName(s) } : {} }
  const ed = /^(?:please )?(?:(add|set|change|fix|correct|update|edit)\s+)?(?:the )?(.+?) of (.+?) (?:is|to|as|=|should be) (.+)$/i.exec(text.trim().replace(/[.!]+$/, ""))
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
  const look = /^(?:look ?up|show|open|about|what is|who is|tell me about|find)?\s*(.+)$/.exec(low)![1]!, m = matcher(all_)(look)
  if (m.exact) return { kind: "flow", flow: "lookup", slots: { thing: m.exact.value } }
  if (m.close.length === 1 && !m.weak && /^look ?up\b/.test(low)) return { kind: "flow", flow: "lookup", slots: { thing: m.close[0]!.value } }
  if (/^(look ?up|open|tell me about|who is)\b/.test(low)) return m.close.length ? { kind: "clarify", ask: "Which one do you mean?", key: "lookup", options: m.close } : { kind: "none", why: `I found nothing called "${look}".`, close: ctx.suggest(look, 3) }
  const r = interpret(text, v, ctx.project.phrases, ctx.project.alias, ctx.memory)
  if (r.kind === "filter") return { kind: "keep", rules: r.rules }
  if (r.kind === "clarify") return { kind: "clarify", ask: r.ask, key: r.choices[0]?.key ?? "", options: r.choices.map((c) => o(c.label, c.value)) }
  if (r.kind === "unknown") return { kind: "none", why: r.why, close: ctx.suggest(text, 3) }
  const q = r.query, notes = [...r.notes, ...(r.skipped.length ? [`I did not use these words: ${r.skipped.join(", ")}.`] : [])]
  if (r.skipped.length) {
    const names = new Set([...v.types.values()].flatMap((t) => [...t.props.values()].filter((p) => p.kind === "name").flatMap((p) => [...p.values.keys()])).filter((x) => !/\d/.test(x)))
    const said = r.skipped.join(" "), near = matcher([...names].map((x) => o(readable(x), x)))(said, 5).close
    if (near.length && said.length > 3) return { kind: "clarify", ask: `I don't know "${said}". Did you mean one of these?`, key: "name:" + core(said), options: near }
  }
  // A total that ignores part of the question would mislead, so stop instead.
  if (r.skipped.length && !q.where.rules.length) return { kind: "none", why: `I don't know "${r.skipped.join(" ")}" from these files, so I won't guess.`, close: ctx.suggest(text, 3) }
  const base = { find: q.find, ...(q.via ? { via: q.via } : {}) }, slots = { rules: q.where.rules, notes, ready: true, find: base }
  return q.want === "count" || q.want === "list" ? { kind: "flow", flow: q.want, slots } : { kind: "flow", flow: "total", slots: { ...slots, want: q.want, of: { of: q.of, find: q.via ?? q.find } } }
}
/** Puts one choice into a flow. */
export const fill = (s: Slots, slot: string, value: any): Slots =>
  slot === "filter" ? (value === NONE ? { ...s, ready: true } : { ...s, rules: [...(s.rules ?? []), value] }) : { ...s, [slot]: value }
