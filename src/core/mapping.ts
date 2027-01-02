import { noun, properName, reserved, singular } from "./ace.ts"
import { linesText, looseLines, pageText, type Text, wordJoiner, wordsIn } from "./text.ts"
import type { Cell, Doc, Doubt, Fact, Field, Guide, Page, Src, Table, Val } from "./types.ts"

export interface Mapped { readonly facts: Array<Fact>; readonly doubts: Array<Doubt>; readonly ignored: Array<Src>; readonly nameProps: Set<string>; readonly guide?: string }

const numberOf = (s: string) => { const n = s.replace(/[\s,]/g, ""); return /^-?(\d+\.?\d*|\.\d+)$/.test(n) ? Number(n) : null }
const months = "jan feb mar apr may jun jul aug sep oct nov dec".split(" ")
export const isoDate = (s: string): string | null => {
  const pad = (n: string | number) => String(n).padStart(2, "0")
  let m = /^(\d{4})[-/.](\d{1,2})[-/.](\d{1,2})/.exec(s.trim())
  if (m) return `${m[1]}-${pad(m[2]!)}-${pad(m[3]!)}`
  m = /^(\d{1,2})[-/. ](\d{1,2})[-/. ](\d{4})$/.exec(s.trim())
  if (m) return Number(m[2]) > 12 ? `${m[3]}-${pad(m[1]!)}-${pad(m[2]!)}` : `${m[3]}-${pad(m[2]!)}-${pad(m[1]!)}`
  m = /^(\d{1,2})[-\s]([A-Za-z]{3})[a-z]*[-,\s]+(\d{4})$/.exec(s.trim())
  if (m && months.includes(m[2]!.toLowerCase())) return `${m[3]}-${pad(months.indexOf(m[2]!.toLowerCase()) + 1)}-${pad(m[1]!)}`
  m = /^([A-Za-z]{3})[a-z]*\.?\s+(\d{1,2}),?\s+(\d{4})$/.exec(s.trim())
  if (m && months.includes(m[1]!.toLowerCase())) return `${m[3]}-${pad(months.indexOf(m[1]!.toLowerCase()) + 1)}-${pad(m[2]!)}`
  return null
}
const currency: Record<string, string> = { "₹": "INR", "$": "USD", "€": "EUR", "£": "GBP", "rs": "INR", "inr": "INR", "usd": "USD", "eur": "EUR", "gbp": "GBP" }
/** Reads "1,200.50", "₹ 500", "18%", "40 kg". */
/** People write one unit in many ways: sq ft, sq. ft., square feet, sft. */
const areaName = (s: string) => { const u = s.toLowerCase().replace(/[^a-z]/g, "").replace(/^square/, "sq"); return /^(sqft|sqfeet|sqfoot|sft)$/.test(u) ? "sqft" : /^(sqyd|sqyds|sqyard|sqyards|syd)$/.test(u) ? "sqyd" : /^(sqm|sqmt|sqmtr|sqmtrs|sqmetre|sqmetres|sqmeter|sqmeters)$/.test(u) ? "sqm" : undefined }
export const measure = (s: string): Val | null => {
  const m = /^\s*(₹|\$|€|£|Rs\.?|INR|USD|EUR|GBP)?\s*(-?[\d,]*\.?\d+)\s*(%|[A-Za-z][A-Za-z. ]{0,11})?\s*(?:\/-)?\s*$/i.exec(s)
  if (!m) return null
  const n = numberOf(m[2]!); if (n === null) return null
  const u = m[1] ? currency[m[1].toLowerCase().replace(".", "")] : m[3] === "%" ? "percent" : m[3] ? currency[m[3].toLowerCase()] ?? areaName(m[3]) ?? noun(m[3].replace(/\./g, "")) : undefined
  return u ? { k: "num", n, u } : { k: "num", n }
}

interface Row { page: number; cells: ReadonlyArray<Cell>; more: Array<{ page: number; cells: ReadonlyArray<Cell> }> }
const cellRaw = (p: Page, c: Cell | undefined) => linesText(p, c ?? null).s
const sameRow = (a: string, b: string) => a.replace(/\W/g, "") === b.replace(/\W/g, "")

