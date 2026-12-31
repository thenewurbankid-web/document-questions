// Reads an invented order list, loads it into the reasoner, and checks questions end to end. Run with: npm test
import assert from "node:assert/strict"
import { Effect } from "effect"
import { engine } from "./engine.mjs"
import { hear, next, type Context } from "../src/core/flows.ts"
import { build, noEdits } from "../src/core/project.ts"
import { factAce } from "../src/core/ace.ts"
import { readProse } from "../src/core/prose.ts"
import { run, vocab } from "../src/core/query.ts"
import { suggestions } from "../src/core/suggest.ts"
import type { Doc, Word } from "../src/core/types.ts"

const rows = `Order No,Customer,Item,Quantity,Price (INR),Order Date,Delivered
1001,Asha Traders,Steel Bolts,40,1200,12-03-2025,yes
1002,Ravi Stores,Copper Wire,15,5400,15-03-2025,no
1003,Asha Traders,Copper Wire,5,1800,02-04-2025,yes
1004,Meena and Co,Steel Bolts,100,3000,,no
1005,Asha Trader,Paint,12,2640,20-04-2025,yes`.split("\n").map((r) => r.split(","))
const words: Array<Word> = [], table = rows.map((r) => r.map((c) => c ? [c.split(" ").map((t) => words.push({ x: 0, y: 0, w: 0, h: 0, t }) - 1)] : []))
const map: Doc = { id: "m", name: "map.ace.txt", kind: "ace", how: "", pages: [], ace: ["Road-1 is a road.", "The estimated-area of Road-1 is 500 sqft.", "Road-2 is a road.", "The estimated-area of Road-2 is 250 sqft.", "If a road X is not closed then X is open.", "Road-2 is closed."] }
const docs: Array<Doc> = [{ id: "o", name: "orders.csv", kind: "sheet", how: "", pages: [{ w: 0, h: 0, layout: "grid", words, tables: [table] }] }, map]
const project = build(docs, [], noEdits), k = await engine()
k("clear"); k("words", project.dictionary)
assert.deepEqual(k("add", project.sentences.map((s) => [s.id, s.text])).filter((r: any) => r.status !== "ok"), [], "every sentence is valid ACE")
k("close")
const v = vocab(k("triples")), ctx: Context = { v, project, memory: { "spell:Asha-Traders": "yes" }, standing: [], suggest: suggestions(v) }
const ask = async (q: string) => {
  const h = hear(q, ctx); if (h.kind !== "flow") return h.kind
  const s = next(h.flow, h.slots, ctx); if ("ask" in s) return `asks: ${s.ask.text}`
  return s.action.do === "query" ? (await Effect.runPromise(run(s.action.query, v, (t) => Effect.sync(() => k("ask", t))))).headline : s.action.do
}
const checks: Array<[string, string]> = [["how many orders did asha traders make", "3 orders"], ["total price of orders", "₹14,040"], ["how many ordrs are not delivered", "2 orders"], ["orders with no order date", "1 order"], ["largest quantity", "100"], ["calculate area for roads", "750 sq ft"], ["how many roads are open", "1 road"], ["order 1002", "record"], ["compare asha traders and ravi stores", "compare"], ["gaps", "asks: Which gap or doubt?"], ["weather in paris", "none"], ["help", "menu"]]
for (const [q, want] of checks) assert.equal(await ask(q), want, q)
const cover = project.cover.get("o")!; assert.equal(cover.open, 0, "every cell is used")
const say = (t: string): Doc => ({ id: "p", name: "note.txt", kind: "text", how: "", pages: [{ w: 0, h: 0, layout: "flow", tables: [], words: t.split(" ").map((t, i) => ({ x: 0, y: 0, w: 0, h: 0, t, ...(i ? {} : { br: true }) })) }] })
const prose = (t: string) => readProse(say(t), () => false).suggestions.flatMap((s) => s.facts.map(factAce)).join(" ")
assert.equal(prose("Asha Rao sold plot 12 to Ravi Kumar for Rs 5,00,000 on 3 March 2024."), 'Sell-Note-1 is a sell-event. Asha-Rao is a doer of Sell-Note-1. Plot-12 is an object of Sell-Note-1. Ravi-Kumar is a recipient of Sell-Note-1. The amount of Sell-Note-1 is 500000 INR. The date of Sell-Note-1 is "2024-03-03".')
for (const t of ["If the tenant leaves early, the deposit is lost.", "The tenant must pay a deposit of Rs 500.", "No dividend was declared.", "She signed the agreement.", "Did Asha sell the house?"]) assert.equal(prose(t), "", t)
console.log(`${checks.length} questions and ${project.sentences.length} sentences are right`)
