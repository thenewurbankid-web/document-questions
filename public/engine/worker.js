/* Runs SWI-Prolog (WebAssembly) with Attempto's APE parser and reason.pl. No network beyond this site. */
importScripts("swipl-web.js")
let ready
const start = async () => {
  const files = await (await fetch("ape.json")).json()
  const S = await SWIPL({ arguments: ["-q", "-O"], locateFile: (f) => f, print: () => {}, printErr: (s) => console.warn("[prolog]", s) })
  boot(S, files)
  return S
}
function boot(S, files) {
  for (const [path, text] of Object.entries(files)) {
    const full = "/kb/" + path
    S.FS.mkdirTree(full.slice(0, full.lastIndexOf("/")))
    S.FS.writeFile(full, text)
  }
  const r = S.prolog.query("use_module('/kb/reason')").once()
  if (r.error || r.success === false) throw new Error("The reasoner did not start: " + (r.message || JSON.stringify(r)))
}
const plainValue = (v) => {
  if (v === null || typeof v !== "object") return v
  if (Array.isArray(v)) return v.map(plainValue)
  if (v.$t === "s") return v.v
  if (typeof v === "object" && v.constructor?.name === "String") return String(v)
  return Object.fromEntries(Object.entries(v).filter(([k]) => k[0] !== "$").map(([k, x]) => [k, plainValue(x)]))
}
const run = (S, goal, input) => {
  const r = S.prolog.query(goal, input).once()
  if (r.error) throw new Error(r.message || "Prolog error")
  if (r.success === false) throw new Error("No result from " + goal.split("(")[0])
  return r
}
const handle = (S, op, a) => {
  if (op === "clear") { run(S, "kb_clear"); return true }
  if (op === "words") { for (const [kind, w] of a) run(S, "kb_word(K,W)", { K: { $t: "s", v: kind }, W: { $t: "s", v: w } }); return true }
  if (op === "add") return a.map(([id, text]) => { const r = run(S, "kb_add(T,I,St,M)", { T: text, I: id }); return { id, status: String(plainValue(r.St)), message: String(plainValue(r.M)) } })
  if (op === "close") return plainValue(run(S, "kb_close(N)").N)
  if (op === "ask") return plainValue(run(S, "kb_ask(T,R)", { T: a }).R)
  if (op === "triples") return plainValue(run(S, "kb_triples(T)").T)
}
if (typeof importScripts === "function" && typeof self !== "undefined" && !self.__test) {
  self.onmessage = async (e) => {
    const { id, op, arg } = e.data
    try { ready ??= start(); const S = await ready; self.postMessage({ id, ok: op === "start" ? true : handle(S, op, arg) }) }
    catch (err) { self.postMessage({ id, error: String(err?.message ?? err) }) }
  }
}
