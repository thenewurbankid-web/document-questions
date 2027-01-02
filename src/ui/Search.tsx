import { useCombobox } from "downshift"
import { useEffect, useMemo, useState } from "react"
import { type Field, QueryBuilder, type RuleGroupType } from "react-querybuilder"
import "react-querybuilder/dist/query-builder.css"
import { plural, readable } from "../core/ace.ts"
import { hear, withStanding } from "../core/flows.ts"
import type { Option } from "../core/fuzzy.ts"
import { all, type Group, mainUnit, plan, type Query, understood, type Vocab, type Want } from "../core/query.ts"
import { follow, mainTypes, nextFilters } from "../core/suggest.ts"
import { answer, type Answered, desk, useDesk } from "../desk.ts"
import { Result } from "./Answer.tsx"

const ops = { name: [["=", "is"], ["!=", "is not"], ["other", "is not only"], ["contains", "contains"], ["has", "is known"], ["lacks", "is missing"]], num: [["=", "equals"], [">", "more than"], ["<", "less than"], [">=", "at least"], ["<=", "at most"], ["between", "between"], ["has", "is known"], ["lacks", "is missing"]], date: [["=", "is"], [">", "after"], ["<", "before"], ["between", "between"], ["has", "is known"], ["lacks", "is missing"]], text: [["contains", "contains"], ["has", "is known"], ["lacks", "is missing"]], quality: [["=", "is"], ["!=", "is not"]] } as const
const fieldsOf = (v: Vocab, base: string): Array<Field> => {
  const t = v.types.get(base); if (!t) return []
  const mk = (l: ReadonlyArray<readonly [string, string]>) => l.map(([name, label]) => ({ name, value: name, label }))
  return [...(t.qualities.size ? [{ name: "quality", value: "quality", label: "is", operators: mk(ops.quality), valueEditorType: "select" as const, values: [...t.qualities.keys()].map((q) => ({ name: q, label: q })) }] : []),
    ...[...t.props.values()].sort((a, b) => b.things - a.things).map((p): Field => ({ name: p.name, value: p.name, label: readable(p.name) + (p.kind === "num" && mainUnit(p) ? ` (${mainUnit(p)})` : ""), operators: mk(ops[p.kind]), inputType: p.kind === "date" ? "date" : p.kind === "num" ? "number" : "text",
      ...(p.kind === "name" ? { valueEditorType: (op: string) => op === "contains" ? "text" as const : "select" as const, values: [...p.values].sort((a, b) => b[1] - a[1]).map(([x, n]) => ({ name: x, label: `${readable(x)} (${n})` })), defaultValue: [...p.values].sort((a, b) => b[1] - a[1])[0]?.[0] } : {}) }))]
}
type Template = "exact" | "similar" | "gaps"
const wants: Array<[Want, string]> = [["count", "Count"], ["list", "List"], ["sum", "Add up"], ["average", "Average"], ["max", "Largest"], ["min", "Smallest"]]

