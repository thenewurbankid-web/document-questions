import nlp from "compromise"
import { factAce, noun, properName, singular } from "./ace.ts"
import { isoDate } from "./mapping.ts"
import { readProse } from "./prose.ts"
import { flow } from "./text.ts"
import type { Option } from "./fuzzy.ts"
import type { Vocab } from "./query.ts"
import { capital } from "./tidy.ts"
import type { Fact, Src } from "./types.ts"

/** Something the person states in the chat, as facts that wait for a yes. */
export interface Told { readonly facts: ReadonlyArray<Fact>; /** Read from a whole sentence, which could also be a loosely worded question. */ readonly loose: boolean; /** Stored facts that say the opposite. */ readonly against: ReadonlyArray<Fact> }
const asks = /^(what|which|who|whom|whose|how|where|when|why|is|are|was|were|do|does|did|list|show|count|find|give|total|compare|can|could|if)\b|\?\s*$/i
/** Looks at the repaired wording, so that "waht is" counts as a question too. */
export const isQuestion = (s: string) => asks.test(s.trim())
export const notes = /^(?:please )?(?:note|remember|save|record|write down|add)(?: (?:that|this|the fact that|down that|a note that|a fact that))\s*[:,]?\s+|^(?:note|remember|fact)\s*:\s*/i
/** One word for what something is: a describing word becomes a quality, anything else a kind of thing. */
const kindOf = (word: string, v: Vocab, article: boolean): "type" | "quality" => {
  const w = noun(word); if (v.types.has(w)) return "type"; if ([...v.types.values()].some((t) => t.qualities.has(w))) return "quality"
  return article || (!nlp(word).has("#Adjective") && !nlp(word).has("#PastTense") && !nlp(word).has("#Participle")) ? "type" : "quality"
}
const opposite = (q: string) => q.startsWith("not-") ? q.slice(4) : `not-${q}`
export const told = (text: string, v: Vocab, thingOf: (s: string) => Option | undefined, here?: { readonly thing: string; readonly src: Src }, files: (s: string) => { readonly thing: string; readonly src: Src } | undefined = () => undefined): Told | null => {
  const t = text.trim().replace(/[.!]+$/, ""), sure = notes.test(t), s = t.replace(notes, ""), out: Array<Fact> = []
  if (!sure && asks.test(s)) return null
  const fact = (thing: string, property: string, x: string, src: ReadonlyArray<Src> = []): Fact => ({ thing, property, value: { k: "name", v: x }, src, by: "you" })
  const put = (at: { thing: string; src?: Src; file?: boolean }, what: string) => {
    const m = /^(not )?(an? |the )?(.+)$/i.exec(what.trim())!, kind = m[1] ? "quality" : kindOf(m[3]!, v, !!m[2])
    if (at.file) out.push(fact(at.thing, "type", "file", [at.src!]))
    out.push(fact(at.thing, kind, `${m[1] ? "not-" : ""}${noun(m[3]!)}`, at.src ? [at.src] : []))
  }
  const dated = /^(.+?) (?:is|was|were|got) (\p{L}+) on (.+)$/iu.exec(s), day = dated && isoDate(dated[3]!), tag = /^(?:tag|mark|label|call|set) (.+?) (?:as|to be|=) (.+)$/i.exec(s), is = /^(.+?) (?:is|are|was|were) (?:now |marked |marked as )?((?:not )?(?:an? )?[\p{L}][\p{L}\s-]*)$/iu.exec(s), m = tag ?? (day ? null : is)
  if (dated && day) { const th = thingOf(dated[1]!); if (th) { put({ thing: String(th.value) }, dated[2]!); out.push({ thing: String(th.value), property: `${noun(dated[2]!)}-date`, value: { k: "text", v: day }, src: [], by: "you" }) } }
  if (m && m[2]!.split(/\s+/).length <= 4) {
    const who = m[1]!.trim(), self = /^(?:this|it|this (?:file|page|document|picture|image|pdf|sheet))$/i.test(who) && here
    if (self) put({ ...self, file: true }, m[2]!)
    else {
      const th = thingOf(who), f = th ? undefined : files(who)
      if (f) put({ ...f, file: true }, m[2]!)
      else if (th) put({ thing: String(th.value) }, m[2]!)
      else if ((sure || tag) && /^\p{L}[\p{L}\p{N} .'-]*$/u.test(who) && who.split(/\s+/).length <= 5 && /\d|\p{Lu}/u.test(who)) put({ thing: properName(who) }, m[2]!)
    }
  }
  const loose = !out.length && !sure
  if (!out.length) {
    // "The price of order 2 is 500" has a flow of its own, and "orders price over 2000" is a question.
    if (/^(?:the )?[\p{L} -]+ of .+ (?:is|are|was|were) /iu.test(s) || !sure && v.types.has(singular(s.split(/\s+/)[0]!.toLowerCase()))) return null
    let n = 1; while ([...v.byThing.keys()].some((x) => x.includes(`-Chat-${n}-`))) n++
    const said = capital(s, v) + ".", r = readProse({ id: "chat", name: `chat ${n}`, kind: "text", how: "", pages: [flow(said)] }, () => false)
    out.push(...r.suggestions.flatMap((x) => x.facts.map((f): Fact => ({ ...f, src: [], by: "you" }))).filter((f) => !/^(Chat-|Writer-of-)/i.test(f.thing) || /-event$/.test(f.value.k === "name" ? f.value.v : "")))
    if (!out.length) return null
  }
  const against = out.filter((f) => f.property === "quality" && f.value.k === "name" && (v.byThing.get(f.thing) ?? []).some((x) => x[1] === "quality" && x[2] === opposite((f.value as { v: string }).v))).map((f) => ({ ...f, value: { k: "name" as const, v: opposite((f.value as { v: string }).v) } }))
  return { facts: [...new Map(out.map((f) => [factAce(f), f])).values()], against, loose }
}
