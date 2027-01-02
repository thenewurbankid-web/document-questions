import { Back, useAt } from "./FileView.tsx"
import { createImageAnnotator, type ImageAnnotator } from "@annotorious/annotorious"
import "@annotorious/annotorious/annotorious.css"
import { Effect } from "effect"
import { useEffect, useRef, useState } from "react"
import { boxOf, countAlong, fitSizes, sizesIn } from "../core/numbers.ts"
import { polygonArea } from "../core/project.ts"
import type { Doc, Drawing, Mark } from "../core/types.ts"
import { desk, useDesk } from "../desk.ts"
import { fromReading } from "../core/reading.ts"
import { Eyes, Files, type PictureModel, runtime } from "../services.ts"
import { Actions, askAbout, crop, readPart, TagForm, WithAI } from "./Tag.tsx"

type Mode = "menu" | "read" | "tag" | "shapes"
type Tool = "select" | "number" | "rectangle" | "polygon" | "scale"
const empty: Drawing = { marks: [] }
const toAnno = (m: Mark) => { const xs = m.points.map((p) => p[0]), ys = m.points.map((p) => p[1]); return { id: m.id, bodies: [], target: { annotation: m.id, selector: { type: "POLYGON", geometry: { bounds: { minX: Math.min(...xs), minY: Math.min(...ys), maxX: Math.max(...xs), maxY: Math.max(...ys) }, points: m.points.map((p) => [...p]) } } } } }
const pointsOf = (a: any): Array<[number, number]> => { const g = a.target.selector.geometry; return a.target.selector.type === "RECTANGLE" ? [[g.x, g.y], [g.x + g.w, g.y], [g.x + g.w, g.y + g.h], [g.x, g.y + g.h]] : g.points }

