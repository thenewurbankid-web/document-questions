import { Effect } from "effect"
import { type ReactNode, useEffect, useRef, useState } from "react"
import { pageAsk, parseReading } from "../core/reading.ts"
import type { Box } from "../core/numbers.ts"
import type { Mark } from "../core/types.ts"
import { desk, useDesk } from "../desk.ts"
import { useAt } from "./FileView.tsx"
import { canRunModels, Eyes, type PictureModel, pictureModels, removeModels, runtime } from "../services.ts"

export interface Choice { readonly id: string; readonly label: string; readonly hint: string; readonly go: () => void }
/** What a file view shows first: one question and a few things to do. */
export const Actions = ({ list }: { list: ReadonlyArray<Choice> }) => { const { inline } = useAt(); return <div className="actions"><h3>What do you want to do?</h3>{list.filter((a) => a.id !== "ask" || !inline).map((a) => <button key={a.id} onClick={a.go}><b>{a.label}</b><span>{a.hint}</span></button>)}</div> }
export const askAbout = (): Choice => ({ id: "ask", label: "Ask a question", hint: "About everything in your files", go: () => { desk.showChat(); setTimeout(() => document.querySelector<HTMLInputElement>(".compose input")?.focus(), 100) } })

const chosen = { get: () => { try { return localStorage.getItem("picture-model") } catch { return null } }, set: (id: string) => { try { localStorage.setItem("picture-model", id) } catch { /* private window */ } } }
/** Part of a picture, sized for the model. */
export const crop = (from: CanvasImageSource, b: Box, size: number): ImageData => {
  const k = Math.min(3, size / Math.max(b.w, b.h)), c = document.createElement("canvas"); c.width = Math.max(32, Math.round(b.w * k)); c.height = Math.max(32, Math.round(b.h * k))
  const g = c.getContext("2d")!; g.fillStyle = "#fff"; g.fillRect(0, 0, c.width, c.height); g.imageSmoothingQuality = "high"; g.drawImage(from, b.x, b.y, b.w, b.h, 0, 0, c.width, c.height)
  return g.getImageData(0, 0, c.width, c.height)
}
export const readPart = (m: PictureModel, img: ImageData, say: (s: string) => void) => runtime.runPromise(Effect.gen(function* () { const e = yield* Eyes; yield* e.load(m, say); say("Reading. This can take a minute"); return yield* e.read(m, pageAsk, img, 700) }))

/** A button that runs the picture model. The download size is always on it. */
export const WithAI = ({ label, run, busy, children }: { label: string; run: (m: PictureModel) => Promise<void>; busy?: boolean; children?: ReactNode }) => {
  const [gpu, setGpu] = useState<boolean>(), [id, setId] = useState(chosen.get() ?? pictureModels[0].id), [on, setOn] = useState(false), [gone, setGone] = useState(false), m = pictureModels.find((x) => x.id === id) ?? pictureModels[0]
  useEffect(() => { void canRunModels().then(setGpu) }, [])
  if (gpu === false) return <p className="dim">This browser can't run the AI model. Recent Chrome on a computer or a newer phone can. Everything else here works without it.</p>
  return <div className="ai">{children}<label>AI model<select name="ai-model" value={m.id} onChange={(e) => setId(e.target.value)}>{pictureModels.map((x) => <option key={x.id} value={x.id}>{x.label}, {x.gb} GB</option>)}</select></label>
    <button type="button" className="primary" disabled={on || busy || !gpu} onClick={() => { setOn(true); chosen.set(m.id); void run(m).finally(() => setOn(false)) }}>{on ? "Working…" : label}</button>
    <p className="dim">Downloads {m.gb} GB the first time, then runs in this browser. Your file is not sent anywhere. <button type="button" className="link" onClick={() => void removeModels().then(() => setGone(true))}>{gone ? "Removed" : "Remove downloaded models"}</button></p></div>
}

