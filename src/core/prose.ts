import nlp from "compromise"
import { noun, properName, reserved, singular } from "./ace.ts"
import { isoDate, measure } from "./mapping.ts"
import { looseLines } from "./text.ts"
import type { Doc, Fact, Src, Val } from "./types.ts"

/**
 * Facts proposed from ordinary sentences. compromise splits the text into sentences and tags every word;
 * the plain patterns below turn the clear ones into facts. Anything uncertain is left alone:
 * questions, conditions, negations, duties ("must"), and sentences about "it" or "she".
 */
export interface Suggestion { readonly id: string; readonly doc: string; readonly text: string; readonly src: Src; readonly facts: ReadonlyArray<Fact> }
export interface Prose { readonly suggestions: ReadonlyArray<Suggestion>; /** Statements that were too long or too involved to read, with no facts yet. */ readonly skipped: ReadonlyArray<Suggestion>; readonly sentences: number }
interface T { readonly t: string; readonly n: string; readonly root: string; readonly tags: Set<string>; readonly w: number; readonly comma: boolean; readonly dash: boolean }

const writer = (ts: ReadonlyArray<T>) => ts.length === 1 && /^(we|i)$/.test(ts[0]!.n)
const months = "january february march april may june july august september october november december".split(" ")
/** "3rd of March 2024", "March 3, 2024", "03/03/2024". */
const dateOf = (s: string) => isoDate(s.replace(/(\d)(st|nd|rd|th)\b/gi, "$1").replace(/\bof\b|\bthe\b/gi, " ").replace(/[,.]/g, " ").replace(/\s+/g, " ").trim())
const scale: Record<string, number> = { thousand: 1e3, lakh: 1e5, lakhs: 1e5, million: 1e6, crore: 1e7, crores: 1e7, billion: 1e9, trillion: 1e12 }
const coin: Record<string, string> = { rupee: "INR", rupees: "INR", dollar: "USD", dollars: "USD", euro: "EUR", euros: "EUR", pound: "GBP", pounds: "GBP" }
/** An amount, with "5 lakh", "$4.2 million" and "12,000 rupees" understood. */
const amountOf = (s: string): Val | null => {
  const m = /^(.*?\d[\d,.]*)\s*(thousand|lakhs?|million|crores?|billion|trillion)?\s*(.*)$/i.exec(s.trim().replace(/[.,;]+$/, "")); if (!m) return null
  const c = coin[m[3]!.toLowerCase()] ?? ({ g: "gram", m: "metre", l: "litre" } as Record<string, string>)[m[3]!.toLowerCase()], v = measure(`${m[1]} ${c ?? m[3]}`); if (v?.k !== "num") return null
  return m[2] ? { ...v, n: Math.round(v.n * scale[m[2].toLowerCase()]! * 100) / 100 } : v
}
const has = (t: T | undefined, ...tags: Array<string>) => !!t && tags.some((x) => t.tags.has(x))
const isDet = (t: T | undefined) => !!t && /^(the|a|an|this|that|these|those|his|her|their|its|our|my|your|some|any|each|every|all|no)$/.test(t.n)
const vague = /^(it|he|she|they|we|i|you|this|that|these|those|there|who|which|what|his|her|their|its|our|my|your|one|some|any|each|every|all|no|none|many|most|few|both|either|neither|such|another|others?|everyone|someone|anyone|nobody|here|him|them|us|me)$/
const str = (ts: ReadonlyArray<T>) => ts.map((x) => x.t).join(" ").replace(/[.,;:!?"“”()]+$/g, "").replace(/^["“(]+/, "")
const trim = (ts: ReadonlyArray<T>) => { let a = [...ts]; while (a.length && isDet(a[0]) && (a[0]!.n === "this" || !vague.test(a[0]!.n))) a = a.slice(1); while (a.length && has(a.at(-1), "Adverb", "Conjunction") && !has(a.at(-1), "Noun")) a = a.slice(0, -1); return a }

/** A thing that can be named: a proper name, a numbered thing, or a short noun phrase. */
const named = (raw: ReadonlyArray<T>): Val | null => {
  const ts = trim(raw)
  if (!ts.length || ts.length > 6 || !raw.length || (vague.test(raw[0]!.n) && !(raw[0]!.n === "this" && raw.length > 1))) return null
  if (ts.some((x) => has(x, "Verb", "Pronoun", "QuestionWord", "Conjunction", "Preposition") && !has(x, "ProperNoun") && !/^(of|and|&)$/.test(x.n))) return null
  if (ts.some((x) => x.comma && x !== ts.at(-1)) || !has(ts.at(-1), "Noun", "Value")) return null
  // "A and B" is two things, unless both halves read as one name.
  if (ts.some((x) => x.n === "and" || x.n === "of") && !ts.every((x) => /^(and|&|of)$/.test(x.n) || /^[A-Z0-9]/.test(x.t))) return null
  if (ts.some((x) => x.n === "and")) return null
  const s = str(ts); return /[A-Za-z]/.test(s) && !/\b(fact|facts|way|things?|idea|majority|minority|number|percentage|proportion|part|lot|kind|sort)$/i.test(s) && !reserved(s) ? { k: "name", v: properName(s) } : null
}
const proper = (ts: ReadonlyArray<T>) => { const x = trim(ts); return x.length > 0 && (x.every((y) => /^[A-Z0-9]/.test(y.t) || /^(of|and|&|de|van|bin|the)$/.test(y.n)) || /^[A-Za-z-]+ (no\.? )?[A-Z]*\d[\w/-]*$/.test(str(x))) }

interface Piece { readonly property: string; readonly value: Val; readonly ts: ReadonlyArray<T> }
/** What a phrase after a preposition says about the event. */
const phrase = (prep: string, ts: ReadonlyArray<T>): Piece | null => {
  const s = str(ts), d = dateOf(s), year = /^(?:19|20)\d\d$/.exec(s)
  if (/^(on|in|by|during|since|from|at|before|after|until)$/.test(prep)) {
    if (d) return { property: ({ before: "deadline", by: "deadline", until: "end-date", since: "start-date", from: "start-date" } as Record<string, string>)[prep] ?? "date", value: { k: "text", v: d }, ts }
    if (year) return prep === "in" || prep === "during" ? { property: "year", value: { k: "num", n: Number(s) }, ts } : null
    if (/^(before|after|until|since|during)$/.test(prep) || months.some((m) => s.toLowerCase().startsWith(m))) return new RegExp(`^(${months.join("|")}) \\d{4}$`, "i").test(s) ? { property: "month", value: { k: "text", v: s }, ts } : null
  }
  const n = amountOf(s)
  if (n && /^(for|at|of|with|by)$/.test(prep)) return { property: n.k === "num" && n.u && /^[A-Z]{3}$/.test(n.u) ? "amount" : prep === "by" ? "change" : "quantity", value: n, ts }
  if (n) return null
  const v = /\d[:.]\d\d/.test(s) ? null : named(ts); if (!v) return null
  const property = { to: "recipient", from: "source", in: "place", at: "place", by: "doer", with: "companion", for: "purpose" }[prep]
  if (!property || !(proper(ts) || (property === "recipient" || property === "doer" || property === "source") && has(ts.at(-1), "Actor", "Person") || property === "doer")) return null
  return { property, value: v, ts }
}
const preps = /^(to|from|for|on|in|at|by|with|during|since|before|after|until|under|over|above|below|into|through|between|among|against|about|as|than|via|per|within|without|near|across|because|although|while|when|where|that|which|who|if|so|but|and|or)$/
/** Cuts the words after a verb into an object and its prepositional phrases. A phrase that is not understood is skipped, not guessed. */
const cut = (ts: ReadonlyArray<T>) => {
  const parts: Array<{ prep: string; ts: Array<T>; head?: T }> = [{ prep: "", ts: [] }]
  for (const [i, t] of ts.entries()) {
    const last = parts.at(-1)!
    if (preps.test(t.n) && !(t.n === "and" && last.ts.length && has(last.ts.at(-1), "Value") && has(ts[i + 1], "Value"))) parts.push({ prep: t.n, ts: [], head: t })
    else last.ts.push(t)
    if ((t.comma || t.dash) && !(has(t, "Month", "Date", "Value") && has(ts[i + 1], "Year", "Month"))) parts.push({ prep: ",", ts: [] })
  }
  return parts
}
const verbPast = new Map<string, string>([["left", "leave"], ["found", "find"], ["felt", "feel"], ["lay", "lie"]])
const infinitive = (v: string) => { const had = verbPast.get(v); if (had) return had; const x = nlp(v).tag("Verb").verbs().toInfinitive().text().trim().toLowerCase() || v; verbPast.set(v, x); return x }
/** Every form of a verb, so a question can use "sold", "sells" or "selling". */
export const forms = (inf: string): Array<string> => { const c = nlp(inf).tag("Verb").verbs().conjugate()[0] as unknown as Record<string, string> | undefined; return [...new Set([inf, ...Object.values(c ?? {})].map((x) => x.toLowerCase()).filter((x) => /^[a-z]+$/.test(x)))] }

const clause = (ts: ReadonlyArray<T>, base: string, key: string, src: (ts: ReadonlyArray<T>) => Src): Array<Fact> => {
  const fact = (thing: string, property: string, value: Val, w: ReadonlyArray<T>): Fact => ({ thing, property, value, src: [src(w)], by: "you" }), out: Array<Fact> = []
  let s = 0
  // "In 2019, …" and "On 3 March, …" come first but belong after the verb.
  const lead: Array<Piece> = []
  if (/^(in|on|at|during|since|from)$/.test(ts[0]?.n ?? "")) { const c = ts.findIndex((x) => x.comma && !(has(x, "Month", "Date") && has(ts[ts.indexOf(x) + 1], "Year"))); if (c < 1) return []; const p = phrase(ts[0]!.n, ts.slice(1, c + 1)); if (p) lead.push(p); s = c + 1 }
  while (has(ts[s], "Adverb") && ts[s]!.comma) s++
  let v = ts.findIndex((x, i) => i >= s && has(x, "Verb") && !(has(x, "Gerund", "Participle", "PastTense") && i > s && isDet(ts[i - 1])))
  if (v <= s) return []
  let subject = ts.slice(s, v), rest = v
  while (rest < ts.length && (has(ts[rest], "Verb") || (has(ts[rest], "Adverb") && has(ts[rest + 1], "Verb")))) rest++
  // A dateline or a title before a dash is not part of the subject.
  const dash = subject.findLastIndex((x) => x.dash); if (dash === subject.length - 1) return []; if (dash >= 0) { s += dash + 1; subject = subject.slice(dash + 1) }
  const verbs = ts.slice(v, rest), tail = ts.slice(rest); while (subject.length && has(subject.at(-1), "Adverb") && !has(subject.at(-1), "Noun")) subject = subject.slice(0, -1)
  if (verbs.some((x) => has(x, "Modal", "Negative", "Infinitive") && !/^(do|does|did)$/.test(x.n) && (has(x, "Modal", "Negative") || verbs.length > 1)) || tail[0]?.n === "not" || tail[0]?.n === "no" || tail[0]?.n === "never") return []
  if (!subject.length || (vague.test(subject[0]!.n) && !(subject[0]!.n === "this" && subject.length > 1) && !writer(subject))) return []

  // "Kumar Metals, a supplier in Chennai, delivered …"
  const c = subject.findIndex((x) => x.comma)
  if (c >= 0) {
    const inner = subject.slice(c + 1); if (!subject.at(-1)!.comma || !/^(an?|the)$/.test(inner[0]?.n ?? "")) return []
    subject = subject.slice(0, c + 1); const who = named(subject), k = inner.findIndex((x) => preps.test(x.n)), kind = named(inner.slice(0, k < 0 ? undefined : k))
    if (who?.k === "name" && proper(subject) && kind?.k === "name") out.push(fact(who.v, "type", { k: "name", v: singular(noun(str(trim(inner.slice(0, k < 0 ? undefined : k))))) }, ts.slice(s, s + c + 1 + inner.length)))
  }
  // "The price of plot 12" and "Ravi's rent" name a property of something.
  const possessive = subject.findIndex((x) => /['’]s$/.test(x.t) || has(x, "Possessive")), of = subject.findIndex((x) => x.n === "of")
  const owned = possessive >= 0 && possessive < subject.length - 1 ? { p: subject.slice(possessive + 1), x: subject.slice(0, possessive + 1) } : of > 0 && !proper(subject) ? { p: subject.slice(0, of), x: subject.slice(of + 1) } : undefined
  const who: Val | null = owned ? null : writer(subject) ? { k: "name", v: properName(`writer of ${base}`) } : named(subject), thing = who?.k === "name" ? (proper(subject) ? who.v : properName(`${base} ${str(trim(subject))}`)) : null
  const aux = verbs.at(-1)!, main = infinitive(aux.n), copula = has(aux, "Copula") || /^(is|are|was|were|be|been)$/.test(aux.n)
  const parts = cut(tail), whole = [...ts.slice(s, rest), ...parts[0]!.ts], with1 = [...whole, ...(parts[1]?.head ? [parts[1].head, ...parts[1].ts] : [])]
  // "The study published in Nature showed …": another verb further on means the first was not the main one.
  const stopAt = tail.findIndex((x, i) => (x.n === "and" || x.n === "but") && (has(tail[i + 1], "Verb") || i > 0) || /^(that|which|who|when|where|while|because|although|if|so|as|after|before)$/.test(x.n) && !has(tail[i + 1], "Value", "Date"))
  if (!copula && tail.slice(0, stopAt < 0 ? undefined : stopAt).some((x, i, a) => has(x, "Verb") && !(isDet(a[i - 1]) || has(a[i - 1], "Adjective")) )) return out

  if (copula) {
    const first = parts[0]!.ts, text = str(first), d = dateOf(text), n = amountOf(text)
    const value: Val | null = d ? { k: "text", v: d } : n ?? (/^[A-Za-z]*[-/]?[\w/-]*\d[\w/-]*$/.test(text) ? named(first) : null)
    const pname = (p: ReadonlyArray<T>) => { const x = trim(p); return x.length && x.length <= 4 && x.every((y) => has(y, "Noun", "Adjective", "Gerund", "Participle") && !y.comma) && has(x.at(-1), "Noun") && !/\b(majority|minority|percentage|proportion|part|lot|kind|sort|one)$/i.test(str(x)) ? noun(str(x)) : null }
    if (owned) { const p = pname(owned.p), x = named(owned.x.map((y) => ({ ...y, t: y.t.replace(/['’]s$/, "") }))); const val = value ?? (proper(first) ? named(first) : null); return p && x?.k === "name" && val && (proper(owned.x) || isDet(owned.x[0])) ? [...out, fact(proper(owned.x) ? x.v : properName(`${base} ${str(trim(owned.x))}`), p, val, whole)] : out }
    if (value) { const p = pname(subject); if (proper(subject) && who?.k === "name") return out; return p ? [...out, fact(properName(base), p, value, whole), fact(properName(base), "type", { k: "name", v: "document" }, whole)] : out }
    if (!proper(subject) && proper(first) && !isDet(first[0]) && parts[1]?.prep !== "and") { const p = pname(subject), x = named(first); return p && x ? [...out, fact(properName(base), p, x, whole), fact(properName(base), "type", { k: "name", v: "document" }, whole)] : out }
    if (!thing) return out
    const det = /^(an?|the)$/.test(first[0]?.n ?? "")
    if (det && parts[1]?.prep !== "of" && !first.some((x) => x.n === "of")) {
      const x = trim(first), nounAt = x.length && x.length <= 4 && x.every((y) => has(y, "Noun", "Adjective") && !y.comma || y === x.at(-1)) && has(x.at(-1), "Noun")
      if (nounAt && !vague.test(x[0]!.n)) { out.push(fact(thing, "type", { k: "name", v: singular(noun(str(x))) }, whole)); for (const q of parts.slice(1)) { const y = phrase(q.prep, q.ts); if (y && /^(place|date|year)$/.test(y.property)) out.push(fact(thing, y.property, y.value, [...(q.head ? [q.head] : []), ...q.ts])) } }
      return out
    }
    const o = first.findIndex((x) => x.n === "of")
    if (det && o > 0 && proper(first.slice(o + 1)) && proper(subject)) { const p = pname(first.slice(0, o)), x = named(first.slice(o + 1)); if (p && x?.k === "name" && who?.k === "name") out.push(fact(x.v, p, { k: "name", v: who.v }, whole)); return out }
    if (first.length === 1 && has(first[0], "Adjective") && !has(first[0], "Comparative", "Superlative") && parts.length === 1) out.push(fact(thing, "quality", { k: "name", v: noun(str(first)) }, whole))
    return out
  }
  if (tail[0]?.n === "that" || owned || !who || who.k !== "name") return out
  if (main === "have") {
    const first = parts[0]!.ts, o = first.findIndex((x) => x.n === "of"), text = str(first)
    if (o > 0) { const p = noun(str(trim(first.slice(0, o)))), val = amountOf(str(first.slice(o + 1))) ?? null; if (val && first.slice(0, o).every((x) => has(x, "Noun", "Adjective", "Determiner"))) out.push(fact(thing!, p, val, whole)); return out }
    const m = /^([\d,.]+(?: (?:thousand|lakh|million|crore|billion))?) ([A-Za-z][A-Za-z -]*)$/.exec(text), n = m && amountOf(m[1]!); if (n && first.length <= 5 && has(first.at(-1), "Noun")) out.push(fact(thing!, `${noun(singular(m[2]!))}-count`, n, whole))
    return out
  }
  if (!/^[a-z]+$/.test(main) || /^(say|tell|argue|claim|believe|think|suggest|expect|want|hope|warn|seem|appear)$/.test(main) || has(aux, "Gerund") && verbs.length === 1) return out

  const passive = verbs.length > 1 && verbs.some((x) => /^(is|are|was|were|been|being)$/.test(x.n)) && has(aux, "PastTense", "Participle", "Passive"), pieces: Array<Piece> = []
  if (!passive && (tail[0]?.n === "by" || parts[1]?.prep === "to" && has(parts[1].ts[0], "Verb") && !parts[1].ts[0]!.tags.has("ProperNoun"))) return out
  pieces.push({ property: passive ? "object" : "doer", value: who, ts: subject })
  const object = parts[0]!.ts, next = parts[1]
  // "sold A and B": two objects are not one, so leave the sentence to the reader.
  if (next?.prep === "and" && next.ts.length && !next.ts.some((x) => has(x, "Verb"))) return out
  if (object.length && !(object.length === 1 && has(object[0], "Adverb"))) {
    if (passive) return out
    const of = object.findIndex((x) => x.n === "of"), size = of > 0 && amountOf(str(object.slice(of + 1)))
    const text = str(object), money = amountOf(text), q = /^((?:₹|\$|€|£|Rs\.? ?)?\d[\d,.]*) (.+)$/.exec(text), count = q && amountOf(q[1]!)
    if (dateOf(text)) return out
    if (size) { const o = named(object.slice(0, of)); if (!o) return out; pieces.push({ property: "object", value: o, ts: object }, { property: size.k === "num" && /^[A-Z]{3}$/.test(size.u ?? "") ? "amount" : "quantity", value: size, ts: object }) }
    else if (money?.k === "num" && (!money.u || /^[A-Z]{3}$/.test(money.u) || has(object.at(-1), "Unit"))) pieces.push({ property: money.u && /^[A-Z]{3}$/.test(money.u) ? "amount" : "quantity", value: money, ts: object })
    else if (count && has(object[0], "Value")) { const o = named(object.slice(1).filter((x, i) => !(i <= 1 && (x.n === "of" || has(x, "Unit"))))); if (!o) return out; const unit = has(object[1], "Unit") ? amountOf(`${q![1]} ${object[1]!.n}`) : null; pieces.push({ property: "quantity", value: unit ?? count, ts: object }, { property: "object", value: o, ts: object }) }
    else { const o = named(object); if (!o) return out; pieces.push({ property: "object", value: o, ts: object }) }
  }
  for (const [i, q] of parts.entries()) { if (!i) continue; const after = parts[i + 1]; if (/^(and|or)$/.test(after?.prep ?? "") && !has(after!.ts[0], "Verb")) continue; if (/^(and|but|which|who|that|because|although|while|when|where|if|so|or|as|than)$/.test(q.prep)) break; const y = phrase(q.prep, q.ts); if (y && !pieces.some((z) => z.property === y.property)) pieces.push({ ...y, ts: q.head ? [q.head, ...q.ts] : q.ts }) }
  for (const y of lead) if (!pieces.some((z) => z.property === y.property)) pieces.push(y)
  // An event needs more than "somebody did".
  if (pieces.length < 2 || (pieces.length === 2 && !passive && lead.length === 0 && pieces.some((p) => p.property === "purpose"))) return out
  if (passive && !pieces.some((p) => /^(doer|date|year|month|place|recipient|start-date|end-date|amount)$/.test(p.property))) return out
  const id = properName(`${main} ${key}`)
  out.push(fact(id, "type", { k: "name", v: `${main}-event` }, [...subject, ...verbs]), ...pieces.map((p) => fact(id, p.property, p.value, p.ts)))
  // "… examined Mr Smith and prescribed 500 mg": the second verb shares the subject.
  const at = tail.findIndex((x, i) => x.n === "and" && has(tail[i + 1], "Verb") && !has(tail[i + 1], "Gerund", "Infinitive"))
  if (at >= 0) out.push(...clause([...subject.map((x) => ({ ...x, comma: false, dash: false })), ...tail.slice(at + 1)], base, `${key} b`, src))
  return out
}

/** Paragraphs of a page as lists of word numbers. Printed lines are joined until a gap or an indent that starts a new paragraph. */
export const paragraphs = (doc: Doc, pn: number): Array<Array<number>> => {
  const page = doc.pages[pn]!, lines = looseLines(page)
  if (page.layout === "grid") return []
  if (page.layout === "flow") return lines
  const out: Array<Array<number>> = []
  for (const l of lines) {
    const last = out.at(-1), a = last && page.words[last.at(-1)!]!, b = page.words[l[0]!]!, first = last && page.words[last[0]!]!
    if (last && a && first && b.y > a.y && b.y - a.y < Math.max(a.h, b.h) * 2 && Math.abs(a.h - b.h) < 2 && Math.abs(b.x - first.x) < 60 && !/^[•*-]|^\(?\d+[.)]$/.test(b.t)) last.push(...l); else out.push([...l])
  }
  return out
}
export const readProse = (doc: Doc, taken: (page: number, word: number) => boolean): Prose => {
  const suggestions: Array<Suggestion> = [], skipped: Array<Suggestion> = [], base = doc.name.replace(/(\.ace)?\.\w+$/, ""); let count = 0
  if (doc.kind === "ace" || doc.kind === "sheet") return { suggestions, skipped, sentences: 0 }
  doc.pages.forEach((page, pn) => { for (const para of paragraphs(doc, pn)) {
    if (para.length < 3 || para.filter((w) => taken(pn, w)).length > para.length / 2) continue
    let text = ""; const at: Array<number> = []; for (const w of para) { const t = (text ? " " : "") + page.words[w]!.t; text += t; for (let i = 0; i < t.length; i++) at.push(w) }
    // "39.1 C. Dr Rao": a unit before a full stop is not an abbreviation.
    text = text.replace(/(\d ?[A-Za-z]{1,4})\. (?=[A-Z])/g, "$1.\n")
    for (const s of nlp(text).compute("root").sentences().json({ offset: true, terms: { root: true } } as any) as Array<any>) {
      const ts: Array<T> = s.terms.filter((x: any) => x.text || x.normal).map((x: any, i: number): T => ({ t: (x.text || x.normal) as string, n: String(x.normal || x.text).toLowerCase(), root: x.root ?? x.normal, tags: new Set(x.tags), w: at[x.offset.start]!, comma: /[,;:()]/.test(x.post ?? "") || /[(]/.test(s.terms[i + 1]?.pre ?? ""), dash: /(^|\s)[-–—]+\s|[–—]|--/.test(x.post ?? "") || /[–—]|--/.test(s.terms[i + 1]?.pre ?? "") }))
      if (ts.length < 3 || !ts.some((x) => has(x, "Verb"))) continue
      count++
      if (/\?\s*$/.test(s.text) || /["“”]/.test(s.text) && /^(i|we)$/.test(ts[0]!.n) || /^(if|when|unless|although|though|while|whether|because|as|once|after|before|until)$/.test(ts[0]!.n)) continue
      const src = (x: ReadonlyArray<T>): Src => ({ doc: doc.id, page: pn, words: [...new Set(x.map((y) => y.w))].sort((a, b) => a - b) }), key = `${base} ${pn ? `${pn + 1} ` : ""}${count}`
      const facts = clause(ts, base, key, src)
      if (facts.length || ts.length >= 8) (facts.length ? suggestions : skipped).push({ id: `prose:${doc.id}:${pn}:${ts[0]!.w}`, doc: doc.id, text: s.text.trim(), src: src(ts), facts })
    }
  } })
  return { suggestions, skipped, sentences: count }
}