/** Joins tables that carry on over pages, and rows that a page break cut in two. */
const stitch = (doc: Doc, isHeader?: (cells: Array<string>) => boolean) => {
  const out: Array<{ header: Array<string>; headerSrc: Array<Src>; rows: Array<Row> }> = []
  doc.pages.forEach((page, pn) => page.tables.forEach((t: Table) => {
    const texts = t.map((r) => r.map((c) => cellRaw(page, c)))
    const h = isHeader ? texts.findIndex(isHeader) : texts.findIndex((r) => r.filter(Boolean).length >= 2 && r.every((c) => numberOf(c) === null && !isoDate(c)))
    if (h < 0) return
    const src = t.slice(0, h + 1).map((r): Src => ({ doc: doc.id, page: pn, words: r.flatMap((c) => (c ?? []).flat()) }))
    const prev = out.at(-1)
    const cont = prev && prev.header.length === t[h]!.length && sameRow(prev.header.join(), texts[h]!.join())
    const rows = t.slice(h + 1).map((cells): Row => ({ page: pn, cells, more: [] }))
    if (cont && prev) {
      prev.headerSrc.push(...src)
      const first = rows[0], last = prev.rows.at(-1)
      if (first && last && !cellRaw(page, first.cells[0])) { last.more.push({ page: pn, cells: first.cells }); rows.shift() }
      prev.rows.push(...rows)
    } else out.push({ header: texts[h]!, headerSrc: src, rows })
  }))
  return out
}

const val = (f: Pick<Field, "kind" | "prefix" | "units" | "unitGroup" | "unit">, m: RegExpExecArray): Val | null => {
  const raw = (m[1] ?? m[0]).trim()
  if (!raw) return null
  if (f.kind === "name") return { k: "name", v: properName(raw, f.prefix) }
  if (f.kind === "text") return { k: "text", v: raw }
  if (f.kind === "date") { const d = isoDate(raw); return d ? { k: "text", v: d } : null }
  const n = numberOf(raw); if (n === null) return null
  const word = f.unitGroup ? (m[f.unitGroup] ?? "").toLowerCase().replace(/[^a-z]/g, "") : ""
  const u = f.unit ?? Object.entries(f.units ?? {}).find(([k]) => word.startsWith(k))?.[1]
  return u ? { k: "num", n, u } : { k: "num", n }
}

