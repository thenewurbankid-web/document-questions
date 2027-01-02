import { Effect } from "effect"
import { useEffect, useMemo, useState } from "react"
import { noun, readable, singular } from "../core/ace.ts"
import { columnsOf } from "../core/mapping.ts"
import { columnGrammar, columnNames, columnTurns } from "../core/rewrite.ts"
import type { Doc } from "../core/types.ts"
import { desk, useDesk } from "../desk.ts"
import { canRunModels, runtime, wordModel, Words, wordsReady } from "../services.ts"

/** What each row and column of a table stands for. Nothing changes until the person saves it. */
export const ColumnForm = ({ doc }: { doc: Doc }) => {
  const { edits, project } = useDesk(), tables = useMemo(() => columnsOf(doc), [doc]), [at, setAt] = useState(0), t = tables[at]
  if (!t) return <p className="dim">This file has no table with headings.</p>
  const set = edits.columns[t.key], now = edits.types[doc.id] ?? set?.type ?? project.sentences.find((s) => / is an? [\w-]+\.$/.test(s.text) && s.src.some((x) => x.doc === doc.id))?.text.replace(/^.* (\S+)\.$/, "$1") ?? "record"
  return <>{tables.length > 1 && <label>Table<select value={at} onChange={(e) => setAt(Number(e.target.value))}>{tables.map((x, i) => <option key={i} value={i}>{i + 1}. {x.heads.filter(Boolean).slice(0, 3).join(", ")}</option>)}</select></label>}<Form key={t.key} doc={doc} t={t} type={readable(now)} names={t.heads.map((h) => h ? readable(set?.names[h] ?? noun(h)) : "")} /></>
}
const Form = ({ doc, t, type, names }: { doc: Doc; t: ReturnType<typeof columnsOf>[number]; type: string; names: ReadonlyArray<string> }) => {
  const [row, setRow] = useState(type), [cols, setCols] = useState(names), [msg, setMsg] = useState(""), [on, setOn] = useState(false), [gpu, setGpu] = useState<boolean>()
  useEffect(() => { void canRunModels().then(setGpu) }, [])
  const suggest = async () => {
    setOn(true); setMsg("Loading the model")
    try {
      const out = columnNames(await runtime.runPromise(Effect.gen(function* () { const w = yield* Words; yield* w.load(setMsg); wordsReady.set(); setMsg("Reading the headings"); return yield* w.write(columnTurns(doc.name, t.heads, t.samples), 40 + t.heads.length * 14, columnGrammar(t.heads.map((_, i) => t.samples[i] ?? []))) })), t.heads.length)
      if (out) { setRow(singular(out.type)); setCols((c) => c.map((x, i) => t.heads[i] ? out.names[i] || x : x)); setMsg("These are suggestions. Change what is wrong, then save.") } else setMsg("The AI gave nothing I could use, so please fill them in yourself.")
    } catch (e) { setMsg(`The AI model could not run: ${(e as Error).message}`) } finally { setOn(false) }
  }
  const save = async () => { await desk.edit((e) => { const { [doc.id]: _, ...types } = e.types; return { ...e, types, columns: { ...e.columns, [t.key]: { type: noun(row), names: Object.fromEntries(t.heads.flatMap((h, i) => h ? [[h, cols[i]!.trim() ? noun(cols[i]!) : ""]] : [])) } } } }); setMsg("Saved. Other files with the same headings are read the same way.") }
  return <form className="fact columns" aria-label="What the columns mean" onSubmit={(e) => { e.preventDefault(); void save() }}><h3>What the columns mean</h3>
    <label>Each row is a<input name="row-is" list="types" value={row} onChange={(e) => setRow(e.target.value)} required placeholder="order" /></label>
    {t.heads.map((h, i) => h && <label key={i}><span>{h} <span className="dim">{t.samples[i]!.join(", ").slice(0, 60)}</span></span><input name={`column-${i + 1}`} list="props" value={cols[i]} onChange={(e) => setCols((c) => c.map((x, j) => j === i ? e.target.value : x))} placeholder="left out" /></label>)}
    <p className="dim">Clear a name to leave that column out.</p>{msg && <p className="note" role="status">{msg}</p>}
    <div className="row"><button className="primary" disabled={on}>Save</button>{gpu && <button type="button" disabled={on} onClick={() => void suggest()}>Suggest names with AI{wordsReady.get() ? "" : ` (${wordModel.gb} GB download)`}</button>}</div></form>
}
