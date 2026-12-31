import cvModule from "@techstark/opencv-js"
import { findShapes } from "../core/shapes.ts"
let cv: any
self.onmessage = async (e: MessageEvent) => {
  const { id, arg } = e.data
  try {
    if (!cv) { cv = await (cvModule as any); if (!cv.Mat) await new Promise<void>((r) => { cv.onRuntimeInitialized = () => r() }) }
    self.postMessage({ id, ok: findShapes(cv, arg) })
  } catch (err) { self.postMessage({ id, error: String((err as Error)?.message ?? err) }) }
}
