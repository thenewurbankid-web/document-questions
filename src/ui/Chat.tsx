import { useEffect, useLayoutEffect, useMemo, useRef, useState } from "react"
import { plural, properName, readable, singular } from "../core/ace.ts"
import { aboutOne, type Before, follow, leans, whole, wholeTurns } from "../core/follow.ts"
import { type Action, anything, aside, type Ask, explained, type Learn, fill, type FlowId, grouped, hear, menu, next, type Panel, type Slots, wholeAsk } from "../core/flows.ts"
import { matcher, type Option } from "../core/fuzzy.ts"
import { meaning } from "../core/mind.ts"
import { tidy } from "../core/tidy.ts"
import { isQuestion } from "../core/telling.ts"
import { plain, reply, say, understood } from "../core/english.ts"
import { choices, conditions, picked, pickTurns, ruleGrammar, ruleTurns } from "../core/ruling.ts"
import { answerGrammar, answerTurns, type Cited, cited, otherWords, type Passage, together, wordGrammar, wordsIn, wordTurns } from "../core/sources.ts"
import { type Article, inArticle, known, nearest, knownTurns, webAsk } from "../core/outside.ts"
import type { Turn } from "../core/rewrite.ts"
import type { PastSearch } from "../services.ts"
import { factFrom } from "../core/project.ts"
import { columnsOf, measure } from "../core/mapping.ts"
import { ColumnForm } from "./Columns.tsx"
import { type At, InlineFile } from "./FileView.tsx"
import { Mind } from "./Mind.tsx"
import { plan, type Query, type Rule } from "../core/query.ts"
import { History } from "./History.tsx"
import { AddFiles, Doubts, Facts, FilesPane, TableView } from "./Panels.tsx"
import { Cites, Passages } from "./Passages.tsx"
import { handed } from "./Search.tsx"
import { type Need, Waiting as Waiter } from "./Need.tsx"
import { Suggested } from "./Suggested.tsx"
import { question, questionGrammar, questionTurns } from "../core/rewrite.ts"
import { answer, type Answered, compare, desk, now, record, type Side, useDesk } from "../desk.ts"
import { canRunModels, lookUp, runtime, Words, wordModel, wordsReady } from "../services.ts"
import { Effect } from "effect"
import { Result, SideBySide } from "./Answer.tsx"

interface Msg { readonly id: number; readonly from: "you" | "tool"; readonly lines: ReadonlyArray<string>; readonly ask?: Ask; readonly answered?: Answered; readonly side?: Side; readonly menu?: boolean; /** Something the rules could not do alone, which the model may help with. */ readonly ai?: { readonly for: "question" | "rule" | "answer"; readonly text: string; readonly slots?: Slots }; readonly file?: At; readonly panel?: Panel; readonly found?: { readonly list: ReadonlyArray<Passage>; readonly words: ReadonlyArray<string> }; readonly cites?: ReadonlyArray<Cited>; readonly code?: string; /** A question the files leave open, which may be answered from elsewhere. */ readonly outside?: string; /** The page the last answer came from, when the question goes on from it. */ readonly topic?: string; /** What is missing, with the files it may be in. */ readonly need?: Need & { readonly files: ReadonlyArray<At & { readonly name: string }>; readonly parts: number }; /** Waiting for the person to mark it. */ readonly wait?: Need; readonly web?: ReadonlyArray<Article>; /** What this answer is about, for messages that point back to it. */ readonly about?: Before; /** Nothing before this counts any more. */ readonly cut?: boolean; /** Read as a follow-up, which may be wrong. */ readonly alone?: string; readonly keep?: ReadonlyArray<Rule>; /** Where an answer comes from when it is not from the files. */ readonly apart?: string; /** A file whose columns are worth checking. */ readonly columns?: string }
/** What later messages can point back to, taken from the conversation itself, so a reopened chat still knows it. */
const beforeOf = (log: ReadonlyArray<Msg>): Before | undefined => {
  let listed: ReadonlyArray<string> | undefined, out: Before | undefined
  for (const m of log) {
    if (m.cut) { out = undefined; listed = undefined; continue }
    const a = m.answered
    if (a && !a.failed) { const things = a.things.map((t) => t.name); if (things.length > 1) listed = things; out = { query: a.query, things, records: a.records, ...(a.top ? { top: a.top } : {}), ...(listed ? { listed } : {}) } }
    else if (m.about) { if (m.about.things.length > 1) listed = m.about.things; out = { ...m.about, ...(listed ? { listed } : {}) } }
    // After a page from the web, the talk is about that page and no longer about the last records.
    else if (m.web) out = undefined
    else if (m.found) out = { things: [], files: together(m.found.list).flatMap((g) => g.first.src ? [g.first.src] : []) }
  }
  return out
}
/** The last exchanges as plain text, for the model. */
const talkOf = (log: ReadonlyArray<Msg>): ReadonlyArray<readonly [string, string]> => {
  const out: Array<[string, string]> = []
  for (const m of log) if (m.cut) out.length = 0; else if (m.from === "you") out.push([m.lines.join(" "), ""]); else if (out.length) out.at(-1)![1] += ` ${m.ask ? "" : m.lines.join(" ")} ${m.answered && !m.answered.failed ? `${reply(m.answered.query, m.answered.headline, m.answered.things.length).join("")} ${m.answered.things.slice(0, 5).map((t) => readable(t.name)).join(", ")}` : ""} ${m.cites?.map((c) => c.text).join(" ") ?? ""} ${m.web?.[0] ? `${m.web[0].title}. ${m.web[0].text}` : ""}`.replace(/\s+/g, " ")
  return out.slice(-2)
}
type Waiting = { readonly flow: FlowId; readonly slots: Slots; readonly ask: Ask } | { readonly clarify: string; readonly key: string; readonly text: string; readonly ask: Ask }
let id = 0
const wantsFigure = (t: string) => /\b(?:calculate|compute|total|sum|add up|average|how many|count|number of)\b/i.test(t)
const isCalc = (w: string) => /^(calculate|compute|total|sum|average|count|number|add|up|altogether|whole|all)$/i.test(w)
const plainWords = (t: string) => wordsIn(t).join(" ") || t
/** Something changed elsewhere that the conversation should show. */
const on = (name: string, f: (detail: any) => void) => { const g = (e: Event) => f((e as CustomEvent).detail); window.addEventListener(name, g); return () => window.removeEventListener(name, g) }
const intro: Msg = { id: 0, from: "tool", lines: ["What do you want to know?"] }

