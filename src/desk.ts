import { Cause, Effect, Exit } from "effect"
import { useSyncExternalStore } from "react"
import { factAce, plural, readable, wordsOf } from "./core/ace.ts"
import { value } from "./core/english.ts"
import { type Context, withStanding } from "./core/flows.ts"
import { build, type Edits, noEdits, type Project } from "./core/project.ts"
import { all, amount, type Answer, fmt, type Query, type Rule, run, vocab } from "./core/query.ts"
import { type Prose, readProse, type Suggestion } from "./core/prose.ts"
import { fromRewrite, sentenceTurns } from "./core/rewrite.ts"
import { suggestions } from "./core/suggest.ts"
import type { Doc, Drawing, Fact, Guide, Sentence, Src } from "./core/types.ts"
import type { Need } from "./core/needs.ts"
import type { Shown } from "./core/flows.ts"
import { Files, Kb, noPast, type Past, type PastSearch, runtime, Store, Words } from "./services.ts"
import { type Passage, passages, searcher } from "./core/sources.ts"

export type View = "ask" | "files" | "search" | "file" | "facts" | "table" | "suggested" | "doubts" | "chat"
export interface Answered extends Omit<Answer, "proof"> { readonly sources: ReadonlyArray<Sentence> }
export interface Side { readonly title: string; readonly head: ReadonlyArray<string>; readonly rows: ReadonlyArray<ReadonlyArray<string>>; readonly sources: ReadonlyArray<Sentence> }
export interface State {
  readonly docs: ReadonlyArray<Doc>; readonly guides: ReadonlyArray<Guide>; readonly needs: ReadonlyArray<Need>; readonly own: ReadonlyArray<Guide>; readonly edits: Edits
  readonly memory: Record<string, string>; readonly standing: ReadonlyArray<Rule>
  readonly suggested: ReadonlyArray<Suggestion>; /** Long sentences that gave no facts yet. */ readonly skipped: ReadonlyArray<Suggestion>; readonly project: Project; readonly ctx: Context; readonly rejected: ReadonlyMap<number, string>
  readonly busy: string; readonly errors: ReadonlyArray<string>
  readonly view: View; readonly back: View; readonly open?: { readonly doc: string; readonly page: number; readonly words: ReadonlyArray<number>; readonly shape?: string; /** Start by tagging. */ readonly tag?: boolean; /** What a new tag is filled in with. */ readonly need?: Shown["need"] }
  readonly past: Past; /** Show the strict ACE sentences instead of plain English. */ readonly ace: boolean
}
const none = build([], [], noEdits), emptyV = vocab([])
let state: State = { docs: [], guides: [], needs: [], own: [], edits: noEdits, memory: {}, standing: [], suggested: [], skipped: [], project: none, ctx: { v: emptyV, project: none, memory: {}, standing: [], suggest: () => [] }, rejected: new Map(), busy: "Starting", errors: [], view: "ask", back: "files", past: noPast, ace: false }
const listeners = new Set<() => void>()
const put = (p: Partial<State>) => { state = { ...state, ...p }; if (p.memory || p.standing) state = { ...state, ctx: { ...state.ctx, memory: state.memory, standing: state.standing } }; listeners.forEach((l) => l()) }
export const useDesk = () => useSyncExternalStore((f) => { listeners.add(f); return () => listeners.delete(f) }, () => state)
export const now = () => state
const blobs = new Map<string, Blob>()

const save = () => runtime.runPromise(Effect.gen(function* () { const s = yield* Store; yield* s.save({ docs: state.docs, guides: state.own, edits: state.edits, memory: state.memory, standing: state.standing }) }))
const failed = (e: Cause.Cause<unknown>) => { const x = Cause.squash(e) as Error; return x?.message ?? String(x) }

