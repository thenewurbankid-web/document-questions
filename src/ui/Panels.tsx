import { useEffect, useMemo, useRef, useState } from "react"
import { TabulatorFull } from "tabulator-tables"
import "tabulator-tables/dist/css/tabulator_simple.min.css"
import { plural, readable } from "../core/ace.ts"
import { amount, fmt } from "../core/query.ts"
import { mainTypes } from "../core/suggest.ts"
import { desk, useDesk } from "../desk.ts"

export const download = (name: string, text: string, type = "text/plain") => { const a = document.createElement("a"); a.href = URL.createObjectURL(new Blob([text], { type })); a.download = name; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 1000) }

export const FilesPane = () => {
  const { docs, project, errors, open, view, busy, edits, suggested } = useDesk(), pick = useRef<HTMLInputElement>(null), [over, setOver] = useState(false)
  return <aside className={`files${over ? " over" : ""}`} aria-label="Files" onDragOver={(e) => { e.preventDefault(); setOver(true) }} onDragLeave={() => setOver(false)} onDrop={(e) => { e.preventDefault(); setOver(false); void desk.add([...e.dataTransfer.files]) }}>
    <input ref={pick} type="file" multiple hidden onChange={(e) => { void desk.add([...(e.target.files ?? [])]); e.target.value = "" }} />
    <button className="primary" disabled={!!busy} onClick={() => pick.current?.click()}>Add files or a zip</button><p className="dim">PDF, pictures, Excel, CSV, Word, text, or a zip of them. They stay in this browser, also for next time.</p>
    {errors.map((e) => <p key={e} className="error">{e} <button className="link" onClick={desk.dismiss}>Dismiss</button></p>)}
    <ul>{docs.map((d) => { const c = project.cover.get(d.id), copy = project.copies.get(d.id), pct = (n: number) => `${n > 0 && n < 0.01 ? "<1" : Math.round(n * 100)}%`, hints = suggested.filter((s) => s.doc === d.id).length, named = edits.drawings[d.id]?.marks.filter((m) => m.name && m.kind).length ?? 0
      return <li key={d.id} className={view === "file" && open?.doc === d.id ? "on" : ""}><button className="doc" onClick={() => desk.openDoc(d.id)}><b>{d.name}</b>
        {copy ? <span className="dim">Same as {docs.find((x) => x.id === copy)?.name}. Counted once.</span> : d.kind === "ace" ? <span className="dim">{d.ace?.length} ACE sentences</span> : d.kind === "image" ? <span className="dim">{named} outline{named === 1 ? "" : "s"} named, {d.pages[0]!.words.length} words read</span> : c && <><span className="meter"><i className="used" style={{ width: `${c.facts * 100}%` }} /><i className="skip" style={{ width: `${c.skipped * 100}%` }} /></span><span className="dim">{pct(c.facts)} facts, {pct(c.skipped)} headings and labels, {pct(c.open)} not used</span></>}
        {hints > 0 && <span className="dim">{hints} suggestion{hints === 1 ? "" : "s"} to check</span>}
      </button><button className="x" aria-label={`Remove ${d.name}`} onClick={() => { if (window.confirm(`Remove ${d.name} and its facts?`)) void desk.remove(d.id) }}>✕</button></li> })}</ul>
    {docs.length > 0 && <button className="link" onClick={() => { if (window.confirm("Remove all files, facts and edits from this browser?")) void desk.clear() }}>Clear everything</button>}
  </aside>
}
export const Facts = () => {
  const { project, rejected, edits } = useDesk(), [find, setFind] = useState(""), [text, setText] = useState(""), [n, setN] = useState(200), [editing, setEditing] = useState<string>()
  const list = useMemo(() => { const f = find.toLowerCase().replace(/ /g, "-"), g = find.toLowerCase(); return [...project.sentences].filter((s) => !g || s.text.toLowerCase().includes(f) || s.text.toLowerCase().includes(g)).sort((a, b) => Number(rejected.has(b.id)) - Number(rejected.has(a.id)) || Number(b.by === "you") - Number(a.by === "you")) }, [project, find, rejected])
  const save = () => { const t = text.trim(); if (!t) return; void desk.addText(/[.?]$/.test(t) ? t : t + ".", project.sentences.find((s) => s.text === editing)?.src ?? [], editing ? [editing] : []); setText(""); setEditing(undefined) }
  return <div className="facts"><p>{project.sentences.length.toLocaleString("en-IN")} sentences in Attempto Controlled English{rejected.size ? `, ${rejected.size} not understood` : ""}. <button className="link" onClick={() => download("knowledge-base.ace.txt", project.sentences.map((s) => s.text).join("\n"))}>Download</button></p>
    <form className="bar" onSubmit={(e) => { e.preventDefault(); save() }}><input value={text} onChange={(e) => setText(e.target.value)} placeholder='Write a fact or rule, such as "If a plot X is not sold then X is available."' aria-label="New ACE sentence" /><button>{editing ? "Replace" : "Add"}</button>{editing && <button type="button" onClick={() => { setEditing(undefined); setText("") }}>Cancel</button>}</form>
    <input className="find" value={find} onChange={(e) => { setFind(e.target.value); setN(200) }} placeholder="Find in the sentences" aria-label="Find in the sentences" />
    <ul className="ace">{list.slice(0, n).map((s) => <li key={s.text} className={rejected.has(s.id) ? "bad" : ""}><code>{s.text}</code>{rejected.has(s.id) && <em>{rejected.get(s.id)}</em>}<span className="acts">{s.by === "you" && <span className="tag">added by you{s.src[0] ? "" : ", no source"}</span>}{s.src[0] && <button className="link" onClick={() => desk.openSrc(s.src[0]!)}>Source</button>}<button className="link" onClick={() => { setText(s.text); setEditing(s.text); window.scrollTo(0, 0) }}>Edit</button><button className="link" onClick={() => void desk.removeText(s.text)}>Remove</button></span></li>)}</ul>
    {list.length > n && <button onClick={() => setN(n + 500)}>Show more ({list.length - n} left)</button>}
    {edits.removed.length > 0 && <details><summary>{edits.removed.length} removed</summary><ul className="ace">{edits.removed.map((t) => <li key={t}><code>{t}</code><button className="link" onClick={() => void desk.edit((e) => ({ ...e, removed: e.removed.filter((x) => x !== t) }))}>Put back</button></li>)}</ul></details>}</div>
}
export const TableView = () => {
  const { ctx: { v }, project } = useDesk(), types = useMemo(() => mainTypes(v), [v]), [pick, setPick] = useState(""), box = useRef<HTMLDivElement>(null), tab = useRef<TabulatorFull>(undefined)
  const t = v.types.get(pick) ?? types[0]
  useEffect(() => {
    if (!t || !box.current) return
    const props = [...t.props.values()].sort((a, b) => b.things - a.things), key = (p: string) => p.replace(/-/g, "_")
    const data = [...t.things].map((x) => { const row: Record<string, unknown> = { name: readable(x), __id: x }; for (const p of props) { const vals = [...new Set((v.byThing.get(x) ?? []).filter((y) => y[1] === p.name).map((y) => y[2]))], one = vals.length === 1 && p.kind === "num" ? amount(vals[0]!) : null; row[key(p.name)] = one ? one.n : vals.map((y) => { const m = p.kind === "num" && amount(y); return m ? fmt(m.n, m.u) : readable(y) }).join(", "); if (one) row[key(p.name) + "_u"] = one.u } if (t.qualities.size) row["is"] = (v.byThing.get(x) ?? []).filter((y) => y[1] === "quality").map((y) => y[2]).join(", "); return row })
    const esc = (s: string) => { const e = document.createElement("span"); e.textContent = s; return e }
    const table = new TabulatorFull(box.current, { data, height: "100%", layout: "fitDataFill", movableColumns: true, columnDefaults: { headerFilter: "input", headerFilterPlaceholder: "Filter", maxWidth: 320, tooltip: false, formatter: (c) => esc(String(c.getValue() ?? "")) },
      columns: [{ title: readable(t.name), field: "name", frozen: true, cssClass: "first" }, ...(t.qualities.size ? [{ title: "is", field: "is" }] : []), ...props.map((p) => ({ title: readable(p.name), field: key(p.name), ...(p.kind === "num" ? { hozAlign: "right" as const, sorter: "number" as const, formatter: (c: any) => esc(typeof c.getValue() === "number" ? fmt(c.getValue(), c.getData()[key(p.name) + "_u"]) : String(c.getValue() ?? "")) } : {}) }))] })
    table.on("cellClick", (_e, c) => {
      const x = c.getData()["__id"] as string, f = c.getField(), p = f === "is" ? "quality" : props.find((q) => key(q.name) === f)?.name
      const src = p && (v.byThing.get(x) ?? []).filter((y) => y[1] === p).flatMap((y) => y[3]).flatMap((i) => project.sentences[i]?.src ?? [])[0]
      if (src) desk.openSrc(src); else window.dispatchEvent(new CustomEvent("lookup", { detail: x }))
    })
    tab.current = table
    return () => table.destroy()
  }, [t, v])
  if (!t) return <p className="empty">No records yet.</p>
  return <div className="tableview"><div className="row"><select aria-label="Kind of record" value={t.name} onChange={(e) => setPick(e.target.value)}>{types.map((x) => <option key={x.name} value={x.name}>{readable(plural(x.name))} ({x.things.size})</option>)}</select><button onClick={() => tab.current?.download("csv", `${t.name}.csv`, { bom: true })}>Download CSV</button><span className="dim">Click a value to see where it is in the file, or a name in the first column to see everything about it.</span></div><div className="grid"><div ref={box} /></div></div>
}
export const Doubts = () => {
  const { project, docs, edits } = useDesk()
  if (!project.doubts.length) return <p className="empty">No open questions about these files.</p>
  return <ul className="doubts">{project.doubts.map((d) => <li key={d.id}><p>{d.text}</p><div className="row">
    {d.kind === "same" && <><button onClick={() => void desk.same(d.a!, d.b!)}>Yes, the same</button><button onClick={() => void desk.apart(d.a!, [d.b!])}>No, different</button></>}
    {d.kind === "type" && <form className="row" onSubmit={(e) => { e.preventDefault(); const t = String(new FormData(e.currentTarget).get("t") ?? "").trim(); if (t) void desk.edit((x) => ({ ...x, types: { ...x.types, [d.doc!]: t } })) }}><input name="t" defaultValue={d.a} aria-label="What each row is" /><button>Use this word</button></form>}
    {d.src && docs.some((x) => x.id === d.src!.doc) && <button onClick={() => desk.openSrc(d.src!)}>Show in file</button>}
    {d.kind !== "same" && <button onClick={() => void desk.settle(d.id)}>{d.kind === "type" ? "That is right" : "Settled"}</button>}</div></li>)}
    {edits.settled.length > 0 && <li><button className="link" onClick={() => void desk.edit((e) => ({ ...e, settled: [] }))}>Show the {edits.settled.length} settled ones again</button></li>}</ul>
}
