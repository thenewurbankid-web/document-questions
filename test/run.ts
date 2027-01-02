// Reads an invented order list, loads it into the reasoner, and checks questions end to end. Run with: npm test
import assert from "node:assert/strict"
import { Effect } from "effect"
import { engine } from "./engine.mjs"
import { anything, explained, hear, next, type Context } from "../src/core/flows.ts"
import { aboutOne, type Before, follow, leans, whole } from "../src/core/follow.ts"
import { build, noEdits } from "../src/core/project.ts"
import { factAce } from "../src/core/ace.ts"
import { countAlong, fitSizes, sizesIn } from "../src/core/numbers.ts"
import { backed, fromRewrite, question, questionGrammar } from "../src/core/rewrite.ts"
import { readProse } from "../src/core/prose.ts"
import { run, vocab } from "../src/core/query.ts"
import { suggestions } from "../src/core/suggest.ts"
import { columnsOf } from "../src/core/mapping.ts"
import { columnNames } from "../src/core/rewrite.ts"
import { plain } from "../src/core/english.ts"
import { conditions } from "../src/core/ruling.ts"
import { articles, inArticle, known, webAsk } from "../src/core/outside.ts"
import { cited, otherWords, passages, searcher, together } from "../src/core/sources.ts"
import type { Doc, Fact, Word } from "../src/core/types.ts"
import { Schema } from "effect"
import { readFileSync } from "node:fs"
import { areaIn, Need } from "../src/core/needs.ts"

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
// Numbers along a row: misread ones are repaired, and a row without a clear count stays open.
const row = [0, 1, 2, 3, 4].map((i) => ({ x: i * 12, y: 0, w: 10, h: 20 }))
assert.deepEqual([...countAlong(row, [[41], [42], [13], [44], []]).values()], [41, 42, 43, 44, 45])
assert.equal(countAlong(row, [[41], [7], [90], [3], []]).size, 0)
const box = (w: number, h: number): Array<[number, number]> => [[0, 0], [w, 0], [w, h], [0, h]]
assert.deepEqual(sizesIn("30 x 40, 40×40 ft"), [1200, 1600])
assert.deepEqual(fitSizes([box(60, 80), box(61, 80), box(80, 82), box(300, 300)], [1200, 1600])!.areas, [1200, 1200, 1600, null])
// The model may only reword: nothing that is not in the original gets through.
const long = "Kiran Kumar, who purchased plot 7 from Anil Shetty in 2015, later mortgaged it to Canara Bank for Rs 30,00,000."
assert.ok(backed("Kiran Kumar mortgaged plot 7 to Canara Bank for Rs 30,00,000.", long)); assert.ok(!backed("Kiran Kumar mortgaged plot 7 to State Bank for Rs 30,00,000.", long)); assert.ok(!backed("Kiran Kumar purchased plot 8 in 2015.", long))
const split = fromRewrite("Kiran Kumar purchased plot 7 from Anil Shetty in 2015.\nKiran Kumar sold plot 7 to Ravi.", { id: "prose:p:0:0", doc: "p", text: long, src: { doc: "p", page: 0, words: [0, 1] }, facts: [] }, say(long))!
assert.ok(split.facts.length >= 4 && split.facts.every((f) => f.by === "model" && f.src[0]!.words.length === 2 && !/Ravi/.test(factAce(f))))
assert.equal(question("NONE", "x"), null); assert.equal(question("how many orders with item 9", "how many of item 8"), null); assert.match(questionGrammar("how much", v), /"total price of orders"/)
for (const q of ["list orders that are not delivered", "total estimated area of roads", "how many orders with item Copper Wire", "total price of orders with customer Ravi Stores"]) assert.ok(hear(q, ctx).kind === "flow", q)
// Typed the way people type.
const typed: Array<[string, string]> = [["hwo mnay ordres are ther", "5 orders"], ["how mny orders form asha tradrs", "3 orders"], ["totl price of ordrs", "₹14,040"], ["toatl quantty of oders with itm copper wire", "20"], ["howmany orders", "5 orders"], ["orders price more then 2000", "3 orders"], ["pls count orders in aprl", "2 orders"], ["how much did asha traders spend", "₹5,640"], ["ordr 1004", "record"], ["whihc ordrs are not deliverd", "2 orders"], ["orders by customer", "group"], ["waht is the prce of order 1002", "record"], ["waht is the colour of order 1002", "none"], ["where does it say paint", "search"], ["is order 1002 delivered", "record"]]
for (const [q, want] of typed) assert.equal(await ask(q), want, q)
// Said in the chat: facts wait for a yes, and rules become ACE that the reasoner accepts.
assert.equal(await ask("mark order 1002 as delivered"), "asks: Until now the files said: Order 1002 is not delivered. Shall I replace that?")
assert.match(String(await ask("asha rao sold plot 12 to ravi kumar for Rs 500 on 3 march 2024")), /^asks/)
const ruleOf = (q: string) => { const h = hear(q, ctx), s = h.kind === "flow" ? next(h.flow, h.slots, ctx) : undefined; return s && "action" in s && s.action.do === "rule" ? s.action.text : "" }
const rules = ["If an order is not delivered then it is pending", "orders with price over 2500 are large", "every order with no order date is incomplete", "steel bolts means heavy", "orders from ravi stores that are not delivered are late"].map(ruleOf)
assert.deepEqual(rules.map((r) => r && (k("add", [[9000, r]])[0] as any).status), rules.map(() => "ok"), rules.join("\n"))
assert.equal(plain(rules[1]!), "For an order: if its price is more than ₹2,500, then it is large."); assert.equal(plain('The order-date of Order-1001 is "2025-03-12".'), "The order date of Order 1001 is 12 March 2025.")
assert.ok(conditions("2500 or more", v).includes("orders with a price over 2,500"))
// Searching the words of every file, and answers that must stand in the part they point to.
const lease = { ...say("The lease runs for three years. The rent is Rs 12,000 a month and is paid to Asha Rao."), id: "lease", name: "lease.txt" }, parts = passages([docs[0]!, lease], build([docs[0]!, lease], [], noEdits)), found = searcher(parts)
assert.equal(found("who gets the rennt").hits[0]?.src?.doc, "lease"); assert.equal(found("zebra").hits.length, 0); assert.equal(found("copper wire").hits.length, 2)
const hits = found("rent").hits
assert.equal(cited("[1] The rent of Rs 12,000 a month is paid to Asha Rao.", hits, "who gets the rent").length, 1); assert.equal(cited("[1] The rent of Rs 15,000 is paid to Asha Rao.\n[1] The rent is paid to Ravi Kumar.\n[9] Yes.", hits, "who gets the rent").length, 0)
// What the person settles about the columns of one file holds for every file with the same headings.
const key = columnsOf(docs[0]!)[0]!.key, renamed = build(docs, [], { ...noEdits, columns: { [key]: { type: "sale", names: { Item: "product", Quantity: "" } } } }).sentences.map((x) => x.text)
assert.ok(renamed.includes("Order-1001 is a sale.") && renamed.includes("Steel-Bolts is a product of Order-1001.") && !renamed.some((x) => / quantity of /.test(x)))
const notice = (n: number, id: number) => ({ id, about: "", name: `f${id}.pdf`, text: `All efforts are made for accuracy of data. However in case of any conflict the original data shall prevail. If nothing is found please ask the office for help. Result: ${n} out of 90 are included in the statement.` })
{ const h = searcher([notice(1, 0), notice(1, 1), notice(7, 2)])("conflict").hits, g = together(h); assert.deepEqual([h.length, g.length, g[0]!.same.length, g[0]!.near.length], [2, 1, 1, 1]); assert.equal(together([{ ...notice(1, 0), row: true }, { ...notice(2, 1), row: true }]).length, 2) }
assert.deepEqual(otherWords("NONE"), [])
assert.deepEqual(["search wikipedia for wu tang", "look up wu tang online", "search the files for rent", "look up order 1001"].map(webAsk), ["wu tang", "wu tang", null, null])
assert.deepEqual([known("UNKNOWN"), known("It is a band. It was fou")], [null, "It is a band."])
assert.deepEqual(articles({ query: { pages: [{ index: 2, title: "B", fullurl: "https://en.wikipedia.org/wiki/B", extract: "b" }, { index: 1, title: "A", fullurl: "https://en.wikipedia.org/wiki/A", extract: "a" }, { index: 3, title: "C", fullurl: "javascript:x" }] } }).map((a) => a.title), ["A", "B"])
assert.ok(anything("Anything") && anything("idk") && !anything("anything about rent"))
assert.deepEqual(columnNames("row = order\n1 = order number\n2 = customer", 2), { type: "order", names: ["order number", "customer"] })
// A conversation: each message may lean on the answer before it.
const talks: ReadonlyArray<ReadonlyArray<readonly [string, string]>> = [
  [["how many orders did asha traders make", "3 orders"], ["how many of those are copper wire", "1 order"], ["who bought them", "1 customer"], ["what is its price", "Order-1003"], ["what about order 1002", "Order-1002"], ["is it delivered", "Order-1002"]],
  [["orders that are not delivered", "2 orders"], ["total price?", "₹8,400"], ["what about delivered", "₹5,640"], ["hw mny of thm are copper wire", "1 order"]],
  [["largest quantity", "100"], ["who bought it", "1 customer"], ["how many orders did they make", "1 order"]],
  [["list orders", "5 orders"], ["what about asha traders", "3 orders"], ["in april", "2 orders"], ["open the second one", "Order-1005"], ["the first one", "Order-1003"]],
  [["orders from asha traders", "3 orders"], ["total price of orders", "₹14,040"], ["list customers", "3 customers"]],
  [["orders that are not delivered", "2 orders"], ["who bought them", "2 customers"], ["who is rza", "none"]],
  [["who bought order 1002", "1 customer"], ["what is the weather", "none"]]
]
for (const talk of talks) { let b: Before | undefined; for (const [q, want] of talk) {
  const h0 = (b && follow(q, ctx, b)?.heard) ?? hear(q, ctx), h = h0.kind === "none" ? aboutOne(q, ctx)?.heard ?? h0 : h0, s = h.kind === "flow" ? next(h.flow, h.slots, ctx) : undefined, a = s && "action" in s ? s.action : undefined; let got: string = h.kind
  if (a?.do === "query") { const r = await Effect.runPromise(run(a.query, v, (t) => Effect.sync(() => k("ask", t)))), things = r.things.map((t) => t.name), listed = things.length > 1 ? things : b?.listed; got = r.headline; b = { query: a.query, things, records: r.records, ...("top" in r && r.top ? { top: r.top } : {}), ...(listed ? { listed } : {}) } }
  if (a?.do === "record") { got = a.thing; b = { things: [a.thing], ...(a.asked ? { asked: a.asked } : {}), ...(b?.listed ? { listed: b.listed } : {}) } }
  assert.equal(got, want, `${talk[0]![0]} > ${q}`)
} }
// A describing word the facts don't have is asked about, and the person may explain it in their own words.
{ const asks = (q: string) => { const h = hear(q, ctx), s = h.kind === "flow" && h.slots["learn"] ? next(h.flow, h.slots, ctx) : undefined; return s && "ask" in s ? s.ask.text.split("?")[0] : null }
  assert.deepEqual(["open orders", "find open orders", "which orders are urgent", "orders from bob"].map(asks), ["How do I tell if an order is open", "How do I tell if an order is open", "How do I tell if an order is urgent", null])
  assert.deepEqual(["they are not delivered", "it has no order date", "blah blah"].map((t) => explained(t, "order", ctx).map((r) => `${r.field} ${r.operator}`)), [["quality !="], ["order-date lacks"], []]) }
