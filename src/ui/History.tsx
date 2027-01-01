import MiniSearch from "minisearch"
import { useMemo, useState } from "react"
import { desk, useDesk } from "../desk.ts"

const day = (at: number) => { const d = new Date(at), t = new Date(), same = (x: Date) => x.toDateString() === d.toDateString(); if (same(t)) return `Today, ${d.toLocaleTimeString([], { hour: "numeric", minute: "2-digit" })}`; t.setDate(t.getDate() - 1); return same(t) ? "Yesterday" : d.toLocaleDateString([], { day: "numeric", month: "long", year: "numeric" }) }
/** Earlier chats and searches, kept only in this browser. */
export const History = ({ done }: { done?: () => void }) => {
  const { past } = useDesk(), [find, setFind] = useState(""), [kind, setKind] = useState<"chats" | "searches">("chats"), [sure, setSure] = useState(false)
  const index = useMemo(() => { const i = new MiniSearch({ fields: ["title", "text"], searchOptions: { prefix: true, fuzzy: 0.2, combineWith: "AND", boost: { title: 2 } } }); i.addAll([...past.chats, ...past.searches.map((s) => ({ id: `search:${s.text}`, title: s.text, text: "" }))]); return i }, [past])
  const hits = find.trim() ? new Set(index.search(find).map((h) => h.id as string)) : undefined, chats = past.chats.filter((c) => !hits || hits.has(c.id)), searches = past.searches.filter((s) => !hits || hits.has(`search:${s.text}`))
  const tell = (name: string, detail?: string) => { window.dispatchEvent(new CustomEvent(name, { detail })); done?.() }
  return <aside className="history" aria-label="History"><button className="primary" onClick={() => tell("new-chat")}>New chat</button>
    <input name="find-in-history" value={find} onChange={(e) => setFind(e.target.value)} placeholder="Search your history" aria-label="Search your history" />
    <div className="tabs" role="tablist"><button role="tab" aria-selected={kind === "chats"} onClick={() => setKind("chats")}>Chats ({chats.length})</button><button role="tab" aria-selected={kind === "searches"} onClick={() => setKind("searches")}>Searches ({searches.length})</button></div>
    {kind === "chats" ? <ul>{chats.map((c) => <li key={c.id}><button onClick={() => tell("open-chat", c.id)}><b>{c.title}</b><span>{day(c.at)}</span></button><button className="x" aria-label={`Delete the chat ${c.title}`} onClick={() => desk.dropChat(c.id)}>✕</button></li>)}</ul>
      : <ul>{searches.map((s) => <li key={s.text}><button onClick={() => { window.dispatchEvent(new CustomEvent("search-again", { detail: s })); done?.() }}><b>{s.text}</b><span>{day(s.at)}</span></button><button className="x" aria-label={`Delete the search ${s.text}`} onClick={() => desk.dropSearch(s.text)}>✕</button></li>)}</ul>}
    {!(kind === "chats" ? chats : searches).length && <p className="dim">{find ? "Nothing matches." : kind === "chats" ? "Your chats will be listed here." : "Your searches will be listed here."}</p>}
    {past.chats.length + past.searches.length > 0 && (sure ? <p>Delete all chats and searches? <button className="link" onClick={() => { desk.clearPast(); setSure(false); tell("new-chat") }}>Yes, delete</button> <button className="link" onClick={() => setSure(false)}>No</button></p> : <button className="link" onClick={() => setSure(true)}>Clear history</button>)}
    <p className="dim">Kept only in this browser.</p></aside>
}
