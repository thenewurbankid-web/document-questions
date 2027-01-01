import { dictionary, factAce, noun, properName, reserved, valueAce, wordsOf } from "./ace.ts"
import { type Columns, coverage, isoDate, mapDoc, type Mapped, measure } from "./mapping.ts"
import { matchNames } from "./names.ts"
import { forms } from "./prose.ts"
import { pageText } from "./text.ts"
import type { Suggestion } from "./prose.ts"
import type { By, Doc, Doubt, Drawing, Fact, Guide, Sentence, Src } from "./types.ts"

/** What the user decided or typed. Kept apart from what was read, so files can be read again without losing it. */
export interface Edits {
  readonly added: ReadonlyArray<{ readonly text: string; readonly src: ReadonlyArray<Src>; readonly fact?: Fact }>
  readonly removed: ReadonlyArray<string>
  readonly same: ReadonlyArray<readonly [string, string]>
  readonly apart: ReadonlyArray<string>
  readonly types: Readonly<Record<string, string>>
  readonly columns: Readonly<Record<string, Columns>>
  readonly settled: ReadonlyArray<string>
  readonly ignored: ReadonlyArray<Src>
  readonly drawings: Readonly<Record<string, Drawing>>
  /** What the optional model made of long sentences. An entry without facts was tried and gave nothing. */
  readonly proposed: ReadonlyArray<Suggestion>
}
export const noEdits: Edits = { added: [], removed: [], same: [], apart: [], types: {}, columns: {}, settled: [], ignored: [], drawings: {}, proposed: [] }

export interface Project {
  readonly sentences: ReadonlyArray<Sentence>
  readonly dictionary: ReadonlyArray<readonly [string, string]>
  readonly doubts: ReadonlyArray<Doubt>
  readonly alias: ReadonlyMap<string, string>
  readonly phrases: NonNullable<Guide["phrases"]>
  readonly cover: ReadonlyMap<string, ReturnType<typeof coverage>>
  readonly guideOf: ReadonlyMap<string, string>
  readonly copies: ReadonlyMap<string, string>
  readonly nameProps: ReadonlySet<string>
}

