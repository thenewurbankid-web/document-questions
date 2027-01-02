import nlp from "compromise"
import { plural, singular } from "./ace.ts"
import { distance } from "./names.ts"
import type { Vocab } from "./query.ts"

/** Everyday words that questions and instructions are made of. */
const plain = "how many much what which who whom whose where when why does did tell me show give find list get count counting number total totals average typical largest smallest biggest highest lowest maximum minimum most least add adding added calculate compute compare versus with without between before after since until during about above below over under more less than from into there these those their other only except exclude excluding ignore remaining left missing gaps doubts questions question help look search files file details every each all any please have has had not and are was were is the for that this should means mean called mark tag note remember save change correct update replace remove delete rule when then same different january february march april june july august september october november december".split(" ")
const short: Record<string, string> = { pls: "please", plz: "please", plss: "please", wat: "what", wht: "what", wats: "what is", whats: "what is", hw: "how", mny: "many", mch: "much", u: "you", r: "are", ur: "your", nd: "and", b4: "before", abt: "about", tot: "total", qty: "quantity", amt: "amount", nos: "numbers", form: "from", wich: "which", tht: "that", dont: "do not", didnt: "did not", isnt: "is not", arent: "are not", tell: "tell", thm: "them", dem: "them", em: "them", thos: "those", thoes: "those", thse: "these", tem: "them", avg: "average", thru: "through" }
export const everyday: ReadonlySet<string> = new Set(plain)
const english = (() => { let had: Record<string, unknown> | undefined; return (w: string) => { had ??= ((nlp as any).model() as any)?.one?.lexicon ?? {}; return Object.hasOwn(had!, w) } })()

interface Known { readonly words: ReadonlySet<string>; readonly names: ReadonlySet<string> }
const cache = new WeakMap<Vocab, Known>()
const knownOf = (v: Vocab): Known => {
  const had = cache.get(v); if (had) return had
  const words = new Set<string>(), names = new Set<string>(), put = (s: string) => { for (const w of s.toLowerCase().split(/[- ]/)) if (w.length > 2 && w !== "not") { words.add(w); words.add(plural(w)) } }
  for (const t of v.types.values()) { put(t.name); for (const q of t.qualities.keys()) put(q); for (const p of t.props.values()) { put(p.name); if (p.kind === "name") for (const x of p.values.keys()) for (const w of x.toLowerCase().split("-")) if (w.length > 2 && !/\d/.test(w)) names.add(w) } for (const x of t.things) for (const w of x.toLowerCase().split("-")) if (w.length > 2 && !/\d/.test(w)) names.add(w) }
  const out = { words, names }; cache.set(v, out); return out
}
/** All letters of a short word, in order, as in "itm" for "item". */
const inside = (w: string, x: string) => { let i = 0; for (const c of x) if (c === w[i]) i++; return i === w.length || w.length === x.length && [...w].sort().join() === [...x].sort().join() }
const near = (w: string, list: Iterable<string>, max: number) => { let best = "", d = max + 0.01; for (const x of list) { if (Math.abs(x.length - w.length) >= d || w.length < 4 && !inside(w, x)) continue; const k = distance(w, x, d) + (x[0] === w[0] ? 0 : 0.4); if (k < d) { d = k; best = x } } return best ? { word: best, d } : null }

export interface Tidy { readonly text: string; /** Words that now mean something else, so the person can check them. */ readonly read: ReadonlyArray<readonly [string, string]> }
/** Repairs mistyped words, using only everyday question words and the words these files use. Names are left for the name search. */
export const tidy = (text: string, v: Vocab): Tidy => {
  const { words, names } = knownOf(v), read: Array<[string, string]> = []
  const out = text.replace(/"[^"]*"|[\p{L}\p{N}]+(?:['’][\p{L}]+)?/gu, (raw) => {
    const w = raw.toLowerCase().replace(/['’]/g, "")
    if (raw[0] === '"' || words.has(w) || names.has(w)) return raw
    if (Object.hasOwn(short, w)) return short[w]!
    if (everyday.has(w) || /\d/.test(w) || w.length < 3) return raw
    const max = w.length >= 8 ? 2.4 : w.length >= 6 ? 1.9 : 1.4, a = near(w, words, w.length >= 6 ? 2.4 : max), known = english(w) || english(singular(w))
    // A real word is only changed when it is one letter away from a word of these files, as in "prise" for "price".
    if (known) { if (a && w.length >= 5 && a.d <= 1 && !/s$/.test(w) !== !/s$/.test(a.word) === false && a.word[0] === w[0]) { read.push([raw, a.word]); return a.word } return raw }
    for (let i = 3; i <= w.length - 3; i++) { const x = w.slice(0, i), y = w.slice(i); if ((everyday.has(x) || words.has(x)) && (everyday.has(y) || words.has(y))) return `${x} ${y}` }
    const b = near(w, plain, max), n = near(w, names, 1)
    if (b && (!a || b.d < a.d || b.d === a.d && a.word.length < 5) && !(n && n.d < b.d)) return b.word
    if (a && !(n && n.d < a.d)) { read.push([raw, a.word]); return a.word }
    return raw
  }).replace(/\b(more|less|greater|other|bigger|smaller|higher|lower) then\b/gi, "$1 than")
  return { text: out, read }
}
/** Names are often typed without capitals, which the sentence reader needs. */
export const capital = (s: string, v: Vocab) => { const { names, words } = knownOf(v); return s.replace(/\p{L}+/gu, (w, at) => at === 0 || (names.has(w.toLowerCase()) && !words.has(w.toLowerCase()) && !everyday.has(w.toLowerCase())) ? w[0]!.toUpperCase() + w.slice(1) : w) }