const prose = new Map<string, Prose>()
/** Facts proposed from sentences that nothing else has used. Each file is read once. */
const propose = (project: Project): Pick<State, "suggested" | "skipped"> => {
  const settled = new Set(state.edits.settled), tried = new Map(state.edits.proposed.map((s) => [s.id, s])), suggested: Array<Suggestion> = [], skipped: Array<Suggestion> = []
  for (const d of state.docs.filter((d) => !project.copies.has(d.id))) {
    const c = project.cover.get(d.id), taken = (p: number, w: number) => !!c?.used[p]?.has(w) || !!c?.ignored[p]?.has(w)
    const r = prose.get(d.id) ?? readProse(d, taken); prose.set(d.id, r)
    suggested.push(...[...r.suggestions, ...r.skipped.flatMap((s) => tried.get(s.id)?.facts.length ? [tried.get(s.id)!] : [])].filter((s) => !settled.has(s.id)))
    suggested.push(...state.edits.proposed.filter((s) => s.doc === d.id && s.id.startsWith("read:") && !settled.has(s.id)))
    skipped.push(...r.skipped.filter((s) => !tried.has(s.id)))
  }
  return { suggested, skipped }
}
let chain: Promise<void> = Promise.resolve()
/** Turns files and edits into ACE sentences, gives them to the reasoner, and reads back what it now knows. */
const rebuild = () => chain = chain.then(async () => {
  put({ busy: "Turning files into facts" }); await new Promise((r) => setTimeout(r, 20))
  const project = build(state.docs, [...state.guides, ...state.own], state.edits)
  const out = await runtime.runPromiseExit(Effect.gen(function* () { return yield* (yield* Kb).load(project.dictionary, project.sentences.map((s) => [s.id, s.text] as const)) }))
  if (Exit.isFailure(out)) { put({ project, busy: "", errors: [...state.errors, `The reasoner failed: ${failed(out.cause)}`] }); return }
  const v = vocab(out.value.triples)
  put({ project, ...propose(project), rejected: out.value.rejected, ctx: { v, project, memory: state.memory, standing: state.standing, suggest: suggestions(v), docs: state.docs, needs: state.needs }, busy: "" })
  await save()
})

