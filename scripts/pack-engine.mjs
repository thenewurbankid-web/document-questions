// Packs APE (LGPL-3.0, https://github.com/Attempto/APE) and reason.pl into one JSON file and copies the WebAssembly parts.
// Usage: node scripts/pack-engine.mjs <path to an APE checkout whose .fit files were compiled with fit_to_plp>
import fs from "node:fs"; import path from "node:path"
const out = new URL("../public/", import.meta.url).pathname, ape = process.argv[2]
const files = fs.existsSync(out + "engine/ape.json") ? JSON.parse(fs.readFileSync(out + "engine/ape.json")) : {}
if (ape) {
  for (const k of Object.keys(files)) delete files[k]
  const walk = (d, b) => { for (const f of fs.readdirSync(d, { withFileTypes: true })) { const p = path.join(d, f.name); if (f.isDirectory()) { if (f.name !== "owlswrl") walk(p, b + f.name + "/") } else if (/\.(pl|plp)$/.test(f.name)) files[b + f.name] = fs.readFileSync(p, "utf8") } }
  walk(path.join(ape, "prolog"), "ape/")
  files["ape/LICENSE.txt"] = fs.readFileSync(path.join(ape, "LICENSE.txt"), "utf8")
}
files["reason.pl"] = fs.readFileSync(out + "engine/reason.pl", "utf8")
fs.writeFileSync(out + "engine/ape.json", JSON.stringify(files))
const nm = new URL("../node_modules/", import.meta.url).pathname
for (const f of ["swipl-web.js", "swipl-web.wasm", "swipl-web.data"]) fs.copyFileSync(nm + "swipl-wasm/dist/swipl/" + f, out + "engine/" + f)
fs.copyFileSync(nm + "tesseract.js/dist/worker.min.js", out + "ocr/worker.min.js")
for (const f of ["tesseract-core-simd-lstm.wasm.js", "tesseract-core-lstm.wasm.js", "tesseract-core-relaxedsimd-lstm.wasm.js"]) fs.copyFileSync(nm + "tesseract.js-core/" + f, out + "ocr/" + f)
fs.copyFileSync(nm + "@tesseract.js-data/eng/4.0.0_best_int/eng.traineddata.gz", out + "ocr/eng.traineddata.gz")
