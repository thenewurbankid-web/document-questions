// Runs the same worker code in Node.
import fs from "node:fs"; import path from "node:path"; import vm from "node:vm"; import { createRequire } from "node:module"
const require = createRequire(import.meta.url)
export const engine = async () => {
  const SW = require("swipl-wasm/dist/swipl-node.js"), root = new URL("../public/engine/", import.meta.url).pathname
  const S = await SW({ arguments: ["-q", "-O"], print: () => {}, printErr: (s) => console.log("[prolog]", s) })
  const files = JSON.parse(fs.readFileSync(root + "ape.json", "utf8")); files["reason.pl"] = fs.readFileSync(root + "reason.pl", "utf8")
  const ctx = vm.createContext({ self: { __test: true }, importScripts() {}, console, S, files })
  vm.runInContext(fs.readFileSync(root + "worker.js", "utf8") + ";boot(S,files);self.handle=handle", ctx)
  return (op, arg) => ctx.self.handle(S, op, arg)
}
