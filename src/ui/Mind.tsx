import { readable } from "../core/ace.ts"
import { type Before } from "../core/follow.ts"
import { choices, filter, isGroup, meaning } from "../core/mind.ts"
import type { Query, Rule } from "../core/query.ts"
import { desk, useDesk } from "../desk.ts"

/** What the chat understands so far. Changing a line asks the last question again. */
export const Mind = ({ before, unsure, off, again, forget }: { before: Before | undefined; unsure: ReadonlyArray<string>; off: boolean; again: (q: Query, said: string) => void; forget: () => void }) => {
  const { ctx, standing, memory } = useDesk(), { asking, those } = meaning(before), q = before?.query, rules = (q?.where.rules ?? []) as ReadonlyArray<Rule>, t = q && ctx.v.types.get(q.via ?? q.find), known = choices(memory)
  const isStanding = (r: Rule) => standing.some((s) => s.field === r.field && s.value === r.value && s.operator === r.operator)
  const put = (i: number, r: Rule | undefined, said: string) => again({ ...q!, where: { ...q!.where, rules: rules.flatMap((x, k) => k === i ? r ? [r] : [] : [x]) } }, said)
  return <section className="mind" aria-label="What I understand"><h3>What I understand</h3>
    {!asking && !unsure.length && !standing.length && <p className="dim">Nothing yet. Ask something, and this shows how I read it.</p>}
    {asking && <p>{asking}</p>}{those && <p>{those}</p>}
    {before && before.things.length > 1 && before.things.length <= 8 && <p className="dim">{before.things.map(readable).join(", ")}</p>}
    {rules.some((r) => !isStanding(r)) && <><h4>Only these count</h4><ul>{rules.map((r, i) => isStanding(r) || !filter(r) ? null : <li key={i}>
      {!isGroup(r) && r.field === "quality" ? <select disabled={off} aria-label="Change this" value={r.operator} onChange={(e) => put(i, { ...r, operator: e.target.value }, `Change it to: ${filter({ ...r, operator: e.target.value })}`)}><option value="=">Are {readable(String(r.value))}</option><option value="!=">Are not {readable(String(r.value))}</option></select>
        : !isGroup(r) && r.operator === "=" && t?.props.get(r.field)?.kind === "name" ? <label>{readable(r.field)}<select disabled={off} value={String(r.value)} onChange={(e) => put(i, { ...r, value: e.target.value }, `Change the ${readable(r.field)} to ${readable(e.target.value)}`)}>{[...t.props.get(r.field)!.values.keys()].sort().map((x) => <option key={x} value={x}>{readable(x)}</option>)}</select></label>
        : <span>{filter(r)}</span>}
      <button className="drop" disabled={off} aria-label={`Leave out: ${filter(r)}`} title="Leave this out" onClick={() => put(i, undefined, `Leave out: ${filter(r)}`)}>✕</button></li>)}</ul></>}
    {standing.length > 0 && <><h4>For every question</h4><ul>{standing.map((r, i) => <li key={i}><span>{filter(r)}</span><button className="drop" aria-label={`Stop using: ${filter(r)}`} title="Stop using this" onClick={() => desk.standing(standing.filter((_, k) => k !== i))}>✕</button></li>)}</ul></>}
    {unsure.length > 0 && <><h4>Not sure about</h4><ul>{unsure.map((u) => <li key={u}><span>{u}</span></li>)}</ul></>}
    {known.length > 0 && <details><summary>What you told me earlier ({known.length})</summary><ul>{known.map((c) => <li key={c.key}><span>{c.text}</span><button className="drop" aria-label={`Forget: ${c.text}`} title="Forget this" onClick={() => desk.forgetOne(c.key)}>✕</button></li>)}</ul></details>}
    {before && <button className="link" disabled={off} onClick={forget}>Forget this and start a new subject</button>}
  </section>
}