/** A short label from what the model wrote. */
const tidy = (s: string) => { const t = s.split("\n")[0]!.replace(/^["'*`\s]+|["'*`.\s]+$/g, ""); return t.length <= 40 ? t : /\*\*(.+?)\*\*/.exec(s)?.[1] ?? "" }
const inside = (p: Mark["points"], x: number, y: number) => p.reduce((on, [a, b], i) => { const [c, d] = p[(i + 1) % p.length]!; return (b > y) !== (d > y) && x < (c - a) * (y - b) / (d - b) + a ? !on : on }, false)

export const Picture = ({ doc }: { doc: Doc }) => {
  const { edits } = useDesk(), { at: open } = useAt(), drawing = edits.drawings[doc.id] ?? empty, live = useRef(drawing); live.current = drawing
  const img = useRef<HTMLImageElement>(null), anno = useRef<ImageAnnotator>(undefined), [url, setUrl] = useState<string>(), [tool, setTool] = useState<Tool>("select"), [mode, setMode] = useState<Mode>(open?.tag ? "tag" : "menu"), [pick, setPick] = useState<string>(), [pts, setPts] = useState<Array<[number, number]>>([]), [kind, setKind] = useState(open?.need?.kind ?? ""), [msg, setMsg] = useState(""), [count, setCount] = useState(1), [reading, setReading] = useState(false), stop = useRef(false), [found, setFound] = useState(0), [turn, setTurn] = useState<string>()
  const look = (x: { id: string }) => { const m = live.current.marks.find((k) => k.id === x.id), ok = m?.name && m.kind, c = ok ? "#1a7f5a" as const : "#c77700" as const; return { fill: c, fillOpacity: ok ? 0.18 : 0.12, stroke: c, strokeWidth: 2 } }
  const save = (d: Drawing) => { live.current = d; void desk.draw(doc.id, d) }, change = (id: string, p: Partial<Mark>) => save({ ...live.current, marks: live.current.marks.map((m) => m.id === id ? { ...m, ...p } : m) })
  useEffect(() => { let u = ""; void desk.blob(doc.id).then((b) => { if (b) { u = URL.createObjectURL(b); setUrl(u) } }); return () => URL.revokeObjectURL(u) }, [doc.id])
  useEffect(() => () => { stop.current = true }, [])
  const ready = () => {
    if (anno.current || !img.current) return
    const a = createImageAnnotator(img.current, { drawingEnabled: false, autoSave: true, drawingMode: "drag" }); anno.current = a
    a.setStyle(look)
    a.setAnnotations(live.current.marks.map(toAnno) as any)
    a.on("createAnnotation", (x: any) => { save({ ...live.current, marks: [...live.current.marks, { id: x.id, points: pointsOf(x), name: "", kind: "", facts: [] }] }); setPick(x.id); setTool("select") })
    a.on("updateAnnotation", (x: any) => change(x.id, { points: pointsOf(x) }))
    a.on("selectionChanged", (x: Array<any>) => { if (x[0]) setPick(x[0].id) })
    if (mode === "tag") setTool("rectangle")
    if (open?.shape) { setPick(open.shape); a.setSelected(open.shape) }
  }
  useEffect(() => () => { anno.current?.destroy(); anno.current = undefined }, [])
  useEffect(() => { const a = anno.current; if (!a) return; a.cancelSelected(); if (tool === "rectangle" || tool === "polygon") { a.setDrawingTool(tool); a.setDrawingEnabled(true) } else a.setDrawingEnabled(false) }, [tool])
  // Colours follow the state of each outline.
  useEffect(() => { const a = anno.current; if (!a) return; const has = new Set(a.getAnnotations().map((x) => x.id)), want = new Set(drawing.marks.map((m) => m.id)); if (has.size !== want.size || [...want].some((x) => !has.has(x))) a.setAnnotations(drawing.marks.map(toAnno) as any); a.setStyle(look) }, [drawing])
  // A link to another outline of the same picture selects it.
  useEffect(() => { if (open?.doc === doc.id && open.shape) { setPick(open.shape); if (anno.current?.getAnnotationById(open.shape)) anno.current.setSelected(open.shape) } }, [open])
  const detect = async () => {
    const el = img.current!, c = document.createElement("canvas"); c.width = el.naturalWidth; c.height = el.naturalHeight; const g = c.getContext("2d")!; g.drawImage(el, 0, 0)
    setMsg("Looking for shapes")
    try {
      const out = await runtime.runPromise(Effect.gen(function* () {
        const f = yield* Files, s = yield* f.shapes(g.getImageData(0, 0, c.width, c.height))
        const box = s.map((x) => { const a = x.points.map((p) => p[0]), b = x.points.map((p) => p[1]); return { x: Math.min(...a), y: Math.min(...b), w: Math.max(...a) - Math.min(...a), h: Math.max(...b) - Math.min(...b) } })
        return { s, l: yield* f.labels(c, box, setMsg) }
      }))
      const kept = live.current.marks.filter((m) => !m.found || (m.name && m.kind)), centre = (p: Mark["points"]) => [p.reduce((a, q) => a + q[0], 0) / p.length, p.reduce((a, q) => a + q[1], 0) / p.length] as const
      const fresh = out.s.map((x, i): Mark => ({ id: crypto.randomUUID(), points: x.points, name: out.l[i] ?? "", kind: "", facts: [], found: true })).filter((m) => { const [x, y] = centre(m.points); return !kept.some((k) => { const [u, w] = centre(k.points); return Math.hypot(x - u, y - w) < Math.sqrt(polygonArea(m.points)) / 3 }) })
      save({ ...live.current, marks: [...kept, ...fresh] })
      setMsg(`${fresh.length} shapes found, ${fresh.filter((m) => m.name).length} with a label I could read.${fresh.length ? " Click one to name it, or let the AI read the rest." : " Use Tag a region to mark one yourself."}`)
    } catch (e) { setMsg(`The shapes could not be found: ${(e as Error).message}`) }
  }
  const sizes = (written: string, unit: string) => {
    const list = sizesIn(written), all = live.current.marks.filter((x) => x.found)
    if (!list.length) return setMsg("Write the sizes like this: 30 x 40, 40 x 40.")
    const fit = fitSizes(all.map((x) => x.points), list); if (!fit) return
    const area = new Map(all.map((x, i) => [x.id, fit.areas[i]] as const)), n = fit.areas.filter((a) => a !== null).length
    save({ ...live.current, scale: { px: fit.perUnit, length: 1, unit }, marks: live.current.marks.map((x) => { const a = area.get(x.id); if (!area.has(x.id)) return x; const { area: _, ...rest } = x; return a ? { ...rest, area: { n: a, unit } } : rest }) })
    setMsg(`${n} shapes match one of these sizes. ${all.length - n ? `The other ${all.length - n} keep the area measured from their outline. ` : ""}These are estimates, so check the ones that matter.`)
  }
  const readLabels = async (model: PictureModel) => {
    const el = img.current!, todo = live.current.marks.filter((x) => x.found && !x.kind), said = new Map<string, string>()
    const c = document.createElement("canvas"), g = c.getContext("2d", { willReadFrequently: true })!; c.width = c.height = 336; stop.current = false; setReading(true)
    const ask = "Read the number or text written in the middle of this box. Ignore any small writing at the edges. Answer with only that number or text."
    try {
      setMsg("Loading the model"); await runtime.runPromise(Effect.flatMap(Eyes, (e) => e.load(model, setMsg)))
      const began = Date.now()
      for (const [i, x] of todo.entries()) {
        if (stop.current) break
        const left = i > 2 ? Math.ceil((Date.now() - began) / i * (todo.length - i) / 60000) : 0
        setMsg(`Reading the shapes, ${i} of ${todo.length}.${left ? ` About ${left} minute${left > 1 ? "s" : ""} left.` : ""}`)
        const b = boxOf(x.points), w = b.w * (1 - 2 * model.trim), h = b.h * (1 - 2 * model.trim), k = 336 / Math.max(w, h)
        g.fillStyle = "#fff"; g.fillRect(0, 0, 336, 336); g.save(); g.translate(168, 168); g.rotate(Number(turn ?? (tall ? -1 : 0)) * Math.PI / 2); g.imageSmoothingQuality = "high"; g.drawImage(el, b.x + b.w * model.trim, b.y + b.h * model.trim, w, h, -w * k / 2, -h * k / 2, w * k, h * k); g.restore()
        said.set(x.id, await runtime.runPromise(Effect.flatMap(Eyes, (e) => e.read(model, ask, g.getImageData(0, 0, 336, 336)))))
      }
      // Outlines that already have a checked number help to count the ones beside them.
      const all = live.current.marks.filter((x) => x.found), read = all.map((x) => x.kind ? x.name : tidy(said.get(x.id) ?? "")), numbers = read.map((t) => { const n = t.match(/\d+/); return n ? [Number(n[0])] : [] })
      // Mostly numbers: use the count along each row to catch misreads. Otherwise take the text as it was read.
      const texts = read.filter(Boolean), counted = texts.filter((t) => /^\d+\W*$/.test(t)).length > texts.length * 0.5, sure = counted ? countAlong(all.map((x) => boxOf(x.points)), numbers) : new Map<number, number>()
      const by = new Map(all.map((x, i) => [x.id, { name: counted ? sure.has(i) ? String(sure.get(i)) : "" : read[i]!, guess: read[i]! }] as const))
      save({ ...live.current, marks: live.current.marks.map((x) => { const r = by.get(x.id); if (x.kind || !r || !said.has(x.id)) return x; const { guess: _, ...rest } = x; return { ...rest, name: r.name, ...(r.guess && !r.name ? { guess: r.guess } : {}) } }) })
      const n = [...said.keys()].filter((id) => by.get(id)?.name).length, open = said.size - n
      setMsg(`${n} of ${said.size} shapes now have a label.${open ? ` ${open} are left open because the AI was not sure. Click one to see what it read.` : ""} Nothing counts until you save or accept it.`)
    } catch (e) { setMsg(`The shapes could not be read: ${(e as Error).message}`) } finally { setReading(false) }
  }
  const whole = async (model: PictureModel) => {
    const el = img.current; if (!el) return
    try {
      const list = fromReading(await readPart(model, crop(el, { x: 0, y: 0, w: el.naturalWidth, h: el.naturalHeight }, 1024), setMsg), doc, 0, crypto.randomUUID().slice(0, 6))
      if (list.length) { await desk.propose(list); setMsg(""); setFound(list.length) } else setMsg("The AI found nothing it could turn into facts. Try tagging one region and reading that.")
    } catch (e) { setMsg(`The AI model could not run: ${(e as Error).message}`) }
  }
  const to = (x: Mode) => { setMode(x); setMsg(""); setPick(undefined); setPts([]); setFound(0); anno.current?.cancelSelected(); setTool(x === "tag" ? "rectangle" : "select"); if (x === "shapes" && !live.current.marks.some((q) => q.found)) void detect() }
  const tall = drawing.marks.filter((x) => { const b = boxOf(x.points); return b.h > b.w }).length * 2 > drawing.marks.length
  const m = drawing.marks.find((x) => x.id === pick), s = drawing.scale, area = m?.area ? m.area.n : m && s ? polygonArea(m.points) * (s.length / s.px) ** 2 : 0, wait = drawing.marks.filter((x) => !x.kind && x.name), blank = drawing.marks.filter((x) => x.found && !x.name), named = drawing.marks.filter((x) => x.name && x.kind)
  const title = { menu: "", read: "Read the whole picture", tag: "Tag a region", shapes: "Find shapes" }[mode]
  const scaleForm = pts.length < 2 ? <p>Click the two ends of a line whose length you know. <button className="link" onClick={() => setTool("select")}>Cancel</button></p>
              : <form className="fact" onSubmit={(e) => { e.preventDefault(); const f = new FormData(e.currentTarget), length = Number(f.get("n")); if (length > 0) { save({ ...live.current, scale: { px: Math.hypot(pts[0]![0] - pts[1]![0], pts[0]![1] - pts[1]![1]), length, unit: String(f.get("u")) } }); setTool(mode === "tag" ? "rectangle" : "select"); setPts([]) } }}><label>Length of that line<input name="n" type="number" step="any" min="0" required autoFocus /></label><label>Unit<select name="u"><option value="ft">feet</option><option value="yd">yards</option><option value="m">metres</option></select></label><button className="primary">Use this scale</button><p className="dim">Areas will be estimates. A photo taken at an angle makes far parts look smaller.</p></form>
  return <div className="file"><div className="row head"><Back /><b>{doc.name}</b></div>
    <div className="split"><div className="page"><div className="pic">{url ? <img ref={img} src={url} alt={doc.name} onLoad={ready} /> : <p className="dim">The picture is no longer stored in this browser. Add it again.</p>}
      {tool === "number" && <div className="cover" onClick={(e) => { const r = e.currentTarget.getBoundingClientRect(), k = img.current!.naturalWidth / r.width, x = (e.clientX - r.left) * k, y = (e.clientY - r.top) * k; const hit = live.current.marks.filter((q) => inside(q.points, x, y)).sort((a, b) => polygonArea(a.points) - polygonArea(b.points))[0]; if (hit && kind.trim()) { change(hit.id, { name: String(count), kind: kind.trim() }); setCount(count + 1) } }} />}
      {tool === "scale" && <div className="cover" onClick={(e) => { const r = e.currentTarget.getBoundingClientRect(), k = img.current!.naturalWidth / r.width; setPts((p) => [...(p.length === 2 ? [] : p), [(e.clientX - r.left) * k, (e.clientY - r.top) * k]]) }}><svg viewBox={`0 0 ${img.current?.naturalWidth ?? 1} ${img.current?.naturalHeight ?? 1}`}>{pts.map((p, i) => <circle key={i} cx={p[0]} cy={p[1]} r="5" />)}{pts.length === 2 && <line x1={pts[0]![0]} y1={pts[0]![1]} x2={pts[1]![0]} y2={pts[1]![1]} />}</svg></div>}</div></div>
      <div className="side">
        {mode !== "menu" && <div className="row"><button onClick={() => to("menu")}>‹ Other actions</button><b>{title}</b></div>}
        {msg && <p className="note" role="status">{msg}</p>}{reading && <button onClick={() => { stop.current = true }}>Stop reading</button>}
        {found > 0 && <p className="note" role="status">{found} suggestion{found > 1 ? "s" : ""} to check. Nothing counts until you accept it. <button className="link" onClick={() => desk.show("suggested")}>Check them now</button></p>}
        {m && tool !== "number" && <TagForm key={m.id + m.name + m.guess + !!s} measured={!!s || !!m.area} mark={m} kind={kind} {...(open?.need && !m.found ? { name: open.need.name, fact: open.need.fact } : {})} picture={() => img.current && crop(img.current, boxOf(m.points), 768)} onSave={(x) => { change(m.id, x); setPick(undefined); anno.current?.cancelSelected(); setMsg(`${x.name} is saved to your facts.`); if (mode === "tag") setTool("rectangle") }} onDelete={() => { save({ ...live.current, marks: live.current.marks.filter((x) => x.id !== m.id) }); setPick(undefined) }}>
          {(s || m.area) && <p>About {Math.round(area).toLocaleString("en-IN")} sq {m.area?.unit ?? s?.unit} <span className="dim">(estimate)</span></p>}</TagForm>}
        {!m && mode === "menu" && <><Actions list={[
          { id: "tag", label: "Tag a region", hint: "Mark any part, name it and add its facts", go: () => to("tag") },
          { id: "read", label: "Read the whole picture", hint: "AI turns a form, table or receipt into facts to check", go: () => to("read") },
          { id: "shapes", label: "Find shapes", hint: "Boxes on a plan, chart or form, with their numbers or labels", go: () => to("shapes") }, askAbout()]} />
          {named.length > 0 && <p className="dim">{named.length} region{named.length > 1 ? "s" : ""} tagged. Click one on the picture to change it.</p>}</>}
        {!m && mode === "read" && <WithAI label="Read it" run={whole} />}
        {!m && mode === "tag" && tool === "scale" && scaleForm}
        {!m && mode === "tag" && tool !== "scale" && <><p>{tool === "polygon" ? "Click each corner, then double-click the last one." : tool === "rectangle" ? "Drag a box around any part of the picture." : "Click a tagged region to change it."}</p><div className="row">{([["rectangle", "Box"], ["polygon", "Free shape"], ["select", "Pick a tag"]] as const).map(([k, l]) => <button key={k} aria-pressed={tool === k} onClick={() => setTool(k)}>{l}</button>)}</div><p className="dim">{s ? `Scale: ${Number(s.px.toFixed(1))} pixels is ${s.length} ${s.unit}. Areas are estimates.` : "To estimate areas, tell me the length of one line."} <button className="link" onClick={() => { setTool("scale"); setPts([]) }}>{s ? "Change the scale" : "Set the scale"}</button></p></>}
        {!m && mode === "shapes" && <>
          {wait.length + blank.length > 0 && tool === "select" && <><h3>{wait.length + blank.length} shapes to check</h3>
            {blank.length > 0 && <WithAI label={`Read the ${blank.length} without a label`} busy={reading} run={readLabels}><label>The writing<select name="turn" value={turn ?? (tall ? "-1" : "0")} onChange={(e) => setTurn(e.target.value)}><option value="0">is upright</option><option value="-1">runs down the page</option><option value="1">runs up the page</option></select></label></WithAI>}
            <label>What are they?<input name="kind-of-all" list="types" value={kind} onChange={(e) => setKind(e.target.value)} placeholder="seat, room, plot, step" /></label>
            <div className="row"><button disabled={!wait.length || !kind.trim()} onClick={() => save({ ...live.current, marks: live.current.marks.map((x) => !x.kind && x.name ? { ...x, kind: kind.trim() } : x) })}>Accept the {wait.length} with labels</button><button disabled={!blank.length} onClick={() => save({ ...live.current, marks: live.current.marks.filter((x) => !(x.found && !x.name)) })}>Delete the {blank.length} without</button></div></>}
          {tool === "number" ? <div className="fact"><h3>Number by clicking</h3><label>What are they?<input list="types" value={kind} onChange={(e) => setKind(e.target.value)} placeholder="seat, room, plot, step" /></label><label>Next number<input type="number" value={count} onChange={(e) => setCount(Number(e.target.value))} /></label><p className="dim">Click the shapes in order. Each click names one and moves to the next number.</p><button onClick={() => setTool("select")}>Done</button></div>
            : tool === "scale" ? scaleForm
            : <details className="fact"><summary>More for plans and drawings</summary><div className="row"><button onClick={() => { setTool("number"); setMsg("") }}>Number by clicking</button><button onClick={() => { setTool("scale"); setMsg(""); setPts([]) }}>Set a scale</button><button onClick={() => void detect()}>Find shapes again</button></div>
              {s && <p className="dim">Scale: {Number(s.px.toFixed(1))} pixels is {s.length} {s.unit}</p>}
              {drawing.marks.some((x) => x.found) && <form onSubmit={(e) => { e.preventDefault(); const f = new FormData(e.currentTarget); sizes(String(f.get("sizes")), String(f.get("unit"))) }}><label>Sizes written on the picture<input name="sizes" placeholder="30 x 40, 40 x 40" required /></label><label>Unit<select name="unit"><option value="ft">feet</option><option value="yd">yards</option><option value="m">metres</option></select></label><button>Give each shape its nearest size</button></form>}</details>}</>}
      </div></div></div>
}
