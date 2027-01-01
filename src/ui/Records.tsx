import { useMemo, useState } from "react"
import { plural, readable } from "../core/ace.ts"
import type { TypeInfo } from "../core/query.ts"
import { mainTypes } from "../core/suggest.ts"
import type { By, Sentence, Triple } from "../core/types.ts"
import { desk, useDesk } from "../desk.ts"
import { value } from "../core/english.ts"
import { FactForm } from "./FileView.tsx"
import { Said, Strict } from "./Said.tsx"

export const howMade: Record<By, string> = { layout: "read from the file", model: "read by AI, accepted by you", you: "added by you", file: "from an ACE file" }
const how = (s: Sentence) => s.by === "file" && !s.src.length ? "worked out from a rule" : howMade[s.by]
const show = value
const title = (s: string) => s[0]!.toUpperCase() + s.slice(1)

const Card = ({ thing, facts, sentences, names }: { thing: string; facts: ReadonlyArray<Triple>; sentences: ReadonlyArray<Sentence>; names: ReadonlyMap<string, string> }) => {
  const [adding, setAdding] = useState(false), [every, setEvery] = useState(false)
  const kinds = [...new Set(facts.filter((f) => f[1] === "type").map((f) => f[2]))], is = [...new Set(facts.filter((f) => f[1] === "quality").map((f) => f[2]))], props = new Map<string, Map<string, Triple>>()
  for (const f of facts) if (f[1] !== "type" && f[1] !== "quality") props.set(f[1], (props.get(f[1]) ?? new Map<string, Triple>()).set(f[2], f))
  const mine = [...new Set(facts.flatMap((f) => f[3]))].map((i) => sentences[i]).filter((s): s is Sentence => !!s), made = [...new Set(mine.map(how))].sort((a, b) => Number(/rule/.test(a)) - Number(/rule/.test(b))), at = mine.flatMap((s) => s.src), files = [...new Map(at.map((s) => [s.doc, s])).values()]
  return <li className="record"><b>{readable(thing)}</b><span className="dim">{[...kinds, ...is].map(readable).join(", ")}</span>
    <dl>{[...props].slice(0, every ? undefined : 8).map(([p, values]) => <div key={p}><dt>{title(readable(p))}</dt><dd>{[...values].map(([v, f], i) => { const s = f[3].flatMap((k) => sentences[k]?.src ?? [])[0]; return <span key={v}>{i > 0 && ", "}{s ? <button className="link" title="Show where this is in the file" onClick={() => desk.openSrc(s)}>{show(v)}</button> : show(v)}</span> })}</dd></div>)}</dl>{props.size > 8 && !every && <button className="link" onClick={() => setEvery(true)}>{props.size - 8} more</button>}
    <p className="dim">{title(made.join("; ") || "worked out from a rule")}{files.length > 0 && <> in {files.slice(0, 3).map((s, i) => <span key={s.doc}>{i > 0 && ", "}<button className="link" onClick={() => desk.openSrc(s)}>{names.get(s.doc) ?? "a file"}</button></span>)}{files.length > 3 && ` and ${files.length - 3} more`}</>}</p>
    <details><summary>Change or see the sentences</summary><Strict /><ul className="ace">{mine.map((s) => <li key={s.text}><Said text={s.text} /><button className="link" onClick={() => void desk.removeText(s.text)}>Remove</button></li>)}</ul>
      {adding ? <FactForm thing={readable(thing)} value="" /> : <button onClick={() => setAdding(true)}>Add a fact</button>}</details></li>
}

/** Every record as a card, sorted into groups by any field found in the data. */
export const Records = () => {
  const { ctx: { v }, project, docs } = useDesk(), [kind, setKind] = useState(""), [by, setBy] = useState(""), [find, setFind] = useState(""), [n, setN] = useState(40)
  const kinds = useMemo(() => { const main = mainTypes(v), rest = [...v.types.values()].filter((t) => !main.includes(t) && !v.rel.has(t.name)); return [...main, ...rest] }, [v]), t: TypeInfo | undefined = v.types.get(kind) ?? kinds[0], names = useMemo(() => new Map(docs.map((d) => [d.id, d.name])), [docs])
  const fields = t ? [...t.props.values()].filter((p) => p.kind !== "text" && p.values.size > 0).sort((a, b) => b.things - a.things) : [], chosen = by === "file" || by === "made" || (by === "quality" && t?.qualities.size) || t?.props.has(by.slice(2)) ? by : ""
  const groups = useMemo(() => {
    if (!t) return []
    const q = find.trim().toLowerCase(), out = new Map<string, Array<string>>(), prop = chosen.startsWith("p:") ? t.props.get(chosen.slice(2)) : undefined
    for (const x of t.things) {
      const facts = v.byThing.get(x) ?? []
      if (q && !readable(x).toLowerCase().includes(q) && !facts.some((f) => show(f[2]).toLowerCase().includes(q))) continue
      const from = () => facts.flatMap((f) => f[3]).map((i) => project.sentences[i]).filter((s): s is Sentence => !!s)
      const keys = !chosen ? [""] : chosen === "file" ? from().flatMap((s) => s.src.map((y) => names.get(y.doc) ?? "")) : chosen === "made" ? from().map((s) => title(how(s))) : chosen === "quality" ? facts.filter((f) => f[1] === "quality").map((f) => title(readable(f[2]))) : facts.filter((f) => f[1] === prop?.name).map((f) => prop?.kind === "date" ? f[2].slice(1, 5) : show(f[2]))
      for (const k of new Set(keys.length ? keys : ["Not known"])) out.set(k, [...(out.get(k) ?? []), x])
    }
    return [...out].sort(([a, x], [b, y]) => Number(a === "Not known") - Number(b === "Not known") || (prop?.kind === "date" || prop?.kind === "num" ? a.localeCompare(b, undefined, { numeric: true }) : y.length - x.length || a.localeCompare(b)))
  }, [t, v, chosen, find, project, names])
  if (!t) return <p className="empty">No facts yet. Add a file, or open one and tag a region.</p>
  const cards = (xs: ReadonlyArray<string>) => <><ul className="records">{xs.slice(0, n).map((x) => <Card key={x} thing={x} facts={v.byThing.get(x) ?? []} sentences={project.sentences} names={names} />)}</ul>{xs.length > n && <button onClick={() => setN(n + 100)}>Show more ({xs.length - n} left)</button>}</>
  return <div><div className="row controls"><label>Show<select name="kind-of-record" value={t.name} onChange={(e) => { setKind(e.target.value); setBy(""); setN(40) }}>{kinds.map((x) => <option key={x.name} value={x.name}>{readable(plural(x.name))} ({x.things.size})</option>)}</select></label>
    <label>Group by<select name="group-by" value={chosen} onChange={(e) => { setBy(e.target.value); setN(40) }}><option value="">Nothing</option>{fields.map((p) => <option key={p.name} value={`p:${p.name}`}>{title(readable(p.name))}{p.kind === "date" ? " (year)" : ""}</option>)}{t.qualities.size > 0 && <option value="quality">What they are</option>}<option value="file">File</option><option value="made">How it was added</option></select></label>
    <label>Find<input name="find-record" value={find} onChange={(e) => { setFind(e.target.value); setN(40) }} placeholder="name, number, date" /></label></div>
    {!groups.length ? <p className="empty">Nothing matches.</p> : chosen ? groups.map(([k, xs], i) => <details key={`${t.name} ${chosen} ${k}`} className="group" open={i === 0 || groups.length <= 3}><summary>{k} <span className="dim">{xs.length}</span></summary>{cards(xs)}</details>) : cards(groups[0]![1])}</div>
}
