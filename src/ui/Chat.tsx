import { useEffect, useLayoutEffect, useRef, useState } from "react"
import { readable } from "../core/ace.ts"
import { type Action, type Ask, fill, type FlowId, hear, menu, next, type Slots } from "../core/flows.ts"
import { matcher, type Option } from "../core/fuzzy.ts"
import { say } from "../core/query.ts"
import { answer, type Answered, compare, desk, now, record, type Side, useDesk } from "../desk.ts"
import { Result, SideBySide } from "./Answer.tsx"

interface Msg { readonly id: number; readonly from: "you" | "tool"; readonly lines: ReadonlyArray<string>; readonly ask?: Ask; readonly answered?: Answered; readonly side?: Side; readonly menu?: boolean }
type Waiting = { readonly flow: FlowId; readonly slots: Slots; readonly ask: Ask } | { readonly clarify: string; readonly key: string; readonly text: string; readonly ask: Ask }
let id = 0
const intro: Msg = { id: 0, from: "tool", lines: ["What do you want to know?"] }

/** The panel talks only through this component, so a model can take over the same place later. */
export const Chat = () => {
  const { ctx, standing, busy, view } = useDesk(), place = useRef(0)
  const [log, setLog] = useState<ReadonlyArray<Msg>>([intro]), [text, setText] = useState(""), [waiting, setWaiting] = useState<Waiting>(), [working, setWorking] = useState(false)
  const end = useRef<HTMLDivElement>(null), input = useRef<HTMLInputElement>(null)
  useEffect(() => { const log = end.current?.closest(".log"); if (log) log.scrollTop = log.scrollHeight }, [log, working])
  // Coming back from a file returns to the same place in the chat.
  useLayoutEffect(() => { const log = end.current?.closest(".log"); if (log) log.scrollTop = place.current }, [view])
  const post = (m: Omit<Msg, "id">) => setLog((l) => [...l, { ...m, id: ++id }])
  const tool = (lines: ReadonlyArray<string>, more: Partial<Msg> = {}) => post({ from: "tool", lines, ...more })

  const act = async (a: Action, lines: ReadonlyArray<string>) => {
    if (lines.length) tool(lines)
    setWorking(true)
    try {
      if (a.do === "query") tool([], { answered: await answer(a.query) })
      if (a.do === "record") tool([], { side: record(a.thing) })
      if (a.do === "compare") tool([], { side: await compare(a.field, a.a, a.b) })
      if (a.do === "doubts") desk.show("doubts")
      if (a.do === "save") { await desk.addFact(a.fact, a.replaces); tool([now().rejected.size ? "Saved, but check the Facts page: some sentences are not valid ACE." : "Saved. The answers now use it."]) }
    } finally { setWorking(false) }
  }
  const go = async (flow: FlowId, slots: Slots) => {
    const s = next(flow, slots, now().ctx)
    if ("ask" in s) { setWaiting({ flow, slots, ask: s.ask }); tool([...(s.ask.say ?? []), s.ask.text], { ask: s.ask }) }
    else { setWaiting(undefined); await act(s.action, s.say) }
  }
  const read = async (t: string) => {
    const h = hear(t, now().ctx)
    if (h.kind === "menu") { setWaiting(undefined); tool(["These are the things I can do."], { menu: true }) }
    else if (h.kind === "flow") await go(h.flow, h.slots)
    else if (h.kind === "keep") { desk.standing([...now().standing, ...h.rules]); setWaiting(undefined); tool([`I understood: from now on, only use records ${h.rules.map(say).join(", ")}.`, "I will apply this to every answer until you remove it. It is shown above the box where you type."]) }
    else if (h.kind === "clarify") { const ask: Ask = { slot: "", text: h.ask, options: h.options }; setWaiting({ clarify: h.ask, key: h.key, text: t, ask }); tool([h.ask], { ask }) }
    else { setWaiting(undefined); tool([h.why, h.close.length ? "Questions I can answer that are close to it:" : "This is what I can do:"], h.close.length ? { ask: { slot: "suggest", text: "", options: h.close.map((c) => ({ label: c.text, value: c.query })) } } : { menu: true }) }
  }
  const choose = async (o: Option, m?: Msg) => {
    post({ from: "you", lines: [o.label] })
    if (m?.ask?.slot === "suggest") { await go(...fromQuery(o.value)); return }
    const w = waiting; if (!w) return
    if ("clarify" in w) { if (w.key === "lookup") await go("lookup", { thing: o.value }); else { desk.remember(w.key, String(o.value)); await read(w.text) } return }
    if (w.ask.slot === "save" && o.value !== "yes") { setWaiting(undefined); tool(["Nothing was changed."]); return }
    if (w.ask.slot.startsWith("spell:")) {
      const v = o.value as any; let slots = w.slots
      setWorking(true)
      if (v === "yes") desk.remember(w.ask.slot, "yes")
      else if (v.include) await desk.same(v.main, v.include)
      else { await desk.apart(v.leave, v.group); if (v.leave === v.main) { const other = v.group.find((x: string) => x !== v.leave), swap = (x: unknown) => x === v.leave ? other : x; slots = { ...slots, a: swap(slots["a"]), b: swap(slots["b"]), rules: (slots["rules"] ?? []).map((r: any) => ({ ...r, value: swap(r.value) })) } } }
      setWorking(false); await go(w.flow, slots); return
    }
    await go(w.flow, fill(w.slots, w.ask.slot, o.value))
  }
  const send = async () => {
    const t = text.trim(); if (!t || working) return
    setText("")
    if (/^(cancel|stop|menu|help|start over)$/i.test(t)) { post({ from: "you", lines: [t] }); setWaiting(undefined); tool(["These are the things I can do."], { menu: true }); return }
    if (waiting) {
      const m = matcher(waiting.ask.options)(t), hit = m.exact ?? (m.close.length === 1 && !m.weak ? m.close[0] : undefined)
      if (hit) { await choose({ ...hit, label: t === hit.label ? t : `${t} (${hit.label})` }); return }
      if (waiting.ask.free && "flow" in waiting) { post({ from: "you", lines: [t] }); await go(waiting.flow, fill(waiting.slots, waiting.ask.slot, waiting.ask.slot === "property" ? t.toLowerCase().replace(/\s+/g, "-") : t)); return }
      post({ from: "you", lines: [t] })
      // A whole new question beats a poor match for the one being asked.
      const h = hear(t, ctx); if (h.kind === "flow" || h.kind === "keep" || h.kind === "menu") { setWaiting(undefined); await read(t); return }
      const ask = { ...waiting.ask, options: m.close, text: m.close.length ? "Did you mean one of these?" : `Nothing matches "${t}". ${waiting.ask.text}` }
      if (!m.close.length) { tool([ask.text], { ask: waiting.ask }); return }
      tool([ask.text], { ask }); return
    }
    post({ from: "you", lines: [t] }); await read(t)
  }
  const start = (flow: FlowId, label: string) => { post({ from: "you", lines: [label] }); void go(flow, {}) }
  useEffect(() => { const f = (e: Event) => { desk.showChat(); const thing = (e as CustomEvent<string>).detail; post({ from: "you", lines: [`Look up ${readable(thing)}`] }); void go("lookup", { thing }) }; window.addEventListener("lookup", f); return () => window.removeEventListener("lookup", f) }, [])
  const asks = waiting ? [] : ctx.suggest(text, text.trim() ? 4 : 5), ask = (x: (typeof asks)[number]) => { setText(""); post({ from: "you", lines: [x.text] }); void go(...fromQuery(x.query)) }, off = working || !!busy
  const last = log.at(-1), typed = waiting && text.trim() ? matcher(waiting.ask.options)(text, 6).close : []
  return <aside className="chat" aria-label="Chat">
    <div className="log" onScroll={(e) => { if (e.currentTarget.clientHeight) place.current = e.currentTarget.scrollTop }}>{log.map((m) => <div key={m.id} className={`msg ${m.from}`}>
      {m.lines.map((l, i) => <p key={i}>{l}</p>)}
      {m.id === 0 && log.length === 1 && <div className="examples">{ctx.suggest("", 5).map((x) => <button key={x.text} disabled={off} onClick={() => ask(x)}>{x.text}</button>)}</div>}
      {m.menu && <div className="menu">{menu.map((x) => <button key={x.id} disabled={working || !!busy || (!ctx.v.types.size && x.id !== "edit")} onClick={() => start(x.id, x.label)}><b>{x.label}</b><span>{x.hint}</span></button>)}</div>}
      {m.ask && <Options ask={m.ask} live={(m.id === last?.id || m.ask.slot === "suggest") && !working} pick={(o) => void choose(o, m)} />}
      {m.answered && <Result a={m.answered} compact />}{m.side && <SideBySide s={m.side} />}
    </div>)}{working && <p className="dim">Working…</p>}<div ref={end} /></div>
    <div className="compose">
      {standing.length > 0 && <div className="chips">{standing.map((r, i) => <button key={i} className="chip on" onClick={() => desk.standing(standing.filter((_, k) => k !== i))} title="Remove">Always {say(r)} ✕</button>)}</div>}
      {!waiting && text.trim() && asks.length > 0 && <div className="typed">{asks.map((x) => <button key={x.text} disabled={off} onClick={() => ask(x)}>{x.text}</button>)}</div>}
      {typed.length > 0 && <div className="typed">{typed.map((o, i) => <button key={i} onClick={() => { setText(""); void choose(o) }}>{o.label}</button>)}</div>}
      <form onSubmit={(e) => { e.preventDefault(); void send() }}><input ref={input} value={text} onChange={(e) => setText(e.target.value)} placeholder={waiting ? "Type to search the choices" : "Type a question"} aria-label="Message" /><button className="primary" disabled={working || !text.trim()}>Send</button></form>
      <button className="link can" disabled={off} onClick={() => { setWaiting(undefined); tool(["These are the things I can do."], { menu: true }) }}>What can you do?</button>
    </div></aside>
}
const fromQuery = (q: any): [FlowId, Slots] => { const s = { find: { find: q.find, ...(q.via ? { via: q.via } : {}) }, rules: q.where.rules, ready: true }; return q.want === "count" || q.want === "list" ? [q.want, s] : ["total", { ...s, want: q.want, of: { of: q.of, find: q.via ?? q.find } }] }
const Options = ({ ask, live, pick }: { ask: Ask; live: boolean; pick: (o: Option) => void }) => {
  const [n, setN] = useState(8)
  if (!live) return null
  return <div className="options">{ask.options.slice(0, n).map((o, i) => <button key={i} onClick={() => pick(o)}>{o.label}{o.hint && <span>{o.hint}</span>}</button>)}{ask.options.length > n && <button className="link" onClick={() => setN(n + 24)}>{ask.options.length - n} more, or type to search</button>}</div>
}