export const build = (docs: ReadonlyArray<Doc>, guides: ReadonlyArray<Guide>, edits: Edits): Project => {
  const doubts: Array<Doubt> = [], copies = new Map<string, string>(), guideOf = new Map<string, string>(), mapped = new Map<string, Mapped>(), nameProps = new Set<string>()
  const seen = new Map<string, Doc>()
  for (const d of docs) {
    const key = d.kind === "ace" ? d.id : d.pages.map(pageText).join("\f")
    const first = seen.get(key)
    if (first) { copies.set(d.id, first.id); continue }
    seen.set(key, d)
    const m = mapDoc(d, guides, { columns: edits.columns, ...(edits.types[d.id] ? { type: edits.types[d.id]! } : {}) })
    mapped.set(d.id, m); doubts.push(...m.doubts); if (m.guide) guideOf.set(d.id, m.guide)
    for (const p of m.nameProps) nameProps.add(p)
  }
  let facts = [...mapped.values()].flatMap((m) => m.facts)

  const drawn: Array<Fact> = []
  for (const d of docs) for (const m of edits.drawings[d.id]?.marks ?? []) {
    if (!m.name || !m.kind) continue
    const src = [{ doc: d.id, page: m.page ?? 0, words: m.words ?? [], shape: m.id }], thing = markName(m), s = edits.drawings[d.id]!.scale
    drawn.push({ thing, property: "type", value: { k: "name", v: noun(m.kind) }, src, by: "you" })
    if ((s || m.area) && m.points.length) { const unit = m.area?.unit ?? s!.unit; drawn.push({ thing, property: "estimated-area", value: { k: "num", n: Math.round(m.area?.n ?? polygonArea(m.points) * (s!.length / s!.px) ** 2), u: areaUnit[unit] ?? "sq" + noun(unit) }, src, by: "you" }) }
    for (const [p, v] of m.facts) if (p && v) drawn.push({ ...factFrom(m.name, p, v, src), thing })
  }

  // Two things can share a number when different offices issued them.
  for (const g of guides) if (g.thing.apart) {
    const p = g.thing.apart, by = new Map<string, Map<string, number>>()
    const groupOf = new Map<Fact, string>(); let cur = "", start = 0
    const close = (to: number) => { const o = facts.slice(start, to).find((f) => f.property === p); if (o) { const v = valueAce(o.value); for (let i = start; i < to; i++) groupOf.set(facts[i]!, v); const m = by.get(cur) ?? new Map(); m.set(v, (m.get(v) ?? 0) + 1); by.set(cur, m) } }
    facts.forEach((f, i) => { if (f.property === "type") { if (i) close(i); cur = f.thing; start = i } }); close(facts.length)
    facts = facts.map((f) => { const m = by.get(f.thing), v = groupOf.get(f); if (!m || m.size < 2 || !v) return f; const main = [...m].sort((a, b) => b[1] - a[1])[0]![0]; return v === main ? f : { ...f, thing: `${f.thing}-${v}` } })
  }

  // Different spellings of one name.
  const counts = new Map<string, number>()
  for (const f of facts) if (f.value.k === "name" && nameProps.has(f.property) && f.property !== "type") counts.set(f.value.v, (counts.get(f.value.v) ?? 0) + 1)
  const { alias, questions } = matchNames(counts, new Set(edits.apart))
  for (const [a, b] of edits.same) if ((alias.get(a) ?? a) !== (alias.get(b) ?? b)) { const ra = alias.get(a) ?? a, rb = alias.get(b) ?? b; for (const [k, v] of alias) if (v === ra) alias.set(k, rb); alias.set(ra, rb) }
  for (const [a, b] of questions) if ((alias.get(a) ?? a) !== (alias.get(b) ?? b)) doubts.push({ id: `same:${[a, b].sort().join("|")}`, kind: "same", a, b, text: `Is ${a.replace(/-/g, " ")} the same as ${b.replace(/-/g, " ")}?` })

  // One value expected, two found.
  const nums = new Map<string, Map<string, Fact>>()
  for (const f of facts) if (f.value.k === "num") { const k = f.thing + "|" + f.property; const m = nums.get(k) ?? new Map(); m.set(valueAce(f.value), f); nums.set(k, m) }
  for (const [k, m] of nums) if (m.size > 1) { const [t, p] = k.split("|"); doubts.push({ id: `conflict:${k}`, kind: "conflict", text: `The ${p} of ${t} has ${m.size} values: ${[...m.keys()].join(" and ")}. Which is right?`, src: [...m.values()][1]!.src[0] }) }

  const sentences = new Map<string, { text: string; src: Array<Src>; by: By }>()
  const removed = new Set(edits.removed)
  const put = (text: string, src: ReadonlyArray<Src>, by: By) => { if (removed.has(text)) return; const s = sentences.get(text); if (s) s.src.push(...src); else sentences.set(text, { text, src: [...src], by }) }
  facts = [...facts, ...drawn]
  for (const f of facts) put(factAce(f), f.src, f.by)
  for (const [a, b] of alias) put(`${a} is ${b}.`, [], "layout")
  for (const d of docs) if (d.kind === "ace") {
    // Each sentence of an ACE file is a line of its page, so it links back to that line.
    const lines = new Map<string, Array<number>>(); let cur: Array<number> = []
    const end = () => { if (cur.length) lines.set(cur.map((i) => d.pages[0]!.words[i]!.t).join(" "), cur) }
    d.pages[0]?.words.forEach((w, i) => { if (w.br) { end(); cur = [] } cur.push(i) }); end()
    for (const t of d.ace ?? []) { const words = lines.get(t.split(/\s+/).join(" ")); put(t, words ? [{ doc: d.id, page: 0, words }] : [], "file") }
  }
  for (const a of edits.added) put(a.text, a.src, a.fact?.by === "model" ? "model" : "you")
  const used = new Set(guideOf.values())
  for (const g of guides) if (used.has(g.name)) for (const r of g.rules ?? []) put(r, [], "file")

  const settled = new Set(edits.settled)
  const all = [...sentences.values()].map((s, id): Sentence => ({ id, ...s }))
  const src = all.flatMap((s) => s.src)
  const cover = new Map(docs.map((d) => [d.id, coverage(d, src, [...(mapped.get(d.id)?.ignored ?? []), ...edits.ignored])] as const))
  return {
    sentences: all, dictionary: [...new Map([...dictionary([...facts, ...edits.added.flatMap((a) => a.fact ?? [])]), ...[...docs.flatMap((d) => d.ace ?? []), ...edits.added.filter((a) => !a.fact).map((a) => a.text), ...guides.filter((g) => used.has(g.name)).flatMap((g) => g.rules ?? [])].flatMap(wordsOf)].map((w) => [w.join(), w])).values()],
    doubts: doubts.filter((d) => !settled.has(d.id)), alias, phrases: [...guides.filter((g) => used.has(g.name)).flatMap((g) => g.phrases ?? []), ...eventPhrases(edits)], cover, guideOf, copies, nameProps
  }
}
/** Accepted sentences like "Asha sold plot 12 to Ravi" become sell-events, so questions can use any form of that verb. */
const eventPhrases = (edits: Edits): NonNullable<Guide["phrases"]> => [...new Set(edits.added.flatMap((a) => a.fact?.property === "type" && a.fact.value.k === "name" && a.fact.value.v.endsWith("-event") ? [a.fact.value.v] : []))].flatMap((type) => {
  const say = forms(type.slice(0, -6)); return [{ say: say.map((f) => `${f} by`), type, property: "doer" }, { say: say.map((f) => `${f} to`), type, property: "recipient" }, { say, type, before: "doer" }]
})
/** An outline labelled 23 of kind plot is Plot-23, the same name the documents give it. */
export const markName = (m: { name: string; kind: string }) => properName(m.name, /^\d/.test(m.name.trim()) ? properName(noun(m.kind)) : "")
const areaUnit: Record<string, string> = { ft: "sqft", feet: "sqft", yd: "sqyd", yards: "sqyd", m: "sqm", metres: "sqm" }
export const polygonArea = (p: ReadonlyArray<readonly [number, number]>) => Math.abs(p.reduce((a, [x, y], i) => { const [u, v] = p[(i + 1) % p.length]!; return a + x * v - u * y }, 0)) / 2
/** Turns a small form (thing, property, value) into a fact. */
export const factFrom = (thing: string, property: string, value: string, src: ReadonlyArray<Src>): Fact => {
  const p = property.trim().toLowerCase(), t = properName(thing.trim())
  if (p === "type" || p === "is a") return { thing: t, property: "type", value: { k: "name", v: noun(value) }, src, by: "you" }
  const d = isoDate(value), m = measure(value)
  const v: Fact["value"] = d ? { k: "text", v: d } : m ?? (value.trim().split(/\s+/).length <= 5 && !reserved(value.trim()) ? { k: "name", v: properName(value) } : { k: "text", v: value.trim() })
  return { thing: t, property: noun(property), value: v, src, by: "you" }
}
