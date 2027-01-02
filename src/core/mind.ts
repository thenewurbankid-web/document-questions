import { plural, readable } from "./ace.ts"
import { say, understood } from "./english.ts"
import { leans, type Before } from "./follow.ts"
import { type Group, isGroup, type Rule } from "./query.ts"

export interface Choice { readonly key: string; readonly text: string }
/** What the chat holds on to, in words the person can check. */
export const meaning = (b: Before | undefined): { readonly asking?: string; readonly those?: string } => {
  if (!b) return {}
  const n = b.things.length, kind = b.query ? readable(n === 1 ? b.query.find : plural(b.query.find)) : "", files = b.files?.length ?? 0
  const asking = b.query ? `You want to ${b.query.want === "list" ? "see" : "know"} ${understood(b.query)}.` : files ? "You are reading parts of your files." : n === 1 ? `You are looking at ${readable(b.things[0]!)}.` : n > 1 ? `You are comparing ${b.things.map(readable).join(" and ")}.` : undefined
  const those = b.top ? `"It" means ${readable(b.top)}, and "those" means the ${n} ${kind} I compared.` : n === 1 ? `"It" means ${readable(b.things[0]!)}.` : n > 1 ? `"Those" means the ${n} ${kind || "records"} in my last answer.` : files ? `"The ${files > 1 ? "second one" : "first one"}" means that part of my last answer.` : undefined
  return { ...(asking ? { asking } : {}), ...(those ? { those } : {}) }
}
/** Choices from earlier questions that still steer how words are read. */
export const choices = (memory: Readonly<Record<string, string>>): ReadonlyArray<Choice> => Object.entries(memory).flatMap(([key, v]) => {
  const at = key.indexOf(":"), kind = at < 0 ? key : key.slice(0, at), x = key.slice(at + 1)
  const text = kind === "word" ? `"${x}" asks for the ${readable(v)}.` : kind === "name" ? `A name typed like "${x.toLowerCase()}" means ${readable(v)}.` : kind === "role" ? `${readable(x)} is meant as the ${readable(v)}.` : kind === "size" ? `For ${x.replace(/^(\S+) /, (_, t) => `${readable(plural(t))}, `)} means the ${readable(v)}.` : kind === "spell" ? `The spellings of ${readable(x)} are settled.` : key === "find" ? `When you name no kind of record, you mean ${readable(plural(v))}.` : ""
  return text ? [{ key, text }] : []
})
export const filter = (r: Rule | Group) => { const s = say(r); return s ? s[0]!.toUpperCase() + s.slice(1) : "" }
export { isGroup, leans }
