import { mapDoc } from "./mapping.ts"
import { readProse, type Suggestion } from "./prose.ts"
import { flow, grid } from "./text.ts"
import type { Doc, Src } from "./types.ts"

/** What the picture model is asked to write for a page or a region. */
export const pageAsk = `Copy what is written in this picture, so that it can be used as data.
For a field with a label, write one line: Label: value
For a table or a list with columns, write a Markdown table with its header row and every column.
For other writing, copy the sentences.
If nothing is written, say in one short sentence what the picture shows.
Copy names, numbers and dates exactly. Do not add or guess anything.`

export interface Reading { readonly pairs: ReadonlyArray<readonly [string, string]>; readonly tables: ReadonlyArray<ReadonlyArray<ReadonlyArray<string>>>; readonly lines: ReadonlyArray<string> }
/** Splits the model's answer into labelled values, tables and other lines. */
export const parseReading = (out: string): Reading => {
  const pairs: Array<[string, string]> = [], tables: Array<Array<Array<string>>> = [], lines: Array<string> = [], asked = new Set(pageAsk.split("\n"))
  let rows: Array<Array<string>> = []
  const end = () => {
    if (rows.length) {
      const [head, ...rest] = rows, two = head!.length === 2 && /^(label|field|property|name)$/i.test(head![0]!) && /^value$/i.test(head![1]!)
      if (two) pairs.push(...rest.map((r): [string, string] => [r[0]!.replace(/:$/, ""), r.slice(1).filter(Boolean).join(" ")]).filter(([a, b]) => a && b && a !== b && !/^label: value$/i.test(a)))
      else if (rest.length) tables.push(rows)
      else lines.push(head!.join(" "))
    }
    rows = []
  }
  for (const raw of out.replace(/<think>[\s\S]*?<\/think>/g, "").split("\n")) {
    const l = raw.trim().replace(/\*\*/g, "")
    if (/^\|.*\|$/.test(l)) { const r = l.slice(1, -1).split("|").map((c) => c.trim()); if (!r.every((c) => /^:?-+:?$/.test(c))) rows.push(r); continue }
    end()
    const s = l.replace(/^(#+|[-*•])\s+/, ""); if (!s || /^(```|---)/.test(s) || asked.has(l)) continue
    const m = /^([^:]{2,40}):\s+(\S.*)$/.exec(s)
    if (m && m[1]!.split(" ").length <= 5) pairs.push([m[1]!, m[2]!]); else lines.push(s)
  }
  end()
  return { pairs, tables, lines }
}
/** Turns a reading of a whole page into suggestions, with the same rules that read spreadsheets, forms and sentences. */
export const fromReading = (out: string, doc: Doc, page: number, key: string): Array<Suggestion> => {
  const r = parseReading(out), src: Src = { doc: doc.id, page, words: [] }, base = doc.name.replace(/(\.ace)?\.\w+$/, "") + (page ? ` page ${page + 1}` : "")
  const text = flow([...r.pairs.map(([a, b]) => `${a}: ${b}`)].join("\n")), made = (pages: Doc["pages"]): Doc => ({ id: doc.id, name: `${base}.x`, kind: "sheet", pages, how: "" })
  const out2: Array<Suggestion> = [], add = (t: string, facts: Suggestion["facts"]) => { if (facts.length) out2.push({ id: `read:${doc.id}:${page}:${key}:${out2.length}`, doc: doc.id, text: t, src, facts: facts.map((f) => ({ ...f, src: [src], by: "model" as const })) }) }
  if (r.pairs.length) add(r.pairs.map(([a, b]) => `${a}: ${b}`).join("; "), mapDoc(made([text]), []).facts)
  for (const t of r.tables) {
    const facts = mapDoc(made([grid(t)]), []).facts, things = [...new Set(facts.map((f) => f.thing))]
    things.forEach((x, i) => add(things.length === t.length - 1 ? t[0]!.map((h, c) => `${h}: ${t[i + 1]![c] ?? ""}`).join("; ") : t.map((q) => q.join(" ")).join("; "), facts.filter((f) => f.thing === x)))
  }
  if (r.lines.length) for (const s of readProse({ ...made([flow(r.lines.join("\n"))]), kind: "text" }, () => false).suggestions) add(s.text, s.facts)
  return out2
}