/** The panel talks only through this component, so a model can take over the same place later. */
export const Chat = () => {
  const { ctx, standing, busy, view, docs } = useDesk(), chat = useRef<string>(crypto.randomUUID()), [past, setPast] = useState(false), place = useRef(0), learning = useRef<(Learn & { readonly rules: ReadonlyArray<Rule>; readonly type: string; readonly then: string }) | undefined>(undefined)
  const [log, setLog] = useState<ReadonlyArray<Msg>>([intro]), [text, setText] = useState(""), [waiting, setWaiting] = useState<Waiting>(), [working, setWorking] = useState(false), [step, setStep] = useState(""), [gpu, setGpu] = useState<boolean>(), [mind, setMind] = useState(false)
  useEffect(() => { void canRunModels().then(setGpu) }, [])
  const end = useRef<HTMLDivElement>(null), input = useRef<HTMLInputElement>(null)
  useEffect(() => { const log = end.current?.closest(".log"); if (log) log.scrollTop = log.scrollHeight }, [log, working])
  // Each chat is kept in this browser from its first question on.
  useEffect(() => { const first = log.find((m) => m.from === "you"); if (!first || working) return; const t = setTimeout(() => void desk.keepChat(chat.current, first.lines[0]!.slice(0, 90), log.flatMap((m) => m.lines).join(" "), log), 400); return () => clearTimeout(t) }, [log, working])
  const fresh = () => { chat.current = crypto.randomUUID(); setWaiting(undefined); setLog([intro]) }
  const reopen = async (old: string) => { const had = await desk.pastChat(old) as ReadonlyArray<Msg> | undefined; if (!had?.length) return; chat.current = old; id = Math.max(id, ...had.map((m) => m.id)); setWaiting(undefined); setLog(had) }
  // Coming back from a file returns to the same place in the chat.
  useLayoutEffect(() => { const log = end.current?.closest(".log"); if (log) log.scrollTop = place.current }, [view])
  const post = (m: Omit<Msg, "id">) => setLog((l) => [...l, { ...m, id: ++id }])
  const tool = (lines: ReadonlyArray<string>, more: Partial<Msg> = {}) => post({ from: "tool", lines, ...more })

  const act = async (a: Action, lines: ReadonlyArray<string>) => {
    if (lines.length) tool(lines)
    setWorking(true)
    try {
      if (a.do === "query") tool([], { answered: await answer(a.query) })
      if (a.do === "record") tool([], { side: record(a.thing), about: { things: [a.thing], ...(a.asked ? { asked: a.asked } : {}) } })
      if (a.do === "compare") tool([], { side: await compare(a.field, a.a, a.b), about: { things: [a.a, a.b] } })
      if (a.do === "doubts") { if (now().view === "chat") tool([], { panel: "doubts" }); else desk.show("doubts") }
      if (a.do === "save") { const open = log.findLast((m) => m.cut || m.answered || m.need || m.wait), n = open?.wait ?? open?.need
        // "The area of Road 1 is 500 sq ft", said while roads are awaited, also makes Road 1 a road.
        const bare = n?.kind ? [...new Set(a.facts.map((f) => f.thing))].filter((x) => x.toLowerCase().startsWith(`${n.kind}-`) && !a.facts.some((f) => f.thing === x && f.property === "type") && !now().ctx.v.types.get(n.kind!)?.things.has(x)) : []
        await desk.addFacts([...bare.map((x) => factFrom(x, "type", n!.kind!, [])), ...a.facts], a.replaces); tool([now().rejected.size ? "I saved it, but the reasoner can't read some sentences. They are at the top of the Facts page, under All sentences." : "Done, that is saved. My answers use it from now on."]); if (n) post({ from: "tool", lines: [], wait: { text: n.text, ...(n.kind ? { kind: n.kind } : {}), ...(n.prop ? { prop: n.prop } : {}) } }) }
      if (a.do === "group") { const r = await answer({ ...a.query, want: "list" }), g = grouped(a.query, a.by, r.things.map((t) => t.name), now().ctx.v); tool([], { side: { title: "", ...g, sources: r.sources }, about: { query: a.query, things: r.things.map((t) => t.name) } }) }
      if (a.do === "search") await look(a.text, isQuestion(a.text) ? undefined : false)
      if (a.do === "file") { const s = { ...a.src, tag: a.tag }; if (now().view === "chat") { tool([a.tag ? `Here is ${nameOf(s.doc)}. Mark the part you mean, then name it and add its facts.` : `Here is ${nameOf(s.doc)}.`], { file: s, about: { things: [], files: [a.src] } }) } else desk.openSrc(s) }
      if (a.do === "panel") { if (a.panel === "history") { if (now().view === "chat") setPast(true); else desk.show("chat") } else if (now().view === "chat") tool([], { panel: a.panel }); else desk.show(a.panel) }
      if (a.do === "rule") await rule(a.text, a.type, a.then, a.learn && { ...a.learn, rules: a.rules ?? [] })
    } finally { setWorking(false) }
  }
  const go = async (flow: FlowId, slots: Slots) => {
    const s = next(flow, slots, now().ctx)
    if ("ask" in s) { setWaiting({ flow, slots, ask: s.ask }); tool([...(s.ask.say ?? []), s.ask.text], { ask: s.ask }) }
    else { setWaiting(undefined); await act(s.action, s.say) }
  }
  const nameOf = (doc: string) => now().docs.find((d) => d.id === doc)?.name ?? "the file"
  /** Runs the model once. What it writes is checked by the caller, and gives null when it could not run. */
  const write = async (turns: ReadonlyArray<Turn>, max: number, grammar: string | undefined, doing: string): Promise<string | null> => {
    setWorking(true); setStep("Loading the model")
    try { return await runtime.runPromise(Effect.gen(function* () { const w = yield* Words; yield* w.load(setStep); wordsReady.set(); setStep(doing); return yield* w.write(turns, max, grammar) })) }
    catch (e) { tool([`The AI model could not run: ${(e as Error).message}`]); return null } finally { setWorking(false); setStep("") }
  }
  /** Turning it on loads it at once, so the wait and any problem show here and not in the middle of a question. */
  const turnOn = async () => {
    setWorking(true); setStep("Loading the model")
    try { await runtime.runPromise(Effect.gen(function* () { const w = yield* Words; yield* w.load(setStep) })); wordsReady.set(); tool(["The AI is on. Ask in your own words, and I'll use it when the plain rules aren't enough. Counts and totals still come from the rules."]) }
    catch (e) { tool([`The AI model could not start here: ${(e as Error).message}`, "Everything else still works without it."]) } finally { setWorking(false); setStep("") }
  }
  /** Asks where the missing thing is. The file they pick opens here, ready to mark. */
  const askFor = (need: Need, why: ReadonlyArray<string>, hits: ReadonlyArray<Passage>) => {
    const docs = now().docs, unread = docs.filter((d) => d.kind === "image" && !now().edits.drawings[d.id]?.marks.some((m) => m.name && m.kind)), at = [...new Map(hits.flatMap((h) => h.src && !unread.some((d) => d.id === h.src!.doc) ? [[h.src.doc, h.src] as const] : [])).values()].slice(0, 2), rest = docs.filter((d) => d.kind !== "ace" && !unread.includes(d) && !at.some((x) => x.doc === d.id) && !now().project.copies.has(d.id))
    const files = [...unread.map((d) => ({ doc: d.id, page: 0, words: [] as ReadonlyArray<number>, name: d.name })), ...at.map((x) => ({ ...x, name: nameOf(x.doc) })), ...rest.map((d) => ({ doc: d.id, page: 0, words: [] as ReadonlyArray<number>, name: d.name }))].slice(0, 5)
    tool([...why, unread.length ? `${unread.length === 1 ? `${unread[0]!.name} is a picture I haven't read, so it may be there.` : `${unread.length} pictures haven't been read, so it may be there.`}` : "", need.list ? `Add that list here${files.length ? ", or pick a file that shows it and I'll open it" : ""}.` : files.length ? `Where can I find it? Pick a file and I'll open it here, so you can show me.${need.prop && !need.each ? ` If you know the ${readable(need.prop)}, just type it.` : ""}` : "Add the file that has it, or tell me here."].filter(Boolean), { need: { ...need, files, parts: hits.length } })
  }
  const load = (need: Need, f: At & { readonly name: string }) => {
    const { files: _, parts: __, ...n } = need as Need & { files?: unknown; parts?: unknown }, { name, ...src } = f, kind = n.kind && readable(n.kind), pic = now().docs.find((d) => d.id === f.doc)?.kind === "image"
    post({ from: "you", lines: [name] })
    tool([`Here is ${name}. ${n.list ? `Mark each ${kind || "one"}${n.prop ? ` and give its ${readable(n.prop)}` : ""}. Then tell me which are left, for example "${kind || "number"} 5 is available".` : kind ? `Mark each ${kind}, and give its ${readable(n.prop ?? "figure")}.` : "Mark the part that answers it, then name it and add what it says."}${pic && n.prop && /^(area|size)$/.test(n.prop) ? " If you set the scale first, I can estimate the area of each box for you." : ""}`], { file: { ...src, tag: true, ...(n.kind || n.prop ? { want: { kind: n.kind ?? "", prop: n.prop ?? "" } } : {}) }, about: { things: [], files: [src] } })
    post({ from: "tool", lines: [], wait: n })
  }
  /** The model only rewords the question. The person confirms the wording, and the rules work out the answer. */
  const reword = async (t: string) => {
    setWaiting(undefined)
    const { v } = now().ctx, out = await write(questionTurns(t, v), 64, questionGrammar(t, v), "Rewording your question"), q = out === null ? null : question(out, t)
    if (q && hear(q, now().ctx, true).kind === "flow") { const ask: Ask = { slot: "reword", text: `Do you mean "${q}"?`, options: [{ label: "Yes", value: q }, { label: "No", value: "" }] }; setWaiting({ clarify: ask.text, key: "reword", text: t, ask }); tool([ask.text], { ask }) }
    else await look(t, out !== null)
  }
  /** Looks through the words of every file. With the model it also answers, using only the parts it found. */
  const look = async (t: string, ai = !!gpu && wordsReady.get()) => {
    if (anything(t)) { const ideas = now().ctx.suggest("", 5), names = now().docs.slice(0, 5).map((d) => d.name); tool([names.length ? `You have ${new Intl.ListFormat("en").format([...names, ...(now().docs.length > 5 ? [`${now().docs.length - 5} more files`] : [])])}.` : "There are no files yet. Add one first.", ...(ideas.length ? ["You could ask one of these, or type a name, place or number to look for."] : [])], ideas.length ? { ask: { slot: "suggest", text: "", options: ideas.map((c) => ({ label: c.text, value: c.query })) } } : {}); return }
    desk.searched({ text: t })
    const { hits, missing } = desk.find(t), quoted = (ws: ReadonlyArray<string>) => ws.map((w) => `"${w}"`).join(" or ")
    const answerFrom = async (list: ReadonlyArray<Passage>) => { const out = await write(answerTurns(t, list), 220, answerGrammar(list.length), "Reading the parts that match"); return out === null ? null : cited(out, list, t) }
    const show = (list: ReadonlyArray<Passage>, words: ReadonlyArray<string>, lead: string) => { const n = together(list).length, files = new Set(list.flatMap((h) => [h, ...(h.also ?? [])]).map((h) => h.name)); tool([`${lead} ${n === 1 ? "1 part" : `${n} parts`} of ${files.size === 1 ? [...files][0] : `${files.size} files`}.`], { found: { list, words } }) }
    // A count or a total needs facts. Parts of files that merely share a word would only mislead.
    const figure = wantsFigure(t), lines = hits.length && ai ? await answerFrom(hits) : null
    if (figure && !lines?.length && now().ctx.v.types.size) {
      const v = now().ctx.v, numbers = new Set([...v.types.values()].flatMap((x) => [...x.props.values()].filter((p) => p.kind === "num").flatMap((p) => p.name.split("-")))), isFigure = (w: string) => numbers.has(singular(w)) || /^(area|size|length|width|height|price|cost|amount|value|quantity|weight)$/.test(singular(w))
      const ws = wordsIn(t).map((w) => w.toLowerCase()).filter((w) => !isCalc(w)), things = ws.filter((w) => !isFigure(w) && !/\d/.test(w)), prop = ws.find(isFigure), kind = things.at(-1) && singular(things.at(-1)!)
      askFor({ text: t, ...(kind ? { kind } : {}), ...(prop ? { prop: singular(prop) } : {}) }, [kind && !v.types.has(kind) ? `I have no facts about ${readable(plural(kind))} yet, so I can't work that out.` : "The facts I have don't give that figure."], hits); return
    }
    const earlier = log.findLast((m) => m.cut || m.answered || m.found || m.web?.length)?.web?.[0], said = inArticle(wordsIn(t), earlier), topic = said !== null && earlier ? { topic: earlier.title } : {}
    if (!hits.length) {
      // Other words are only worth showing when they lead to an answer. Otherwise the files simply don't mention it.
      if (ai && wordsIn(t).length) { const more = otherWords(await write(wordTurns(t), 40, wordGrammar, "Trying other words") ?? ""), again = more.length ? desk.find(more.join(" ")) : undefined, lines = again?.hits.length ? await answerFrom(again.hits) : null
        if (again && lines?.length) { const used = more.filter((w) => !again.missing.includes(w)); tool([`Your files don't use those words, so I looked for ${quoted(used)} instead.`]); tool([], { cites: lines }); show(again.hits, used, "This comes from"); return } }
      if (said !== null) { tool([`Your files don't mention ${quoted(missing)}, but the Wikipedia page about ${earlier!.title} does:`, said]); tool([], { outside: t, ...topic }); return }
      const near = now().ctx.suggest(t, 3); tool([missing.length ? `Your files don't mention ${quoted(missing)}.` : "I couldn't find that in your files.", near.length ? "You could ask one of these instead:" : "You can ask about any name, place or number in them."], near.length ? { ask: { slot: "suggest", text: "", options: near.map((c) => ({ label: c.text, value: c.query })) } } : {})
      tool([], { outside: t }); return
    }
    if (lines?.length) { tool([], { cites: lines }); show(hits, wordsIn(t), "This comes from") }
    else if (missing.length) { tool([`Your files don't mention ${quoted(missing)}.`]); show(hits.slice(0, 2), wordsIn(t), "The closest I found is") }
    else show(hits, wordsIn(t), lines ? "These parts don't answer it clearly, so please check them yourself. I found" : "I found")
    if (!lines?.length && (ai || missing.length)) tool([], { outside: t })
    // An open question about these very parts is worth settling now.
    const near = new Set(hits.flatMap((h) => h.src ? h.src.words.map((w) => `${h.src!.doc} ${h.src!.page} ${w}`) : [])), d = now().project.doubts.find((x) => x.src?.words.some((w) => near.has(`${x.src!.doc} ${x.src!.page} ${w}`)))
    if (d) { const ask: Ask = { slot: "doubt", text: `One thing I wasn't sure about here: ${d.text}`, options: d.kind === "same" ? [{ label: "Yes, the same", value: "same" }, { label: "No, different", value: "apart" }] : [{ label: "Show me in the file", value: "show" }, { label: "It is fine as it is", value: "settle" }] }; setWaiting({ clarify: ask.text, key: `doubt:${d.id}`, text: t, ask }); tool([ask.text], { ask }) }
    else if (gpu && !ai) post({ from: "tool", lines: [], ai: { for: "answer", text: t } })
  }
  /** The model's own knowledge, never mixed with what the files say. */
  const general = async (t: string) => {
    const out = await write(knownTurns(t), 160, undefined, "Thinking about it"), text = out === null ? null : known(out)
    if (text) tool([text], { from: "tool", apart: "Not from your files. This is the AI's own memory. It is often wrong about names, so please check it." }); else if (out !== null) tool(["The AI isn't sure about this, so it gave no answer."])
  }
  const wikipedia = async (words: string, topic = "") => {
    setWorking(true); setStep("Looking on Wikipedia")
    try { const found = await nearest(await runtime.runPromise(lookUp(`${words} ${topic}`.trim())), words); if (found.length) tool([], { web: found, apart: "Not from your files. This is from Wikipedia." }); else tool([`Wikipedia has nothing on "${words}" either.`]) }
    catch { tool(["I couldn't reach Wikipedia. Please check your connection and try again."]) } finally { setWorking(false); setStep("") }
  }
  /** Shows what a new rule would change, and keeps it only after a yes. */
  const rule = async (text: string, type: string, then: string, learn?: Learn & { readonly rules: ReadonlyArray<Rule> }) => {
    learning.current = learn && { ...learn, type, then }
    setStep("Checking what this rule changes")
    const r = await desk.tryRule(text); setStep("")
    if ("error" in r) { tool(["I couldn't turn that into a rule the reasoner accepts. Please try shorter or plainer words."], { code: text }); return }
    const word = then.replace(/^an? /, "").toLowerCase().replace(/[^a-z0-9]+/g, "-"), hit = [...new Set(r.added.filter((t) => t[2] === word).map((t) => t[0]))], more = r.added.length - r.added.filter((t) => t[2] === word).length, n = hit.length
    const already = now().ctx.v.types.get(type)?.qualities.get(word) ?? 0
    const ask: Ask = { slot: "rule", text: n ? learn ? `Is that what you mean by ${readable(then)}?` : "Shall I save this rule?" : "Shall I save it anyway, for files you add later?", options: [{ label: learn ? "Yes, and remember it" : "Yes, save it", value: "yes" }, ...(learn && !learn.not ? [{ label: "Only for this question", value: "once" }] : []), { label: learn ? "No, let me explain" : "No", value: "no" }] }
    setWaiting({ clarify: ask.text, key: "rule", text, ask })
    tool([`This is the rule as I understand it. ${plain(text)}`, n ? `It makes ${n} ${readable(n === 1 ? type : plural(type))} ${readable(then)}: ${hit.slice(0, 8).map(readable).join(", ")}${n > 8 ? ` and ${n - 8} more` : ""}.${already ? ` ${already} already were.` : ""}${more ? ` Your other rules then add ${more} more ${more === 1 ? "fact" : "facts"}.` : ""}` : `Right now it changes nothing${already ? `, because the ${already} that match are already ${readable(then)}` : ""}.`, ask.text], { ask, code: text })
  }
  /** Finds out which records a person means by words the rules can't read. */
  const means = async (t: string, slots: Slots) => {
    const lines = conditions(t, now().ctx.v), out = await write(ruleTurns(t, lines), 64, ruleGrammar(lines), "Working out which records you mean"), line = out?.replace(/<think>[\s\S]*?<\/think>/g, "").trim().replace(/^"|"$/g, "") ?? "NONE"
    const h = lines.includes(line) ? hear(`rule: every ${line} is ${String(slots["then"]).replace(/^an? /, "")}`, now().ctx) : undefined
    if (h?.kind === "flow" && h.flow === "rule" && h.slots["rules"]) { if (!slots["learn"]) tool([`I take "${t}" to mean the ${line}.`]); await go("rule", { ...h.slots, ...(slots["learn"] ? { learn: slots["learn"], then: slots["then"] } : {}) }) } else await go("rule", slots)
  }
  const read = async (t: string, again = false, alone = false): Promise<void> => {
    const talked = aside(t), b = alone || again ? undefined : beforeOf(log), last = log.findLast((m) => m.answered)?.answered
    if (talked === "thanks") { tool(["You're welcome."]); return }
    if (talked === "mind") { setMind(true); tool([...Object.values(meaning(beforeOf(log))), "The panel What I understand shows this, and you can correct it there."]); return }
    if (talked === "asked") { const asked = log.filter((m) => m.from === "you").slice(-5).map((m) => m.lines[0]!); tool(asked.length ? ["Your last questions in this chat were:", ...asked] : ["You haven't asked anything in this chat yet."]); return }
    if (talked === "why" && b && last) { tool([`To work that out, I had to ${plan(last.query, now().ctx.v).join(", then ")}.`, `It rests on ${last.sources.length} ${last.sources.length === 1 ? "fact" : "facts"} from your files. Open "How I got this" under the answer to see each one.`]); return }
    // While a figure is missing, a bare number is the answer to it.
    const open = alone ? undefined : log.findLast((m) => m.cut || m.answered || m.need || m.wait), need = open?.wait ?? open?.need, said = need?.prop && !need.each ? /^(?:(?:it|they|that|this)(?:'s| is| are)?|about|around|approx(?:imately)?|roughly|total|in total|the (?:total )?[a-z]+ is)?\s*(?:about |around )?([\d][^?]*)$/i.exec(t.trim())?.[1]?.replace(/\s+(?:in total|total|altogether)$/i, "") : undefined
    if (need?.prop && said && measure(said)?.k === "num") {
      const thing = properName(need.kind ? `All ${plural(need.kind)}` : "Total"), facts = [...(need.kind ? [factFrom(thing, "type", need.kind, [])] : []), factFrom(thing, need.prop, said, [])]
      await go("tell", { facts, against: [] }); return
    }
    const linked = b ? follow(t, { ...now().ctx }, b) : null
    if (linked) {
      const g = linked.heard
      if (g.kind === "flow") await go(g.flow, g.slots); else if (g.kind === "clarify") { const ask: Ask = { slot: "", text: g.ask, options: g.options }; setWaiting({ clarify: g.ask, key: g.key, text: t, ask }); tool([g.ask], { ask }) } else if (g.kind === "none") { setWaiting(undefined); if (g.need) askFor({ text: t, each: true, linked: true, ...g.need }, [g.why], []); else tool([g.why]) } else if (g.kind === "menu") tool([], { menu: true })
      if (linked.guess || linked.keep) post({ from: "tool", lines: [], ...(linked.guess ? { alone: t } : {}), ...(linked.keep ? { keep: linked.keep } : {}) })
      return
    }
    // A message that leans on what was read in the files, or that the rules can't link, is first made whole.
    const talk = alone || again ? [] : talkOf(log), point = talk.length > 0 && leans(tidy(t, now().ctx.v).text)
    if (point && hear(t, now().ctx).kind === "none") {
      if (gpu && wordsReady.get()) {
        // The model picks among the filters that fit the records shown last. It only proposes, and the person says whether that is what they meant.
        const base = b?.query && (b.query.via ?? b.query.find), confirm = (text: string, value: unknown) => { const ask: Ask = { slot: "reword", text: `Do you mean ${text}?`, options: [{ label: "Yes", value }, { label: "No", value: "" }] }; setWaiting({ clarify: ask.text, key: "linked", text: t, ask }); tool([ask.text], { ask }) }
        if (base) {
          const from = choices(t, now().ctx.v, base), lines = [...from.keys()], out = lines.length ? await write(pickTurns(t, lines), 64, ruleGrammar(lines), "Linking this to what we said before") : null, rule = picked(out ?? "", from)
          if (rule) { const q: Query = { ...b!.query!, where: { combinator: "and", rules: [...b!.query!.where.rules, rule] } }; confirm(understood(q), q); return }
        }
        const out = await write(wholeTurns(talk, t), 60, undefined, "Linking this to what we said before"), q = out === null ? null : whole(out, talk, t); if (q) { confirm(`"${q}"`, q); return }
      }
      else if (b?.files) { setWaiting(undefined); tool(["I searched for this together with your question before it."]); await look(`${t} ${talk.at(-1)![0]}`); return }
    }
    const web = webAsk(t); if (web) { setWaiting(undefined); await wikipedia(web); return }
    const at = now().view === "file" ? now().open : undefined, heard = hear(t, { ...now().ctx, ...(at ? { here: { doc: at.doc, page: at.page, words: [] } } : {}) }, again), h = heard.kind === "none" ? aboutOne(t, now().ctx)?.heard ?? heard : heard
    if (h.kind === "flow" && h.flow === "rule" && h.slots["learn"]) {
      const s = next("rule", h.slots, now().ctx), type = h.slots["find"].find as string, word = h.slots["then"] as string
      if (!("ask" in s) || !s.ask.options.length) { setWaiting(undefined); askFor({ text: t, kind: type }, [`I don't know how to tell if a ${readable(type)} is ${word}, and my facts about ${readable(plural(type))} don't say.`], []); return }
      // The model may see which facts fit the word. The person still decides.
      if (gpu && wordsReady.get()) await means(`${word} ${readable(plural(type))}`, h.slots); else await go("rule", h.slots)
      return
    }
    if (h.kind === "flow" && h.flow === "rule" && h.slots["when"] && !h.slots["rules"] && gpu) { if (wordsReady.get()) await means(h.slots["when"], h.slots); else { await go("rule", h.slots); post({ from: "tool", lines: [], ai: { for: "rule", text: h.slots["when"], slots: h.slots } }) } return }
    if (h.kind === "menu") { setWaiting(undefined); tool(["I can help with any of these. You can also just ask in your own words."], { menu: true }) }
    else if (h.kind === "flow") await go(h.flow, h.slots)
    else if (h.kind === "keep") { desk.standing([...now().standing, ...h.rules]); setWaiting(undefined); tool([`From now on I'll only use records ${h.rules.map(say).join(" and ")}.`, "You can see this above the box where you type, and remove it there."]) }
    else if (h.kind === "clarify") { const ask: Ask = { slot: "", text: h.ask, options: h.options }; setWaiting({ clarify: h.ask, key: h.key, text: t, ask }); tool([h.ask], { ask }) }
    else if (h.kind === "none" && h.need) { setWaiting(undefined); askFor({ text: t, each: true, ...h.need }, [h.why], desk.find(t).hits) }
    else if (gpu && wordsReady.get() && !again && now().ctx.v.types.size) await reword(t)
    else if (!now().docs.length && !now().ctx.v.types.size) { setWaiting(undefined); tool([h.why]) }
    else {
      setWaiting(undefined); const found = desk.find(t).hits.length > 0
      if (found || !h.close.length) { if (found && !wantsFigure(t)) tool(["That isn't among the facts, so I looked through the files."]); await look(t) }
      else tool([h.why, "These questions are close to it:"], { ask: { slot: "suggest", text: "", options: h.close.map((c) => ({ label: c.text, value: c.query })) } })
      if (gpu && !found && !again && !wordsReady.get() && now().ctx.v.types.size) post({ from: "tool", lines: [], ai: { for: "question", text: t } })
    }
  }
  const choose = async (o: Option, m?: Msg) => {
    post({ from: "you", lines: [o.label] })
    if (m?.ask?.slot === "suggest") { await go(...fromQuery(o.value)); return }
    const w = waiting; if (!w) return
    if ("clarify" in w) { if (w.key === "lookup") { if (o.value) await go("lookup", { thing: o.value }); else { setWaiting(undefined); await look(w.text) } } else if (w.key === "linked") { setWaiting(undefined); if (!o.value) tool(["All right. Please say it in other words, or name what you mean."]); else if (typeof o.value === "string") await read(o.value, false, true); else await ask1(o.value as Query, []) }
      else if (w.key === "reword") { setWaiting(undefined); if (o.value) await read(String(o.value), true); else await look(w.text) }
      else if (w.key === "rule") { const l = learning.current; learning.current = undefined; setWaiting(undefined); if (o.value === "yes") { setWorking(true); await desk.addText(w.text); setWorking(false); tool(["Done, the rule is saved. You can see it or remove it on the Facts page, under All sentences."]); if (l) await ask1(l.query, [{ field: "quality", operator: l.not ? "!=" : "=", value: l.then }]) }
        else if (o.value === "once" && l) await ask1(l.query, l.rules, [`For this question, I take "${readable(l.then)}" to mean ${readable(plural(l.type))} ${l.rules.map(say).join(" and ")}.`])
        else if (l) await go("rule", { find: { find: l.type }, then: l.then, learn: { text: l.text, query: l.query, ...(l.not ? { not: true } : {}) } })
        else tool(["All right, I changed nothing."]) }
      else if (w.key.startsWith("doubt:")) { setWaiting(undefined); const d = now().project.doubts.find((x) => x.id === w.key.slice(6)); if (!d) return; if (o.value === "show" && d.src) desk.openSrc(d.src); else { setWorking(true); if (o.value === "same") await desk.same(d.a!, d.b!); else if (o.value === "apart") await desk.apart(d.a!, [d.b!]); else await desk.settle(d.id); setWorking(false); tool(["Thank you, I'll remember that."]) } } else { desk.remember(w.key, String(o.value)); await read(w.text) } return }
    if (w.ask.slot === "save" && o.value === "question") { setWaiting(undefined); const asked = log.findLast((x) => x.from === "you")?.lines[0]; if (asked) await read(asked, true); return }
    if (w.ask.slot === "save" && o.value === "no") { setWaiting(undefined); tool(["All right, I changed nothing."]); return }
    if (w.ask.slot.startsWith("spell:")) {
      const v = o.value as any; let slots = w.slots
      setWorking(true)
      if (v === "yes") desk.remember(w.ask.slot, "yes")
      else if (v.include) await desk.same(v.main, v.include)
      else { await desk.apart(v.leave, v.group); if (v.leave === v.main) { const other = v.group.find((x: string) => x !== v.leave), swap = (x: unknown) => x === v.leave ? other : x; slots = { ...slots, a: swap(slots["a"]), b: swap(slots["b"]), rules: (slots["rules"] ?? []).map((r: any) => ({ ...r, value: swap(r.value) })) } } }
      setWorking(false); await go(w.flow, slots); return
    }
    await go(w.flow, fill(w.slots, w.ask.slot, o.value))
  }
  const send = async () => {
    const t = text.trim(); if (!t || working) return
    setText("")
    if (/^(cancel|stop|menu|help|start over)$/i.test(t)) { post({ from: "you", lines: [t] }); setWaiting(undefined); tool(["I can help with any of these. You can also just ask in your own words."], { menu: true }); return }
    if (waiting) {
      const asks = wholeAsk(t), m = matcher(waiting.ask.options)(t), hit = m.exact ?? (!asks && m.close.length === 1 && !m.weak ? m.close[0] : undefined)
      if (hit) { await choose({ ...hit, label: t === hit.label ? t : `${t} (${hit.label})` }); return }
      if ("flow" in waiting && waiting.slots["learn"] && waiting.ask.slot === "filter") {
        const type = waiting.slots["find"].find as string, rules = explained(t, type, now().ctx); post({ from: "you", lines: [t] })
        if (rules.length) { await go("rule", { ...waiting.slots, rules, ready: true }); return }
        const h = hear(t, now().ctx); if (asks || h.kind === "flow" && h.flow !== "tell" && h.flow !== "rule") { setWaiting(undefined); await read(t); return }
        if (gpu && wordsReady.get()) { await means(t, waiting.slots); return }
        tool(["I couldn't match that to what my facts say. Please pick one of these, or use the words from your files.", waiting.ask.text], { ask: waiting.ask }); return
      }
      if (!asks && waiting.ask.free && "flow" in waiting) { post({ from: "you", lines: [t] }); await go(waiting.flow, fill(waiting.slots, waiting.ask.slot, waiting.ask.slot === "property" ? t.toLowerCase().replace(/\s+/g, "-") : t)); return }
      post({ from: "you", lines: [t] })
      // A whole new question beats a poor match for the one being asked.
      const h = hear(t, ctx); if (asks || /^(save|rule|reword|doubt)$/.test(waiting.ask.slot) && !m.close.length || h.kind === "flow" || h.kind === "keep" || h.kind === "menu") { setWaiting(undefined); await read(t); return }
      const ask = { ...waiting.ask, options: m.close, text: m.close.length ? "Did you mean one of these?" : `Nothing matches "${t}". ${waiting.ask.text}` }
      if (!m.close.length) { tool([ask.text], { ask: waiting.ask }); return }
      tool([ask.text], { ask }); return
    }
    post({ from: "you", lines: [t] }); await read(t)
  }
  /** A corrected line in the panel asks the last question again. */
  const correct = async (q: Query, said: string) => { post({ from: "you", lines: [said] }); setWaiting(undefined); await ask1(q, []) }
  const ask1 = async (q: Query, extra: ReadonlyArray<Rule>, notes: ReadonlyArray<string> = []) => { const base = { find: q.find, ...(q.via ? { via: q.via } : {}) }, slots = { find: base, rules: [...q.where.rules, ...extra], ready: true, notes }; await (q.want === "count" || q.want === "list" ? go(q.want, slots) : go("total", { ...slots, want: q.want, of: { of: q.of, find: q.via ?? q.find } })) }
  const start = (flow: FlowId, label: string) => { post({ from: "you", lines: [label] }); void go(flow, {}) }
  const live = useRef({ fresh, reopen, go, post, log }); live.current = { fresh, reopen, go, post, log }
  useEffect(() => { const off = [on("new-chat", () => live.current.fresh()), on("open-chat", (x: string) => void live.current.reopen(x)), on("files-added", (ids: ReadonlyArray<string>) => {
      // A file added while something was missing may hold it.
      const last = live.current.log.findLast((m) => m.cut || m.answered || m.need || m.wait), missing = last?.need ?? last?.wait
      if (missing) { const { files: _, parts: __, ...need } = missing as Need & { files?: unknown; parts?: unknown }; setTimeout(() => live.current.post({ from: "tool", lines: ["I have read the new file."], wait: need }), 0) }
      const s = now(), d = s.docs.find((d) => ids.includes(d.id) && !s.project.guideOf.has(d.id) && !s.project.copies.has(d.id) && columnsOf(d).some((t) => !s.edits.columns[t.key]))
      if (d) { const t = columnsOf(d)[0]!, type = s.project.sentences.find((x) => / is an? [\w-]+\.$/.test(x.text) && x.src.some((y) => y.doc === d.id))?.text.replace(/^.* (\S+)\.$/, "$1") ?? "record"; live.current.post({ from: "tool", lines: [`I read each row of ${d.name} as ${/^[aeiou]/.test(type) ? "an" : "a"} ${readable(type)}, with these columns: ${t.heads.filter(Boolean).join(", ")}.`], columns: d.id }) }
    }), on("show-file", (x: At) => live.current.post({ from: "tool", lines: [], file: x })),
    on("search-again", (x: PastSearch) => { if (x.query) { handed.query = x.query; desk.show("search") } else { live.current.post({ from: "you", lines: [x.text] }); void live.current.go("find", { text: x.text }) } })]; return () => off.forEach((f) => f()) }, [])
  useEffect(() => { const f = (e: Event) => { desk.showChat(); const thing = (e as CustomEvent<string>).detail; post({ from: "you", lines: [`Look up ${readable(thing)}`] }); void live.current.go("lookup", { thing }) }; window.addEventListener("lookup", f); return () => window.removeEventListener("lookup", f) }, [])
  const asks = waiting ? [] : ctx.suggest(text, text.trim() ? 4 : 5), ask = (x: (typeof asks)[number]) => { setText(""); post({ from: "you", lines: [x.text] }); void go(...fromQuery(x.query)) }, off = working || !!busy
  // Only the newest files stay open in the conversation, which keeps a phone fast.
  const [again, setAgain] = useState<ReadonlySet<number>>(new Set()), shown = new Set([...log.filter((m) => m.file && docs.some((d) => d.id === m.file!.doc)).slice(-2).map((m) => m.id), ...again])
  const last = log.findLast((m) => !m.ai && !m.outside && !m.wait && !m.alone && !m.keep), typed = waiting && text.trim() ? matcher(waiting.ask.options)(text, 6).close : []
  const before = useMemo(() => beforeOf(log), [log]), unsure = [...(waiting ? [waiting.ask.text].filter(Boolean) : []), ...log.slice(-4).flatMap((m) => m.wait ? [`I need ${m.wait.kind ? `each ${readable(m.wait.kind)} marked, with its ${readable(m.wait.prop ?? "figure")},` : "the right part marked"} to answer "${m.wait.text}".`] : m.outside ? [`Your files don't clearly answer "${m.outside}".`] : m.alone ? [`Whether "${m.alone}" was about my last answer or a new question.`] : [])]
  return <aside className={mind ? "chat minding" : "chat"} aria-label="Chat">
    {view === "chat" && <div className="chatbar"><button className="link" onClick={() => setPast(!past)}>{past ? "Back to the chat" : "Past chats and searches"}</button><button className="link" onClick={fresh}>New chat</button></div>}{view === "chat" && past && <div className="pastbox"><History done={() => setPast(false)} /></div>}
    {view === "chat" && <div className="mindbox"><button className="link mindback" onClick={() => setMind(false)}>Back to the chat</button><Mind before={before} unsure={unsure} off={off} again={(q, said) => { setMind(false); void correct(q, said) }} forget={() => { setMind(false); setWaiting(undefined); tool(["All right, we start a new subject. I'll read your next question on its own."], { cut: true }) }} /></div>}
    <div className="log" onScroll={(e) => { if (e.currentTarget.clientHeight) place.current = e.currentTarget.scrollTop }}>{log.filter((m) => !m.ai || (m.id === log.at(-1)?.id && !working)).map((m) => <div key={m.id} className={`msg ${m.from}${m.apart ? " apart" : ""}`}>{m.apart && <p className="dim">{m.apart}</p>}
      {m.lines.map((l, i) => <p key={i}>{l}</p>)}
      {m.id === 0 && !log.some((x) => x.from === "you") && <div className="examples">{ctx.suggest("", 5).map((x) => <button key={x.text} disabled={off} onClick={() => ask(x)}>{x.text}</button>)}</div>}
      {m.menu && <div className="menu">{(again.has(m.id) ? menu : menu.slice(0, 4)).map((x) => <button key={x.id} disabled={working || !!busy || (!ctx.v.types.size && x.id !== "edit")} onClick={() => start(x.id, x.label)}><b>{x.label}</b><span>{x.hint}</span></button>)}{!again.has(m.id) && <button className="link" onClick={() => setAgain((x) => new Set(x).add(m.id))}>More actions</button>}</div>}
      {m.ask && <Options ask={m.ask} live={(m.id === last?.id || m.ask.slot === "suggest") && !working} pick={(o) => void choose(o, m)} />}
      {m.ai && <div className="options"><button onClick={() => { const a = m.ai!; setWaiting(undefined); void (a.for === "question" ? reword(a.text) : a.for === "rule" ? means(a.text, a.slots!) : look(a.text, true)) }}>{{ question: "Let an AI model work out what I mean", rule: "Let an AI model work out which records I mean", answer: "Let an AI model read these parts and answer" }[m.ai.for]}<span>{wordsReady.get() ? "Runs in this browser." : `${wordModel.gb} GB download, once. Runs in this browser.`}</span></button></div>}
      {m.web && m.web.map((a, i) => i === 0 ? <div key={a.url}><p><b>{a.title}</b></p><p>{a.text}</p><p><a href={a.url} target="_blank" rel="noreferrer">Read it on Wikipedia</a></p></div> : <p key={a.url} className="dim">{i === 1 ? "Other pages: " : ""}<a href={a.url} target="_blank" rel="noreferrer">{a.title}</a></p>)}
      {(m.alone || m.keep) && m.id === log.at(-1)?.id && <div className="options">{m.alone && <button disabled={off} onClick={() => { const t = m.alone!; post({ from: "you", lines: [`${t} (a new question)`] }); void read(t, false, true) }}>I meant a new question</button>}{m.keep && <button disabled={off} onClick={() => { desk.standing([...now().standing, ...m.keep!]); tool([`From now on I'll only use records ${m.keep!.map(say).join(" and ")}.`]) }}>Use this for every question</button>}</div>}
      {m.need && m.id === log.findLast((x) => x.need)?.id && !log.some((x) => x.id > m.id && x.wait) && <div className="options"><AddFiles label={m.need.list ? "Add the list" : "Add a file"} />{m.need.files.map((f) => <button key={f.doc + f.page} disabled={off} onClick={() => load(m.need!, f)}>{f.name}{f.page > 0 && `, page ${f.page + 1}`}</button>)}{m.need.parts > 0 && <button disabled={off} onClick={() => { const r = desk.find(m.need!.text); tool(["These parts share a word with your question. They don't give the answer by themselves."], { found: { list: r.hits, words: wordsIn(m.need!.text) } }) }}>Show where the files mention it</button>}</div>}
      {m.wait && m.id === log.at(-1)?.id && <Waiter need={m.wait} off={off} done={() => { const q = m.wait!.text; tool([`Back to your question: "${q}".`]); void read(q, false, !m.wait!.linked) }} />}
      {m.outside && <div className="options"><button disabled={off} onClick={() => void wikipedia(plainWords(m.outside!), m.topic)}>Search Wikipedia for "{`${plainWords(m.outside)} ${m.topic ?? ""}`.trim()}"<span>Sends only these words to Wikipedia.</span></button>{gpu && wordsReady.get() && <button disabled={off} onClick={() => void general(m.outside!)}>Ask the AI anyway<span>From its own memory, which can be wrong.</span></button>}{docs.length > 0 && <button disabled={off} onClick={() => askFor({ text: m.outside! }, [], [])}>It is in my files, let me show you</button>}</div>}
      {m.cites && <Cites list={m.cites} />}{m.found && <Passages list={m.found.list} words={m.found.words} />}
      {m.columns && docs.some((d) => d.id === m.columns) && (m.id === last?.id || again.has(m.id)) && <details><summary>Check what the columns mean</summary><ColumnForm doc={docs.find((d) => d.id === m.columns)!} /></details>}
      {m.code && <details><summary>The strict ACE version</summary><code>{m.code}</code></details>}
      {m.file && (shown.has(m.id) ? <InlineFile src={m.file} /> : <button onClick={() => setAgain((x) => new Set(x).add(m.id))}>Show {nameOf(m.file.doc)} again</button>)}
      {m.panel && <div className="inline panel">{m.panel === "facts" ? <Facts /> : m.panel === "table" ? <TableView /> : m.panel === "suggested" ? <Suggested /> : m.panel === "doubts" ? <Doubts /> : <FilesPane />}</div>}
      {m.answered && <Result a={m.answered} compact />}{m.side && <SideBySide s={m.side} />}
    </div>)}{working && <p className="dim">{step || "Working…"}</p>}<div ref={end} /></div>
    <div className="compose">
      {standing.length > 0 && <div className="chips">{standing.map((r, i) => <button key={i} className="chip on" onClick={() => desk.standing(standing.filter((_, k) => k !== i))} title="Remove">Always {say(r)} ✕</button>)}</div>}
      {!waiting && text.trim() && asks.length > 0 && <div className="typed">{asks.map((x) => <button key={x.text} disabled={off} onClick={() => ask(x)}>{x.text}</button>)}</div>}
      {typed.length > 0 && <div className="typed">{typed.map((o, i) => <button key={i} onClick={() => { setText(""); void choose(o) }}>{o.label}</button>)}</div>}
      <form onSubmit={(e) => { e.preventDefault(); void send() }}><input ref={input} value={text} onChange={(e) => setText(e.target.value)} placeholder={waiting?.ask.options.length ? "Search the choices, or ask anything" : "Type a question"} aria-label="Message" /><button className="primary" disabled={working || !text.trim()}>Send</button></form>
      <div className="under">{gpu === true && (wordsReady.get() ? <span>The AI is on. <button className="link" disabled={off} onClick={() => { wordsReady.set(false); tool(["The AI is off. It stays downloaded, so turning it on again is quick."]) }}>Turn off</button></span> : <button disabled={off} onClick={() => void turnOn()}>Turn on AI{wordsReady.had() ? "" : ` (${wordModel.gb} GB download, once)`}</button>)}{gpu === false && <span>AI can't run in this browser. It needs a recent Chrome or Edge with graphics support (WebGPU).</span>}
      {view === "chat" && <button className="link mindbtn" onClick={() => setMind(true)}>What I understand</button>}<button className="link can" disabled={off} onClick={() => { setWaiting(undefined); tool(["I can help with any of these. You can also just ask in your own words."], { menu: true }) }}>What can you do?</button></div>
    </div></aside>
}
const fromQuery = (q: any): [FlowId, Slots] => { const s = { find: { find: q.find, ...(q.via ? { via: q.via } : {}) }, rules: q.where.rules, ready: true }; return q.want === "count" || q.want === "list" ? [q.want, s] : ["total", { ...s, want: q.want, of: { of: q.of, find: q.via ?? q.find } }] }
const Options = ({ ask, live, pick }: { ask: Ask; live: boolean; pick: (o: Option) => void }) => {
  const [n, setN] = useState(8)
  if (!live) return null
  return <div className="options">{ask.options.slice(0, n).map((o, i) => <button key={i} onClick={() => pick(o)}>{o.label}{o.hint && <span>{o.hint}</span>}</button>)}{ask.options.length > n && <button className="link" onClick={() => setN(n + 24)}>{ask.options.length - n} more, or type to search</button>}</div>
}
