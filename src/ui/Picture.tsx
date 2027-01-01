import { Back } from "./FileView.tsx"
import { createImageAnnotator, type ImageAnnotator } from "@annotorious/annotorious"
import "@annotorious/annotorious/annotorious.css"
import { Effect } from "effect"
import { useEffect, useRef, useState } from "react"
import { boxOf, countAlong, fitSizes, sizesIn } from "../core/numbers.ts"
import { polygonArea } from "../core/project.ts"
import type { Doc, Drawing, Mark } from "../core/types.ts"
import { desk, useDesk } from "../desk.ts"
import { canRunModels, Eyes, Files, pictureModels, removeModels, runtime } from "../services.ts"

type Tool = "select" | "number" | "rectangle" | "polygon" | "scale"
const empty: Drawing = { marks: [] }
const toAnno = (m: Mark) => { const xs = m.points.map((p) => p[0]), ys = m.points.map((p) => p[1]); return { id: m.id, bodies: [], target: { annotation: m.id, selector: { type: "POLYGON", geometry: { bounds: { minX: Math.min(...xs), minY: Math.min(...ys), maxX: Math.max(...xs), maxY: Math.max(...ys) }, points: m.points.map((p) => [...p]) } } } } }
const pointsOf = (a: any): Array<[number, number]> => { const g = a.target.selector.geometry; return a.target.selector.type === "RECTANGLE" ? [[g.x, g.y], [g.x + g.w, g.y], [g.x + g.w, g.y + g.h], [g.x, g.y + g.h]] : g.points }

const inside = (p: Mark["points"], x: number, y: number) => p.reduce((on, [a, b], i) => { const [c, d] = p[(i + 1) % p.length]!; return (b > y) !== (d > y) && x < (c - a) * (y - b) / (d - b) + a ? !on : on }, false)

