import { useMemo } from "react"
import { plural, readable } from "../core/ace.ts"
import { hear } from "../core/flows.ts"
import { useDesk } from "../desk.ts"

/** Something the chat needs before it can answer, and the question it goes back to afterwards. */
export interface Need { readonly text: string; /** What to mark, such as "road", and the figure that is missing, such as "area". */ readonly kind?: string; readonly prop?: string; /** Every record needs its own figure, so one typed number can't settle it. */ readonly each?: boolean; /** The question goes on from the answer before it. */ readonly linked?: boolean }
/** Stands under an opened file until the person has marked enough. */
export const Waiting = ({ need, off, done }: { need: Need; off: boolean; done: () => void }) => {
  const { ctx } = useDesk(), info = need.kind ? ctx.v.types.get(need.kind) : undefined, n = need.each && need.prop ? [...(info?.props.values() ?? [])].find((p) => p.name === need.prop || p.name.endsWith(`-${need.prop}`))?.things ?? 0 : info?.things.size ?? 0, ready = useMemo(() => { const h = hear(need.text, ctx, true); return h.kind === "flow" && /^(count|list|total|group|lookup)$/.test(h.flow) }, [ctx, need.text]), what = need.kind ? readable(n === 1 ? need.kind : plural(need.kind)) : ""
  return <div className="note"><p>{need.kind ? n ? `I have ${n} ${what}${need.each && need.prop ? ` with a ${readable(need.prop)}` : ""} so far. Mark more, or let me answer with ${n === 1 ? "this one" : "these"}.` : `I'm waiting for the first ${readable(need.kind)}${need.each && need.prop ? ` with its ${readable(need.prop)}` : ""}.` : "When you have marked it, I can answer your question."}</p>
    {(!need.kind || n > 0) && <button className="primary" disabled={off} onClick={done}>Answer "{need.text}"</button>}{need.kind && n > 0 && !ready && !need.linked && <p className="dim">{`The ${readable(need.prop ?? "figure")} is still missing. Add it to ${n === 1 ? "the tag" : "the tags"} under "Facts about it".`}</p>}</div>
}
