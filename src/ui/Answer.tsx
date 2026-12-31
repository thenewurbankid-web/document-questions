import { useState } from "react"
import { readable } from "../core/ace.ts"
import { amount, fmt } from "../core/query.ts"
import type { Sentence } from "../core/types.ts"
import { type Answered, desk, now, type Side } from "../desk.ts"

const label = (x: string) => { const m = amount(x); return m ? fmt(m.n, m.u) : readable(x) }
export const Sources = ({ list, limit = 12 }: { list: ReadonlyArray<Sentence>; limit?: number }) => {
  const [n, setN] = useState(limit)
  return <ul className="sources">{list.slice(0, n).map((s) => { const at = s.src[0], doc = at && now().docs.find((d) => d.id === at.doc); return <li key={s.text}>
    <code>{s.text}</code>{at && doc ? <button className="link" onClick={() => desk.openSrc(at)}>{doc.name}{doc.pages.length > 1 ? `, page ${at.page + 1}` : ""}</button> : <span className="dim">{s.by === "you" ? "added by you, no source in a file" : s.by === "file" ? "rule" : "matched spelling"}</span>}{at && s.by === "you" && <span className="dim">added by you from these words</span>}</li> })}
    {list.length > n && <li><button className="link" onClick={() => setN(n + 50)}>Show more ({list.length - n} left)</button></li>}</ul>
}
export const Result = ({ a, compact }: { a: Answered; compact?: boolean }) => {
  const [n, setN] = useState(compact ? 12 : 40)
  return <div className="result">
    <p className="headline">{a.headline}</p>
    {a.detail.map((d) => <p key={d} className="dim">{d}</p>)}
    {a.things.length > 0 && <div className="things">{a.things.slice(0, n).map((t) => <button key={t.name} className="chip" title={t.from.length ? `Named in ${t.from.map(readable).join(", ")}` : "Show everything about it"} onClick={() => window.dispatchEvent(new CustomEvent("lookup", { detail: t.name }))}>{label(t.name)}</button>)}{a.things.length > n && <button className="link" onClick={() => setN(n + 200)}>{a.things.length - n} more</button>}</div>}
    <details><summary>How I got this</summary>
      {a.ace.map((q) => <p key={q}><span className="dim">Asked in ACE: </span><code>{q}</code></p>)}
      {a.steps.map((q) => <p key={q} className="dim">{q}</p>)}
      <p className="dim">{a.sources.length} sentences support this answer:</p><Sources list={a.sources} />
    </details></div>
}
export const SideBySide = ({ s }: { s: Side }) => <div className="result"><p className="headline small">{s.title}</p>
  <div className="scroll"><table className="plain"><thead>{s.head.some(Boolean) && <tr>{s.head.map((h, i) => <th key={i}>{h}</th>)}</tr>}</thead><tbody>{s.rows.map((r) => <tr key={r[0]}>{r.map((c, i) => i ? <td key={i}>{c}</td> : <th key={i}>{c}</th>)}</tr>)}</tbody></table></div>
  <details><summary>{s.sources.length} sentences behind this</summary><Sources list={s.sources} /></details></div>