let source: { readonly project: Project; readonly find: ReturnType<typeof searcher> } | undefined
/** On the chat page a file opens inside the conversation. */
const inChat = (src: Src & { readonly tag?: boolean; readonly need?: Shown["need"] }) => window.dispatchEvent(new CustomEvent("show-file", { detail: src }))
const store = <A>(f: (s: typeof Store.Service) => Effect.Effect<A>) => runtime.runPromise(Effect.flatMap(Store, f))
const keepPast = (past: Past) => { put({ past }); void store((s) => s.keepPast(past)) }
const from = () => state.view === "file" ? {} : { back: state.view }
export const desk = {
  start: async () => {
    const out = await runtime.runPromiseExit(Effect.gen(function* () { const f = yield* Files, s = yield* Store; return { guides: yield* f.guides, needs: yield* f.needs, saved: yield* s.load } }))
    if (Exit.isFailure(out)) { put({ busy: "", errors: [failed(out.cause)] }); return }
    const s = out.value.saved
    put({ past: await runtime.runPromise(Effect.flatMap(Store, (x) => x.past)) })
    put({ guides: out.value.guides, needs: out.value.needs, ...(s ? { docs: s.docs, own: s.guides, edits: { ...noEdits, ...s.edits }, memory: s.memory, standing: s.standing ?? [] } : {}) })
    await rebuild()
  },
  add: async (files: ReadonlyArray<File>) => {
    if (!files.length) return
    put({ busy: `Reading ${files.length === 1 ? files[0]!.name : `${files.length} files`}`, errors: [] })
    // A phone that turns its screen off pauses the page, so ask it to stay on while reading.
    const awake = await navigator.wakeLock?.request("screen").catch(() => undefined)
    // Each file is shown and saved as soon as it is read, so nothing is lost if the page closes halfway.
    const r = await runtime.runPromiseExit(Effect.gen(function* () {
      const f = yield* Files, s = yield* Store
      return yield* f.read(files, (busy) => put({ busy }), (d) => Effect.gen(function* () { blobs.set(d.doc.id, d.blob); yield* s.keep(d.doc.id, d.blob); put({ docs: [...state.docs, d.doc] }); yield* Effect.promise(save) }))
    }))
    void awake?.release()
    if (Exit.isFailure(r)) { put({ busy: "", errors: [failed(r.cause)] }); return }
    const fresh = r.value.docs.map((d) => d.doc.id)
    put({ own: [...state.own, ...r.value.guides], errors: r.value.errors.map((e) => `${e.file}: ${e.message}`) })
    await rebuild()
    window.dispatchEvent(new CustomEvent("files-added", { detail: fresh }))
  },
  remove: async (id: string) => { blobs.delete(id); await runtime.runPromise(Effect.gen(function* () { yield* (yield* Store).drop(id) })); put({ docs: state.docs.filter((d) => d.id !== id), ...(state.open?.doc === id ? { open: undefined, view: "files" as const } : {}) }); await rebuild() },
  clear: async () => { for (const d of state.docs) await runtime.runPromise(Effect.gen(function* () { yield* (yield* Store).drop(d.id) })); blobs.clear(); put({ docs: [], own: [], edits: noEdits, memory: {}, standing: [], open: undefined, view: "ask", errors: [] }); desk.clearPast(); await rebuild() },
  blob: async (id: string) => { const b = blobs.get(id) ?? await runtime.runPromise(Effect.gen(function* () { return yield* (yield* Store).blob(id) })); if (b) blobs.set(id, b); return b },
  edit: (f: (e: Edits) => Edits) => { put({ edits: f(state.edits) }); return rebuild() },
  addFact: (fact: Fact, replaces: ReadonlyArray<string> = []) => desk.addText(factAce(fact), fact.src, replaces, fact),
  addText: (text: string, src: ReadonlyArray<Src> = [], replaces: ReadonlyArray<string> = [], fact?: Fact) => desk.edit((e) => ({ ...e,
    added: [...e.added.filter((a) => a.text !== text && !replaces.includes(a.text)), { text, src, ...(fact ? { fact } : {}) }], removed: [...e.removed.filter((r) => r !== text), ...replaces.filter((r) => r !== text)] })),
  removeText: (text: string) => desk.edit((e) => ({ ...e, added: e.added.filter((a) => a.text !== text), removed: [...e.removed.filter((r) => r !== text), text] })),
  same: (a: string, b: string) => desk.edit((e) => ({ ...e, same: [...e.same, [a, b]], apart: e.apart.filter((x) => x !== [a, b].sort().join("|")) })),
  apart: (x: string, others: ReadonlyArray<string>) => desk.edit((e) => ({ ...e, same: e.same.filter(([a, b]) => a !== x && b !== x), apart: [...e.apart, ...others.filter((o) => o !== x).map((o) => [x, o].sort().join("|"))] })),
  accept: (list: ReadonlyArray<{ readonly id: string; readonly facts: ReadonlyArray<Fact> }>) => desk.edit((e) => {
    const fresh = new Map(list.flatMap((s) => s.facts).map((f) => [factAce(f), f]))
    return { ...e, added: [...e.added.filter((a) => !fresh.has(a.text)), ...[...fresh].map(([text, fact]) => ({ text, src: fact.src, fact }))], removed: e.removed.filter((r) => !fresh.has(r)), settled: [...e.settled, ...list.map((s) => s.id)] }
  }),
  reject: (ids: ReadonlyArray<string>) => desk.edit((e) => ({ ...e, settled: [...e.settled, ...ids] })),
  /** Lets the model split long sentences, then reads the short ones with the ordinary reader. Stops when `going` says so. */
  readLong: async (say: (s: string) => void, going: () => boolean) => {
    await runtime.runPromise(Effect.flatMap(Words, (w) => w.load(say)))
    const list = state.skipped, began = Date.now(), done: Array<Suggestion> = []
    const keep = async () => { const ids = new Set(done.map((s) => s.id)); await desk.edit((e) => ({ ...e, proposed: [...e.proposed.filter((s) => !ids.has(s.id)), ...done] })) }
    try {
      for (const [i, s] of list.entries()) {
        if (!going()) break
        const left = i > 1 ? Math.ceil((Date.now() - began) / i * (list.length - i) / 60000) : 0
        say(`Reading long sentences, ${i} of ${list.length}.${left ? ` About ${left} minute${left > 1 ? "s" : ""} left.` : ""}`)
        const doc = state.docs.find((d) => d.id === s.doc); if (!doc) continue
        const out = await runtime.runPromise(Effect.flatMap(Words, (w) => w.write(sentenceTurns(s.text), 250)))
        done.push(fromRewrite(out, s, doc) ?? { ...s, facts: [] })
      }
    } finally { if (done.length) await keep() }
    return { read: done.length, found: done.filter((s) => s.facts.length).length }
  },
  propose: (list: ReadonlyArray<Suggestion>) => desk.edit((e) => ({ ...e, proposed: [...e.proposed, ...list] })),
  settle: (id: string) => desk.edit((e) => ({ ...e, settled: [...e.settled, id] })),
  draw: (doc: string, d: Drawing) => desk.edit((e) => ({ ...e, drawings: { ...e.drawings, [doc]: d } })),
  forgetOne: (k: string) => { const { [k]: _, ...memory } = state.memory; put({ memory }); void save() },
  remember: (k: string, v: string) => { put({ memory: { ...state.memory, [k]: v } }); void save() },
  forget: () => { put({ memory: {} }); void save() },
  standing: (r: ReadonlyArray<Rule>) => { put({ standing: r }); void save() },
  show: (view: View) => put({ view }),
  /** The parts of all files that fit some words best. */
  find: (text: string, limit?: number): { readonly hits: ReadonlyArray<Passage>; readonly missing: ReadonlyArray<string> } => { if (source?.project !== state.project) source = { project: state.project, find: searcher(passages(state.docs, state.project)) }; return source.find(text, limit) },
  /** Gives the reasoner one more rule, reports what would change, and takes it out again. */
  tryRule: (text: string): Promise<{ readonly error: string } | { readonly added: ReadonlyArray<readonly [string, string, string]> }> => {
    const run = chain.then(async () => {
      const load = (extra: ReadonlyArray<readonly [number, string]>) => runtime.runPromise(Effect.flatMap(Kb, (k) => k.load([...state.project.dictionary, ...(extra.length ? wordsOf(text) : [])], [...state.project.sentences.map((s) => [s.id, s.text] as const), ...extra])))
      const id = state.project.sentences.length + 1, had = new Set([...state.ctx.v.byThing.values()].flat().map((t) => t.slice(0, 3).join("|")))
      try { const r = await load([[id, text]]), bad = r.rejected.get(id); return bad ? { error: bad } : { added: r.triples.filter((t) => !had.has(t.slice(0, 3).join("|"))).map((t) => [t[0], t[1], t[2]] as const) } } catch (e) { return { error: (e as Error).message } } finally { await load([]).catch(() => undefined) }
    })
    chain = run.then(() => undefined, () => undefined)
    return run
  },
  /** Several facts at once, after one yes. */
  addFacts: (facts: ReadonlyArray<Fact>, replaces: ReadonlyArray<string> = []) => desk.edit((e) => { const fresh = new Map(facts.map((f) => [factAce(f), f])); return { ...e, added: [...e.added.filter((a) => !fresh.has(a.text) && !replaces.includes(a.text)), ...[...fresh].map(([text, fact]) => ({ text, src: fact.src, fact }))], removed: [...e.removed.filter((r) => !fresh.has(r)), ...replaces.filter((r) => !fresh.has(r))] } }),
  strict: (ace: boolean) => put({ ace }),
  searched: (x: Omit<PastSearch, "at">) => { if (state.past.searches[0]?.text === x.text) return; keepPast({ ...state.past, searches: [{ ...x, at: Date.now() }, ...state.past.searches.filter((s) => s.text !== x.text)].slice(0, 200) }) },
  keepChat: (id: string, title: string, text: string, log: unknown) => { const had = state.past.chats.find((c) => c.id === id), all = [{ id, title, text: text.slice(0, 6000), at: Date.now() }, ...state.past.chats.filter((c) => c !== had)]; keepPast({ ...state.past, chats: all.slice(0, 100) }); for (const c of all.slice(100)) void store((s) => s.dropChat(c.id)); return store((s) => s.keepChat(id, log)) },
  pastChat: (id: string) => store((s) => s.chat(id)),
  dropChat: (id: string) => { keepPast({ ...state.past, chats: state.past.chats.filter((c) => c.id !== id) }); void store((s) => s.dropChat(id)) },
  dropSearch: (text: string) => keepPast({ ...state.past, searches: state.past.searches.filter((s) => s.text !== text) }),
  clearPast: () => { for (const c of state.past.chats) void store((s) => s.dropChat(c.id)); keepPast(noPast) },
  /** On a phone the chat is a page of its own. On a wide screen it is always there. */
  showChat: () => { if (matchMedia("(max-width: 900px)").matches) put({ view: "ask" }) },
  openDoc: (doc: string, page = 0, tag = false) => state.view === "chat" ? inChat({ doc, page, words: [], tag }) : put({ ...from(), view: "file", open: { doc, page, words: [], tag } }),
  openSrc: (s: Src & { readonly tag?: boolean; readonly need?: Shown["need"] }) => state.view === "chat" ? inChat(s) : put({ ...from(), view: "file", open: s }),
  say: (busy: string) => put({ busy }),
  dismiss: () => put({ errors: [] })
}

