import { useEffect, useState } from "react"
import { createRoot } from "react-dom/client"
import { desk, useDesk, type View } from "./desk.ts"
import { Chat } from "./ui/Chat.tsx"
import { FileView, Names } from "./ui/FileView.tsx"
import { AddFiles, Doubts, Facts, FilesPane, TableView } from "./ui/Panels.tsx"
import { Suggested } from "./ui/Suggested.tsx"
import { History } from "./ui/History.tsx"
import { Search } from "./ui/Search.tsx"
import "./style.css"

/** Chrome's "Desktop site" setting lays a phone out like a wide screen with tiny letters. The one-column layout is used there as well. */
const phone = matchMedia("(pointer: coarse)").matches && Math.max(screen.width, screen.height) / Math.min(screen.width, screen.height) > 1.6
const widePhone = phone && screen.height > screen.width && innerWidth > 900
if (widePhone) {
  document.documentElement.classList.add("widePhone"); document.documentElement.style.fontSize = `${Math.round(15 * Math.min(2.5, innerWidth / screen.width))}px`
  const fit = (rules: CSSRuleList) => { for (const r of rules) if (r instanceof CSSMediaRule) r.media.mediaText = r.media.mediaText.replace(/(max-width: |width <= ?)(?:900|1150)px/, "$12000px").replace(/(min-width: |width >= ?)(?:901|1200)px/, "$12001px") }
  for (const s of document.styleSheets) if (!s.href || s.href.startsWith(location.origin)) fit(s.cssRules)
}

/** Two things are always in front: asking and files. Everything else is under More. */
const App = () => {
  const { view, project, busy, suggested, docs, edits, ctx, errors } = useDesk(), [more, setMore] = useState(false), [over, setOver] = useState(false)
  useEffect(() => { void desk.start() }, [])
  const empty = !docs.length && !edits.added.length, start = empty || (!!busy && !ctx.v.types.size)
  const extra: Array<[View, string, string, number]> = [["search", "Search", "Questions with filters", 0], ["table", "Table", "All records in rows", 0], ["facts", "Facts", "All records, grouped the way you like", 0], ["suggested", "Suggestions", "Facts waiting for your yes", suggested.length], ["doubts", "Doubts", "Things I am not sure about", project.doubts.length]]
  const at = extra.find(([k]) => k === view), waiting = suggested.length + project.doubts.length, go = (v: View) => { setMore(false); desk.show(v) }
  return <div className={`app${start ? " start" : ""}${view === "chat" && !start ? " chatting" : ""}${view === "ask" ? " asking" : ""}${view === "ask" || view === "files" ? " home" : ""}${over ? " over" : ""}`} onDragOver={(e) => { e.preventDefault(); setOver(true) }} onDragLeave={() => setOver(false)} onDrop={(e) => { e.preventDefault(); setOver(false); void desk.add([...e.dataTransfer.files]) }}>
    <header>
      <nav className="top"><button className="askTab" aria-current={view === "ask"} onClick={() => go("ask")}>Ask</button>
        <button className="filesTab" aria-current={view === "files" || view === "file"} onClick={() => go("files")}><span className="wide">Home</span><span className="small">Files{docs.length > 0 && ` (${docs.length})`}</span></button>
        <button aria-current={view === "chat"} onClick={() => go("chat")}>Chat</button>
        <button aria-current={!!at} aria-expanded={more} onClick={() => setMore(!more)}>{at ? at[1] : "More"} ▾{!at && waiting > 0 && <span className="badge" aria-label={`${waiting} to check`}>{waiting}</span>}</button></nav>
      {more && <><div className="shade" onClick={() => setMore(false)} /><ul className="moreList">{extra.map(([k, l, h, n]) => <li key={k}><button aria-current={view === k} onClick={() => go(k)}><b>{l}{n > 0 && ` (${n})`}</b><span>{h}</span></button></li>)}</ul></>}
      <p className="busy" role="status">{busy && `${busy}…`}</p>
      {errors.length > 0 && <div className="errors">{errors.map((e) => <p key={e} className="error">{e}</p>)}<button className="link" onClick={desk.dismiss}>Dismiss</button></div>}
    </header>
    {start && <section className="welcome">{busy === "Starting" ? <p className="dim">Opening…</p> : busy ? <><h1>Reading your files</h1><p>{busy}…</p><p className="dim">The first time can take a few minutes on a phone. Keep this page open.</p></>
      : <><h1>Ask questions about your files</h1><AddFiles /><p className="dim">PDF, pictures, Excel, CSV, Word, text, or a zip.<br />Your files stay on this device.</p></>}</section>}
    <main key={view}>{view === "search" ? <Search /> : view === "file" ? <FileView /> : view === "facts" ? <Facts /> : view === "table" ? <TableView /> : view === "suggested" ? <Suggested /> : view === "doubts" ? <Doubts /> : view === "chat" ? <History /> : <FilesPane />}</main>
    <Chat /><Names /></div>
}
createRoot(document.getElementById("root")!).render(<App />)