export const applyGuide = (doc: Doc, g: Guide): Mapped => {
  const facts: Array<Fact> = [], doubts: Array<Doubt> = [], ignored: Array<Src> = [], nameProps = new Set<string>()
  const heads = Object.entries(g.columns).map(([k, p]) => [k, new RegExp(p, "i")] as const)
  const tables = stitch(doc, (cells) => heads.every(([, re]) => cells.some((c) => re.test(c.replace(/\n/g, " ")))))
  const join = g.breaksWords ? wordJoiner(tables.flatMap((t) => t.rows.flatMap((r) => r.cells.map((c) => cellRaw(doc.pages[r.page]!, c))))) : () => " "
  let read = 0
  for (const t of tables) {
    ignored.push(...t.headerSrc)
    const col = Object.fromEntries(heads.map(([k, re]) => [k, t.header.findIndex((c) => re.test(c.replace(/\n/g, " ")))]))
    t.rows.forEach((row, rn) => {
      const parts = [{ page: row.page, cells: row.cells }, ...row.more]
      // A character position maps to a page and a word, so a cell cut by a page break still reads as one.
      const text = (c: string, keep: boolean) => {
        let s = ""; const at: Array<readonly [number, number]> = []
        for (const p of parts) {
          const x: Text = linesText(doc.pages[p.page]!, p.cells[col[c]!] ?? null, keep ? undefined : join)
          if (!x.s) continue
          if (s) { const gap = keep ? "\n" : join(s, x.s); s += gap; for (const _ of gap) at.push([p.page, x.at[0]!]) }
          s += x.s; for (const w of x.at) at.push([p.page, w])
        }
        return { s, at }
      }
      const cache = new Map<string, ReturnType<typeof text>>()
      const get = (c: string, keep = false) => { const k = c + keep; return cache.get(k) ?? (cache.set(k, text(c, keep)), cache.get(k)!) }
      const srcs = (at: ReadonlyArray<readonly [number, number]>): Array<Src> => [...new Set(at.map((a) => a[0]))].map((pg) => ({ doc: doc.id, page: pg, words: [...new Set(at.filter((a) => a[0] === pg).map((a) => a[1]))] }))
      const all = srcs(parts.flatMap((p) => p.cells.flatMap((c) => (c ?? []).flat()).map((w) => [p.page, w] as const)))
      if (!all.length) return
      if (row.cells.filter((c) => c?.length).length < 2) { ignored.push(...all); return }
      read++
      const tm = new RegExp(g.thing.pattern, "im").exec(get(g.thing.column, true).s)
      let thing = tm ? properName(g.thing.name.replace(/\$(\d)/g, (_, d) => tm[Number(d)] ?? "")) : properName(`${doc.name.replace(/\.\w+$/, "")} row ${rn + 1}`)
      if (tm && g.thing.extra && tm[g.thing.extra.group] && !new RegExp(g.thing.extra.unless).test(tm[g.thing.extra.group]!)) thing += "-" + tm[g.thing.extra.group]
      const type = g.types.find((x) => new RegExp(x.pattern, "i").test(get(x.column, true).s))?.type ?? g.otherwise
      const mark = (c: string, keep: boolean, from: number, to: number) => srcs(get(c, keep).at.slice(from, to))
      facts.push({ thing, property: "type", value: { k: "name", v: type }, src: tm ? mark(g.thing.column, true, tm.index, tm.index + tm[0].length) : all, by: "layout" })
      if (!tm) doubts.push({ id: `name:${doc.id}:${rn}`, kind: "unread", text: `Row ${rn + 1} has no number I could read, so I named it ${thing}.`, src: all[0]! })
      for (const f of g.fields) {
        if ((f.onlyTypes && !f.onlyTypes.includes(type)) || f.notTypes?.includes(type)) continue
        const { s } = get(f.column, f.lines ?? false)
        let base = 0, hay = s
        if (f.within) { const w = new RegExp(f.within, "di").exec(s); if (!w) continue; base = (w as any).indices[1]?.[0] ?? w.index; hay = w[1] ?? w[0] }
        const re = new RegExp(f.pattern, "gi")
        for (let m = re.exec(hay); m; m = re.exec(hay)) {
          if (!m[0]) { re.lastIndex++; continue }
          const v = val(f, m)
          // The label in front of a value ("EXTENT:") counts as read along with it.
          const src = mark(f.column, f.lines ?? false, base + m.index, base + m.index + m[0].length)
          if (v) {
            facts.push({ thing, property: f.property, value: v, src, by: "layout" })
            if (v.k === "name" && !f.prefix) nameProps.add(f.property)
            if (v.k === "num" && f.units && !v.u) doubts.push({ id: `unit:${thing}:${f.property}`, kind: "check", src: src[0], text: `The ${f.property} of ${thing} is ${v.n}, but the file gives no unit for it.` })
          }
          if (!f.each) break
        }
      }
      for (const l of g.labels ?? []) {
        const t = get(l.column)
        for (const m of t.s.matchAll(new RegExp(l.pattern, "gi"))) ignored.push(...srcs(t.at.slice(m.index, m.index + m[0].length)))
      }
    })
  }
  const text = doc.pages.map(pageText).join("\n")
  const c = g.count && new RegExp(g.count.pattern, "i").exec(text)
  if (c && g.count) {
    if (Number(c[g.count.read]) !== read) doubts.push({ id: `count:${doc.id}`, kind: "unread", doc: doc.id, text: `${doc.name} says it has ${c[g.count.read]} entries, but I read ${read}.` })
    const total = g.count.total && c[g.count.total]
    if (total && total !== c[g.count.read]) doubts.push({ id: `total:${doc.id}`, kind: "check", doc: doc.id, text: `${doc.name} shows only ${c[g.count.read]} of ${total} matching entries. Is there a fuller copy? Counts here cover only what is shown.` })
  }
  for (const p of g.ignore ?? []) doc.pages.forEach((page, pn) => {
    const re = new RegExp(p, "i"), cells = [...looseLines(page).map((l) => [l]), ...page.tables.flat(2)]
    for (const cell of cells) { const t = linesText(page, cell); const m = re.exec(t.s.replace(/\n/g, " ")); if (m) ignored.push({ doc: doc.id, page: pn, words: (cell ?? []).flat() }) }
  })
  return { facts, doubts, ignored, nameProps, guide: g.name }
}

