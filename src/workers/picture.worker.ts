import { AutoModelForImageTextToText, AutoProcessor, env, RawImage } from "@huggingface/transformers"
import mjs from "onnxruntime-web/ort-wasm-simd-threaded.asyncify.mjs?url"
import wasm from "onnxruntime-web/ort-wasm-simd-threaded.asyncify.wasm?url"

const full = (u: string) => new URL(u, self.location.href).href
env.backends.onnx.wasm!.wasmPaths = { mjs: full(mjs), wasm: full(wasm) }
let loaded: { id: string; proc: any; model: any } | undefined
const load = async (id: string, note: (s: string) => void) => {
  if (loaded?.id === id) return loaded
  await loaded?.model.dispose(); loaded = undefined
  const got = new Map<string, [number, number]>()
  let last = 0
  const progress_callback = (p: any) => {
    if (p.status !== "progress" || !p.total) return
    got.set(p.file, [p.loaded, p.total])
    if (Date.now() - last > 500) { last = Date.now(); const s = [...got.values()].reduce((a, b) => a + b[0], 0); note(`Loading the model, ${(s / 1e9).toFixed(2)} GB so far`) }
  }
  const proc = await AutoProcessor.from_pretrained(id, { progress_callback })
  const model = await AutoModelForImageTextToText.from_pretrained(id, { device: "webgpu", dtype: { embed_tokens: "q4", vision_encoder: "q4", decoder_model_merged: "q4" } as any, progress_callback })
  return loaded = { id, proc, model }
}
self.onmessage = async (e: MessageEvent) => {
  const { id, op, arg } = e.data
  try {
    const { proc, model } = await load(arg.model, (note) => self.postMessage({ id, note }))
    if (op === "load") return self.postMessage({ id, ok: true })
    const img = new RawImage(new Uint8ClampedArray(arg.data), arg.width, arg.height, 4).rgb()
    const ask = proc.apply_chat_template([{ role: "user", content: [{ type: "image" }, { type: "text", text: arg.ask }] }], { add_generation_prompt: true, enable_thinking: false })
    const inp = await proc(ask, img), out = await model.generate({ ...inp, max_new_tokens: arg.max, do_sample: false, ...(arg.max > 50 ? { repetition_penalty: 1.05 } : {}) })
    self.postMessage({ id, ok: proc.batch_decode(out.slice(null, [inp.input_ids.dims.at(-1), null]), { skip_special_tokens: true })[0].trim() })
  } catch (err) { self.postMessage({ id, error: String((err as Error)?.message ?? err) }) }
}
