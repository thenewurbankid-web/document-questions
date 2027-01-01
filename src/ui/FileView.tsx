import { useEffect, useMemo, useRef, useState } from "react"
import { readable } from "../core/ace.ts"
import { factFrom } from "../core/project.ts"
import type { Doc, Sentence, Src } from "../core/types.ts"
import { desk, useDesk } from "../desk.ts"
import { pdfjs } from "../services.ts"
import { Picture } from "./Picture.tsx"
import { SuggestionCard } from "./Suggested.tsx"

export const Names = () => { const { ctx: { v } } = useDesk(); const props = useMemo(() => [...new Set([...v.types.values()].flatMap((t) => [...t.props.keys()]))], [v]), things = useMemo(() => [...v.byThing.keys()].slice(0, 1500), [v]); return <><datalist id="props">{props.map((p) => <option key={p} value={readable(p)} />)}</datalist><datalist id="things">{things.map((t) => <option key={t} value={readable(t)} />)}</datalist><datalist id="types">{[...v.types.keys()].map((p) => <option key={p} value={readable(p)} />)}</datalist></> }

export const Back = () => { const { back } = useDesk(); return <button onClick={() => desk.show(back)}>‹ Back</button> }
export const FileView = () => {
  const { docs, open, project } = useDesk(), doc = docs.find((d) => d.id === open?.doc)
  if (!doc) return <p className="empty">Pick a file under Files.</p>
  if (doc.kind === "image") return <Picture key={doc.id} doc={doc} />
  return <Reader key={doc.id + open!.page} doc={doc} pageNo={Math.min(open!.page, doc.pages.length - 1)} hot={open!.words} sentences={project.sentences} />
}
const Reader = ({ doc, pageNo, hot, sentences }: { doc: Doc; pageNo: number; hot: ReadonlyArray<number>; sentences: ReadonlyArray<Sentence> }) => {
  const { project, suggested } = useDesk(), page = doc.pages[pageNo]!, cover = project.cover.get(doc.id), [sel, setSel] = useState<ReadonlySet<number>>(new Set(hot)), body = useRef<HTMLDivElement>(null), start = useRef<[number, number]>(undefined), [zoom, setZoom] = useState(hot.length && matchMedia("(max-width: 900px)").matches ? 1.9 : 1), [drag, setDrag] = useState<[number, number, number, number]>()
  const used = cover?.used[pageNo], ignored = cover?.ignored[pageNo], hotSet = useMemo(() => new Set(hot), [hot])
  useEffect(() => { setSel(new Set(hot)); setTimeout(() => body.current?.querySelector(".hot")?.scrollIntoView({ block: "center", inline: "center" }), 60) }, [hot])
  const hints = useMemo(() => new Set(suggested.filter((s) => s.doc === doc.id && s.src.page === pageNo).flatMap((s) => s.src.words)), [suggested])
  const cls = (i: number) => `${doc.kind === "ace" || used?.has(i) ? "used" : ignored?.has(i) ? "skip" : "open"}${hotSet.has(i) ? " hot" : ""}${sel.has(i) ? " sel" : ""}${hints.has(i) ? " hint" : ""}`
  const openPages = doc.pages.map((p, n) => p.words.filter((_, i) => !cover?.used[n]?.has(i) && !cover?.ignored[n]?.has(i)).length)
  const native = () => { const s = getSelection(); if (!s || s.isCollapsed || !body.current) return; const r = s.getRangeAt(0); const got = [...body.current.querySelectorAll<HTMLElement>("[data-i]")].filter((e) => r.intersectsNode(e)).map((e) => Number(e.dataset["i"])); if (got.length) { setSel(new Set(got)); s.removeAllRanges() } }
  const fixed = page.layout === "fixed", at = (e: React.PointerEvent) => { const r = e.currentTarget.getBoundingClientRect(); return [(e.clientX - r.left) / r.width * page.w, (e.clientY - r.top) / r.height * page.h] as [number, number] }
  const word = (i: number) => <span key={i} data-i={i} className={`w ${cls(i)}`} onClick={() => setSel(new Set([i]))}>{page.words[i]!.t}</span>
  return <div className="file"><div className="row head"><Back /><b title={`Read with ${doc.how}`}>{doc.name}</b>
    {doc.pages.length > 1 && <><button disabled={!pageNo} onClick={() => desk.openDoc(doc.id, pageNo - 1)}>Previous</button><select aria-label="Page" value={pageNo} onChange={(e) => desk.openDoc(doc.id, Number(e.target.value))}>{doc.pages.map((_, i) => <option key={i} value={i}>Page {i + 1}{openPages[i] && doc.kind !== "ace" ? `, ${openPages[i]} words not used` : ""}</option>)}</select><button disabled={pageNo === doc.pages.length - 1} onClick={() => desk.openDoc(doc.id, pageNo + 1)}>Next</button></>}
    {fixed && <button aria-pressed={zoom > 1} onClick={() => setZoom(zoom > 1 ? 1 : 1.9)}>Zoom</button>}<span className="legend"><i className="used" />became facts <i className="skip" />headings and labels <i className="open" />not used {hints.size > 0 && <><i className="open hint" />fact suggested</>}</span></div>
    <div className="split"><div className="page" ref={body}>
      {fixed ? <div className="sheet" style={{ aspectRatio: `${page.w} / ${page.h}`, width: `${zoom * 100}%` }} onPointerDown={(e) => { e.currentTarget.setPointerCapture(e.pointerId); start.current = at(e) }} onPointerMove={(e) => { if (start.current) setDrag([...start.current, ...at(e)]) }} onPointerCancel={() => { start.current = undefined; setDrag(undefined) }} onPointerUp={(e) => { const a = start.current; start.current = undefined; setDrag(undefined); if (!a) return; const b = at(e), tap = e.pointerType === "touch", x0 = Math.min(a[0], b[0]), x1 = Math.max(a[0], b[0]), y0 = Math.min(a[1], b[1]), y1 = Math.max(a[1], b[1]); const got = page.words.flatMap((w, i) => w.x < x1 && w.x + w.w > x0 && w.y < y1 && w.y + w.h > y0 ? [i] : []); setSel((old) => { if (!tap) return new Set(got); const n = new Set(old); for (const i of got) if (!n.delete(i)) n.add(i); return n }) }}>
        <Canvas doc={doc} page={pageNo} />
        {page.words.map((w, i) => <span key={i} data-i={i} className={`box ${cls(i)}`} style={{ left: `${w.x / page.w * 100}%`, top: `${w.y / page.h * 100}%`, width: `${w.w / page.w * 100}%`, height: `${w.h / page.h * 100}%` }} />)}
        {drag && <span className="drag" style={{ left: `${Math.min(drag[0], drag[2]) / page.w * 100}%`, top: `${Math.min(drag[1], drag[3]) / page.h * 100}%`, width: `${Math.abs(drag[2] - drag[0]) / page.w * 100}%`, height: `${Math.abs(drag[3] - drag[1]) / page.h * 100}%` }} />}
      </div> : page.layout === "grid" ? <div className="scroll" onMouseUp={native}><table className="plain">{page.tables.map((t, k) => <tbody key={k}>{t.map((r, j) => <tr key={j}>{r.map((c, l) => <td key={l}>{(c ?? []).flat().map((i) => <span key={i}>{word(i)} </span>)}</td>)}</tr>)}</tbody>)}</table></div>
        : <div className="prose" onMouseUp={native}>{page.words.map((w, i) => <span key={i}>{w.br && i ? <br /> : " "}{word(i)}</span>)}</div>}
    </div><Selection doc={doc} page={pageNo} sel={sel} sentences={sentences} clear={() => setSel(new Set())} /></div></div>
}
const Selection = ({ doc, page, sel, sentences, clear }: { doc: Doc; page: number; sel: ReadonlySet<number>; sentences: ReadonlyArray<Sentence>; clear: () => void }) => {
  const { suggested } = useDesk(), near = suggested.filter((s) => s.doc === doc.id && s.src.page === page && s.src.words.some((w) => sel.has(w)))
  const words = [...sel].sort((a, b) => a - b), text = words.map((i) => doc.pages[page]!.words[i]!.t).join(" "), src: Src = { doc: doc.id, page, words }
  const from = useMemo(() => sel.size ? sentences.filter((s) => s.src.some((x) => x.doc === doc.id && x.page === page && x.words.some((w) => sel.has(w)))) : [], [sel, sentences])
  const about = from.map((s) => /^(\S+) is an? [\w-]+\.$/.exec(s.text)?.[1] ?? / of (\S+?)(?: is .*)?\.$/.exec(s.text)?.[1]).find(Boolean)
  if (!sel.size) return <div className="side"><p className="dim">Tap words, or drag across them with a mouse, to see or add their facts.</p></div>
  return <div className="side"><p className="quote">{text.slice(0, 400)}</p>
    {from.length > 0 && <><h3>Facts from these words</h3><ul className="ace">{from.slice(0, 30).map((s) => <li key={s.text}><code>{s.text}</code><button className="link" onClick={() => void desk.removeText(s.text)}>Remove</button></li>)}</ul></>}
    {near.map((s) => <SuggestionCard key={s.id} s={s} />)}
    <h3>Add a fact from them</h3><FactForm key={text} thing={about ? readable(about) : ""} value={text} src={src} />
    <button onClick={() => { void desk.edit((e) => ({ ...e, ignored: [...e.ignored, src] })); clear() }}>Not needed</button></div>
}
export const FactForm = ({ thing, value, src }: { thing: string; value: string; src: Src }) => <form className="fact" onSubmit={(e) => { e.preventDefault(); const f = new FormData(e.currentTarget), g = (k: string) => String(f.get(k) ?? "").trim(); if (g("thing") && g("property") && g("value")) void desk.addFact(factFrom(g("thing"), g("property"), g("value"), [src])) }}>
  <label>About<input name="thing" list="things" defaultValue={thing} required placeholder="Plot 23" /></label><label>Property<input name="property" list="props" required placeholder="area, owner, or type" /></label><label>Value<input name="value" defaultValue={value} required /></label><button className="primary">Add fact</button></form>

const Canvas = ({ doc, page }: { doc: Doc; page: number }) => {
  const ref = useRef<HTMLCanvasElement>(null), [lost, setLost] = useState(false)
  useEffect(() => { let live = true, task: { cancel: () => void } | undefined; void (async () => {
    const b = await desk.blob(doc.id); if (!b) { setLost(true); return }
    const pdf = await pdfjs.getDocument({ data: await b.arrayBuffer() }).promise, p = await pdf.getPage(page + 1), vp = p.getViewport({ scale: 2 })
    if (!live || !ref.current) return
    ref.current.width = vp.width; ref.current.height = vp.height; const r = p.render({ canvas: ref.current, viewport: vp }); task = r; await r.promise
  })().catch(() => {}); return () => { live = false; task?.cancel() } }, [doc.id, page])
  return <>{lost && <p className="dim">The file itself is no longer stored here, so only the word positions are shown.</p>}<canvas ref={ref} /></>
}
