import { Schema } from "effect"

export interface Word { readonly x: number; readonly y: number; readonly w: number; readonly h: number; readonly t: string; readonly br?: boolean }
/** A cell is a list of lines; a line is a list of word numbers on the page. */
export type Cell = ReadonlyArray<ReadonlyArray<number>> | null
export type Table = ReadonlyArray<ReadonlyArray<Cell>>
export interface Page { readonly w: number; readonly h: number; readonly layout: "fixed" | "flow" | "grid"; readonly words: ReadonlyArray<Word>; readonly tables: ReadonlyArray<Table> }
export interface Doc { readonly id: string; readonly name: string; readonly kind: "pdf" | "image" | "text" | "sheet" | "ace"; readonly pages: ReadonlyArray<Page>; readonly ace?: ReadonlyArray<string>; readonly how: string }

export interface Src { readonly doc: string; readonly page: number; readonly words: ReadonlyArray<number>; readonly shape?: string }
/** A tagged region of a file: an outline in picture pixels or page units, or words of a page. Named regions become facts. */
export interface Mark { readonly id: string; readonly points: ReadonlyArray<readonly [number, number]>; readonly name: string; readonly kind: string; readonly facts: ReadonlyArray<readonly [string, string]>; readonly found?: boolean; readonly page?: number; readonly words?: ReadonlyArray<number>; /** A size written on the picture, such as 1200 sq ft. */ readonly area?: { readonly n: number; readonly unit: string }; /** What the picture model read here when it was not sure. */ readonly guess?: string }
export interface Drawing { readonly marks: ReadonlyArray<Mark>; readonly scale?: { readonly px: number; readonly length: number; readonly unit: string } }
export type Val =
  | { readonly k: "name"; readonly v: string }
  | { readonly k: "num"; readonly n: number; readonly u?: string }
  | { readonly k: "text"; readonly v: string }
export type By = "layout" | "model" | "you" | "file"
/** property "type" makes "X is a T."; every other property makes a "P of X" sentence. */
export interface Fact { readonly thing: string; readonly property: string; readonly value: Val; readonly src: ReadonlyArray<Src>; readonly by: By }
export interface Doubt { readonly id: string; readonly text: string; readonly src?: Src; readonly kind: "check" | "same" | "type" | "sentence" | "conflict" | "unread"; readonly a?: string; readonly b?: string; readonly doc?: string }
export interface Sentence { readonly id: number; readonly text: string; readonly src: ReadonlyArray<Src>; readonly by: By }
export type Triple = readonly [thing: string, property: string, value: string, proof: ReadonlyArray<number>]

const F = Schema.Struct({
  property: Schema.String, column: Schema.String, pattern: Schema.String,
  /** Look only inside the first match of this pattern. */
  within: Schema.optional(Schema.String),
  /** Read the cell with its line breaks kept. */
  lines: Schema.optional(Schema.Boolean),
  each: Schema.optional(Schema.Boolean),
  kind: Schema.Literals(["name", "num", "text", "date"]),
  prefix: Schema.optional(Schema.String),
  units: Schema.optional(Schema.Record(Schema.String, Schema.String)),
  unitGroup: Schema.optional(Schema.Number),
  unit: Schema.optional(Schema.String),
  onlyTypes: Schema.optional(Schema.Array(Schema.String)),
  notTypes: Schema.optional(Schema.Array(Schema.String))
})
/** A reading guide describes one family of documents. It is data, so the tool itself knows nothing about any one kind of file. */
export const Guide = Schema.Struct({
  name: Schema.String,
  match: Schema.String,
  breaksWords: Schema.optional(Schema.Boolean),
  columns: Schema.Record(Schema.String, Schema.String),
  thing: Schema.Struct({ column: Schema.String, pattern: Schema.String, name: Schema.String, extra: Schema.optional(Schema.Struct({ group: Schema.Number, unless: Schema.String })), apart: Schema.optional(Schema.String) }),
  types: Schema.Array(Schema.Struct({ column: Schema.String, pattern: Schema.String, type: Schema.String })),
  otherwise: Schema.String,
  fields: Schema.Array(F),
  phrases: Schema.optional(Schema.Array(Schema.Struct({ say: Schema.Array(Schema.String), type: Schema.optional(Schema.String), property: Schema.optional(Schema.String), quality: Schema.optional(Schema.String), before: Schema.optional(Schema.String) }))),
  rules: Schema.optional(Schema.Array(Schema.String)),
  /** Lines that carry no facts, and labels inside table cells. */
  ignore: Schema.optional(Schema.Array(Schema.String)),
  labels: Schema.optional(Schema.Array(Schema.Struct({ column: Schema.String, pattern: Schema.String }))),
  count: Schema.optional(Schema.Struct({ pattern: Schema.String, read: Schema.Number, total: Schema.optional(Schema.Number) }))
})
export type Guide = typeof Guide.Type
export type Field = typeof F.Type