type Pair = readonly [string, string]
/** Names one region and holds its facts. Everything here ends up in the knowledge base. */
export const TagForm = ({ mark, kind = "", name: named = "", fact = "", picture, onSave, onDelete, children, measured }: { /** Its area is worked out from the scale. */ measured?: boolean; mark: Mark; kind?: string; /** Filled in when the chat asked for this tag. */ name?: string; fact?: string; picture?: () => ImageData | null; onSave: (m: Pick<Mark, "name" | "kind" | "facts">) => void; onDelete: () => void; children?: ReactNode }) => {
  const { at } = useAt(), { ctx } = useDesk(), want = at && "want" in at ? at.want as { kind: string; prop: string } : undefined, next = want?.kind && !mark.name ? `${want.kind[0]!.toUpperCase()}${want.kind.slice(1)} ${(ctx.v.types.get(want.kind)?.things.size ?? 0) + 1}` : ""
  const [name, setName] = useState(mark.name || named || next), [what, setWhat] = useState(mark.kind || kind || want?.kind || ""), [facts, setFacts] = useState<ReadonlyArray<Pair>>([...mark.facts, [mark.facts.length ? "" : fact || (measured || !want ? "" : want.prop), ""]]), [msg, setMsg] = useState("")
  // In the chat the form can open below the picture, out of sight.
  const form = useRef<HTMLFormElement>(null); useEffect(() => { form.current?.scrollIntoView({ block: "nearest", behavior: "smooth" }) }, [])
  const put = (i: number, p: Pair) => setFacts((f) => { const n = f.map((x, j) => j === i ? p : x); return n.at(-1)!.some(Boolean) ? [...n, ["", ""]] : n })
  const read = async (m: PictureModel) => {
    const img = picture?.(); if (!img) return
    try {
      const r = parseReading(await readPart(m, img, setMsg)), got: Array<Pair> = [...r.pairs, ...r.tables.flatMap((t) => t.slice(1).flatMap((row) => row.slice(1).map((v, i): Pair => [`${row[0]} ${t[0]![i + 1]}`, v])))], text = r.lines.join(" ")
      const all = [...got, ...(text && (got.length || name) ? [["text", text] as Pair] : [])].filter(([, v]) => v)
      if (text && !got.length && !name) { if (text.length <= 40) setName(text); else all.push(["text", text]) }
      setFacts((f) => [...f.filter((x) => x.some(Boolean)), ...all, ["", ""]])
      setMsg(all.length || text ? "Check what the AI filled in, then save." : "The AI found nothing to read here.")
    } catch (e) { setMsg(`The AI model could not run: ${(e as Error).message}`) }
  }
  return <form ref={form} className="fact tag" aria-label="Tag this region" onSubmit={(e) => { e.preventDefault(); onSave({ name: name.trim(), kind: what.trim(), facts: facts.map(([a, b]) => [a.trim(), b.trim()] as const).filter(([a, b]) => a && b) }) }}>
    <h3>{mark.name ? "This tag" : "Tag this region"}</h3>{mark.guess && !mark.name && <p className="dim">The AI read {mark.guess} here, but was not sure.</p>}
    <label>Name or number<input name="name" value={name} onChange={(e) => setName(e.target.value)} required placeholder="Signature" /></label>
    <label>What it is<input name="kind" list="types" value={what} onChange={(e) => setWhat(e.target.value)} required placeholder="stamp, room, total, person" /></label>{children}
    <fieldset><legend>Facts about it</legend>{facts.map(([p, v], i) => <div className="pair" key={i}><input name={`property-${i + 1}`} list="props" value={p} onChange={(e) => put(i, [e.target.value, v])} placeholder="property" aria-label={`Property ${i + 1}`} /><input name={`value-${i + 1}`} value={v} onChange={(e) => put(i, [p, e.target.value])} placeholder="value" aria-label={`Value ${i + 1}`} /></div>)}</fieldset>
    <div className="row"><button className="primary">Save to facts</button><button type="button" onClick={onDelete}>Delete</button></div>
    {msg && <p className="note" role="status">{msg}</p>}{picture && <details><summary>Fill it in with AI</summary><WithAI label="Read this region" run={read} /></details>}</form>
}
