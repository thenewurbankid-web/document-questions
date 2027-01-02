import { useEffect, useRef, useState } from "react"
import { factAce, readable, valueAce } from "../core/ace.ts"
import { factFrom } from "../core/project.ts"
import { roles, value } from "../core/english.ts"
import type { Suggestion } from "../core/prose.ts"
import type { Fact, Val } from "../core/types.ts"
import { desk, useDesk } from "../desk.ts"
import { canRunModels, removeModels, wordModel, wordsReady } from "../services.ts"

const show = (v: Val) => v.k === "num" && !v.u && v.n > 1800 && v.n < 2200 ? String(v.n) : value(valueAce(v))
const label = (f: Fact) => f.property === "type" ? "is a" : f.property === "quality" ? "is" : roles[f.property] ?? readable(f.property)
export const SuggestionCard = ({ s }: { s: Suggestion }) => {
  const [fixing, setFixing] = useState(false)
  // Untouched rows keep the fact as it was read. A changed row is read again from what was typed.
  const save = (f: FormData) => { void desk.accept([{ id: s.id, facts: s.facts.flatMap((x, i) => { const t = String(f.get(`t${i}`)).trim(), v = String(f.get(`v${i}`)).trim(); return !v || !t ? [] : t === readable(x.thing) && v === show(x.value) ? [x] : x.property === "quality" ? [{ ...x, value: { k: "name", v: v.toLowerCase().replace(/\s+/g, "-") } }] : [factFrom(t, readable(x.property), v, x.src)] }) }]) }
  return <form className="sugg" onSubmit={(e) => { e.preventDefault(); save(new FormData(e.currentTarget)) }}>
    <p className="quote">{s.text}</p>{s.facts[0]?.by === "model" && <p className="dim">Read by the AI model, so check it with care.</p>}
    <table className="plain"><tbody>{s.facts.map((x, i) => <tr key={i} title={factAce(x)}>{fixing ? <><td><input name={`t${i}`} defaultValue={readable(x.thing)} aria-label="About" /></td><th>{label(x)}</th><td><input name={`v${i}`} defaultValue={show(x.value)} aria-label={label(x)} /></td></> : <><td>{readable(x.thing)}</td><th>{label(x)}</th><td>{show(x.value)}</td></>}</tr>)}</tbody></table>
    {fixing && <p className="dim">Clear a value to leave that fact out.</p>}
    <div className="row">{fixing ? <button className="primary">Save</button> : <button type="button" className="primary" onClick={() => void desk.accept([s])}>Accept</button>}<button type="button" onClick={() => setFixing(!fixing)}>{fixing ? "Cancel" : "Fix"}</button><button type="button" onClick={() => void desk.reject([s.id])}>Reject</button><button type="button" onClick={() => desk.openSrc(s.src)}>Show in file</button></div></form>
}
const LongOnes = () => {
  const { skipped, busy } = useDesk(), [msg, setMsg] = useState(""), [on, setOn] = useState(false), [gpu, setGpu] = useState<boolean>(), go = useRef(false)
  useEffect(() => { void canRunModels().then(setGpu); return () => { go.current = false } }, [])
  if (!skipped.length && !msg) return null
  const start = async () => {
    go.current = true; setOn(true); setMsg("Loading the model")
    try { const r = await desk.readLong(setMsg, () => go.current); wordsReady.set(); setMsg(`${r.found} of ${r.read} long sentences gave facts to check, below.`) } catch (e) { setMsg(`The model could not run: ${(e as Error).message}`) } finally { setOn(false) }
  }
  return <section className="fact">{skipped.length > 0 && <h3>{skipped.length === 1 ? "1 long sentence was" : `${skipped.length} long sentences were`} not read</h3>}{msg && <p className="note">{msg}</p>}
    {gpu === false ? <p className="dim">An AI model could read them, but this browser can't run one.</p> : on ? <button onClick={() => { go.current = false }}>Stop</button> : skipped.length > 0 && <><button disabled={!!busy || !gpu} onClick={() => void start()}>Read them with AI{wordsReady.get() ? "" : ` (${wordModel.gb} GB download)`}</button>
      <p className="dim">The model is downloaded once and runs in this browser. Your files are not sent anywhere. Use Wi-Fi. {wordsReady.get() && <button className="link" onClick={() => void removeModels().then(() => setMsg("The downloaded AI models are removed from this browser."))}>Remove downloaded models</button>}</p></>}</section>
}
export const Suggested = () => {
  const { suggested, docs, edits, busy } = useDesk(), handled = edits.settled.filter((x) => /^(prose|read):/.test(x)), [n, setN] = useState(40)
  return <div><p className="dim">Facts read from sentences and pictures. They are not used in any answer until you accept them.</p>
    <LongOnes />
    {!suggested.length && <p className="empty">Nothing to check.</p>}
    {docs.map((d) => { const mine = suggested.filter((s) => s.doc === d.id); return mine.length > 0 && <section key={d.id}><div className="row"><h3>{d.name}</h3><button disabled={!!busy} onClick={() => void desk.accept(mine)}>Accept all {mine.length}</button></div>{mine.slice(0, n).map((s) => <SuggestionCard key={s.id} s={s} />)}{mine.length > n && <button onClick={() => setN(n + 100)}>Show more ({mine.length - n} left)</button>}</section> })}
    {handled.length > 0 && <button className="link" onClick={() => void desk.edit((e) => ({ ...e, settled: e.settled.filter((x) => !/^(prose|read):/.test(x)) }))}>Show the {handled.length} accepted or rejected ones again</button>}</div>
}