export const Picture = ({ doc }: { doc: Doc }) => {
  const { edits, open } = useDesk(), drawing = edits.drawings[doc.id] ?? empty, live = useRef(drawing); live.current = drawing
  const img = useRef<HTMLImageElement>(null), anno = useRef<ImageAnnotator>(undefined), [url, setUrl] = useState<string>(), [tool, setTool] = useState<Tool>("select"), [pick, setPick] = useState<string>(), [pts, setPts] = useState<Array<[number, number]>>([]), [kind, setKind] = useState("plot"), [msg, setMsg] = useState(""), [count, setCount] = useState(1), [reading, setReading] = useState(false), [gpu, setGpu] = useState<boolean>(), stop = useRef(false)
  const look = (x: { id: string }) => { const m = live.current.marks.find((k) => k.id === x.id), ok = m?.name && m.kind, c = ok ? "#1a7f5a" as const : "#c77700" as const; return { fill: c, fillOpacity: ok ? 0.18 : 0.12, stroke: c, strokeWidth: 2 } }
  const save = (d: Drawing) => { live.current = d; void desk.draw(doc.id, d) }, change = (id: string, p: Partial<Mark>) => save({ ...live.current, marks: live.current.marks.map((m) => m.id === id ? { ...m, ...p } : m) })
  useEffect(() => { let u = ""; void desk.blob(doc.id).then((b) => { if (b) { u = URL.createObjectURL(b); setUrl(u) } }); return () => URL.revokeObjectURL(u) }, [doc.id])
  useEffect(() => { void canRunModels().then(setGpu); return () => { stop.current = true } }, [])
  const ready = () => {
    if (anno.current || !img.current) return
    const a = createImageAnnotator(img.current, { drawingEnabled: false, autoSave: true, drawingMode: "drag" }); anno.current = a
    a.setStyle(look)
    a.setAnnotations(live.current.marks.map(toAnno) as any)
    a.on("createAnnotation", (x: any) => { save({ ...live.current, marks: [...live.current.marks, { id: x.id, points: pointsOf(x), name: "", kind: "", facts: [] }] }); setPick(x.id); setTool("select") })
    a.on("updateAnnotation", (x: any) => change(x.id, { points: pointsOf(x) }))
    a.on("selectionChanged", (x: Array<any>) => { if (x[0]) setPick(x[0].id) })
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
    setMsg("Looking for outlines")
    try {
      const out = await runtime.runPromise(Effect.gen(function* () {
        const f = yield* Files, s = yield* f.shapes(g.getImageData(0, 0, c.width, c.height))
        const box = s.map((x) => { const a = x.points.map((p) => p[0]), b = x.points.map((p) => p[1]); return { x: Math.min(...a), y: Math.min(...b), w: Math.max(...a) - Math.min(...a), h: Math.max(...b) - Math.min(...b) } })
        return { s, l: yield* f.labels(c, box, setMsg) }
      }))
      const kept = live.current.marks.filter((m) => !m.found || (m.name && m.kind)), centre = (p: Mark["points"]) => [p.reduce((a, q) => a + q[0], 0) / p.length, p.reduce((a, q) => a + q[1], 0) / p.length] as const
      const fresh = out.s.map((x, i): Mark => ({ id: crypto.randomUUID(), points: x.points, name: out.l[i] ?? "", kind: "", facts: [], found: true })).filter((m) => { const [x, y] = centre(m.points); return !kept.some((k) => { const [u, w] = centre(k.points); return Math.hypot(x - u, y - w) < Math.sqrt(polygonArea(m.points)) / 3 }) })
      save({ ...live.current, marks: [...kept, ...fresh] })
      setMsg(`${fresh.length} outlines found, ${fresh.filter((m) => m.name).length} with a label I could read. Check them: click one to fix or delete it.`)
    } catch (e) { setMsg(`The outlines could not be found: ${(e as Error).message}`) }
  }
  const sizes = (written: string, unit: string) => {
    const list = sizesIn(written), all = live.current.marks.filter((x) => x.found)
    if (!list.length) return setMsg("Write the sizes like this: 30 x 40, 40 x 40.")
    const fit = fitSizes(all.map((x) => x.points), list); if (!fit) return
    const area = new Map(all.map((x, i) => [x.id, fit.areas[i]] as const)), n = fit.areas.filter((a) => a !== null).length
    save({ ...live.current, scale: { px: fit.perUnit, length: 1, unit }, marks: live.current.marks.map((x) => { const a = area.get(x.id); if (!area.has(x.id)) return x; const { area: _, ...rest } = x; return a ? { ...rest, area: { n: a, unit } } : rest }) })
    setMsg(`${n} outlines match one of these sizes. ${all.length - n ? `The other ${all.length - n} keep the area measured from their outline. ` : ""}These are estimates, so check the ones that matter.`)
  }
  const readNumbers = async (id: string, turn: number) => {
    const model = pictureModels.find((x) => x.id === id)!, el = img.current!, todo = live.current.marks.filter((x) => x.found && !x.kind), said = new Map<string, string>()
    const c = document.createElement("canvas"), g = c.getContext("2d", { willReadFrequently: true })!; c.width = c.height = 336; stop.current = false; setReading(true)
    const ask = `Read the handwritten ${kind.trim() || "plot"} number in the middle of this box. Ignore the small side lengths at the edges. Answer with the number only.`
    try {
      setMsg("Loading the model"); await runtime.runPromise(Effect.flatMap(Eyes, (e) => e.load(model, setMsg)))
      const began = Date.now()
      for (const [i, x] of todo.entries()) {
        if (stop.current) break
        const left = i > 2 ? Math.ceil((Date.now() - began) / i * (todo.length - i) / 60000) : 0
        setMsg(`Reading the numbers, ${i} of ${todo.length}.${left ? ` About ${left} minute${left > 1 ? "s" : ""} left.` : ""}`)
        const b = boxOf(x.points), w = b.w * (1 - 2 * model.trim), h = b.h * (1 - 2 * model.trim), k = 336 / Math.max(w, h)
        g.fillStyle = "#fff"; g.fillRect(0, 0, 336, 336); g.save(); g.translate(168, 168); g.rotate(turn * Math.PI / 2); g.imageSmoothingQuality = "high"; g.drawImage(el, b.x + b.w * model.trim, b.y + b.h * model.trim, w, h, -w * k / 2, -h * k / 2, w * k, h * k); g.restore()
        said.set(x.id, await runtime.runPromise(Effect.flatMap(Eyes, (e) => e.read(model, ask, g.getImageData(0, 0, 336, 336)))))
      }
      // Outlines that already have a checked number help to count the ones beside them.
      const all = live.current.marks.filter((x) => x.found), numbers = all.map((x) => { const t = (x.kind ? x.name : said.get(x.id) ?? "").match(/\d+/); return t ? [Number(t[0])] : [] }), sure = countAlong(all.map((x) => boxOf(x.points)), numbers), by = new Map(all.map((x, i) => [x.id, { n: sure.get(i), guess: numbers[i]![0] }] as const))
      save({ ...live.current, marks: live.current.marks.map((x) => { const r = by.get(x.id); if (x.kind || !r || !said.has(x.id)) return x; const { guess: _, ...rest } = x; return r.n !== undefined ? { ...rest, name: String(r.n) } : { ...rest, name: "", ...(r.guess !== undefined ? { guess: String(r.guess) } : {}) } }) })
      const n = all.filter((x, i) => said.has(x.id) && sure.has(i)).length
      setMsg(`${n} of ${said.size} outlines got a number that fits the count along their row. ${said.size - n} are left open because the model was not sure. Nothing counts until you accept it.`)
    } catch (e) { setMsg(`The numbers could not be read: ${(e as Error).message}`) } finally { setReading(false) }
  }
  const tall = drawing.marks.filter((x) => { const b = boxOf(x.points); return b.h > b.w }).length * 2 > drawing.marks.length
  const m = drawing.marks.find((x) => x.id === pick), s = drawing.scale, area = m?.area ? m.area.n : m && s ? polygonArea(m.points) * (s.length / s.px) ** 2 : 0, wait = drawing.marks.filter((x) => !x.kind && x.name), blank = drawing.marks.filter((x) => x.found && !x.name)
  return <div className="file"><div className="row head"><Back /><b>{doc.name}</b>{([["select", "Select"], ["rectangle", "Draw box"], ["polygon", "Draw outline"], ["scale", "Set scale"], ["number", "Number by clicking"]] as const).map(([k, l]) => <button key={k} aria-pressed={tool === k} onClick={() => { setTool(k); setPts([]) }}>{l}</button>)}<button className="primary" onClick={() => void detect()}>Find outlines</button>{s && <span className="dim">Scale: {Number(s.px.toFixed(1))} pixels is {s.length} {s.unit}</span>}</div>
    {msg && <p className="note">{msg}</p>}{tool === "polygon" && <p className="dim">Click each corner, then double-click the last one.</p>}{tool === "scale" && <p className="dim">{pts.length === 2 ? "How long is that line?" : "Click the two ends of a line whose length you know."}</p>}
    <div className="split"><div className="page"><div className="pic">{url ? <img ref={img} src={url} alt={doc.name} onLoad={ready} /> : <p className="dim">The picture is no longer stored in this browser. Add it again.</p>}
      {tool === "number" && <div className="cover" onClick={(e) => { const r = e.currentTarget.getBoundingClientRect(), k = img.current!.naturalWidth / r.width, x = (e.clientX - r.left) * k, y = (e.clientY - r.top) * k; const hit = live.current.marks.filter((q) => inside(q.points, x, y)).sort((a, b) => polygonArea(a.points) - polygonArea(b.points))[0]; if (hit && kind.trim()) { setPick(hit.id); change(hit.id, { name: String(count), kind: kind.trim() }); setCount(count + 1) } }} />}
      {tool === "scale" && <div className="cover" onClick={(e) => { const r = e.currentTarget.getBoundingClientRect(), k = img.current!.naturalWidth / r.width; setPts((p) => [...(p.length === 2 ? [] : p), [(e.clientX - r.left) * k, (e.clientY - r.top) * k]]) }}><svg viewBox={`0 0 ${img.current?.naturalWidth ?? 1} ${img.current?.naturalHeight ?? 1}`}>{pts.map((p, i) => <circle key={i} cx={p[0]} cy={p[1]} r="5" />)}{pts.length === 2 && <line x1={pts[0]![0]} y1={pts[0]![1]} x2={pts[1]![0]} y2={pts[1]![1]} />}</svg></div>}</div></div>
      <div className="side">
        {tool === "number" && <div className="fact"><h3>Number by clicking</h3><label>What are they?<input list="types" value={kind} onChange={(e) => setKind(e.target.value)} /></label><label>Next number<input type="number" value={count} onChange={(e) => setCount(Number(e.target.value))} /></label><p className="dim">Click the outlines in order. Each click names one and moves to the next number.</p></div>}
        {tool === "scale" && pts.length === 2 && <form className="fact" onSubmit={(e) => { e.preventDefault(); const f = new FormData(e.currentTarget), length = Number(f.get("n")); if (length > 0) { save({ ...live.current, scale: { px: Math.hypot(pts[0]![0] - pts[1]![0], pts[0]![1] - pts[1]![1]), length, unit: String(f.get("u")) } }); setTool("select"); setPts([]) } }}><label>Length<input name="n" type="number" step="any" min="0" required autoFocus /></label><label>Unit<select name="u"><option value="ft">feet</option><option value="yd">yards</option><option value="m">metres</option></select></label><button className="primary">Use this scale</button><p className="dim">Areas will be estimates. A photo taken at an angle makes far parts look smaller.</p></form>}
        {tool !== "number" && (wait.length > 0 || blank.length > 0) && <><h3>{wait.length + blank.length} outlines to check</h3><label>What are they?<input list="types" value={kind} onChange={(e) => setKind(e.target.value)} /></label><div className="row"><button disabled={!wait.length || !kind.trim()} onClick={() => save({ ...live.current, marks: live.current.marks.map((x) => !x.kind && x.name ? { ...x, kind: kind.trim() } : x) })}>Accept the {wait.length} with labels</button><button disabled={!blank.length} onClick={() => save({ ...live.current, marks: live.current.marks.filter((x) => !(x.found && !x.name)) })}>Delete the {blank.length} without</button></div></>}
        {drawing.marks.some((x) => x.found) && <details className="fact" open={reading || undefined}><summary>Read numbers and sizes</summary>
          <form onSubmit={(e) => { e.preventDefault(); const f = new FormData(e.currentTarget); sizes(String(f.get("sizes")), String(f.get("unit"))) }}><label>Sizes written on the picture<input name="sizes" placeholder="30 x 40, 40 x 40" required /></label><label>Unit<select name="unit"><option value="ft">feet</option><option value="yd">yards</option><option value="m">metres</option></select></label><button>Give each outline its nearest size</button></form>
          {gpu === false ? <p className="dim">Reading numbers needs an AI model, and this browser can't run one. Use "Number by clicking" instead. Recent Chrome on a newer phone or a computer can run it.</p> : reading ? <button type="button" onClick={() => { stop.current = true }}>Stop reading</button>
            : <form onSubmit={(e) => { e.preventDefault(); const f = new FormData(e.currentTarget); void readNumbers(String(f.get("model")), Number(f.get("turn"))) }}><label>AI model<select name="model">{pictureModels.map((x) => <option key={x.id} value={x.id}>{x.label}, {x.gb} GB download</option>)}</select></label><label>The writing<select name="turn" defaultValue={tall ? "-1" : "0"} key={String(tall)}><option value="0">is upright</option><option value="-1">runs down the page</option><option value="1">runs up the page</option></select></label><button>Read the numbers with AI</button>
              <p className="dim">The model is downloaded once from Hugging Face and runs in this browser. Your picture is not sent anywhere. Use Wi-Fi. <button type="button" className="link" onClick={() => void removeModels().then(() => setMsg("The downloaded AI models are removed from this browser."))}>Remove downloaded models</button></p></form>}
        </details>}
        {m ? <form key={m.id + m.name} className="fact" onSubmit={(e) => { e.preventDefault(); const f = new FormData(e.currentTarget), p = f.getAll("p").map(String), v = f.getAll("v").map(String); change(m.id, { name: String(f.get("name")).trim(), kind: String(f.get("kind")).trim(), facts: p.map((x, i) => [x.trim(), v[i]!.trim()] as const).filter(([a, b]) => a && b) }) }}>
          <h3>This outline</h3>{m.guess && !m.name && <p className="dim">The model read {m.guess} here, but that does not fit the row.</p>}<label>Name or number<input name="name" defaultValue={m.name} required /></label><label>What it is<input name="kind" list="types" defaultValue={m.kind || kind} required /></label>
          {s ? <p>About {Math.round(area).toLocaleString("en-IN")} sq {m.area?.unit ?? s.unit} <span className="dim">(estimate)</span></p> : <p className="dim">Set the scale to get an estimated area.</p>}
          <p className="dim">Facts about it</p>{[...m.facts, ["", ""] as const, ["", ""] as const].map(([p, v], i) => <div className="pair" key={i}><input name="p" list="props" defaultValue={p} placeholder="property" aria-label="Property" /><input name="v" defaultValue={v} placeholder="value" aria-label="Value" /></div>)}
          <div className="row"><button className="primary">Save</button><button type="button" onClick={() => { save({ ...live.current, marks: live.current.marks.filter((x) => x.id !== m.id) }); setPick(undefined) }}>Delete</button></div></form>
          : <p className="dim">Draw a box or an outline, or let the tool find them. Then name it and add facts. Named outlines become part of the knowledge base.</p>}
      </div></div></div>
}
