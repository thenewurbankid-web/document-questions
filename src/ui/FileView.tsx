import { createContext, useContext, useEffect, useMemo, useRef, useState } from "react"
import { readable } from "../core/ace.ts"
import { factFrom } from "../core/project.ts"
import { fromReading } from "../core/reading.ts"
import type { Doc, Drawing, Mark, Sentence, Src } from "../core/types.ts"
import { desk, useDesk } from "../desk.ts"
import { type PictureModel, pdfjs } from "../services.ts"
import { Actions, askAbout, crop, readPart, TagForm, WithAI } from "./Tag.tsx"
import { Picture } from "./Picture.tsx"
import { columnsOf } from "../core/mapping.ts"
import { ColumnForm } from "./Columns.tsx"
import { Said } from "./Said.tsx"
import { SuggestionCard } from "./Suggested.tsx"

export const Names = () => { const { ctx: { v } } = useDesk(); const props = useMemo(() => [...new Set([...v.types.values()].flatMap((t) => [...t.props.keys()]))], [v]), things = useMemo(() => [...v.byThing.keys()].slice(0, 1500), [v]); return <><datalist id="props">{props.map((p) => <option key={p} value={readable(p)} />)}</datalist><datalist id="things">{things.map((t) => <option key={t} value={readable(t)} />)}</datalist><datalist id="types">{[...v.types.keys()].map((p) => <option key={p} value={readable(p)} />)}</datalist></> }

/** Where a file is shown: on its own page, or inside the chat. */
export type At = Src & { readonly tag?: boolean; /** What the chat asked to have marked. */ readonly want?: { readonly kind: string; readonly prop: string }; /** What a new tag is filled in with, when the chat asked for one fact. */ readonly need?: { readonly name: string; readonly kind: string; readonly fact: string } }
const Place = createContext<{ readonly at: At; readonly go: (page: number) => void } | undefined>(undefined)
export const useAt = () => { const { open } = useDesk(), p = useContext(Place); return { at: p?.at ?? open, inline: !!p, go: p?.go } }
export const InlineFile = ({ src }: { src: At }) => { const [at, setAt] = useState(src); return <Place.Provider value={{ at, go: (page) => setAt({ doc: at.doc, page, words: [], ...(at.tag ? { tag: true } : {}), ...(at.want ? { want: at.want } : {}), ...(at.need ? { need: at.need } : {}) }) }}><div className="inline"><FileView /></div></Place.Provider> }

