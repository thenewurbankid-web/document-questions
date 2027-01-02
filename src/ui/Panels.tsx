import { useEffect, useMemo, useRef, useState } from "react"
import { TabulatorFull } from "tabulator-tables"
import "tabulator-tables/dist/css/tabulator_simple.min.css"
import { plural, readable } from "../core/ace.ts"
import { plain } from "../core/english.ts"
import { amount, fmt } from "../core/query.ts"
import { mainTypes } from "../core/suggest.ts"
import type { Doc } from "../core/types.ts"
import { desk, useDesk } from "../desk.ts"
import { pdfjs } from "../services.ts"
import { howMade, Records } from "./Records.tsx"
import { Said, Strict } from "./Said.tsx"

export const download = (name: string, text: string, type = "text/plain") => { const a = document.createElement("a"); a.href = URL.createObjectURL(new Blob([text], { type })); a.download = name; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 1000) }

export const AddFiles = ({ label }: { label?: string }) => {
  const { busy } = useDesk(), pick = useRef<HTMLInputElement>(null)
  return <><input ref={pick} type="file" multiple hidden onChange={(e) => { void desk.add([...(e.target.files ?? [])]); e.target.value = "" }} />
    <button className={label ? "primary" : "primary big"} disabled={!!busy} onClick={() => pick.current?.click()}>{label ?? "Add files or a zip"}</button></>
}
/** A small look at the start of a file. */
const Preview = ({ doc }: { doc: Doc }) => {
  const box = useRef<HTMLSpanElement>(null), [url, setUrl] = useState<string>(), page = doc.pages[0]
  useEffect(() => {
    if (doc.kind !== "pdf" && doc.kind !== "image") return
    let live = true, u = ""
    const seen = new IntersectionObserver((e) => { if (!e.some((x) => x.isIntersecting)) return; seen.disconnect(); void (async () => {
      const b = await desk.blob(doc.id); if (!b || !live) return
      if (doc.kind === "image") { u = URL.createObjectURL(b); setUrl(u); return }
      const pdf = await pdfjs.getDocument({ data: await b.arrayBuffer() }).promise, p = await pdf.getPage(1), vp = p.getViewport({ scale: 480 / p.getViewport({ scale: 1 }).width }), c = document.createElement("canvas")
      c.width = vp.width; c.height = vp.height; await p.render({ canvas: c, viewport: vp }).promise; if (live) setUrl(c.toDataURL("image/jpeg", 0.8))
    })().catch(() => {}) })
    seen.observe(box.current!); return () => { live = false; seen.disconnect(); URL.revokeObjectURL(u) }
  }, [doc.id])
  return <span className="preview" ref={box} aria-hidden="true">{url ? <img src={url} alt="" /> : page?.layout === "grid" ? <table><tbody>{page.tables[0]?.slice(0, 7).map((r, i) => <tr key={i}>{r.slice(0, 5).map((c, j) => <td key={j}>{(c ?? []).flat().map((w) => page.words[w]!.t).join(" ").slice(0, 24)}</td>)}</tr>)}</tbody></table>
    : doc.kind === "ace" ? <span>{doc.ace?.slice(0, 9).join("\n")}</span> : <span>{page?.words.slice(0, 90).map((w, i) => (w.br && i ? "\n" : i ? " " : "") + w.t).join("")}</span>}</span>
}
export const FilesPane = () => {
  const { docs, project, edits, suggested } = useDesk(), pct = (n: number) => `${n > 0 && n < 0.01 ? "<1" : Math.round(n * 100)}%`
  return <div className="files"><AddFiles />
    <ul>{docs.map((d) => { const c = project.cover.get(d.id), copy = project.copies.get(d.id), hints = suggested.filter((s) => s.doc === d.id).length, named = edits.drawings[d.id]?.marks.filter((m) => m.name && m.kind).length ?? 0
      const line = copy ? `Same as ${docs.find((x) => x.id === copy)?.name}. Counted once.` : d.kind === "ace" ? `${d.ace?.length} ACE sentences` : d.kind === "image" ? (named ? `${named} region${named === 1 ? "" : "s"} tagged` : "Picture. Open it to read it or tag parts of it.") : c && !c.facts && c.open < 0.01 ? "No facts found, only headings and labels" : c ? `${pct(c.facts)} became facts, ${pct(c.open)} not used` : ""
      return <li key={d.id}><button className="doc" onClick={() => desk.openDoc(d.id)}><Preview doc={d} /><span className="about"><b>{d.name}</b>
        {!copy && c && d.kind !== "ace" && d.kind !== "image" && <span className="meter"><i className="used" style={{ width: `${c.facts * 100}%` }} /><i className="skip" style={{ width: `${c.skipped * 100}%` }} /></span>}
        <span className="dim">{line}{hints > 0 && `, ${hints} to check`}</span></span>
      </button><button className="x" aria-label={`Remove ${d.name}`} onClick={() => { if (window.confirm(`Remove ${d.name} and its facts?`)) void desk.remove(d.id) }}>✕</button></li> })}</ul>
    {docs.length > 0 && <button className="link" onClick={() => { if (window.confirm("Remove all files, facts and edits from this browser?")) void desk.clear() }}>Clear everything</button>}
  </div>
}
export const Facts = () => {
  const [cards, setCards] = useState(true)
  return <div><div className="tabs small2"><button aria-selected={cards} role="tab" onClick={() => setCards(true)}>Records</button><button aria-selected={!cards} role="tab" onClick={() => setCards(false)}>All sentences</button></div>{cards ? <Records /> : <Sentences />}</div>
}
const Sentences = () => {
  const { project, rejected, edits } = useDesk(), [find, setFind] = useState(""), [text, setText] = useState(""), [n, setN] = useState(200), [editing, setEditing] = useState<string>()
  const list = useMemo(() => { const f = find.toLowerCase().replace(/ /g, "-"), g = find.toLowerCase(); return [...project.sentences].filter((s) => !g || s.text.toLowerCase().includes(f) || s.text.toLowerCase().includes(g) || plain(s.text).toLowerCase().includes(g)).sort((a, b) => Number(rejected.has(b.id)) - Number(rejected.has(a.id)) || Number(b.by === "you") - Number(a.by === "you")) }, [project, find, rejected])
  const save = () => { const t = text.trim(); if (!t) return; void desk.addText(/[.?]$/.test(t) ? t : t + ".", project.sentences.find((s) => s.text === editing)?.src ?? [], editing ? [editing] : []); setText(""); setEditing(undefined) }
  return <div className="facts"><p>{project.sentences.length.toLocaleString("en-IN")} sentences {rejected.size ? `, ${rejected.size} not understood` : ""}. <button className="link" onClick={() => download("knowledge-base.ace.txt", project.sentences.map((s) => s.text).join("\n"))}>Download as ACE</button> <Strict /></p>
    <form className="bar" onSubmit={(e) => { e.preventDefault(); save() }}><input value={text} onChange={(e) => setText(e.target.value)} placeholder='Write a fact or rule, such as "If an order X is not delivered then X is open."' aria-label="New ACE sentence" /><button>{editing ? "Replace" : "Add"}</button>{editing && <button type="button" onClick={() => { setEditing(undefined); setText("") }}>Cancel</button>}</form>
    <input className="find" value={find} onChange={(e) => { setFind(e.target.value); setN(200) }} placeholder="Find in the sentences" aria-label="Find in the sentences" />
    <ul className="ace">{list.slice(0, n).map((s) => <li key={s.text} className={rejected.has(s.id) ? "bad" : ""}><Said text={s.text} />{rejected.has(s.id) && <em>{rejected.get(s.id)}</em>}<span className="acts">{(s.by === "you" || s.by === "model") && <span className="tag">{howMade[s.by]}{s.src[0] ? "" : ", no source"}</span>}{s.src[0] && <button className="link" onClick={() => desk.openSrc(s.src[0]!)}>Source</button>}<button className="link" onClick={() => { setText(s.text); setEditing(s.text); window.scrollTo(0, 0) }}>Edit</button><button className="link" onClick={() => void desk.removeText(s.text)}>Remove</button></span></li>)}</ul>
    {list.length > n && <button onClick={() => setN(n + 500)}>Show more ({list.length - n} left)</button>}
    {edits.removed.length > 0 && <details><summary>{edits.removed.length} removed</summary><ul className="ace">{edits.removed.map((t) => <li key={t}><Said text={t} /><button className="link" onClick={() => void desk.edit((e) => ({ ...e, removed: e.removed.filter((x) => x !== t) }))}>Put back</button></li>)}</ul></details>}</div>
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
  return <div className="tableview"><div className="row"><select aria-label="Kind of record" value={t.name} onChange={(e) => setPick(e.target.value)}>{types.map((x) => <option key={x.name} value={x.name}>{readable(plural(x.name))} ({x.things.size})</option>)}</select><button onClick={() => tab.current?.download("csv", `${t.name}.csv`, { bom: true })}>Download CSV</button><span className="dim">Tap a value to see it in the file.</span></div><div className="grid"><div ref={box} /></div></div>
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
