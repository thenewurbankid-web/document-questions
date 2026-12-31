import MiniSearch from "minisearch"
import { distance } from "./names.ts"

export interface Option { readonly label: string; readonly value: unknown; readonly hint?: string }
const flat = (s: string) => s.toLowerCase().replace(/[^a-z0-9]/g, "")
/** Typo-tolerant search over a list of choices. */
export const matcher = (options: ReadonlyArray<Option>) => {
  const index = new MiniSearch<{ id: number; label: string }>({ fields: ["label"], searchOptions: { prefix: (t) => t.length > 1, fuzzy: (t) => (/\d/.test(t) ? false : t.length > 7 ? 2 : t.length > 3 ? 1 : false) } })
  index.addAll(options.map((o, id) => ({ id, label: o.label })))
  return (text: string, limit = 8): { readonly exact?: Option; readonly close: ReadonlyArray<Option>; readonly weak?: boolean } => {
    const t = flat(text); if (!t) return { close: options.slice(0, limit) }
    const exact = options.filter((o) => flat(o.label) === t || (typeof o.value === "string" && flat(o.value) === t))
    if (exact.length) return { exact: exact[0]!, close: exact }
    let hits = index.search(text, { combineWith: "AND" }); const some = !hits.length; if (some) hits = index.search(text, { combineWith: "OR" })
    let letters = false
    const close = hits.slice(0, 40).map((h) => options[h.id as number]!)
    // Joined or split words ("haribabu") do not share a token, so compare the letters too.
    if (t.length >= 5) for (const o of options) if (!close.includes(o)) { const f = flat(o.label); if (f.includes(t) || distance(f, t, 2) <= (t.length >= 9 ? 2 : 1)) { close.push(o); letters = true } }
    // Weak: only part of what was typed matched. Good for suggesting, not for deciding.
    return { close: close.slice(0, limit), weak: some && !letters }
  }
}
