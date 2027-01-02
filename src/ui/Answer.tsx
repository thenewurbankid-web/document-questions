import { useState } from "react"
import { readable } from "../core/ace.ts"
import { reply, value } from "../core/english.ts"
import type { Sentence } from "../core/types.ts"
import { Said, Strict } from "./Said.tsx"
import { type Answered, desk, now, type Side } from "../desk.ts"
import type { Line, Worked } from "../core/needs.ts"

const label = value
export const Sources = ({ list, limit = 12 }: { list: ReadonlyArray<Sentence>; limit?: number }) => {
  const [n, setN] = useState(limit)
  return <ul className="sources">{list.slice(0, n).map((s) => { const at = s.src[0], doc = at && now().docs.find((d) => d.id === at.doc); return <li key={s.text}>
    <Said text={s.text} />{at && doc ? <button className="link" onClick={() => desk.openSrc(at)}>{doc.name}{doc.pages.length > 1 ? `, page ${at.page + 1}` : ""}</button> : <span className="dim">{s.by === "you" ? "added by you, no source in a file" : s.by === "file" ? "rule" : "matched spelling"}</span>}{at && s.by === "you" && <span className="dim">added by you from these words</span>}</li> })}
    {list.length > n && <li><button className="link" onClick={() => setN(n + 50)}>Show more ({list.length - n} left)</button></li>}</ul>
}
export const Result = ({ a, compact }: { a: Answered; compact?: boolean }) => {
  const [n, setN] = useState(compact ? 12 : 40)
  return <div className="result">
    {(([before, figure, after]) => <p className="reply">{before}<b>{figure}</b>{after}</p>)(a.failed ? ["", a.headline, ""] as const : reply(a.query, a.headline, a.things.length))}
    {a.detail.map((d) => <p key={d} className="dim">{d}</p>)}
    {a.things.length > 0 && <div className="things">{a.things.slice(0, n).map((t) => <button key={t.name} className="chip" title={t.from.length ? `Named in ${t.from.map(readable).join(", ")}` : "Show everything about it"} onClick={() => window.dispatchEvent(new CustomEvent("lookup", { detail: t.name }))}>{label(t.name)}</button>)}{a.things.length > n && <button className="link" onClick={() => setN(n + 200)}>{a.things.length - n} more</button>}</div>}
    <details><summary>How I got this</summary>
      {a.ace.map((q) => <p key={q}><span className="dim">The question in ACE: </span><code>{q}</code></p>)}
      {a.steps.map((q) => <p key={q} className="dim">{q}</p>)}
      <p className="dim">{a.sources.length} {a.sources.length === 1 ? " fact supports" : " facts support"} this answer. <Strict /></p><Sources list={a.sources} />
    </details></div>
}
export const SideBySide = ({ s }: { s: Side }) => <div className="result"><p className="headline small">{s.title}</p>
  <div className="scroll"><table className="plain"><thead>{s.head.some(Boolean) && <tr>{s.head.map((h, i) => <th key={i}>{h}</th>)}</tr>}</thead><tbody>{s.rows.map((r) => <tr key={r[0]}>{r.map((c, i) => i ? <td key={i}>{c}</td> : <th key={i}>{c}</th>)}</tr>)}</tbody></table></div>
  <details><summary>{s.sources.length} facts behind this</summary><Strict /><Sources list={s.sources} /></details></div>

const sentences = (proof: ReadonlyArray<number>) => [...new Set(proof)].map((i) => now().project.sentences[i]).filter((x): x is Sentence => !!x)
/** Where one number comes from: a link to the file when there is one source, the list when there are more. */
const From = ({ l }: { l: Line }) => {
  const list = sentences(l.proof), at = list.find((s) => s.src[0])?.src[0], doc = at && now().docs.find((d) => d.id === at.doc)
  if (!list.length) return <span className="dim">{l.figure === "none" ? "you said there are none" : ""}</span>
  if ((l.count ?? 1) <= 1 && at && doc) return <button className="link" onClick={() => desk.openSrc(at)}>{doc.name}{doc.pages.length > 1 ? `, page ${at.page + 1}` : ""}</button>
  return <details><summary>{list.length} facts</summary><Sources list={list} limit={8} /></details>
}
/** An area worked out in code from facts. Each line says where its number comes from. */
export const WorkedOut = ({ w }: { w: Worked }) => <div className="result">
  <p className="reply"><b>{w.title}</b></p>{w.also.length > 0 && <p className="dim">That is {w.also.join(" or ")}.</p>}
  <p className="dim">{w.how} Worked out from your facts, not read from a file.</p>
  <div className="scroll"><table className="plain"><tbody>{w.lines.map((l) => <tr key={l.label}><th>{l.label}</th><td>{l.figure}</td><td><From l={l} /></td></tr>)}{w.result && <tr><th>{w.result.label}</th><td><b>{w.result.figure}</b></td><td /></tr>}</tbody></table></div>
  {w.notes.map((n) => <p key={n} className="note">{n}</p>)}</div>
