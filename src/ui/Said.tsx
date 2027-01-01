import { plain } from "../core/english.ts"
import { desk, useDesk } from "../desk.ts"

/** A stored sentence in plain English, or exactly as the reasoner has it. */
export const Said = ({ text }: { text: string }) => useDesk().ace ? <code>{text}</code> : <span className="said" title={text}>{plain(text)}</span>
export const Strict = () => { const { ace } = useDesk(); return <button type="button" className="link strict" aria-pressed={ace} onClick={() => desk.strict(!ace)}>{ace ? "Show plain English" : "Show the strict ACE sentences"}</button> }
