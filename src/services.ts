import { articles, wikiUrl } from "./core/outside.ts"
import { Context, Effect, Layer, ManagedRuntime, Schema } from "effect"
import { unzipSync } from "fflate"
import { createStore, del as del0, get as get0, set as set0 } from "idb-keyval"
import mammoth from "mammoth"
import Papa from "papaparse"
import * as pdfjs from "pdfjs-dist"
import pdfWorker from "pdfjs-dist/build/pdf.worker.min.mjs?url"
import readSheets from "read-excel-file/browser"
import { createWorker, type Worker as Ocr } from "tesseract.js"
import { type Edits } from "./core/project.ts"
import type { AskResult, Query, Rule } from "./core/query.ts"
import type { Turn } from "./core/rewrite.ts"
import { flow, grid } from "./core/text.ts"
import type { Shape } from "./core/shapes.ts"
import { type Doc, Guide, type Page, type Triple, type Word } from "./core/types.ts"
import { Need } from "./core/needs.ts"

pdfjs.GlobalWorkerOptions.workerSrc = pdfWorker
export class ReadError extends Schema.TaggedError<ReadError>()("ReadError", { file: Schema.String, message: Schema.String }) {}
export class EngineError extends Schema.TaggedError<EngineError>()("EngineError", { message: Schema.String }) {}
const site = (p: string) => new URL(p, document.baseURI).href
const text = (e: unknown) => String((e as Error)?.message ?? e)

/** Turns a worker into a function that returns Effects. The worker starts on first use. */
const client = (make: () => Worker) => {
  let w: Worker | undefined, n = 0
  const waiting = new Map<number, { ok: (x: any) => void; no: (e: EngineError) => void; say?: (s: string) => void }>()
  const start = () => {
    const x = make()
    x.onmessage = (e) => { const { id, ok, error, note } = e.data, p = waiting.get(id); if (note) return p?.say?.(note); waiting.delete(id); if (error !== undefined) p?.no(new EngineError({ message: error })); else p?.ok(ok) }
    x.onerror = (e) => { for (const p of waiting.values()) p.no(new EngineError({ message: e.message || "A background part of the page did not start." })); waiting.clear(); w = undefined }
    return x
  }
  return <A>(op: string, arg?: unknown, move: Array<Transferable> = [], say?: (s: string) => void) => Effect.tryPromise({
    try: () => new Promise<A>((ok, no) => { w ??= start(); const id = ++n; waiting.set(id, { ok, no, ...(say ? { say } : {}) }); w.postMessage({ id, op, arg }, move) }),
    catch: (e) => e instanceof EngineError ? e : new EngineError({ message: text(e) })
  })
}

export interface Loaded { readonly triples: ReadonlyArray<Triple>; readonly rejected: ReadonlyMap<number, string> }
export class Kb extends Context.Service<Kb, {
  readonly load: (words: ReadonlyArray<readonly [string, string]>, sentences: ReadonlyArray<readonly [number, string]>) => Effect.Effect<Loaded, EngineError>
  readonly ask: (ace: string) => Effect.Effect<AskResult, EngineError>
}>()("app/Kb") {
  static readonly layer = Layer.sync(Kb, () => {
    const call = client(() => new Worker(site("engine/worker.js")))
    return {
      load: Effect.fn("Kb.load")(function* (words, sentences) {
        yield* call("clear"); yield* call("words", words)
        const rejected = new Map<number, string>()
        for (const r of yield* call<Array<{ id: number; status: string; message: string }>>("add", sentences)) if (r.status !== "ok") rejected.set(r.id, r.message || "This is a question, not a fact.")
        yield* call("close")
        return { triples: yield* call<Array<Triple>>("triples"), rejected }
      }),
      ask: (ace) => call<AskResult>("ask", ace)
    }
  })
}

const decode = Schema.decodeUnknownSync(Guide)
const uid = () => crypto.randomUUID().slice(0, 8)
const cellText = (c: unknown) => c === null || c === undefined ? "" : c instanceof Date ? c.toISOString().slice(0, 10) : String(c)

