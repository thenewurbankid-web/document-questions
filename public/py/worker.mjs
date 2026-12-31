// Runs pdfplumber under Pyodide. All files come from this folder.
import { loadPyodide } from "./pyodide.mjs"
const wheels = ["charset_normalizer-3.5.3-py3-none-any.whl", "pdfminer_six-20260107-py3-none-any.whl", "pdfplumber-0.11.11-py3-none-any.whl"]
const here = new URL("./", import.meta.url).href
const start = async () => {
  const py = await loadPyodide({ indexURL: here })
  for (const w of wheels) py.unpackArchive(await (await fetch(here + w)).arrayBuffer(), "wheel")
  py.runPython(await (await fetch(here + "extract.py")).text())
  return py.globals.get("extract")
}
let ready
self.onmessage = async (e) => {
  const { id, arg } = e.data
  try { ready ??= start(); const f = await ready; self.postMessage({ id, ok: JSON.parse(f(new Uint8Array(arg))) }) }
  catch (err) { if (!(await ready?.catch(() => undefined))) ready = undefined // try the download again next time
    self.postMessage({ id, error: String(err?.message ?? err).trim().split("\n").pop() }) }
}