export const Search = () => {
  const { ctx, standing, past } = useDesk(), { v } = ctx, mains = useMemo(() => mainTypes(v), [v])
  const [template, setTemplate] = useState<Template>("exact"), [q, setQ] = useState<Query>(), [res, setRes] = useState<Answered>(), [note, setNote] = useState<{ lines: ReadonlyArray<string>; options?: ReadonlyArray<Option>; key?: string; text?: string }>(), [text, setText] = useState("")
  const first = mains[0]?.name, query: Query | undefined = q && (v.types.has(q.via ?? q.find)) ? q : first ? { find: first, want: "count", where: all() } : undefined
  const full = useMemo(() => query && withStanding({ ...query, similar: template === "similar" }, ctx), [q, first, template, ctx])
  useEffect(() => { let live = true; if (full && template !== "gaps") void answer(full).then((a) => { if (live) setRes(a) }); return () => { live = false } }, [full, template])
  const items = useMemo(() => {
    const f = query && !text.trim() ? follow(v, query) : [], s = ctx.suggest(text, 5 - Math.min(2, f.length)).map((x) => ({ text: x.text, query: x.query }))
    return [...f.slice(0, 2), ...s]
  }, [text, q, ctx])
  const take = (x: Query, text?: string) => { desk.searched({ text: text ?? understood(x), query: x }); setQ(x); setNote(undefined); setTemplate((t) => t === "gaps" ? "exact" : t) }
  const enter = (t: string) => {
    const h = hear(t, ctx)
    if (h.kind === "flow" && h.slots["find"]) { const s = h.slots; take({ ...s["find"], want: h.flow === "total" ? s["want"] : h.flow, ...(s["of"] ? { of: s["of"].of } : {}), where: all(...(s["rules"] ?? [])) }, t); if (s["notes"]?.length) setNote({ lines: s["notes"] }) }
    else if (h.kind === "flow" && h.flow === "lookup") window.dispatchEvent(new CustomEvent("lookup", { detail: h.slots["thing"] }))
    else if (h.kind === "flow" && h.flow === "gaps") setTemplate("gaps")
    else if (h.kind === "keep") { if (query) take({ ...query, where: { ...query.where, rules: [...query.where.rules, ...h.rules] } }) }
    else if (h.kind === "clarify") setNote({ lines: [h.ask], options: h.options, key: h.key, text: t })
    else if (h.kind === "none") setNote({ lines: [h.why, ...(h.close.length ? ["These are close to it:"] : [])], options: h.close.map((c) => ({ label: c.text, value: c.query })) })
    else setNote({ lines: ["Use the chat for that."] })
  }
  useEffect(() => { const s = handed.query; if (s) { handed.query = undefined; take(s) } }, [])
  // Do not open a phone's keyboard before the box is touched.
  useEffect(() => { if (matchMedia("(max-width: 900px), (pointer: coarse)").matches) setTimeout(() => (document.activeElement as HTMLElement | null)?.blur(), 0) }, [])
  const [hot, setHot] = useState(-1), go = () => { const x = items[hot], t = text.trim(); setText(""); setHot(-1); if (x) take(x.query); else if (t) enter(t) }
  const box = useCombobox({ items, inputValue: text, isOpen: true, itemToString: (x) => x?.text ?? "", selectedItem: null, highlightedIndex: hot, onHighlightedIndexChange: (c) => setHot(c.highlightedIndex ?? -1), onSelectedItemChange: (c) => { if (c.selectedItem) { take(c.selectedItem.query); setText(""); setHot(-1) } } })
  if (!query || !full) return <p className="empty">No records yet.</p>
  const base = query.via ?? query.find, t = v.types.get(base)!, fields = fieldsOf(v, base)
  const subjects = mains.flatMap((m) => [{ k: m.name, label: readable(plural(m.name)) }, ...[...m.props.values()].filter((p) => p.kind === "name" && p.values.size > 1).map((p) => ({ k: `${p.name}@${m.name}`, label: `${readable(plural(p.name))} in ${readable(plural(m.name))}` }))])
  const nums = [...new Set([...(v.types.get(query.find)?.props.values() ?? []), ...t.props.values()].filter((p) => p.kind === "num").map((p) => p.name))]
  const nexts = nextFilters(v, full, res?.records ?? [], 8)
  const setWant = (want: Want) => take({ ...query, want, ...(want === "count" || want === "list" ? { of: undefined } : { of: query.of ?? nums[0] }) } as Query)
  return <div className="search">
    <div className="bar"><input {...box.getInputProps({ placeholder: "Search or ask", onChange: (e) => { setText(e.currentTarget.value); setHot(-1) }, onKeyDown: (e) => { if (e.key === "Enter") { e.preventDefault(); (e.nativeEvent as any).preventDownshiftDefault = true; go() } } })} aria-label="Search" /><button onClick={go}>Ask</button></div>
    <ul className="suggest" {...box.getMenuProps({ "aria-label": "Suggested questions" })}>{items.map((x, i) => <li key={x.text + i} className={box.highlightedIndex === i ? "hot" : ""} {...box.getItemProps({ item: x, index: i })}>{x.text}</li>)}</ul>
    {!text && past.searches.length > 0 && <details className="recent"><summary>Recent searches</summary><ul>{past.searches.slice(0, 8).map((s) => <li key={s.text}><button className="link" onClick={() => s.query ? take(s.query, s.text) : window.dispatchEvent(new CustomEvent("search-again", { detail: s }))}>{s.text}</button></li>)}</ul><button className="link" onClick={() => desk.show("chat")}>All past searches and chats</button></details>}
    {note && <div className="note">{note.lines.map((l) => <p key={l}>{l}</p>)}{note.options && <div className="options">{note.options.map((o) => <button key={o.label} onClick={() => { if (typeof o.value === "object") take(o.value as Query); else if (note.key === "lookup") window.dispatchEvent(new CustomEvent("lookup", { detail: o.value })); else { desk.remember(note.key!, String(o.value)); setNote(undefined); setTimeout(() => enter(note.text!), 0) } }}>{o.label}</button>)}</div>}</div>}
    <div className="tabs small" role="tablist">{([["exact", "Exact count", "Values must match exactly"], ["similar", "Find similar", "Close spellings match too"], ["gaps", "Find gaps", "What is missing"]] as const).map(([k, l, h]) => <button key={k} role="tab" aria-selected={template === k} title={h} onClick={() => setTemplate(k)}>{l}</button>)}</div>
    {template === "gaps" ? <Gaps v={v} open={(x) => { setTemplate("exact"); take(x) }} /> : <>
      <details className="filters"><summary>Filters{query.where.rules.length > 0 && ` (${query.where.rules.length})`}</summary>
      <div className="row"><select aria-label="What to do" value={query.want} onChange={(e) => setWant(e.target.value as Want)}>{wants.filter(([w]) => nums.length || w === "count" || w === "list").map(([w, l]) => <option key={w} value={w}>{l}</option>)}</select>
        {query.of && <select aria-label="Which number" value={query.of} onChange={(e) => take({ ...query, of: e.target.value })}>{nums.map((n) => <option key={n} value={n}>{readable(n)}</option>)}</select>}{query.of && <span>of the</span>}
        <select aria-label="Of what" value={query.via ? `${query.find}@${query.via}` : query.find} onChange={(e) => { const [find, via] = e.target.value.split("@") as [string, string?], same = (via ?? find) === base; take({ find, ...(via ? { via } : {}), want: query.of && !same ? "count" : query.want, ...(query.of && same ? { of: query.of } : {}), where: same ? query.where : all() }) }}>{subjects.map((s) => <option key={s.k} value={s.k}>{s.label}</option>)}</select></div>
      <QueryBuilder fields={fields} query={query.where as unknown as RuleGroupType} onQueryChange={(g) => { if (JSON.stringify(strip(g as unknown as Group)) !== JSON.stringify(strip(query.where))) setQ({ ...query, where: g as unknown as Group }) }} showNotToggle addRuleToNewGroups translations={{ addRule: { label: "Add filter" }, addGroup: { label: "Add group" }, removeRule: { label: "✕", title: "Remove filter" }, removeGroup: { label: "✕", title: "Remove group" }, notToggle: { label: "None of these" } }} combinators={[{ name: "and", value: "and", label: "all of" }, { name: "or", value: "or", label: "any of" }]} />
      </details>
      <div className="card"><p className="dim">You are looking at {understood(full)}. I {plan(full, v).join(", then ")}.</p>{res && <Result key={JSON.stringify(res.query)} a={res} compact />}</div>
      {nexts.length > 0 && <div className="chips"><span className="dim">Narrow to</span>{nexts.map((n) => <button key={n.label} className="chip" onClick={() => take({ ...query, where: { ...query.where, combinator: query.where.rules.length ? query.where.combinator : "and", rules: [...query.where.rules, n.rule] } })}>{n.label} <span>{n.n}</span></button>)}</div>}
      {standing.length > 0 && <p className="dim">The filters you asked to keep, shown in the chat, apply here too.</p>}</>}
  </div>
}
/** A past search to open with. */
export const handed: { query?: Query | undefined } = {}
const strip = (g: Group): unknown => [g.combinator, !!g.not, g.rules.map((r) => "rules" in r ? strip(r) : [r.field, r.operator, r.value])]
const Gaps = ({ v, open }: { v: Vocab; open: (q: Query) => void }) => <div className="scroll"><table className="plain gaps"><thead><tr><th>Records</th><th>Missing</th><th>How many</th></tr></thead><tbody>{mainTypes(v).flatMap((t) => [...t.props.values()].filter((p) => p.things < t.things.size && p.things > t.things.size * 0.2).map((p) => <tr key={t.name + p.name}><td>{readable(plural(t.name))}</td><td>{readable(p.name)}</td><td><button className="link" onClick={() => open({ find: t.name, want: "list", where: all({ field: p.name, operator: "lacks", value: "" }) })}>{t.things.size - p.things} of {t.things.size}</button></td></tr>))}</tbody></table></div>
