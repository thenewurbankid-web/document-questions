import { useEffect, useState } from "react"
import { createRoot } from "react-dom/client"
import { desk, useDesk, type View } from "./desk.ts"
import { Chat } from "./ui/Chat.tsx"
import { FileView, Names } from "./ui/FileView.tsx"
import { Doubts, Facts, FilesPane, TableView } from "./ui/Panels.tsx"
import { Suggested } from "./ui/Suggested.tsx"
import { Search } from "./ui/Search.tsx"
import "./style.css"

const App = () => {
  const { view, project, busy, open, suggested } = useDesk(), [chat, setChat] = useState(true)
  useEffect(() => { void desk.start() }, [])
  const tabs: Array<[View, string]> = [["search", "Search"], ["file", "File"], ["facts", "Facts"], ["table", "Table"], ["suggested", `Suggestions${suggested.length ? ` (${suggested.length})` : ""}`], ["doubts", `Doubts${project.doubts.length ? ` (${project.doubts.length})` : ""}`]]
  return <div className={`app${chat ? "" : " nochat"}`}><FilesPane />
    <main><nav className="tabs" role="tablist">{tabs.map(([k, l]) => <button key={k} role="tab" aria-selected={view === k} disabled={k === "file" && !open} onClick={() => desk.show(k)}>{l}</button>)}<span className="busy" role="status">{busy && `${busy}…`}</span><button onClick={() => setChat(!chat)}>{chat ? "Hide chat" : "Show chat"}</button></nav>
      <section className="view">{view === "search" ? <Search /> : view === "file" ? <FileView /> : view === "facts" ? <Facts /> : view === "table" ? <TableView /> : view === "suggested" ? <Suggested /> : <Doubts />}</section></main>
    <Chat /><Names /></div>
}
createRoot(document.getElementById("root")!).render(<App />)
