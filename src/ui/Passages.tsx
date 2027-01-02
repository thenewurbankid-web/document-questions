import { type Cited, type Passage, together } from "../core/sources.ts"
import { desk } from "../desk.ts"

const Where = ({ p }: { p: Passage }) => p.src ? <button className="link" onClick={() => desk.openSrc(p.src!)}>{p.name}{p.src.page > 0 && `, page ${p.src.page + 1}`}</button> : <span className="dim">{p.name}</span>
/** The start of a passage, moved along so that the words asked about are in view. */
const Snippet = ({ text, words }: { text: string; words: ReadonlyArray<string> }) => {
  const marks = words.filter((w) => w.length > 1).map((w) => w.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")), re = marks.length ? new RegExp(`(${marks.join("|")})`, "i") : null, at = re ? text.search(re) : -1, from = at > 140 ? text.indexOf(" ", at - 90) + 1 : 0, cut = text.slice(from, from + 320)
  return <p>{from > 0 && "… "}{(re ? cut.split(re) : [cut]).map((x, i) => i % 2 ? <mark key={i}>{x}</mark> : x)}{from + 320 < text.length && " …"}</p>
}
const More = ({ text, list }: { text: string; list: ReadonlyArray<Passage> }) => list.length ? <details><summary>{text} {list.length} more {list.length === 1 ? "place" : "places"}</summary><div className="row">{list.map((p) => <Where key={p.id} p={p} />)}</div></details> : null
export const Passages = ({ list, words }: { list: ReadonlyArray<Passage>; words: ReadonlyArray<string> }) => <ul className="passages">{together(list).map(({ first: p, same, near }) => <li key={p.id}><Snippet text={p.text} words={words} />
  <div className="row"><Where p={p} />{p.src && <button className="link" onClick={() => desk.openSrc({ ...p.src!, tag: true })}>Tag this</button>}</div><More text="Also in" list={same} /><More text="Nearly the same, with other numbers, in" list={near} /></li>)}</ul>
export const Cites = ({ list }: { list: ReadonlyArray<Cited> }) => <>{list.map((c, i) => <p key={i}>{c.text} <span className="cite">(<Where p={c.from} />)</span></p>)}</>
