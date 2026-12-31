import type { Fact, Val } from "./types.ts"

/** Words that already mean something in ACE and so cannot name a property. */
const taken = new Set("a an the of in on at by to for from with and or not no is are be has have do does if then every each all some which who what how many much there it he she they than more less most least at-least under over per as that whose where when can must should may true false provably such let maximum".split(" "))
/** Yes, No, All and the like are words of ACE itself, so they cannot be names. */
export const reserved = (s: string) => taken.has(s.toLowerCase()) || /^(yes|nothing|everything|something|everybody|somebody|nobody)$/i.test(s)
export const noun = (s: string) => {
  const n = s.toLowerCase().replace(/\(.*?\)/g, " ").replace(/[^a-z0-9]+/g, "-").replace(/^[-\d]+|-+$/g, "") || "note"
  return taken.has(n) || n.length < 2 ? n + "-value" : n
}
export const singular = (s: string) => /(ss|us|is)$/.test(s) ? s : s.replace(/ies$/, "y").replace(/(x|ch|sh|ss)es$/, "$1").replace(/s$/, "")
export const plural = (s: string) => /[^aeou]y$/.test(s) && s.length > 2 ? s.slice(0, -1) + "ies" : /(s|x|ch|sh)$/.test(s) ? s + "es" : s + "s"

/** An ACE proper name: starts with a capital, then letters, digits and hyphens. */
export const properName = (raw: string, prefix = "") => {
  let s = raw.normalize("NFKD").replace(/[̀-ͯ'’]/g, "").replace(/[^A-Za-z0-9]+/g, "-").replace(/^-+|-+$/g, "")
  s = s.split("-").map((w) => /^[A-Z]{2,}$|^[a-z]+$/.test(w) && (w.length > 3 || !/^[A-Z]+$/.test(w)) ? w[0]!.toUpperCase() + w.slice(1).toLowerCase() : w).join("-")
  if (prefix) s = `${prefix}-${s}`
  if (!s) return "Unnamed"
  return /^[A-Z]/.test(s) ? s : /^[a-z]/.test(s) ? s[0]!.toUpperCase() + s.slice(1) : `N-${s}`
}
const article = (n: string) => (/^[aeiou]/.test(n) && !/^(uni|use|eu|one)/.test(n) ? "an" : "a")
export const valueAce = (v: Val) => v.k === "name" ? v.v : v.k === "text" ? `"${v.v.replace(/["\\]/g, "'").replace(/\s+/g, " ").trim()}"` : `${v.n}${v.u ? " " + v.u : ""}`
export const factAce = (f: Fact) => {
  if (f.property === "type") return `${f.thing} is ${article(valueAce(f.value))} ${valueAce(f.value)}.`
  if (f.property === "quality") return `${f.thing} is ${valueAce(f.value)}.`
  return f.value.k === "name" ? `${f.value.v} is ${article(f.property)} ${f.property} of ${f.thing}.` : `The ${f.property} of ${f.thing} is ${valueAce(f.value)}.`
}
/** Dictionary words the parser needs before it can read the sentences. */
export const dictionary = (facts: Iterable<Fact>) => {
  const out = new Map<string, readonly [string, string]>()
  const put = (kind: string, w: string) => out.set(kind + w, [kind, w])
  for (const f of facts) {
    if (f.property === "type" && f.value.k !== "num") put("noun", f.value.v)
    else if (f.property === "quality" && f.value.k !== "num") put("adjective", f.value.v)
    else put("noun", f.property)
    if (f.value.k === "num" && f.value.u) put("unit", f.value.u)
  }
  return [...out.values()]
}
export const readable = (s: string) => s[0] === '"' ? s.slice(1, -1) : s.replace(/-/g, " ")
/** The nouns, adjectives and units in a sentence somebody wrote, so they can use their own words without a dictionary. */
export const wordsOf = (text: string): Array<readonly [string, string]> => {
  const t = text.replace(/"[^"]*"/g, '""'), out: Array<readonly [string, string]> = [], put = (k: string, w: string) => { if (!taken.has(w)) out.push([k, w]) }
  for (const m of t.matchAll(/\b(?:an?|no|every|each|the|some|which) ([a-z][\w-]*)/gi)) put("noun", m[1]!)
  for (const m of t.matchAll(/\b([a-z][\w-]*) of\b/g)) put("noun", m[1]!)
  for (const m of t.matchAll(/\b(?:is|are) (?:not )?([a-z][\w-]*)(?=[.?]| and | then | or )/g)) put("adjective", m[1]!)
  for (const m of t.matchAll(/\b\d[\d.]* ([a-z]\w*)/g)) put("unit", m[1]!)
  return out
}