export const Back = () => { const { back } = useDesk(), { inline } = useAt(); return inline ? null : <button onClick={() => desk.show(back)}>‹ Back</button> }
export const FileView = () => {
  const { docs, project } = useDesk(), { at: open, go } = useAt(), doc = docs.find((d) => d.id === open?.doc)
  if (!doc) return <p className="empty">Pick a file under Files.</p>
  if (doc.kind === "image") return <Picture key={doc.id} doc={doc} />
  return <Reader key={doc.id + open!.page} doc={doc} pageNo={Math.min(open!.page, doc.pages.length - 1)} hot={open!.words} shape={open!.shape} tagging={!!open!.tag} need={open!.need} go={go ?? ((n) => desk.openDoc(doc.id, n))} sentences={project.sentences} />
}
const none: Drawing = { marks: [] }
const boxPoints = (x0: number, y0: number, x1: number, y1: number): Mark["points"] => [[x0, y0], [x1, y0], [x1, y1], [x0, y1]]
const bounds = (p: Mark["points"]) => { const a = p.map((q) => q[0]), b = p.map((q) => q[1]), x = Math.min(...a), y = Math.min(...b); return { x, y, w: Math.max(...a) - x, h: Math.max(...b) - y } }
const Reader = ({ doc, pageNo, hot, shape, sentences, tagging, need, go }: { tagging: boolean; need: At["need"]; go: (page: number) => void; shape: string | undefined; doc: Doc; pageNo: number; hot: ReadonlyArray<number>; sentences: ReadonlyArray<Sentence> }) => {
  const { project, suggested, edits } = useDesk(), drawing = edits.drawings[doc.id] ?? none, [tag, setTag] = useState<Mark | undefined>(drawing.marks.find((m) => m.id === shape)), [mode, setMode] = useState<"menu" | "read" | "tag" | "columns">(tagging ? "tag" : "menu"), [msg, setMsg] = useState(""), [found, setFound] = useState(0), page = doc.pages[pageNo]!, cover = project.cover.get(doc.id), [sel, setSel] = useState<ReadonlySet<number>>(new Set(hot)), body = useRef<HTMLDivElement>(null), start = useRef<[number, number]>(undefined), [zoom, setZoom] = useState(hot.length && matchMedia("(max-width: 900px)").matches ? 1.9 : 1), [drag, setDrag] = useState<[number, number, number, number]>()
  useEffect(() => { const m = drawing.marks.find((x) => x.id === shape); if (m) setTag(m) }, [shape])
  const save = (marks: ReadonlyArray<Mark>) => void desk.draw(doc.id, { ...drawing, marks }), blankTag = (points: Mark["points"], words: ReadonlyArray<number>): Mark => ({ id: crypto.randomUUID(), points, name: "", kind: "", facts: [], page: pageNo, words: [...words].sort((a, b) => a - b) })
  const tagWords = (ws: ReadonlySet<number>) => { if (!ws.size) return; const b = [...ws].map((i) => page.words[i]!); setTag(blankTag(page.layout === "fixed" ? boxPoints(Math.min(...b.map((w) => w.x)), Math.min(...b.map((w) => w.y)), Math.max(...b.map((w) => w.x + w.w)), Math.max(...b.map((w) => w.y + w.h))) : [], [...ws])) }
  const part = (b: { x: number; y: number; w: number; h: number }, size: number) => { const c = body.current?.querySelector("canvas"); if (!c?.width) return null; const k = c.width / page.w; return crop(c, { x: b.x * k, y: b.y * k, w: b.w * k, h: b.h * k }, size) }
  const whole = async (m: PictureModel) => {
    const img = part({ x: 0, y: 0, w: page.w, h: page.h }, 1280); if (!img) { setMsg("The page is still loading. Try again in a moment."); return }
    try { const list = fromReading(await readPart(m, img, setMsg), doc, pageNo, crypto.randomUUID().slice(0, 6)); if (list.length) { await desk.propose(list); setMsg(""); setFound(list.length) } else setMsg("The AI found nothing it could turn into facts. Try tagging one region and reading that.") } catch (e) { setMsg(`The AI model could not run: ${(e as Error).message}`) }
  }
  const tables = useMemo(() => !project.guideOf.has(doc.id) && columnsOf(doc).length > 0, [doc, project])
  const to = (x: typeof mode) => { setMode(x); setTag(undefined); setSel(new Set()); setMsg(""); setFound(0) }
  const used = cover?.used[pageNo], ignored = cover?.ignored[pageNo], hotSet = useMemo(() => new Set(hot), [hot])
  useEffect(() => { setSel(new Set(hot)); setTimeout(() => (() => { const b = body.current, h = b?.querySelector(".hot"); if (b && h) { const x = h.getBoundingClientRect(), y = b.getBoundingClientRect(); b.scrollBy(x.left - y.left - y.width / 2, x.top - y.top - y.height / 2) } })(), 60) }, [hot])
  const hints = useMemo(() => new Set(suggested.filter((s) => s.doc === doc.id && s.src.page === pageNo).flatMap((s) => s.src.words)), [suggested])
  const cls = (i: number) => `${doc.kind === "ace" || used?.has(i) ? "used" : ignored?.has(i) ? "skip" : "open"}${hotSet.has(i) ? " hot" : ""}${sel.has(i) ? " sel" : ""}${hints.has(i) ? " hint" : ""}`
  const openPages = doc.pages.map((p, n) => p.words.filter((_, i) => !cover?.used[n]?.has(i) && !cover?.ignored[n]?.has(i)).length)
  const native = () => { const s = getSelection(); if (!s || s.isCollapsed || !body.current) return; const r = s.getRangeAt(0); const got = [...body.current.querySelectorAll<HTMLElement>("[data-i]")].filter((e) => r.intersectsNode(e)).map((e) => Number(e.dataset["i"])); if (got.length) { setSel(new Set(got)); s.removeAllRanges() } }
  const fixed = page.layout === "fixed", at = (e: React.PointerEvent) => { const r = e.currentTarget.getBoundingClientRect(); return [(e.clientX - r.left) / r.width * page.w, (e.clientY - r.top) / r.height * page.h] as [number, number] }
  const word = (i: number) => <span key={i} data-i={i} className={`w ${cls(i)}`} onClick={() => setSel(new Set([i]))}>{page.words[i]!.t}</span>
  return <div className="file"><div className="row head"><Back /><b title={`Read with ${doc.how}`}>{doc.name}</b>
    {doc.pages.length > 1 && <><button disabled={!pageNo} onClick={() => go(pageNo - 1)}>Previous</button><select aria-label="Page" value={pageNo} onChange={(e) => go(Number(e.target.value))}>{doc.pages.map((_, i) => <option key={i} value={i}>Page {i + 1}{openPages[i] && doc.kind !== "ace" ? `, ${openPages[i]} words not used` : ""}</option>)}</select><button disabled={pageNo === doc.pages.length - 1} onClick={() => go(pageNo + 1)}>Next</button></>}
    {fixed && <button aria-pressed={zoom > 1} onClick={() => setZoom(zoom > 1 ? 1 : 1.9)}>Zoom</button>}<span className="legend"><i className="used" />became facts <i className="skip" />headings and labels <i className="open" />not used {hints.size > 0 && <><i className="open hint" />fact suggested</>}</span></div>
    <div className="split"><div className="page" ref={body}>
      {fixed ? <div className={`sheet${mode === "tag" ? " tagging" : ""}`} style={{ aspectRatio: `${page.w} / ${page.h}`, width: `${zoom * 100}%` }} onPointerDown={(e) => { e.currentTarget.setPointerCapture(e.pointerId); start.current = at(e) }} onPointerMove={(e) => { if (start.current) setDrag([...start.current, ...at(e)]) }} onPointerCancel={() => { start.current = undefined; setDrag(undefined) }} onPointerUp={(e) => { const a = start.current; start.current = undefined; setDrag(undefined); if (!a) return; const b = at(e), tap = e.pointerType === "touch", x0 = Math.min(a[0], b[0]), x1 = Math.max(a[0], b[0]), y0 = Math.min(a[1], b[1]), y1 = Math.max(a[1], b[1]); if (mode === "tag") { const hit = drawing.marks.find((m) => (m.page ?? 0) === pageNo && m.points.length && (({ x, y, w, h }) => b[0] >= x && b[0] <= x + w && b[1] >= y && b[1] <= y + h)(bounds(m.points))); if (x1 - x0 < 6 || y1 - y0 < 6) { if (hit) setTag(hit) } else setTag(blankTag(boxPoints(x0, y0, x1, y1), page.words.flatMap((w, i) => w.x + w.w / 2 < x1 && w.x + w.w / 2 > x0 && w.y + w.h / 2 < y1 && w.y + w.h / 2 > y0 ? [i] : []))); return }
        const got = page.words.flatMap((w, i) => w.x < x1 && w.x + w.w > x0 && w.y < y1 && w.y + w.h > y0 ? [i] : []); setSel((old) => { if (!tap) return new Set(got); const n = new Set(old); for (const i of got) if (!n.delete(i)) n.add(i); return n }) }}>
        <Canvas doc={doc} page={pageNo} />
        {page.words.map((w, i) => <span key={i} data-i={i} className={`box ${cls(i)}`} style={{ left: `${w.x / page.w * 100}%`, top: `${w.y / page.h * 100}%`, width: `${w.w / page.w * 100}%`, height: `${w.h / page.h * 100}%` }} />)}
        {[...drawing.marks.filter((m) => m.id !== tag?.id), ...(tag ? [tag] : [])].filter((m) => (m.page ?? 0) === pageNo && m.points.length).map((m) => { const b = bounds(m.points); return <span key={m.id} className={`region${m.id === tag?.id ? " picked" : ""}`} title={m.name} style={{ left: `${b.x / page.w * 100}%`, top: `${b.y / page.h * 100}%`, width: `${b.w / page.w * 100}%`, height: `${b.h / page.h * 100}%` }} /> })}
        {drag && <span className="drag" style={{ left: `${Math.min(drag[0], drag[2]) / page.w * 100}%`, top: `${Math.min(drag[1], drag[3]) / page.h * 100}%`, width: `${Math.abs(drag[2] - drag[0]) / page.w * 100}%`, height: `${Math.abs(drag[3] - drag[1]) / page.h * 100}%` }} />}
      </div> : page.layout === "grid" ? <div className="scroll" onMouseUp={native}><table className="plain">{page.tables.map((t, k) => <tbody key={k}>{t.map((r, j) => <tr key={j}>{r.map((c, l) => <td key={l}>{(c ?? []).flat().map((i) => <span key={i}>{word(i)} </span>)}</td>)}</tr>)}</tbody>)}</table></div>
        : <div className="prose" onMouseUp={native}>{page.words.map((w, i) => <span key={i}>{w.br && i ? <br /> : " "}{word(i)}</span>)}</div>}
    </div><div className="side">
      {(mode !== "menu" || tag) && <div className="row"><button onClick={() => to("menu")}>‹ Other actions</button></div>}{msg && <p className="note" role="status">{msg}</p>}
      {found > 0 && <p className="note" role="status">{found} suggestion{found > 1 ? "s" : ""} to check. Nothing counts until you accept it. <button className="link" onClick={() => desk.show("suggested")}>Check them now</button></p>}
      {tag ? <TagForm key={tag.id} mark={tag} {...(need ? { kind: need.kind, name: need.name, fact: need.fact } : {})} {...(fixed && tag.points.length ? { picture: () => part(bounds(tag.points), 1024) } : {})} onSave={(x) => { save([...drawing.marks.filter((m) => m.id !== tag.id), { ...tag, ...x }]); setTag(undefined); setSel(new Set()); setMsg(`${x.name} is saved to your facts.`) }} onDelete={() => { save(drawing.marks.filter((m) => m.id !== tag.id)); setTag(undefined) }}>{tag.words && tag.words.length > 0 && <p className="quote">{tag.words.map((i) => page.words[i]?.t ?? "").join(" ").slice(0, 300)}</p>}</TagForm>
        : mode === "read" ? <WithAI label="Read this page" run={whole} />
        : mode === "columns" ? <ColumnForm doc={doc} />
        : mode === "tag" && !sel.size ? <p>{fixed ? "Drag a box around any part of the page, or click a tag to change it." : "Select the words you want to tag."}</p>
        : sel.size ? <>{mode === "tag" ? <button className="primary" onClick={() => tagWords(sel)}>Tag these words</button> : <button onClick={() => tagWords(sel)}>Tag these words</button>}<Selection doc={doc} page={pageNo} sel={sel} sentences={sentences} clear={() => setSel(new Set())} /></>
        : <><Actions list={[{ id: "tag", label: "Tag a region", hint: "Mark any part, name it and add its facts", go: () => to("tag") }, ...(fixed ? [{ id: "read", label: "Read this page with AI", hint: "For scans and handwriting. Turns it into facts to check", go: () => to("read") }] : []), ...(hints.size ? [{ id: "check", label: "Check suggested facts", hint: `From ${hints.size} words on this page`, go: () => desk.show("suggested") }] : []), ...(tables ? [{ id: "columns", label: "Check the columns", hint: "What each row and column means", go: () => to("columns") }] : []), askAbout()]} />
          <p className="dim">You can also {fixed ? "tap words, or drag across them," : "click or select words"} to see or change their facts.</p>
          {!fixed && drawing.marks.filter((m) => (m.page ?? 0) === pageNo).map((m) => <p key={m.id}><button className="link" onClick={() => { setSel(new Set(m.words ?? [])); setTag(m) }}>{m.name}</button> <span className="dim">{m.kind}</span></p>)}</>}</div></div></div>
}
const Selection = ({ doc, page, sel, sentences, clear }: { doc: Doc; page: number; sel: ReadonlySet<number>; sentences: ReadonlyArray<Sentence>; clear: () => void }) => {
  const { suggested } = useDesk(), near = suggested.filter((s) => s.doc === doc.id && s.src.page === page && s.src.words.some((w) => sel.has(w)))
  const words = [...sel].sort((a, b) => a - b), text = words.map((i) => doc.pages[page]!.words[i]!.t).join(" "), src: Src = { doc: doc.id, page, words }
  const from = useMemo(() => sel.size ? sentences.filter((s) => s.src.some((x) => x.doc === doc.id && x.page === page && x.words.some((w) => sel.has(w)))) : [], [sel, sentences])
  const about = from.map((s) => /^(\S+) is an? [\w-]+\.$/.exec(s.text)?.[1] ?? / of (\S+?)(?: is .*)?\.$/.exec(s.text)?.[1]).find(Boolean)
  return <div><p className="quote">{text.slice(0, 400)}</p>
    {from.length > 0 && <><h3>Facts from these words</h3><ul className="ace">{from.slice(0, 30).map((s) => <li key={s.text}><Said text={s.text} /><button className="link" onClick={() => void desk.removeText(s.text)}>Remove</button></li>)}</ul></>}
    {near.map((s) => <SuggestionCard key={s.id} s={s} />)}
    <h3>Add a fact from them</h3><FactForm key={text} thing={about ? readable(about) : ""} value={text} src={src} />
    <button onClick={() => { void desk.edit((e) => ({ ...e, ignored: [...e.ignored, src] })); clear() }}>Not needed</button></div>
}
export const FactForm = ({ thing, value, src }: { thing: string; value: string; src?: Src }) => <form className="fact" onSubmit={(e) => { e.preventDefault(); const f = new FormData(e.currentTarget), g = (k: string) => String(f.get(k) ?? "").trim(); if (g("thing") && g("property") && g("value")) void desk.addFact(factFrom(g("thing"), g("property"), g("value"), src ? [src] : [])) }}>
  <label>About<input name="thing" list="things" defaultValue={thing} required placeholder="Invoice 23" /></label><label>Property<input name="property" list="props" required placeholder="area, owner, or type" /></label><label>Value<input name="value" defaultValue={value} required /></label><button className="primary">Add fact</button></form>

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
