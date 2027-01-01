import { CreateMLCEngine, type MLCEngine } from "@mlc-ai/web-llm"

let engine: MLCEngine | undefined, loaded = ""
self.onmessage = async (e: MessageEvent) => {
  const { id, op, arg } = e.data
  try {
    if (loaded !== arg.model) {
      await engine?.unload(); loaded = ""
      // Newer graphics chips can use the smaller kind of number. Others get the same model in the larger kind.
      const half = (await (navigator as any).gpu?.requestAdapter())?.features.has("shader-f16")
      engine = await CreateMLCEngine(`${arg.model}-${half ? "q4f16_1" : "q4f32_1"}-MLC`, { initProgressCallback: (p) => self.postMessage({ id, note: p.text.startsWith("Fetching") || p.text.startsWith("Loading") ? `Loading the model, ${Math.round(p.progress * 100)}%` : "Starting the model" }) })
      loaded = arg.model
    }
    if (op === "load") return self.postMessage({ id, ok: true })
    const r = await engine!.chat.completions.create({ messages: arg.turns, temperature: 0, max_tokens: arg.max, extra_body: { enable_thinking: false }, ...(arg.grammar ? { response_format: { type: "grammar", grammar: arg.grammar } } : {}) } as any)
    self.postMessage({ id, ok: (r as any).choices[0]?.message.content ?? "" })
  } catch (err) { self.postMessage({ id, error: String((err as Error)?.message ?? err) }) }
}