export interface Read { readonly docs: ReadonlyArray<{ readonly doc: Doc; readonly blob: Blob }>; readonly guides: ReadonlyArray<Guide>; readonly errors: ReadonlyArray<ReadError> }
type Say = (s: string) => void
export class Files extends Context.Service<Files, {
  readonly read: (files: ReadonlyArray<File>, say: Say, done: (d: { readonly doc: Doc; readonly blob: Blob }) => Effect.Effect<void>) => Effect.Effect<Read>
  readonly guides: Effect.Effect<ReadonlyArray<Guide>, ReadError>
  /** How to work out areas no file states. A site without any gives none. */
  readonly needs: Effect.Effect<ReadonlyArray<Need>>
  readonly shapes: (img: ImageData) => Effect.Effect<ReadonlyArray<Shape>, EngineError>
  readonly labels: (img: CanvasImageSource, areas: ReadonlyArray<{ readonly x: number; readonly y: number; readonly w: number; readonly h: number }>, say: Say) => Effect.Effect<ReadonlyArray<string>, EngineError>
}>()("app/Files") {
  static readonly layer = Layer.sync(Files, () => {
    const py = client(() => new Worker(site("py/worker.mjs"), { type: "module" }))
    const cv = client(() => new Worker(new URL("./workers/shapes.worker.ts", import.meta.url), { type: "module" }))
    let ocr: Promise<Ocr> | undefined
    const reader = () => ocr ??= createWorker("eng", 1, { workerPath: site("ocr/worker.min.js"), corePath: site("ocr"), langPath: site("ocr"), workerBlobURL: false })
    const ocrPage = async (src: HTMLCanvasElement, scale: number): Promise<Page> => {
      const w = await reader(); await w.setParameters({ tessedit_pageseg_mode: "11" as any })
      const { data } = await w.recognize(src, {}, { blocks: true, text: false })
      const words = (data.blocks ?? []).flatMap((b) => b.paragraphs.flatMap((p) => p.lines.flatMap((l) => l.words))).filter((x) => x.confidence > 45 && /[A-Za-z0-9]/.test(x.text))
      return { w: src.width / scale, h: src.height / scale, layout: "fixed", tables: [], words: words.map((x): Word => ({ x: x.bbox.x0 / scale, y: x.bbox.y0 / scale, w: (x.bbox.x1 - x.bbox.x0) / scale, h: (x.bbox.y1 - x.bbox.y0) / scale, t: x.text })) }
    }
    const readPdf = Effect.fn("readPdf")(function* (name: string, blob: Blob, say: Say) {
      const buf = yield* Effect.promise(() => blob.arrayBuffer())
      say(`Reading ${name}`)
      const raw = yield* py<Array<Omit<Page, "layout">>>("read", buf.slice(0)).pipe(Effect.mapError((e) => new ReadError({ file: name, message: /password|encrypt/i.test(e.message) ? "It is protected with a password." : /pdfminer|No \/Root/i.test(e.message) ? "It is damaged, or not really a PDF." : e.message })))
      const pages = raw.map((p): Page => ({ ...p, layout: "fixed" })), blank = pages.flatMap((p, i) => p.words.length ? [] : [i])
      if (blank.length) yield* Effect.tryPromise({ try: async () => {
        const pdf = await pdfjs.getDocument({ data: buf }).promise
        for (const i of blank) { say(`${name}: page ${i + 1} is a scan, reading it with OCR`); const pg = await pdf.getPage(i + 1), vp = pg.getViewport({ scale: 2 }), c = document.createElement("canvas"); c.width = vp.width; c.height = vp.height; await pg.render({ canvas: c, viewport: vp }).promise; pages[i] = await ocrPage(c, 2) }
      }, catch: (e) => new ReadError({ file: name, message: text(e) }) })
      return { pages, how: blank.length ? `pdfplumber, and OCR for ${blank.length} scanned page${blank.length > 1 ? "s" : ""}` : "pdfplumber" }
    })
    const one = Effect.fn("readOne")(function* (name: string, blob: Blob, say: Say) {
      const ext = name.toLowerCase().split(".").pop()!, wrap = <A>(f: () => Promise<A>) => Effect.tryPromise({ try: f, catch: (e) => new ReadError({ file: name, message: text(e) }) })
      const doc = (d: Omit<Doc, "id" | "name">) => ({ doc: { id: uid(), name, ...d } as Doc, blob })
      if (ext === "pdf" || blob.type === "application/pdf") { const r = yield* readPdf(name, blob, say); return doc({ kind: "pdf", ...r }) }
      if (/^(png|jpe?g|webp|gif|bmp|avif)$/.test(ext) || blob.type.startsWith("image/")) return yield* wrap(async () => {
        say(`Reading the words in ${name} with OCR`)
        const bmp = await createImageBitmap(blob), k = Math.max(1, Math.min(3, 2400 / Math.max(bmp.width, bmp.height))), c = document.createElement("canvas")
        c.width = bmp.width * k; c.height = bmp.height * k; c.getContext("2d")!.drawImage(bmp, 0, 0, c.width, c.height)
        return doc({ kind: "image", pages: [await ocrPage(c, k)], how: "Tesseract OCR" })
      })
      if (ext === "xlsx") return yield* wrap(async () => { const s = await (readSheets as any)(blob); const sheets: Array<any> = Array.isArray(s) && s[0]?.data ? s : [{ data: s }]; return doc({ kind: "sheet", pages: sheets.map((x) => grid(x.data.map((r: Array<unknown>) => r.map(cellText)))), how: "read-excel-file" }) })
      if (ext === "csv" || ext === "tsv") return yield* wrap(async () => doc({ kind: "sheet", pages: [grid((Papa.parse<Array<string>>(await blob.text(), { skipEmptyLines: true })).data)], how: "Papa Parse" }))
      if (ext === "docx") return yield* wrap(async () => {
        const { value } = await mammoth.convertToHtml({ arrayBuffer: await blob.arrayBuffer() }), html = new DOMParser().parseFromString(value, "text/html"), tables = [...html.querySelectorAll("table")]
        const grids = tables.map((t) => grid([...t.querySelectorAll("tr")].map((r) => [...r.children].map((c) => c.textContent ?? "")))); tables.forEach((t) => t.remove())
        return doc({ kind: "text", pages: [flow([...html.body.children].flatMap((e) => /^[UO]L$/.test(e.tagName) ? [...e.children] : [e]).map((e) => e.textContent ?? "").join("\n")), ...grids].filter((p) => p.words.length), how: "mammoth" })
      })
      if (/\.ace(\.txt)?$/i.test(name)) return yield* wrap(async () => { const t = await blob.text(); return doc({ kind: "ace", pages: [flow(t)], ace: t.split(/\r?\n/).map((l) => l.trim()).filter((l) => l && !/^[#%]/.test(l)), how: "ACE sentences" }) })
      if (/^(txt|md|text|log|json|html?)$/.test(ext) || blob.type.startsWith("text/")) return yield* wrap(async () => { const t = await blob.text(); return doc({ kind: "text", pages: [flow(/^html?$/.test(ext) ? new DOMParser().parseFromString(t, "text/html").body.innerText : t)], how: "plain text" }) })
      return yield* new ReadError({ file: name, message: "I can't read this kind of file. I read PDF, pictures, Excel (.xlsx), CSV, Word (.docx), text, ACE and zip files." })
    })
    return {
      read: Effect.fn("Files.read")(function* (files: ReadonlyArray<File>, say: Say, done: (d: { readonly doc: Doc; readonly blob: Blob }) => Effect.Effect<void>) {
        let at = 0
        const docs: Array<{ doc: Doc; blob: Blob }> = [], guides: Array<Guide> = [], errors: Array<ReadError> = [], queue = files.map((f) => [f.name, f as Blob] as [string, Blob])
        while (queue.length) {
          const [name, blob] = queue.shift()!
          // Phones sometimes hand over a file without its ending, so look at how it starts too.
          if (/\.zip$/i.test(name) || /zip/.test(blob.type) && !/\.(docx|xlsx)$/i.test(name) || !name.includes(".") && (yield* Effect.promise(() => blob.slice(0, 4).text())) === "PK\x03\x04") {
            const got = yield* Effect.tryPromise({ try: async () => Object.entries(unzipSync(new Uint8Array(await blob.arrayBuffer()))).filter(([n]) => !/\/$|__MACOSX|\/\./.test(n)), catch: () => new ReadError({ file: name, message: "The zip file could not be opened." }) }).pipe(Effect.catchTag("ReadError", (e) => { errors.push(e); return Effect.succeed([]) }))
            queue.push(...got.map(([n, b]): [string, Blob] => [n.split("/").pop()!, new Blob([b as Uint8Array<ArrayBuffer>], { type: /\.pdf$/i.test(n) ? "application/pdf" : /\.(png|jpe?g|webp|gif)$/i.test(n) ? "image/" + n.split(".").pop()!.toLowerCase().replace("jpg", "jpeg") : "" })])); continue
          }
          if (/\.guide\.json$/i.test(name)) { yield* Effect.promise(() => blob.text()).pipe(Effect.flatMap((t: string) => Effect.try({ try: () => JSON.parse(t) as unknown, catch: (e) => new Error(text(e)) })), Effect.flatMap(Schema.decodeUnknownEffect(Guide)), Effect.match({ onSuccess: (g) => { guides.push(g) }, onFailure: (e) => { errors.push(new ReadError({ file: name, message: `This reading guide is not valid: ${text(e).split("\n")[0]}` })) } })); continue }
          const count = ++at + queue.length > 1 ? `File ${at} of ${at + queue.length}. ` : ""
          yield* one(name, blob, (s) => say(count + s)).pipe(Effect.matchEffect({ onSuccess: (d) => { docs.push(d); return done(d) }, onFailure: (e) => Effect.sync(() => { errors.push(e) }) }))
        }
        return { docs, guides, errors }
      }),
      guides: Effect.tryPromise({ try: async () => Promise.all(((await (await fetch(site("guides/index.json"))).json()) as Array<string>).map(async (f: string) => decode(await (await fetch(site("guides/" + f))).json()))), catch: (e) => new ReadError({ file: "guides", message: text(e) }) }),
      needs: Effect.tryPromise(async () => Promise.all(((await (await fetch(site("needs/index.json"))).json()) as Array<string>).map(async (f: string) => Schema.decodeUnknownSync(Need)(await (await fetch(site("needs/" + f))).json())))).pipe(Effect.orElseSucceed(() => [])),
      shapes: (img) => cv<Array<Shape>>("shapes", { data: img.data, width: img.width, height: img.height }),
      labels: (img, areas, say) => Effect.tryPromise({ try: async () => {
        const w = await reader(); await w.setParameters({ tessedit_pageseg_mode: "7" as any })
        const out: Array<string> = [], c = document.createElement("canvas"), g = c.getContext("2d")!
        for (const [i, a] of areas.entries()) {
          if (i % 10 === 0) say(`Reading labels, ${i} of ${areas.length}`)
          const inset = 0.12, x = a.x + a.w * inset, y = a.y + a.h * inset, ww = a.w * (1 - 2 * inset), hh = a.h * (1 - 2 * inset)
          let best = { t: "", c: 0 }
          // Writing in a tall box often runs along it, so read that box turned as well.
          for (const turn of hh > ww * 1.3 ? [-1, 1, 0] : [0]) {
            const k = Math.max(1, 90 / Math.min(ww, hh)), W = ww * k, H = hh * k
            c.width = (turn ? H : W) + 40; c.height = (turn ? W : H) + 40; g.fillStyle = "#fff"; g.fillRect(0, 0, c.width, c.height)
            g.save(); g.translate(c.width / 2, c.height / 2); g.rotate(turn * Math.PI / 2); g.filter = "grayscale(1) contrast(1.6)"; g.drawImage(img, x, y, ww, hh, -W / 2, -H / 2, W, H); g.restore()
            const { data } = await w.recognize(c), t = data.text.replace(/[^A-Za-z0-9 ./-]/g, " ").replace(/\s+/g, " ").trim()
            if (data.confidence > best.c && /[A-Za-z0-9]/.test(t) && t.length < 40) best = { t, c: data.confidence }
          }
          out.push(best.c > 70 ? best.t : "")
        }
        return out
      }, catch: (e) => new EngineError({ message: text(e) }) })
    }
  })
}

export interface Saved { readonly docs: ReadonlyArray<Doc>; readonly guides: ReadonlyArray<Guide>; readonly edits: Edits; readonly memory: Record<string, string>; readonly standing: ReadonlyArray<Rule> }
/** Opening the page with ?space=name keeps its files and facts apart from the usual ones, for trying things out. */
const space = new URLSearchParams(location.search).get("space")?.replace(/\W/g, ""), box = space ? createStore(`space-${space}`, "keyval") : undefined
const get = <A>(k: string) => get0<A>(k, box), set = (k: string, v: unknown) => set0(k, v, box), del = (k: string) => del0(k, box)
/** Earlier chats, with enough of their words to search them, and earlier searches. */
export interface PastChat { readonly id: string; readonly title: string; readonly at: number; readonly text: string }
/** A search without a query looked through the words of the files. */
export interface PastSearch { readonly text: string; readonly query?: Query; readonly at: number }
export interface Past { readonly chats: ReadonlyArray<PastChat>; readonly searches: ReadonlyArray<PastSearch> }
export const noPast: Past = { chats: [], searches: [] }
/** Everything stays in this browser's own storage. */
export class Store extends Context.Service<Store, {
  readonly load: Effect.Effect<Saved | undefined>
  readonly save: (s: Saved) => Effect.Effect<void>
  readonly blob: (id: string) => Effect.Effect<Blob | undefined>
  readonly keep: (id: string, b: Blob) => Effect.Effect<void>
  readonly drop: (id: string) => Effect.Effect<void>
  readonly past: Effect.Effect<Past>
  readonly keepPast: (p: Past) => Effect.Effect<void>
  readonly chat: (id: string) => Effect.Effect<unknown>
  readonly keepChat: (id: string, log: unknown) => Effect.Effect<void>
  readonly dropChat: (id: string) => Effect.Effect<void>
}>()("app/Store") {
  // Private windows can refuse storage. The tool still works then, it just forgets.
  static readonly layer = Layer.succeed(Store, (() => { const quiet = <A>(f: () => Promise<A>, or: A) => Effect.promise(() => f().catch(() => or)); return {
    load: quiet(() => get<Saved>("project"), undefined), save: (s: Saved) => quiet(() => set("project", s), undefined),
    blob: (id: string) => quiet(() => get<Blob>("blob:" + id), undefined), // Asks the browser not to clear these files when the device runs low on space.
    keep: (id: string, b: Blob) => quiet(async () => { await set("blob:" + id, b); void navigator.storage?.persist?.().catch(() => false) }, undefined), drop: (id: string) => quiet(() => del("blob:" + id), undefined),
    past: quiet(async () => (await get<Past>("past")) ?? noPast, noPast), keepPast: (p: Past) => quiet(() => set("past", p), undefined),
    chat: (id: string) => quiet<unknown>(() => get("chat:" + id), undefined), keepChat: (id: string, log: unknown) => quiet(() => set("chat:" + id, log), undefined), dropChat: (id: string) => quiet(() => del("chat:" + id), undefined)
  } })())
}
/** Optional models that read pictures. Sizes are what gets downloaded, once. */
export const pictureModels = [
  { id: "onnx-community/Qwen3.5-0.8B-ONNX", label: "Small", gb: 0.7, trim: 0 },
  { id: "onnx-community/Qwen3.5-2B-ONNX", label: "Better", gb: 1.8, trim: 0.2 }
] as const
export type PictureModel = (typeof pictureModels)[number]
/** Models need the browser's access to the graphics chip. */
export const canRunModels = async () => !!(await (navigator as any).gpu?.requestAdapter().catch(() => null))
/** Whether the person has downloaded the word model and wants it used. "off" means it is downloaded but resting. */
const wordFlag = () => { try { return localStorage.getItem("word-model") } catch { return null } }
export const wordsReady = { get: () => wordFlag() === "yes", had: () => wordFlag() !== null, set: (on = true) => { try { localStorage.setItem("word-model", on ? "yes" : "off") } catch { /* private window */ } } }
export const removeModels = async () => { try { localStorage.removeItem("word-model") } catch { /* private window */ } for (const k of await caches.keys()) if (/^(transformers|webllm)/.test(k)) await caches.delete(k) }
export class Eyes extends Context.Service<Eyes, {
  readonly load: (m: PictureModel, say: Say) => Effect.Effect<unknown, EngineError>
  readonly read: (m: PictureModel, ask: string, img: ImageData, max?: number) => Effect.Effect<string, EngineError>
}>()("app/Eyes") {
  static readonly layer = Layer.sync(Eyes, () => {
    const call = client(() => new Worker(new URL("./workers/picture.worker.ts", import.meta.url), { type: "module" }))
    return { load: (m, say) => call("load", { model: m.id }, [], say), read: (m, ask, img, max = 16) => call<string>("read", { model: m.id, ask, max, data: img.data.buffer, width: img.width, height: img.height }, [img.data.buffer as ArrayBuffer]) }
  })
}
/** The optional WebLLM model that rewords questions and splits long sentences. */
export const wordModel = { id: "Qwen3.5-2B", gb: 1.1 } as const
export class Words extends Context.Service<Words, {
  readonly load: (say: Say) => Effect.Effect<unknown, EngineError>
  readonly write: (turns: ReadonlyArray<Turn>, max: number, grammar?: string) => Effect.Effect<string, EngineError>
}>()("app/Words") {
  static readonly layer = Layer.sync(Words, () => {
    const call = client(() => new Worker(new URL("./workers/words.worker.ts", import.meta.url), { type: "module" }))
    return { load: (say) => call("load", { model: wordModel.id }, [], say), write: (turns, max, grammar) => call<string>("write", { model: wordModel.id, turns, max, grammar }) }
  })
}
/** Sends only the given words, and only when the person asks for it. */
export const lookUp = (words: string) => Effect.tryPromise({ try: async () => { const r = await fetch(wikiUrl(words), { credentials: "omit", referrerPolicy: "no-referrer", signal: AbortSignal.timeout(15000) }); if (!r.ok) throw new Error(`Wikipedia answered ${r.status}`); return articles(await r.json()) }, catch: (e) => new EngineError({ message: String((e as Error)?.message ?? e) }) })
export const runtime = ManagedRuntime.make(Layer.mergeAll(Kb.layer, Files.layer, Store.layer, Eyes.layer, Words.layer))
export { pdfjs }