assert.deepEqual(["and who pays for water", "when does it end", "how many orders"].map(leans), [true, true, false])
assert.equal(whole("who pays for the water of the shop", [["how long is the shop lease", "Three years."]], "and who pays for the water"), "who pays for the water of the shop"); assert.equal(whole("what did Ravi Kumar pay", [["how long is the lease", "Three years."]], "and what did he pay"), null)
assert.match(inArticle(["rza"], { title: "Wu-Tang Clan", url: "", text: "It is a group. Its members include RZA and GZA." })!, /RZA/); assert.equal(inArticle(["tan"], { title: "Wu-Tang Clan", url: "", text: "" }), null)
// Roads: nothing states their area, so the chat asks for what is missing and works it out from facts.
{
  const need = Schema.decodeUnknownSync(Need)(JSON.parse(readFileSync(new URL("../public/needs/road-area.json", import.meta.url), "utf8")))
  // Invented: four deeds for three plots (plot 1 sold twice), one deed without a plot number, and a layout picture.
  const deeds: Doc = { id: "d", name: "deeds.ace.txt", kind: "ace", how: "", pages: [], ace: ["Deed-1 is a sale-deed.", "The area of Deed-1 is 200 sqyd.", "Plot-1 is a plot of Deed-1.", "Deed-2 is a sale-deed.", "The area of Deed-2 is 300 sqyd.", "Plot-2 is a plot of Deed-2.", "Deed-3 is a sale-deed.", "The area of Deed-3 is 200 sqyd.", "Plot-1 is a plot of Deed-3.", "Deed-4 is a sale-deed.", "The area of Deed-4 is 150 sqyd."] }
  const layout: Doc = { id: "pic", name: "layout.jpg", kind: "image", how: "", pages: [{ w: 100, h: 100, layout: "fixed", words: [], tables: [] }] }
  const land: Array<Fact> = []
  const world = (memory: Record<string, string>) => {
    const p = build([deeds, layout], [], { ...noEdits, added: land.map((f) => ({ text: factAce(f), src: f.src, fact: f })) })
    k("clear"); k("words", p.dictionary); const bad = k("add", p.sentences.map((x) => [x.id, x.text])).filter((r: any) => r.status !== "ok"); assert.deepEqual(bad, [], "the sentences are valid ACE"); k("close")
    const w = vocab(k("triples")); return { v: w, project: p, memory, standing: [], suggest: suggestions(w), docs: [deeds, layout], needs: [need] } as Context
  }
  let c = world({}), h = hear("calculate area for roads", c)
  assert.ok(h.kind === "flow" && h.flow === "need", "roads need working out")
  let slots = (h as any).slots, st = next("need", slots, c)
  assert.ok("ask" in st && st.ask.slot === "whole" && st.ask.file?.doc === "pic" && st.ask.file.need.kind === "land", "asks for the total and shows the picture to tag")
  assert.deepEqual([areaIn("4.2 acres"), areaIn("20,328 sq yds"), areaIn("4200")], [{ n: 4.2, u: "acre" }, { n: 20328, u: "sqyd" }, null])
  st = next("need", { ...slots, whole: "1 acre" }, c); assert.ok("ask" in st && st.ask.text === "Is the total area of the land 1 acre?", "checks a typed area")
  st = next("need", { ...slots, whole: "1 acre", "whole-ok": "yes" }, c)
  assert.ok("action" in st && st.action.do === "save" && st.action.then, "keeps the typed area as a fact of the picture"); const saved = st.action.facts
  assert.ok(saved.every((f) => f.src[0]?.doc === "pic"))
  land.push(...saved); c = world({}); slots = st.action.then!.slots
  st = next("need", slots, c); assert.ok("ask" in st && st.ask.slot === "parts" && st.ask.options[0]!.value === "sale-deed", "asks which records are the plots")
  st = next("need", { ...slots, parts: "sale-deed" }, c); assert.ok("ask" in st && st.ask.slot === "others" && st.ask.keep, "asks about parks once")
  c = world({ "need:road area:parts": "sale-deed", "need:road area:others": "done" })
  st = next("need", slots, c); assert.ok("action" in st && st.action.do === "worked")
  const w = st.action.worked
  // 1 acre = 4,840 sq yd. Plots: 200 + 300 once each, and the deed without a plot 150. Roads: 4,840 - 650 = 4,190.
  assert.equal(w.title, "Roads: about 4,190 sq yd")
  assert.deepEqual(w.lines.map((l) => l.figure), ["1 acre = 4,840 sq yd", "− 650 sq yd", "none"])
  assert.ok(w.notes.some((n) => /counted each once/.test(n)) && w.notes.some((n) => /names no plot/.test(n)), w.notes.join(" "))
  assert.ok(w.lines[0]!.proof.length > 0 && w.lines[1]!.proof.length >= 4, "every number links to its facts")
  assert.equal(hear("calculate area for roads", world({})).kind === "flow" && (hear("total estimated area of roads", ctx) as any).flow !== "need", true, "roads that are records are counted as before")
}
console.log(`${checks.length + typed.length} questions, ${talks.length} conversations, ${rules.length} rules and ${project.sentences.length} sentences are right`)
