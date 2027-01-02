import type { Turn } from "./rewrite.ts"

/** Answers that do not come from the person's files. They are always shown as such, and never become facts by themselves. */
export const knownTurns = (question: string): ReadonlyArray<Turn> => [
  { role: "system", content: "Answer the question from general knowledge in one to three short, plain sentences. If you are not sure, or it is about a private person, place or document you can't know, write only UNKNOWN. Never guess names, numbers or dates." },
  { role: "user", content: "what is a mortgage" }, { role: "assistant", content: "A mortgage is a loan that is secured by property. If the loan is not repaid, the lender can sell the property." },
  { role: "user", content: "what did suresh kumar pay for his house" }, { role: "assistant", content: "UNKNOWN" },
  { role: "user", content: question }
]
export const known = (out: string): string | null => { const t = out.replace(/<think>[\s\S]*?<\/think>/g, "").trim(); if (!t || /\bUNKNOWN\b/.test(t)) return null; return /[.!?]$/.test(t) ? t : t.replace(/(?<=[.!?])[^.!?]*$/, "") || null }

/** "search wikipedia for X", "look up X online": what to look for, or nothing when it isn't such a request. */
export const webAsk = (t: string): string | null => {
  const where = "(?:wikipedia|wiki ?pedia|the web|web|the internet|internet|online|google)", s = t.trim().replace(/[?.!]+$/, "")
  const m = new RegExp(`^(?:please )?(?:search|check|ask|browse|look (?:on|in|at))(?: on| in)? ${where}(?: for| about)? (.+)$`, "i").exec(s) ?? new RegExp(`^(?:please )?(?:search|look up|look for|find|check)(?: for)? (.+?) (?:on |in |from )?${where}$`, "i").exec(s)
  return m ? m[1]!.trim() : null
}
/** When the last answer came from Wikipedia and mentions what is asked now, its subject belongs to the question. */
export const inArticle = (words: ReadonlyArray<string>, a: Article | undefined): string | null => {
  if (!a || !words.length) return null
  const has = (w: string) => new RegExp(`(?:^|[^\\p{L}\\p{N}])${w.replace(/[^\p{L}\p{N}]/gu, "")}(?:$|[^\\p{L}\\p{N}])`, "iu").test(`${a.title} ${a.text}`)
  return words.some(has) ? a.text.split(/(?<=[.!?]) (?=[A-Z])/).find((s) => words.some((w) => s.toLowerCase().includes(w.toLowerCase()))) ?? a.title : null
}
/** Pages named after the thing asked about come first. */
export const nearest = (list: ReadonlyArray<Article>, words: string): ReadonlyArray<Article> => { const t = (a: Article) => a.title.toLowerCase().replace(/ \(.*\)$/, ""), at = (a: Article) => words.toLowerCase() === t(a) ? 0 : 1; return [...list].sort((a, b) => at(a) - at(b)) }
export interface Article { readonly title: string; readonly url: string; readonly text: string }
export const wikiUrl = (words: string) => `https://en.wikipedia.org/w/api.php?${new URLSearchParams({ action: "query", format: "json", formatversion: "2", origin: "*", generator: "search", gsrsearch: words, gsrlimit: "3", prop: "extracts|info", inprop: "url", exintro: "1", explaintext: "1", exsentences: "3", exlimit: "3" })}`
export const articles = (got: unknown): ReadonlyArray<Article> => [...((got as any)?.query?.pages ?? [])].sort((a, b) => a.index - b.index).map((p) => ({ title: String(p.title), url: String(p.fullurl ?? ""), text: String(p.extract ?? "").trim() })).filter((a) => a.url.startsWith("https://en.wikipedia.org/"))