const yes = /^(yes|y|true)$/i, yesNo = /^(yes|y|true|no|n|false)$/i
const idHeader = /^(.*?)[\s_.-]*(no|number|num|id|code|ref|reference|#)\.?$/i
/** Without a guide: the header row names the properties, and the values decide whether they are numbers, dates, names or text. */
export interface Columns { readonly type: string; /** What a heading stands for. An empty name leaves the column out. */ readonly names: Readonly<Record<string, string>> }
export interface Settings { readonly type?: string; readonly columns?: Readonly<Record<string, Columns>> }
const headsOf = (t: { readonly header: ReadonlyArray<string> }) => t.header.map((h) => h.replace(/\s+/g, " ").trim())
/** Files with the same headings are the same type of document, so they share what was settled about the columns. */
export const columnKey = (heads: ReadonlyArray<string>) => heads.join(" | ").toLowerCase()
/** The tables of a file with their headings and a few values, to check what each column means. */
export const columnsOf = (doc: Doc) => doc.kind === "ace" ? [] : stitch(doc).filter((t) => t.rows.length).map((t) => { const heads = headsOf(t); return { key: columnKey(heads), heads, samples: heads.map((_, c) => [...new Set(t.rows.map((r) => linesText(doc.pages[r.page]!, r.cells[c] ?? null, () => " ").s.trim()).filter(Boolean))].slice(0, 3)) } }).filter((t) => t.heads.filter(Boolean).length > 1)
export const applyLayout = (doc: Doc, settings: Settings = {}): Mapped => {
  const facts: Array<Fact> = [], doubts: Array<Doubt> = [], ignored: Array<Src> = [], nameProps = new Set<string>()
  const base = doc.name.replace(/\.\w+$/, ""), whole = properName(base)
  const tables = stitch(doc)
  tables.forEach((t, tn) => {
    const at = (r: Row, c: number) => linesText(doc.pages[r.page]!, r.cells[c] ?? null, () => " ").s.trim()
    const rows = t.rows.filter((r) => r.cells.filter((c) => c?.length).length >= Math.min(2, r.cells.length))
    if (!rows.length) return
    ignored.push(...t.headerSrc)
    const heads = headsOf(t), set = settings.columns?.[columnKey(heads)]
    const colVals = heads.map((_, c) => rows.map((r) => at(r, c)).filter(Boolean))
    const unique = (c: number) => colVals[c]!.length === rows.length && new Set(colVals[c]).size === rows.length
    let key = heads.findIndex((h, c) => idHeader.test(h) && !/^(s|sl|sr|serial)?[\s.]*(no|number|#)\.?$/i.test(h) && unique(c))
    if (key < 0) key = heads.findIndex((h, c) => /name|title/i.test(h) && unique(c))
    if (key < 0) key = heads.findIndex((_, c) => unique(c) && colVals[c]!.every((v) => numberOf(v) === null && !isoDate(v) && v.length < 60))
    const named = key >= 0 ? idHeader.exec(heads[key]!)?.[1] || /^(.+?)[\s_-]*name$/i.exec(heads[key]!)?.[1] : undefined
    // Records keep the name they had, so facts added about them still fit after the columns are settled.
    const first = singular(noun(named || base.replace(/[\d_()-]+/g, " ").trim().split(/\s+/).pop() || "record")), type = settings.type ? noun(settings.type) : set?.type ? noun(set.type) : first
    if (!settings.type && !set && !named) doubts.push({ id: `type:${doc.id}:${tn}`, kind: "type", doc: doc.id, a: type, text: `What is each row in ${doc.name}? I called it "${type}".`, src: t.headerSrc[0] })
    const kinds = heads.map((_, c): Field["kind"] => {
      const v = colVals[c]!, most = (f: (s: string) => boolean) => v.length > 0 && v.filter(f).length >= v.length * 0.8
      return most((s) => isoDate(s) !== null) ? "date" : most((s) => measure(s) !== null) && !idHeader.test(heads[c]!) ? "num" : most((s) => s.split(/\s+/).length <= 5 && s.length <= 45) ? "name" : "text"
    })
    rows.forEach((r, rn) => {
      const src = (c: number): Src => ({ doc: doc.id, page: r.page, words: (r.cells[c] ?? []).flat() })
      const k = key >= 0 ? at(r, key) : String(rn + 1)
      const thing = key >= 0 && !/^\d/.test(k) ? properName(k) : properName(k, properName(settings.type ? type : first))
      facts.push({ thing, property: "type", value: { k: "name", v: type }, src: key >= 0 ? [src(key)] : [], by: "layout" })
      heads.forEach((h, c) => {
        const s = at(r, c); if (!s || c === key || !h) return
        if (set?.names[h] === "") { ignored.push(src(c)); return }
        const property = noun(set?.names[h] ?? h), hu = /\(([^)]+)\)\s*$/.exec(h)?.[1]
        let v: Val | null = kinds[c] === "date" ? (isoDate(s) ? { k: "text", v: isoDate(s)! } : null) : kinds[c] === "num" ? measure(s) : kinds[c] === "name" ? { k: "name", v: properName(s, /^\d/.test(s) ? properName(singular(property)) : "") } : { k: "text", v: s }
        if (v?.k === "name" && reserved(s)) v = { k: "text", v: s }
        // A yes/no column says whether something holds: "Order-1001 is delivered."
        if (yesNo.test(s) && colVals[c]!.every((x) => yesNo.test(x))) { facts.push({ thing, property: "quality", value: { k: "name", v: yes.test(s) ? property : `not-${property}` }, src: [src(c)], by: "layout" }); return }
        if (!v) { doubts.push({ id: `cell:${thing}:${property}`, kind: "check", src: src(c), text: `The ${property} of ${thing} reads "${s}", which does not look like the rest of that column.` }); v = { k: "text", v: s } }
        if (v.k === "num" && !v.u && hu) v = { ...v, u: currency[hu.toLowerCase()] ?? noun(hu) }
        if (v.k === "name") nameProps.add(property)
        facts.push({ thing, property, value: v, src: [src(c)], by: "layout" })
      })
    })
  })
  // "Label: value" lines and boxes describe the document as a whole.
  let labelled = 0
  doc.pages.forEach((page, pn) => {
    const used = new Set(tables.flatMap((t) => [...t.headerSrc, ...t.rows.flatMap((r) => [r, ...r.more].map((p) => ({ page: p.page, words: p.cells.flatMap((c) => (c ?? []).flat()) })))]).filter((s) => s.page === pn).flatMap((s) => s.words))
    for (const cell of [...looseLines(page).map((l) => [l] as Cell), ...page.tables.flat(2)]) {
      const words = (cell ?? []).flat(); if (!words.length || used.has(words[0]!)) continue
      const m = /^([A-Za-z][A-Za-z0-9 ./&'-]{1,32}?)\s*[:：]\s*([\s\S]+)$/.exec(linesText(page, cell, () => " ").s)
      if (!m || m[2]!.length > 160 || m[1]!.split(" ").length > 5) continue
      const s = m[2]!.trim(), d = isoDate(s), n = measure(s)
      const v: Val = d ? { k: "text", v: d } : n ?? (s.split(/\s+/).length <= 5 && !/[.:;]/.test(s.slice(0, -1)) && !reserved(s) ? { k: "name", v: properName(s, /^\d/.test(s) ? properName(noun(m[1]!)) : "") } : { k: "text", v: s })
      facts.push({ thing: whole, property: noun(m[1]!), value: v, src: [{ doc: doc.id, page: pn, words }], by: "layout" }); labelled++
      if (v.k === "name") nameProps.add(noun(m[1]!))
    }
  })
  if (labelled) facts.push({ thing: whole, property: "type", value: { k: "name", v: "document" }, src: [], by: "layout" })
  return { facts, doubts, ignored, nameProps }
}

export const mapDoc = (doc: Doc, guides: ReadonlyArray<Guide>, settings?: Settings): Mapped => {
  if (doc.kind === "ace") return { facts: [], doubts: [], ignored: [], nameProps: new Set() }
  const head = doc.pages.slice(0, 1).map(pageText).join("\n")
  const g = guides.find((g) => new RegExp(g.match, "i").test(head))
  return g ? applyGuide(doc, g) : applyLayout(doc, settings)
}
export const coverage = (doc: Doc, used: Iterable<Src>, ignored: Iterable<Src>) => {
  const mk = () => doc.pages.map(() => new Set<number>()), a = mk(), b = mk()
  for (const s of used) if (s.doc === doc.id) for (const w of s.words) a[s.page]?.add(w)
  for (const s of ignored) if (s.doc === doc.id) for (const w of s.words) if (!a[s.page]?.has(w)) b[s.page]?.add(w)
  let facts = 0, skip = 0, total = 0
  doc.pages.forEach((p, n) => p.words.forEach((w, i) => { const l = w.t.length; total += l; if (a[n]!.has(i)) facts += l; else if (b[n]!.has(i)) skip += l }))
  return { used: a, ignored: b, facts: total ? facts / total : 0, skipped: total ? skip / total : 0, open: total ? (total - facts - skip) / total : 0 }
}