const sentencesOf = (ids: Iterable<number>) => [...new Set(ids)].map((i) => state.project.sentences[i]).filter((s): s is Sentence => !!s)
export const answer = async (q: Query): Promise<Answered> => {
  const { v } = state.ctx
  const { proof, ...a } = await runtime.runPromise(Effect.gen(function* () { const kb = yield* Kb; return yield* run(q, v, kb.ask) }).pipe(Effect.catch((e) => Effect.succeed({ query: q, headline: `Something went wrong while working this out: ${e.message}`, failed: true, detail: [], things: [], records: [], ace: [], steps: [], proof: [] } as Answer))))
  return { ...a, sources: sentencesOf(proof) }
}
export const record = (x: string): Side => {
  const all = [...state.ctx.v.byThing.values()].flat(), own = all.filter((t) => t[0] === x), named = all.filter((t) => t[2] === x && t[0] !== x)
  const group = new Map<string, Set<string>>(); const add = (k: string, s: string) => group.set(k, (group.get(k) ?? new Set()).add(s))
  for (const t of own) { add(t[1] === "type" ? "is a" : t[1] === "quality" ? "is" : readable(t[1]), value(t[2])) }
  for (const t of named) add(`${readable(t[1])} of`, readable(t[0]))
  return { title: readable(x), head: ["", ""], rows: [...group].map(([k, s]) => [k, [...s].join(", ")]), sources: sentencesOf([...own, ...named].flatMap((t) => t[3])) }
}
export const compare = async (field: string, a: string, b: string): Promise<Side> => {
  const [t, p] = field.split(":") as [string, string], title = `${readable(a)} and ${readable(b)}`
  if (t === "type") { const x = record(a), y = record(b), keys = [...new Set([...x.rows, ...y.rows].map((r) => r[0]!))]; return { title, head: ["", readable(a), readable(b)], rows: keys.map((k) => [k, x.rows.find((r) => r[0] === k)?.[1] ?? "", y.rows.find((r) => r[0] === k)?.[1] ?? ""]), sources: [...x.sources, ...y.sources] } }
  const type = state.ctx.v.types.get(t)!, props = [...type.props.values()].filter((q) => q.things > type.things.size * 0.3 && q.name !== p)
  const qs: Array<[string, Omit<Query, "where">]> = [[`Number of ${readable(plural(t))}`, { find: t, want: "count" }], ...props.filter((q) => q.kind === "num").map((q): [string, Omit<Query, "where">] => [`Total ${readable(q.name)}`, { find: t, want: "sum", of: q.name }]), ...props.filter((q) => q.kind === "name" && q.multi).slice(0, 4).map((q): [string, Omit<Query, "where">] => [`Different ${readable(plural(q.name))}`, { find: q.name, via: t, want: "count" }])]
  const rows: Array<Array<string>> = [], src = new Map<string, Sentence>()
  for (const [label, q] of qs) { const row = [label]; for (const x of [a, b]) { const r = await answer(withStanding({ ...q, where: all({ field: p, operator: "=", value: x }) }, state.ctx)); row.push(r.headline); for (const s of r.sources) src.set(s.text, s) } rows.push(row) }
  return { title, head: ["", readable(a), readable(b)], rows, sources: [...src.values()] }
}
