import { DiagramFormatError, ELEMENT_ID, isFillColour, isLineColour, nearestFillColour, nearestLineColour, validateDiagram } from './model'
import type { BoxShape, ColumnKey, Diagram, DiagramElement, LineColour, LineStyle, Relationship, TableColumn } from './model'
import { colourAsHex } from './cssColours'
import { d2Format } from './d2'
import { counted } from './importReport'
import type { TextRead } from './importReport'
import { isOperationText, parseAttribute, parseOperation } from '../uml/members'
import { tidyUmlElement } from '../uml/model'
import type { UmlAttribute, UmlElement, UmlOperation } from '../uml/model'
import { INTERACTION_OPERATORS } from '../uml/interaction'
import type { Interaction, InteractionFragment, InteractionOperand, InteractionOperator, MessageKind } from '../uml/interaction'
import { tableOf } from '../own'

// D2 from anywhere (d2lang.com), read true to its input, as the import of a drawing is: what the
// file says is kept wherever Drillgram has a place for it, and what is left out is said in words,
// counted (`TextRead.left`). Our own reader of D2 in our own words, from the language's tour: no
// code of D2 or of any other project.
//
// A file Drillgram's export wrote (its `vars` say the C4 level) is read by `d2Format.parse`, so
// that our own round trip stays exact; one edited by hand until that reader refuses it is read as
// D2 in general.
//
// Read: keys and labels, quoted keys, escapes in text without quotes, dotted paths and maps (a
// key with keys inside it is a box with boxes `inside`, as a flowchart's subgraph is), connections
// (`->`, `<-`, `<->`, `--`, chains, labels, between nested keys, to a container: to that box),
// references to connections (`(a -> b)[0]`), `null`, `suspend` and `unsuspend` (what stays
// suspended is not shown, as in D2; a glob suspends what it finds then), `_` for the container
// around, D2's shapes as ours (by their names now, `sql-table`, `stored-data`, and the older ones
// with `_`), a `sql-table` as a table with its columns (`primary-key` or `primary_key` its key),
// `class` as a UML class, `style.fill` as the fill, a connection's `style.stroke` and
// `style.stroke-dash` as its colour and its dashes, D2's `classes`, globs (`*`, `**`, `***`,
// `(* -> *)[*]`; as in D2 they reach what is made later while the block they are in is read, and
// `**` at the end of a connection only boxes with no boxes inside), their filters (on settings,
// `leaf`, `level`, `connected`, a connection's ends `src` and `dst`, and on a key that is no
// setting, the label of the box of that key), `vars` and `${…}` (a map alone as a value is a
// spread of it; in a block string a `${…}` that names no variable stays), block strings as text
// boxes, the names in a grid map (`grid-map`, `layout: grid {map: …}`) as boxes, a text near the
// top as the title, and a sequence diagram (`shape: sequence_diagram`, D2's newer
// `sequence-diagram`, or `layout: sequence`) as an interaction when it is the whole file (its
// actors the lifelines, a group named by an operator a combined fragment, a note `ref …` a ref),
// else as boxes and connections. Only the root board is read: layers, scenarios and steps are
// named. Other layouts, grids, ELK's layer constraints and annotations are counted, and so is a
// connection with a connection at an end (D2 master's `(a -> b)[0] -> c`, its label and settings
// with it), which Drillgram does not have; the box at its other end is kept. A box's border
// colour is left out: Drillgram has none, and a fill made from it would paint a card the file
// leaves white.
//
// Choices where D2's tour leaves room: keywords are read in any case, as D2's compiler does (our
// own export quotes every key); `layout` is the keyword where it names one of D2's layouts, else a
// box, as before D2 made it a keyword; what a box says itself goes over what its classes give, and
// they over its globs; a dash of up to 2 is dotted, more dashed; a message without a label says
// "message"; a box's name is the first line of its label (of markdown its first heading, without
// the markup), the rest its description, and an empty label an empty name.

/** A key of a path, as written: quoted keys are never keywords nor globs. */
interface Segment {
  text: string
  quoted: boolean
}
type Path = Segment[]

type Arrow = '->' | '<-' | '<->' | '--'

type Value =
  | { type: 'text'; text: string; vars: boolean }
  | { type: 'block'; text: string; tag: string }
  | { type: 'null' }
  | { type: 'array'; items: Value[] }
  | { type: 'import'; path: string }
  | { type: 'spread'; name: string }
  | { type: 'suspend'; on: boolean }

/** A connection named by its boxes and its place among the connections between them, `(a -> b)[0]` (`[*]` all of them), in the container `scope`. */
interface Named {
  scope: Path
  from: Path
  to: Path
  arrow: Arrow
  index: number | '*'
}
/** An end of a connection: the path of a box, or (D2 master) one connection, `(a -> b)[0]`. */
type End = Path | (Named & { index: number })
const isPath = (end: End): end is Path => Array.isArray(end)

type What =
  | { kind: 'key'; path: Path }
  | { kind: 'edges'; ends: End[]; arrows: Arrow[] }
  | { kind: 'ref'; scope: Path; from: End; to: End; arrow: Arrow; index: number | '*'; rest: Path }
  | { kind: 'spread'; value: Value }
  | { kind: 'filter'; not: boolean; path: Path }

interface Statement {
  line: number
  what: What
  value?: Value
  map?: Statement[]
}

const isSpace = (c: string | undefined) => c === ' ' || c === '\t' || c === '\r' || c === '\f' || c === '\v' || c === ' ' || c === '﻿'
const ESCAPES: Record<string, string> = { n: '\n', t: '\t' }
/** Text without quotes, its escapes decoded as D2 does: `\n` a new line, `\t` a tab, any other character itself. */
const unescaped = (text: string) => text.replace(/\\([^\n])/g, (_, c: string) => ESCAPES[c] ?? c)

// Reading the text into statements.

class Reader {
  private at = 0
  private readonly starts: number[] = [0]

  constructor(private readonly text: string) {
    for (let i = 0; i < text.length; i++) if (text[i] === '\n') this.starts.push(i + 1)
  }

  /** The 1-based line of a place in the text. */
  line(at = this.at): number {
    let [low, high] = [0, this.starts.length - 1]
    while (low < high) {
      const middle = (low + high + 1) >> 1
      if (this.starts[middle]! <= at) low = middle
      else high = middle - 1
    }
    return low + 1
  }

  private fail(message: string, at = this.at): never {
    throw new DiagramFormatError(message, this.line(at))
  }

  /** The character at the place read: a method, so that what is read on does not narrow it. */
  private c(): string | undefined {
    return this.text[this.at]
  }

  private ahead(said: string): boolean {
    return this.text.startsWith(said, this.at)
  }

  private spaces(): void {
    while (isSpace(this.c())) this.at++
  }

  document(): Statement[] {
    return this.map(undefined)
  }

  private map(open: number | undefined): Statement[] {
    const statements: Statement[] = []
    for (;;) {
      this.gaps()
      if (this.c() === undefined) {
        if (open !== undefined) this.fail('A block is not closed with }', open)
        return statements
      }
      if (this.c() === '}') {
        if (open === undefined) this.fail('Unexpected }')
        this.at++
        return statements
      }
      statements.push(this.statement())
    }
  }

  /** Spaces, line ends, semicolons and comments between statements. */
  private gaps(): void {
    for (;;) {
      const c = this.c()
      if (c === undefined) return
      if (isSpace(c) || c === '\n' || c === ';') this.at++
      else if (this.ahead('"""')) {
        const end = this.text.indexOf('"""', this.at + 3)
        if (end < 0) this.fail('A block comment is not closed with """')
        this.at = end + 3
      } else if (c === '#') this.comment()
      else return
    }
  }

  private comment(): void {
    while (this.c() !== undefined && this.c() !== '\n') this.at++
  }

  private statement(): Statement {
    const line = this.line()
    if (this.ahead('...')) {
      this.at += 3
      const value = this.spread()
      this.end()
      return { line, what: { kind: 'spread', value } }
    }
    if (this.c() === '&' || this.ahead('!&')) {
      const not = this.c() === '!'
      this.at += not ? 2 : 1
      const path = this.path(false)
      if (path.segments.length === 0 || path.dangling) this.fail('Expected a key after &')
      return this.finish(line, { kind: 'filter', not, path: path.segments })
    }
    const first = this.path(false)
    let start: End = first.segments
    if (this.c() === '(' && (first.segments.length === 0 || first.dangling)) {
      const at = this.at
      const reference = this.reference(first.segments, true)
      this.spaces()
      // A connection referred to, or (D2 master) the first end of a connection.
      if (reference.rest.length > 0 || !this.arrowAt(this.at)) return this.finish(line, reference)
      start = this.oneConnection(reference, at)
    } else {
      if (first.dangling) this.fail('Expected a key after .')
      if (first.segments.length === 0) this.fail(`Unexpected ${JSON.stringify(this.c())}`)
    }
    const ends = [start]
    const arrows: Arrow[] = []
    for (;;) {
      this.spaces()
      const arrow = this.arrow()
      if (!arrow) break
      arrows.push(arrow)
      ends.push(this.endpoint(false, 'A connection needs a box at its end'))
    }
    return this.finish(line, arrows.length > 0 ? { kind: 'edges', ends, arrows } : { kind: 'key', path: first.segments })
  }

  /** An end of a connection: the path of a box, or one connection, `(a -> b)[0]`, after the path of its container. */
  private endpoint(inReference: boolean, missing: string): End {
    const path = this.path(inReference)
    if (this.c() === '(' && (path.segments.length === 0 || path.dangling)) {
      const at = this.at
      return this.oneConnection(this.reference(path.segments, false), at)
    }
    if (path.segments.length === 0 || path.dangling) this.fail(missing)
    return path.segments
  }

  /** A connection referred to as the end of another: by its boxes, one of them, as D2 master names it. */
  private oneConnection(reference: Extract<What, { kind: 'ref' }>, at: number): End {
    const { scope, from, to, arrow, index } = reference
    if (!isPath(from) || !isPath(to)) this.fail('A connection at the end of another is named by its boxes: (a -> b)[0]', at)
    if (index === '*') this.fail('A connection at the end of another is one connection: (a -> b)[0], not [*]', at)
    return { scope, from, to, arrow, index }
  }

  /** What follows a key: `: value`, `{ map }`, both or neither, then the end of the statement. */
  private finish(line: number, what: What): Statement {
    this.spaces()
    let value: Value | undefined
    let map: Statement[] | undefined
    if (this.c() === ':') {
      this.at++
      this.spaces()
      if (this.c() !== '{') value = this.value()
      this.spaces()
    }
    if (this.c() === '{') {
      const open = this.at
      this.at++
      map = this.map(open)
    }
    this.end()
    return { line, what, ...(value !== undefined && { value }), ...(map !== undefined && { map }) }
  }

  private end(): void {
    this.spaces()
    const c = this.c()
    if (c === undefined || c === '\n' || c === ';' || c === '}' || c === '#') return
    this.fail(`Unexpected ${JSON.stringify(this.text.slice(this.at, this.at + 12))}`)
  }

  private path(inReference: boolean): { segments: Path; dangling: boolean } {
    const segments: Path = []
    let dangling = false
    for (;;) {
      this.spaces()
      const segment = this.segment(inReference)
      if (!segment) break
      segments.push(segment)
      dangling = false
      this.spaces()
      if (this.c() === '.' && !this.ahead('...')) {
        this.at++
        dangling = true
        continue
      }
      break
    }
    return { segments, dangling }
  }

  private arrowAt(at: number): boolean {
    const [c, next] = [this.text[at], this.text[at + 1]]
    return (c === '-' && (next === '>' || next === '-')) || (c === '<' && next === '-')
  }

  private segment(inReference: boolean): Segment | undefined {
    const c = this.c()
    if (c === '"' || c === "'") return { text: this.quoted(c), quoted: true }
    if (c === undefined || c === '(') return undefined
    const start = this.at
    while (this.at < this.text.length) {
      const ch = this.text[this.at]!
      if (ch === '\\' && this.text[this.at + 1] !== undefined && this.text[this.at + 1] !== '\n') {
        this.at += 2
        continue
      }
      if (ch === '.' || ch === ':' || ch === ';' || ch === '{' || ch === '}' || ch === '\n') break
      if (inReference && ch === ')') break
      if (ch === '#' && (this.at === start || isSpace(this.text[this.at - 1]))) break
      if (this.arrowAt(this.at)) break
      this.at++
    }
    const text = this.text.slice(start, this.at).trim()
    if (text === '') {
      this.at = start
      return undefined
    }
    return { text: unescaped(text), quoted: false }
  }

  private arrow(): Arrow | undefined {
    const found = /<?-+>?/y
    found.lastIndex = this.at
    const said = found.exec(this.text)?.[0]
    if (said === undefined) return undefined
    const back = said.startsWith('<')
    const on = said.endsWith('>')
    const dashes = said.length - (back ? 1 : 0) - (on ? 1 : 0)
    if (!back && !on && dashes < 2) return undefined
    this.at += said.length
    return back && on ? '<->' : back ? '<-' : on ? '->' : '--'
  }

  private quoted(quote: string): string {
    const open = this.at
    this.at++
    let said = ''
    while (this.at < this.text.length) {
      const c = this.text[this.at]!
      if (c === '\n') break
      if (c === quote) {
        this.at++
        return said
      }
      const next = this.text[this.at + 1]
      if (c === '\\' && next !== undefined && next !== '\n') {
        said += ESCAPES[next] ?? (next === quote || next === '\\' ? next : `\\${next}`)
        this.at += 2
        continue
      }
      said += c
      this.at++
    }
    this.fail('A string in quotes is not closed', open)
  }

  private value(): Value | undefined {
    const c = this.c()
    if (c === '"') return { type: 'text', text: this.quoted('"'), vars: true }
    if (c === "'") return { type: 'text', text: this.quoted("'"), vars: false }
    if (c === '|') return this.block()
    if (c === '[') return this.array()
    if (c === '@') {
      this.at++
      return { type: 'import', path: this.bare() }
    }
    if (c === undefined || c === '\n' || c === ';' || c === '}' || c === '#') return undefined
    const text = this.unquoted()
    const word = text.toLowerCase()
    if (word === 'null') return { type: 'null' }
    if (word === 'suspend' || word === 'unsuspend') return { type: 'suspend', on: word === 'suspend' }
    return { type: 'text', text, vars: true }
  }

  /** A value without quotes, to the end of its statement, a `${…}` in it whole. */
  private unquoted(): string {
    const start = this.at
    while (this.at < this.text.length) {
      const c = this.text[this.at]!
      if (c === '$' && this.text[this.at + 1] === '{') {
        const close = this.text.indexOf('}', this.at)
        const lineEnd = this.text.indexOf('\n', this.at)
        if (close >= 0 && (lineEnd < 0 || close < lineEnd)) {
          this.at = close + 1
          continue
        }
      }
      if (c === '\\' && this.text[this.at + 1] !== undefined && this.text[this.at + 1] !== '\n') {
        this.at += 2
        continue
      }
      if (c === '\n' || c === ';' || c === '{' || c === '}') break
      if (c === '#' && this.at > start && isSpace(this.text[this.at - 1])) break
      this.at++
    }
    return unescaped(this.text.slice(start, this.at).trim())
  }

  /** The path of an import: `@people.d2`, `@shared/styles`. */
  private bare(): string {
    const start = this.at
    for (let c = this.c(); c !== undefined && !isSpace(c) && !'\n;{}#'.includes(c); c = this.c()) this.at++
    return this.text.slice(start, this.at)
  }

  /** A block string: `|md … |`, `|||go … |||`, `` |`md … `| ``; its language, `md` unless it says one. */
  private block(): Value {
    const open = this.at
    let pipes = 0
    while (this.c() === '|') {
      pipes++
      this.at++
    }
    const tick = this.c() === '`' ? '`' : ''
    this.at += tick.length
    const tag = /[A-Za-z0-9_+-]+(?=\s)/y
    tag.lastIndex = this.at
    const said = tag.exec(this.text)?.[0] ?? ''
    this.at += said.length
    const close = `${tick}${'|'.repeat(pipes)}`
    const end = this.text.indexOf(close, this.at)
    if (end < 0) this.fail('A block string is not closed', open)
    const text = this.text.slice(this.at, end)
    this.at = end + close.length
    return { type: 'block', text, tag: said || 'md' }
  }

  private array(): Value {
    const open = this.at
    this.at++
    const items: Value[] = []
    for (;;) {
      while (this.c() !== undefined && (isSpace(this.c()) || this.c() === '\n' || this.c() === ';' || this.c() === ',')) this.at++
      const c = this.c()
      if (c === undefined) this.fail('A list is not closed with ]', open)
      if (c === ']') {
        this.at++
        return { type: 'array', items }
      }
      if (c === '"' || c === "'") {
        items.push({ type: 'text', text: this.quoted(c), vars: c === '"' })
        continue
      }
      const start = this.at
      for (let c = this.c(); c !== undefined && !';,]\n'.includes(c); c = this.c()) this.at++
      const text = this.text.slice(start, this.at).trim()
      if (text !== '') items.push({ type: 'text', text: unescaped(text), vars: true })
    }
  }

  private spread(): Value {
    this.spaces()
    if (this.c() === '@') {
      this.at++
      return { type: 'import', path: this.bare() }
    }
    const name = /\$\{([^{}\n]*)\}/y
    name.lastIndex = this.at
    const found = name.exec(this.text)
    if (!found) this.fail('Expected @file or ${…} after ...')
    this.at += found[0].length
    return { type: 'spread', name: found[1]!.trim() }
  }

  /**
   * A connection referred to: `(a -> b)[0]` in the container `scope`, and in a statement of its own
   * (`whole`) the keys after it; there an end may be a connection, `((a -> b)[0] -> c)[0]`.
   */
  private reference(scope: Path, whole: boolean): Extract<What, { kind: 'ref' }> {
    this.at++
    const end = (): End => {
      if (whole) return this.endpoint(true, 'Expected a box in the connection referred to')
      const path = this.path(true)
      if (path.segments.length === 0 || path.dangling) this.fail('Expected a box in the connection referred to')
      return path.segments
    }
    const from = end()
    this.spaces()
    const arrow = this.arrow()
    if (!arrow) this.fail('Expected an arrow in the connection referred to')
    const to = end()
    this.spaces()
    if (this.c() !== ')') this.fail('Expected ) after the connection referred to')
    this.at++
    this.spaces()
    if (this.c() !== '[') this.fail('Expected [index] after the connection referred to')
    this.at++
    this.spaces()
    let index: number | '*'
    if (this.c() === '*') {
      index = '*'
      this.at++
    } else {
      const digits = /\d+/y
      digits.lastIndex = this.at
      const found = digits.exec(this.text)?.[0]
      if (found === undefined) this.fail('Expected a number or * as the index of a connection')
      index = Number(found)
      this.at += found.length
    }
    this.spaces()
    if (this.c() !== ']') this.fail('Expected ] after the index of a connection')
    this.at++
    let rest: Path = []
    if (whole && this.c() === '.') {
      this.at++
      const path = this.path(false)
      if (path.segments.length === 0 || path.dangling) this.fail('Expected a key after .')
      rest = path.segments
    }
    return { kind: 'ref', scope, from, to, arrow, index, rest }
  }
}

// Evaluating the statements: what D2 makes of them, before anything is ours.

/** A value as said, with its vars put in: a text, a block string's text and language, a list. */
interface Said {
  text: string
  tag?: string
  list?: string[]
  line: number
}

interface Obj {
  key: string
  lower: string
  parent?: Obj
  children: Map<string, Obj>
  fields: Map<string, Said>
  seq: number
  deleted?: boolean
  suspended?: boolean
}

interface Edge {
  scope: Obj
  from: Obj
  to: Obj
  arrow: '->' | '<->' | '--'
  fields: Map<string, Said>
  seq: number
  deleted?: boolean
  suspended?: boolean
}

type Target = { fields: Map<string, Said> }

/**
 * A connection with a connection at an end, D2 master's `(a -> b)[0] -> c`. Drillgram has no such
 * connection: it is counted, its label and settings with it, and the box at its other end is kept.
 */
interface Branch {
  from: BranchEnd
  to: BranchEnd
  arrow: '->' | '<->' | '--'
  fields: Map<string, Said>
  line: number
  deleted?: boolean
  suspended?: boolean
}
/** An end of it: a box, or the connection named, which D2 looks for once the whole board is read. */
type BranchEnd = Obj | { scope: Obj; named: Named & { index: number } }
const isObj = (end: BranchEnd): end is Obj => 'children' in end

interface Vars {
  parent?: Vars
  values: Map<string, string>
  maps: Map<string, Statement[]>
}

/** The keys D2 reserves on a box or a connection: the rest of a path from one of them on is a setting. */
const KEYWORDS = new Set([
  'shape', 'label', 'icon', 'tooltip', 'annotation', 'link', 'near', 'width', 'height', 'top', 'left', 'style', 'class', 'direction', 'constraint', 'layout',
  'elk-layer-constraint', 'grid-map', 'grid-rows', 'grid-columns', 'grid-gap', 'vertical-gap', 'horizontal-gap', 'source-arrowhead', 'target-arrowhead',
])
/** The keys of a board that hold no box. */
const BOARDS = ['layers', 'scenarios', 'steps'] as const

const isKeyword = (segment: Segment) => !segment.quoted && KEYWORDS.has(segment.text.toLowerCase())
const isGlob = (segment: Segment) => !segment.quoted && segment.text.includes('*')
/** `**`, any depth, and `***`, any depth of any board: of boards only the root is read. */
const isDeep = (segment: Segment) => !segment.quoted && (segment.text === '**' || segment.text === '***')
/** D2's layouts: `layout` is the keyword where it names one, else a box, as it was before D2 made it a keyword. */
const LAYOUTS = new Set(['auto', 'hierarchical', 'orthogonal', 'grid', 'cycle', 'sequence'])
const isLayoutName = (segment: Segment) => !segment.quoted && segment.text.toLowerCase() === 'layout'
/** Where the settings of a statement's path start: at its first keyword, `layout` only when it is last and names a layout. */
function settingAt(path: Path, value: Value | undefined): number {
  const layout = value?.type === 'text' && LAYOUTS.has(value.text.trim().toLowerCase())
  return path.findIndex((segment, i) => isKeyword(segment) && (!isLayoutName(segment) || (i === path.length - 1 && layout)))
}

interface Glob {
  scope: Obj
  statement: Statement
  vars: Vars
  /** What is made from here on is past the block the glob is written in, which it no longer reaches. */
  until?: number
}

/** A glob of connections while its block is read: it connects the boxes made meanwhile. */
interface LazyEdges {
  scope: Obj
  paths: Path[]
  arrows: Arrow[]
  statement: Statement
  vars: Vars
}

class Board {
  readonly root: Obj = { key: '', lower: '', children: new Map(), fields: new Map(), seq: 0 }
  readonly edges: Edge[] = []
  /** The connections to connections: once the board is read, those that are still there. */
  readonly branches: Branch[] = []
  /** Each class by its name: what each statement of it gives, in order; `rest` the setting it is about. */
  readonly classes = new Map<string, { statements: readonly Statement[]; value?: Value; vars: Vars; rest: string[]; line: number }[]>()
  readonly globs: Glob[] = []
  readonly imports: string[] = []
  readonly boards: Record<(typeof BOARDS)[number], string[]> = { layers: [], scenarios: [], steps: [] }
  readonly settings: string[] = []
  /** Globs with filters not read: how many, and the settings they would give. */
  globsNotApplied = 0
  readonly globSettingsNotApplied: string[] = []
  private seq = 1
  private readonly lazy: LazyEdges[] = []

  run(statements: Statement[]): void {
    this.map(statements, this.root, { values: new Map(), maps: new Map() })
    this.dropSuspended()
    this.settleBranches()
    // Globs first, as they may give a class; a class's settings still go over theirs.
    const fromGlobs = this.applyGlobs()
    this.applyClasses(fromGlobs)
  }

  private next(): number {
    return this.seq++
  }

  private map(statements: readonly Statement[], scope: Obj, outer: Vars): void {
    const declared = statements.filter((s) => s.what.kind === 'key' && !s.what.path[0]!.quoted && s.what.path[0]!.text.toLowerCase() === 'vars')
    const vars: Vars = declared.length > 0 ? { parent: outer, values: new Map(), maps: new Map() } : outer
    for (const statement of declared) {
      const path = (statement.what as { path: Path }).path.slice(1)
      if (path.length === 0) this.defineVars(statement.map ?? [], '', vars)
      else this.defineVars([{ ...statement, what: { kind: 'key', path } }], '', vars)
    }
    const [globs, lazy] = [this.globs.length, this.lazy.length]
    for (const statement of statements) if (!declared.includes(statement)) this.statement(statement, scope, vars)
    // The block is read: its globs reach nothing made later.
    this.lazy.length = lazy
    for (const glob of this.globs.slice(globs)) glob.until ??= this.seq
  }

  private defineVars(statements: readonly Statement[], prefix: string, vars: Vars): void {
    for (const statement of statements) {
      if (statement.what.kind !== 'key') continue
      const name = `${prefix}${statement.what.path.map((s) => s.text).join('.')}`
      // D2's own settings (`d2-config`, `d2-legend`): not drawn by us.
      if (prefix === '' && name.startsWith('d2-')) {
        if (!this.settings.includes(name)) this.settings.push(name)
        continue
      }
      if (statement.map) {
        vars.maps.set(name, statement.map)
        this.defineVars(statement.map, `${name}.`, vars)
      }
      if (statement.value && (statement.value.type === 'text' || statement.value.type === 'block' || statement.value.type === 'array')) {
        vars.values.set(name, this.said(statement.value, vars, statement.line).text)
      }
    }
  }

  private lookup(vars: Vars | undefined, name: string): string | undefined {
    for (let at = vars; at; at = at.parent) {
      const value = at.values.get(name)
      if (value !== undefined) return value
    }
    return undefined
  }

  private lookupMap(vars: Vars | undefined, name: string): Statement[] | undefined {
    for (let at = vars; at; at = at.parent) {
      const map = at.maps.get(name)
      if (map) return map
    }
    return undefined
  }

  /** A text with its vars put in; in a block string a `${…}` that names none, or is escaped, stays as written. */
  private substitute(text: string, vars: Vars, line: number, block = false): string {
    return text.replace(/(\\?)\$\{([^{}]*)\}/g, (said, escaped: string, name: string) => {
      if (block && escaped) return said
      const value = this.lookup(vars, name.trim())
      if (value !== undefined) return `${escaped}${value}`
      if (block) return said
      if (this.lookupMap(vars, name.trim())) throw new DiagramFormatError(`The variable ${name.trim()} is a map: it stands alone as a value, not in a text`, line)
      throw new DiagramFormatError(`No variable ${name.trim()} is declared in vars`, line)
    })
  }

  /** The map of a variable given alone as a value, `jar: ${pot}`: read as a spread of it. */
  private spreadOf(value: Value | undefined, vars: Vars): Statement[] | undefined {
    if (value?.type !== 'text' || !value.vars) return undefined
    const name = /^\$\{([^{}]*)\}$/.exec(value.text.trim())?.[1]?.trim()
    if (name === undefined || this.lookup(vars, name) !== undefined) return undefined
    return this.lookupMap(vars, name)
  }

  private said(value: Value, vars: Vars, line: number): Said {
    if (value.type === 'text') return { text: value.vars ? this.substitute(value.text, vars, line) : value.text, line }
    if (value.type === 'block') return { text: this.substitute(dedent(value.text), vars, line, true), tag: value.tag, line }
    if (value.type === 'array') {
      const list = value.items.map((item) => this.said(item, vars, line).text)
      return { text: list.join('; '), list, line }
    }
    return { text: '', line }
  }

  private statement(statement: Statement, scope: Obj, vars: Vars): void {
    const { what, value, map, line } = statement
    switch (what.kind) {
      case 'spread':
        if (what.value.type === 'import') this.imports.push(what.value.path)
        else if (what.value.type === 'spread') {
          const spread = what.value.name
          const found = this.lookupMap(vars, spread)
          if (!found) throw new DiagramFormatError(`No map ${spread} is declared in vars`, line)
          this.map(found, scope, vars)
        }
        return
      case 'filter':
        // A filter says what a glob applies to; elsewhere it says nothing.
        return
      case 'edges':
        return this.connect(what.ends, what.arrows, scope, statement, vars)
      case 'ref':
        return this.refer(what, scope, statement, vars)
      case 'key':
        break
    }
    const path = what.path
    const head = path[0]!
    const word = head.quoted ? '' : head.text.toLowerCase()
    // `classes: { name: {…} }`, `classes.name: {…}`, `classes.name.style.fill: red`: the class is
    // the first key, the rest a setting of it.
    if (word === 'classes') {
      const named = path.length === 1 ? (map ?? []).flatMap((one) => (one.what.kind === 'key' ? [{ ...one, path: one.what.path }] : [])) : [{ ...statement, path: path.slice(1) }]
      for (const one of named) {
        const name = one.path[0]!.text.toLowerCase()
        const parts = this.classes.get(name) ?? []
        parts.push({ statements: one.map ?? [], ...(one.value && { value: one.value }), vars, rest: one.path.slice(1).map((s) => s.text.toLowerCase()), line: one.line })
        this.classes.set(name, parts)
      }
      return
    }
    const board = BOARDS.find((name) => name === word)
    if (board) {
      if (path.length > 1) this.boards[board].push(path[1]!.text)
      else for (const one of map ?? []) if (one.what.kind === 'key') this.boards[board].push(one.what.path[0]!.text)
      return
    }
    const keyword = settingAt(path, value)
    const keys = keyword < 0 ? path : path.slice(0, keyword)
    if (value?.type === 'suspend' && keyword < 0) return this.suspend(scope, statement, keys, value.on, vars)
    if (keys.some(isGlob)) {
      this.globs.push({ scope, statement, vars })
      return
    }
    if (keyword < 0) {
      if (value?.type === 'null') return this.remove(scope, keys, line)
      const obj = this.resolve(scope, keys, true, line)!
      const spread = this.spreadOf(value, vars)
      if (spread) this.map(spread, obj, vars)
      else if (value) this.setting(obj, ['label'], value, undefined, vars, line)
      if (map) this.map(map, obj, vars)
      return
    }
    const target = keyword === 0 ? scope : this.resolve(scope, keys, true, line)!
    this.setting(target, path.slice(keyword).map((s) => s.text.toLowerCase()), value, map, vars, line)
  }

  /** A setting of a box or a connection, by its path from its keyword on; a map below it adds to that path. */
  private setting(target: Target, path: string[], value: Value | undefined, map: readonly Statement[] | undefined, vars: Vars, line: number): void {
    const name = path.join('.')
    if (value?.type === 'null') {
      for (const key of [...target.fields.keys()]) if (key === name || key.startsWith(`${name}.`)) target.fields.delete(key)
      return
    }
    const spread = this.spreadOf(value, vars)
    if (spread) return this.setting(target, path, undefined, [...spread, ...(map ?? [])], vars, line)
    if (value?.type === 'import') this.imports.push(value.path)
    else if (value?.type === 'spread') throw new DiagramFormatError('A spread stands alone, not as a value', line)
    else if (value?.type === 'suspend') throw new DiagramFormatError('suspend and unsuspend are said of a box or of a connection referred to, not of a setting', line)
    else if (value) {
      const said = this.said(value, vars, line)
      target.fields.set(name, said)
      // A grid map names the boxes in it: each is made where the map is written, as D2 does.
      if ((name === 'grid-map' || name === 'layout.map') && value.type === 'block' && 'children' in target) {
        for (const cell of gridCells(said.text)) this.resolve(target as Obj, [cell], true, line)
      }
    }
    for (const one of map ?? []) {
      if (one.what.kind === 'filter') continue
      if (one.what.kind !== 'key') throw new DiagramFormatError(`Expected a setting of ${name}`, one.line)
      this.setting(target, [...path, ...one.what.path.map((s) => s.text.toLowerCase())], one.value, one.map, vars, one.line)
    }
  }

  /** The box at a path from a container, made when it is not there and `make`. */
  private resolve(scope: Obj, path: Path, make: boolean, line: number): Obj | undefined {
    let at = scope
    for (const segment of path) {
      if (!segment.quoted && segment.text === '_') {
        if (!at.parent) throw new DiagramFormatError('Nothing is around the top to refer to with _', line)
        at = at.parent
        continue
      }
      if (isKeyword(segment) && !isLayoutName(segment)) throw new DiagramFormatError(`"${segment.text}" is a setting of D2, not a box`, line)
      const lower = segment.text.toLowerCase()
      let child = at.children.get(lower)
      if (!child) {
        if (!make) return undefined
        child = { key: segment.text, lower, parent: at, children: new Map(), fields: new Map(), seq: this.next() }
        at.children.set(lower, child)
        if (this.lazy.length > 0) this.connectLazily(child)
      }
      at = child
    }
    return at
  }

  private remove(scope: Obj, path: Path, line: number): void {
    const obj = this.resolve(scope, path, false, line)
    if (obj) this.drop(obj)
  }

  /** A box taken away, with all inside it. */
  private drop(obj: Obj): void {
    if (!obj.parent) return
    obj.parent.children.delete(obj.lower)
    const gone = (o: Obj) => {
      o.deleted = true
      for (const child of o.children.values()) gone(child)
    }
    gone(obj)
  }

  /** The boxes at the ends of a connection: each of them for a glob, and for one with `**` each without boxes inside. */
  private ends(scope: Obj, path: Path, line: number, make = true): Obj[] {
    if (!path.some(isGlob)) return [this.resolve(scope, path, make, line)].filter((obj): obj is Obj => obj !== undefined)
    const deep = path.some(isDeep)
    return matchGlob(scope, path).filter((obj) => !deep || obj.children.size === 0)
  }

  private connect(given: End[], arrows: Arrow[], scope: Obj, statement: Statement, vars: Vars): void {
    if (!given.every(isPath)) return this.branch(given, arrows, scope, statement, vars)
    const paths = given as Path[]
    const ends = paths.map((path) => this.ends(scope, path, statement.line))
    const glob = paths.some((path) => path.some(isGlob))
    arrows.forEach((arrow, i) => {
      for (const a of ends[i]!) for (const b of ends[i + 1]!) this.join(a, b, arrow, glob, scope, statement, vars)
    })
    if (glob) this.lazy.push({ scope, paths, arrows, statement, vars })
  }

  private join(a: Obj, b: Obj, arrow: Arrow, glob: boolean, scope: Obj, statement: Statement, vars: Vars): void {
    if (glob && a === b) return
    const [from, to] = arrow === '<-' ? [b, a] : [a, b]
    const edge: Edge = { scope, from, to, arrow: arrow === '<-' ? '->' : arrow, fields: new Map(), seq: this.next() }
    this.edges.push(edge)
    this.onEdge(edge, statement, vars)
  }

  /** A chain with a connection at an end: between two boxes a connection, at a connection a branch of D2 master. */
  private branch(given: End[], arrows: Arrow[], scope: Obj, statement: Statement, vars: Vars): void {
    const { line } = statement
    if (given.some((end) => isPath(end) && end.some(isGlob))) throw new DiagramFormatError('A connection to a connection names its boxes, without globs', line)
    const ends = given.map((end): BranchEnd => (isPath(end) ? this.resolve(scope, end, true, line)! : { scope, named: end }))
    arrows.forEach((arrow, i) => {
      const [a, b] = [ends[i]!, ends[i + 1]!]
      if (isObj(a) && isObj(b)) return this.join(a, b, arrow, false, scope, statement, vars)
      const [from, to] = arrow === '<-' ? [b, a] : [a, b]
      const branch: Branch = { from, to, arrow: arrow === '<-' ? '->' : arrow, fields: new Map(), line }
      this.branches.push(branch)
      this.onEdge(branch, statement, vars)
    })
  }

  /** The connections to connections still there once the board is read, each connection named found as D2 does then. */
  private settleBranches(): void {
    const live = this.branches.filter((branch) => !branch.deleted && !branch.suspended && [branch.from, branch.to].every((end) => !isObj(end) || !end.deleted))
    for (const branch of live) {
      const [from, to] = [branch.from, branch.to].map((end) => (isObj(end) ? end : this.referred(end.named, end.scope, branch.line)[0]!))
      if (from === to) throw new DiagramFormatError('A connection to a connection joins two different connections', branch.line)
    }
    this.branches.splice(0, this.branches.length, ...live)
  }

  /** The connections to connections between two ends, as a reference names them. */
  private branchesBetween(a: BranchEnd, b: BranchEnd, arrow: Arrow): Branch[] {
    const [from, to] = arrow === '<-' ? [b, a] : [a, b]
    const kind = arrow === '<-' ? '->' : arrow
    return this.branches.filter(
      (branch) => !branch.deleted && branch.arrow === kind && ((sameEnd(branch.from, from) && sameEnd(branch.to, to)) || (kind !== '->' && sameEnd(branch.from, to) && sameEnd(branch.to, from))),
    )
  }

  /** A box just made, connected by the globs of connections whose blocks are being read, as D2 does. */
  private connectLazily(made: Obj): void {
    for (const { scope, paths, arrows, statement, vars } of [...this.lazy]) {
      const fits = (path: Path) => path.some(isGlob) && matchesEnd(scope, made, path)
      arrows.forEach((arrow, i) => {
        const [here, there] = [paths[i]!, paths[i + 1]!]
        if (fits(here)) for (const b of this.ends(scope, there, statement.line, false)) this.join(made, b, arrow, true, scope, statement, vars)
        if (fits(there)) for (const a of this.ends(scope, here, statement.line, false)) this.join(a, made, arrow, true, scope, statement, vars)
      })
    }
  }

  /** What a statement says of a connection: its label, its settings. */
  private onEdge(edge: Target & { deleted?: boolean }, statement: Pick<Statement, 'value' | 'map' | 'line'>, vars: Vars, rest: string[] = []): void {
    const { value, map, line } = statement
    if (rest.length === 0 && value?.type === 'null') {
      edge.deleted = true
      return
    }
    if (rest.length > 0) return this.setting(edge, rest, value, map, vars, line)
    if (value?.type === 'suspend') throw new DiagramFormatError('A connection is suspended where it is referred to: (a -> b)[0]: suspend', line)
    const spread = this.spreadOf(value, vars)
    if (value && !spread) this.setting(edge, ['label'], value, undefined, vars, line)
    for (const one of [...(spread ?? []), ...(map ?? [])]) {
      if (one.what.kind === 'filter') continue
      if (one.what.kind !== 'key' || !isKeyword(one.what.path[0]!)) throw new DiagramFormatError('A connection holds settings only, no boxes', one.line)
      this.setting(edge, one.what.path.map((s) => s.text.toLowerCase()), one.value, one.map, vars, one.line)
    }
  }

  private refer(said: Extract<What, { kind: 'ref' }>, scope: Obj, statement: Statement, vars: Vars): void {
    if (said.rest.length > 0 && !isKeyword(said.rest[0]!)) throw new DiagramFormatError('A connection holds settings only, no boxes', statement.line)
    const what = plainReference(said)
    if (!what) return this.referBranch(said, scope, statement, vars)
    if (statement.value?.type === 'suspend' && said.rest.length === 0) {
      const on = statement.value.on
      const named = [...what.scope, ...what.from, ...what.to].some(isGlob) ? this.matchEdges(scope, what, statement.line) : this.referred(what, scope, statement.line)
      const found = named.filter((edge) => this.passes(edge, filtersOf(statement), vars, scope))
      for (const edge of found) {
        edge.suspended = on
        // An edge brought back brings back its ends and what they are in.
        if (!on) for (const end of [edge.from, edge.to]) for (let at: Obj | undefined = end; at?.parent; at = at.parent) at.suspended = false
      }
      if (statement.map) for (const edge of found) this.onEdge(edge, { map: statement.map, line: statement.line }, vars)
      return
    }
    if ([...what.scope, ...what.from, ...what.to].some(isGlob)) {
      this.globs.push({ scope, statement, vars })
      return
    }
    for (const edge of this.referred(what, scope, statement.line)) this.onEdge(edge, statement, vars, said.rest.map((s) => s.text.toLowerCase()))
  }

  /** A connection to a connection referred to, `((a -> b)[0] -> c)[0]`: what is said of it goes with it. */
  private referBranch(what: Extract<What, { kind: 'ref' }>, scope: Obj, statement: Statement, vars: Vars): void {
    const { value, map, line } = statement
    if ([what.scope, what.from, what.to].some((end) => isPath(end) && end.some(isGlob))) throw new DiagramFormatError('A connection to a connection names its boxes, without globs', line)
    const at = this.resolve(scope, what.scope, false, line)
    const [from, to] = [what.from, what.to].map((end) => (at && isPath(end) ? this.resolve(at, end, false, line) : at && { scope: at, named: end as Named & { index: number } }))
    const found = from && to ? this.branchesBetween(from, to, what.arrow) : []
    const chosen = what.index === '*' ? found : found[what.index] ? [found[what.index]!] : []
    if (what.index !== '*' && chosen.length === 0) throw new DiagramFormatError(`No connection (${endText(what.from)} ${what.arrow} ${endText(what.to)})[${what.index}] to refer to`, line)
    const rest = what.rest.map((s) => s.text.toLowerCase())
    for (const branch of chosen) {
      if (value?.type !== 'suspend' || rest.length > 0) {
        this.onEdge(branch, statement, vars, rest)
        continue
      }
      branch.suspended = value.on
      if (map) this.onEdge(branch, { map, line }, vars)
    }
  }

  /** The connections a reference without globs names. */
  private referred(what: Named, scope: Obj, line: number): Edge[] {
    const at = this.resolve(scope, what.scope, false, line)
    const from = at && this.resolve(at, what.from, false, line)
    const to = at && this.resolve(at, what.to, false, line)
    const said = `(${[what.from, what.to].map((p) => p.map((s) => s.text).join('.')).join(` ${what.arrow} `)})[${what.index}]`
    if (!from || !to) throw new DiagramFormatError(`No connection ${said} to refer to`, line)
    const found = this.edgesBetween(from, to, what.arrow)
    const chosen = what.index === '*' ? found : found[what.index] ? [found[what.index]!] : []
    if (what.index !== '*' && chosen.length === 0) throw new DiagramFormatError(`No connection ${said} to refer to`, line)
    return chosen
  }

  /** The connections a reference with globs names, as they are now. */
  private matchEdges(scope: Obj, what: Named, line: number): Edge[] {
    return this.matchScope(scope, what.scope, line).flatMap((container) => {
      const found = this.edges.filter((edge) => !edge.deleted && matchesEnd(container, edge.from, what.from) && matchesEnd(container, edge.to, what.to) && edge.arrow === (what.arrow === '<-' ? '->' : what.arrow))
      return what.index === '*' ? found : found[what.index] ? [found[what.index]!] : []
    })
  }

  /** `suspend` or `unsuspend` said of boxes: of those a glob finds now, not of boxes made later. */
  private suspend(scope: Obj, statement: Statement, keys: Path, on: boolean, vars: Vars): void {
    const { map, line } = statement
    const glob = keys.some(isGlob)
    const found = glob ? matchGlob(scope, keys).filter((obj) => this.passes(obj, filtersOf(statement), vars, scope)) : [this.resolve(scope, keys, true, line)!]
    for (const obj of found) obj.suspended = on
    if (!map) return
    if (glob) this.globs.push({ scope, statement: { line, what: statement.what, map }, vars })
    else this.map(map, found[0]!, vars)
  }

  /** Whether a box or a connection passes a glob's filters, by what it says now. */
  /** `given`: what earlier globs gave, which a filter sees under what each says itself. */
  private passes(target: Target, filters: readonly Filter[], vars: Vars, scope: Obj, given?: ReadonlyMap<Target, ReadonlyMap<string, Said>>): boolean {
    const field: FieldOf = (one, key) => one.fields.get(key) ?? given?.get(one)?.get(key)
    return filters.every((filter) => {
      const said = this.said(filter.value ?? { type: 'text', text: 'true', vars: false }, vars, filter.line)
      const setting = isKeyword(filter.path[0]!) || (!filter.path[0]!.quoted && FILTERS.has(filter.path[0]!.text.toLowerCase()))
      // A key that is no setting names a box inside: the filter is about its label.
      const key = setting ? filter.path.map((s) => s.text.toLowerCase()).join('.') : undefined
      if (key !== undefined) return filterHolds(target, key, said, { scope, edges: this.edges, field }) !== filter.not
      const inside = 'children' in target ? this.resolve(target as Obj, filter.path, false, filter.line) : undefined
      return (inside !== undefined && filterHolds(inside, 'label', said, { scope, edges: this.edges, field })) !== filter.not
    })
  }

  /** What `suspend` left suspended, taken away: a box with all inside it, a connection. */
  private dropSuspended(): void {
    for (const obj of allObjects(this.root)) if (obj.suspended && !obj.deleted) this.drop(obj)
    for (const edge of this.edges) if (edge.suspended) edge.deleted = true
  }

  private edgesBetween(a: Obj, b: Obj, arrow: Arrow): Edge[] {
    const [from, to] = arrow === '<-' ? [b, a] : [a, b]
    const kind = arrow === '<-' ? '->' : arrow
    return this.edges.filter((edge) => !edge.deleted && edge.arrow === kind && ((edge.from === from && edge.to === to) || (kind !== '->' && edge.from === to && edge.to === from)))
  }

  /** The settings a statement of a class or a glob gives, into a map of their own. */
  private given(statements: readonly Statement[], value: Value | undefined, vars: Vars, line: number, rest: string[] = []): Map<string, Said> {
    const target: Target = { fields: new Map() }
    if (rest.length > 0) {
      this.setting(target, rest, value, statements, vars, line)
      return target.fields
    }
    const spread = this.spreadOf(value, vars)
    if (value && !spread && value.type !== 'null') this.setting(target, ['label'], value, undefined, vars, line)
    for (const one of [...(spread ?? []), ...statements]) {
      if (one.what.kind !== 'key' || !isKeyword(one.what.path[0]!)) continue
      this.setting(target, one.what.path.map((s) => s.text.toLowerCase()), one.value, one.map, vars, one.line)
    }
    return target.fields
  }

  /** D2's classes: their settings under a box's own and over what globs gave, a later class over an earlier one. */
  private applyClasses(fromGlobs: ReadonlyMap<Target, ReadonlySet<string>>): void {
    for (const target of [...allObjects(this.root), ...this.edges]) {
      const said = target.fields.get('class')
      if (!said) continue
      const names = said.list ?? [said.text]
      const fromClasses = new Map<string, Said>()
      for (const name of names) {
        for (const part of this.classes.get(name.trim().toLowerCase()) ?? []) {
          for (const [key, value] of this.given(part.statements, part.value, part.vars, part.line, part.rest)) fromClasses.set(key, value)
        }
      }
      const globs = fromGlobs.get(target)
      for (const [key, value] of fromClasses) if (!target.fields.has(key) || globs?.has(key)) target.fields.set(key, value)
    }
  }

  /** Globs: their settings under what a box or a connection says itself, a later glob over an earlier one; the keys each gave. */
  private applyGlobs(): Map<Target, Set<string>> {
    const given = new Map<Target, Map<string, Said>>()
    for (const glob of this.globs) {
      const { scope, statement, vars } = glob
      const filters = filtersOf(statement)
      const supported = filters.every(
        (filter) => filter.value === undefined || filter.value.type === 'text' || filter.value.type === 'array' || filter.value.type === 'block',
      )
      const { what } = statement
      const path = what.kind === 'ref' ? what.rest : (what as { path: Path }).path
      const keyword = what.kind === 'ref' ? 0 : settingAt(path, statement.value)
      const rest = keyword < 0 ? [] : path.slice(keyword).map((s) => s.text.toLowerCase())
      if (!supported) {
        this.globsNotApplied++
        this.globSettingsNotApplied.push(...this.given(statement.map ?? [], statement.value, vars, statement.line, rest).keys())
        continue
      }
      const targets: Target[] =
        what.kind === 'ref'
          ? this.matchEdges(scope, plainReference(what)!, statement.line).filter((edge) => edge.seq < (glob.until ?? Infinity))
          : matchGlob(scope, keyword < 0 ? path : path.slice(0, keyword)).filter((obj) => obj.seq < (glob.until ?? Infinity))
      for (const target of targets) {
        if (!this.passes(target, filters, vars, scope, given)) continue
        const fields = given.get(target) ?? new Map<string, Said>()
        for (const [key, value] of this.given(statement.map ?? [], statement.value, vars, statement.line, rest)) fields.set(key, value)
        given.set(target, fields)
      }
    }
    const gave = new Map<Target, Set<string>>()
    for (const [target, fields] of given) {
      const keys = new Set<string>()
      for (const [key, value] of fields) {
        if (target.fields.has(key)) continue
        target.fields.set(key, value)
        keys.add(key)
      }
      gave.set(target, keys)
    }
    return gave
  }

  private matchScope(scope: Obj, path: Path, line: number): Obj[] {
    if (path.length === 0) return [scope]
    return path.some(isGlob) ? matchGlob(scope, path) : [this.resolve(scope, path, false, line)].filter((o): o is Obj => o !== undefined)
  }
}

/** A reference to a connection between boxes, not one with a connection at an end. */
function plainReference(what: Extract<What, { kind: 'ref' }>): Named | undefined {
  const { scope, from, to, arrow, index } = what
  return isPath(from) && isPath(to) ? { scope, from, to, arrow, index } : undefined
}

/** An end of a connection as written, for a message. */
function endText(end: End): string {
  if (isPath(end)) return end.map((s) => s.text).join('.')
  const scope = end.scope.length > 0 ? `${endText(end.scope)}.` : ''
  return `${scope}(${endText(end.from)} ${end.arrow} ${endText(end.to)})[${end.index}]`
}

/** Where a path from a container leads, as the keys from the top: a box not made yet has its place too. */
function placeOf(scope: Obj, path: Path): string {
  const keys: string[] = []
  for (let at: Obj | undefined = scope; at?.parent; at = at.parent) keys.unshift(at.lower)
  for (const segment of path) {
    if (!segment.quoted && segment.text === '_') keys.pop()
    else keys.push(segment.text.toLowerCase())
  }
  return JSON.stringify(keys)
}

/** Whether two ends of connections to connections are the same: the same box, or the same connection named. */
function sameEnd(a: BranchEnd, b: BranchEnd): boolean {
  if (isObj(a) || isObj(b)) return a === b
  const ends = ({ scope, named }: { scope: Obj; named: Named }) => {
    const [from, to] = [named.from, named.to].map((path) => placeOf(scope, [...named.scope, ...path]))
    return named.arrow === '<-' ? { kind: '->', from: to!, to: from! } : { kind: named.arrow, from: from!, to: to! }
  }
  const [x, y] = [ends(a), ends(b)]
  return a.named.index === b.named.index && x.kind === y.kind && ((x.from === y.from && x.to === y.to) || (x.kind !== '->' && x.from === y.to && x.to === y.from))
}

interface Filter {
  not: boolean
  path: Path
  value?: Value
  line: number
}

/** The filters of a glob's statement: `&shape: person`, `!&label: x`. */
const filtersOf = (statement: Statement): Filter[] =>
  (statement.map ?? []).flatMap((one) => (one.what.kind === 'filter' ? [{ not: one.what.not, path: one.what.path, ...(one.value && { value: one.value }), line: one.line }] : []))

/** Every box made, in the order made: a container before what is in it. */
function allObjects(root: Obj): Obj[] {
  const all: Obj[] = []
  const walk = (obj: Obj) => {
    for (const child of obj.children.values()) {
      all.push(child)
      walk(child)
    }
  }
  walk(root)
  return all.sort((a, b) => a.seq - b.seq)
}

const globPattern = (text: string) => new RegExp(`^${text.split('*').map((part) => part.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('.*')}$`, 'i')

/** Whether keys, the way down from a container, match a glob's segments: `*` one key, `**` and `***` one or more. */
function matchesKeys(pattern: Path, keys: readonly string[]): boolean {
  if (pattern.length === 0) return keys.length === 0
  const [head, ...rest] = pattern as [Segment, ...Segment[]]
  if (isDeep(head)) {
    for (let take = 1; take <= keys.length; take++) if (matchesKeys(rest, keys.slice(take))) return true
    return false
  }
  if (keys.length === 0) return false
  const same = isGlob(head) ? globPattern(head.text).test(keys[0]!) : head.text.toLowerCase() === keys[0]!.toLowerCase()
  return same && matchesKeys(rest, keys.slice(1))
}

/** The boxes under a container that a path with globs matches. */
function matchGlob(scope: Obj, pattern: Path): Obj[] {
  const found: Obj[] = []
  const walk = (obj: Obj, keys: string[]) => {
    for (const child of obj.children.values()) {
      const down = [...keys, child.key]
      if (matchesKeys(pattern, down)) found.push(child)
      walk(child, down)
    }
  }
  walk(scope, [])
  return found.sort((a, b) => a.seq - b.seq)
}

/** Whether the box at an end of a connection is one a path (with globs or not) names from a container. */
function matchesEnd(scope: Obj, end: Obj, pattern: Path): boolean {
  const keys: string[] = []
  for (let at: Obj | undefined = end; at && at !== scope; at = at.parent) {
    keys.unshift(at.key)
    if (!at.parent) return false
  }
  return matchesKeys(pattern, keys)
}

/** The filters of D2 that are no keywords: a box without boxes, its depth, whether a connection names it, a connection's ends. */
const FILTERS = new Set(['leaf', 'level', 'connected', 'src', 'dst'])

/** Whether a filter of a glob holds for a box or a connection: a setting said so (one of a list, as of classes), or a box without boxes (`leaf`). */
type FieldOf = (target: Target, key: string) => Said | undefined

/** What a filter is read against: the glob's container, every connection, a setting as it stands. */
interface FilterContext {
  scope: Obj
  edges: readonly Edge[]
  field: FieldOf
}

function filterHolds(target: Target, key: string, said: Said, context: FilterContext): boolean {
  const { scope, edges, field } = context
  const wanted = (said.list ?? [said.text]).map((one) => one.trim().toLowerCase())
  const obj = 'children' in target ? (target as Obj) : undefined
  if (key === 'leaf' && obj) return wanted.includes(String(obj.children.size === 0))
  if (key === 'level' && obj) {
    let level = 0
    for (let at = obj.parent; at?.parent; at = at.parent) level++
    return wanted.includes(String(level))
  }
  if (key === 'connected' && obj) return wanted.includes(String(edges.some((edge) => edge.from === obj || edge.to === obj)))
  // A box without a label is filtered by its key, as D2 names it.
  if (key === 'label' && obj && field(obj, 'label') === undefined) return wanted.includes(obj.lower)
  // A connection's end: the box at a path from the glob's container, or what the box says.
  const [head, ...rest] = key.split('.')
  if ((head === 'src' || head === 'dst') && 'from' in target) {
    const end = head === 'src' ? (target as Edge).from : (target as Edge).to
    if (rest.length > 0) return filterHolds(end, rest.join('.'), said, context)
    const keys: string[] = []
    for (let at: Obj | undefined = end; at && at !== scope; at = at.parent) keys.unshift(at.lower)
    return wanted.some((one) => one.split('.').map((part) => part.trim()).join('.') === keys.join('.'))
  }
  const has = field(target, key)
  return has !== undefined && (has.list ?? [has.text]).some((one) => wanted.includes(one.trim().toLowerCase()))
}

/** The names in a grid map, each once, in the order first written: cells apart by spaces, `_` an empty one, a name in quotes as said. */
function gridCells(text: string): Segment[] {
  const cells: Segment[] = []
  const seen = new Set<string>()
  for (const [, double, single, bare] of text.matchAll(/"((?:[^"\\]|\\.)*)"|'((?:[^']|'')*)'|(\S+)/g)) {
    const cell: Segment =
      double !== undefined ? { text: double.replace(/\\(.)/g, (_, c: string) => ESCAPES[c] ?? c), quoted: true } : single !== undefined ? { text: single.replace(/''/g, "'"), quoted: true } : { text: bare!, quoted: false }
    if ((!cell.quoted && cell.text === '_') || cell.text.trim() === '' || seen.has(cell.text.toLowerCase())) continue
    seen.add(cell.text.toLowerCase())
    cells.push(cell)
  }
  return cells
}

/** A block string's text: its lines without the indentation they share, without empty lines around. */
function dedent(text: string): string {
  const lines = text.split('\n').map((line) => line.replace(/\r$/, ''))
  while (lines.length > 0 && lines[0]!.trim() === '') lines.shift()
  while (lines.length > 0 && lines.at(-1)!.trim() === '') lines.pop()
  const indent = Math.min(...lines.filter((line) => line.trim() !== '').map((line) => /^[ \t]*/.exec(line)![0].length))
  return lines.map((line) => line.slice(Number.isFinite(indent) ? indent : 0).trimEnd()).join('\n')
}

// Making it ours.

/** D2's shapes as ours; `rectangle` and `square` are a plain box, `code` a text, a person and C4's person a person. */
const SHAPES: Record<string, BoxShape | 'plain' | 'person'> = tableOf({
  rectangle: 'plain',
  square: 'plain',
  page: 'page',
  parallelogram: 'parallelogram',
  document: 'document',
  cylinder: 'cylinder',
  queue: 'queue',
  package: 'folder',
  step: 'step',
  callout: 'callout',
  'stored-data': 'storedData',
  person: 'person',
  'c4-person': 'person',
  diamond: 'diamond',
  oval: 'stadium',
  circle: 'circle',
  hexagon: 'hexagon',
  cloud: 'cloud',
  text: 'text',
  code: 'text',
})
const COLUMN_KEYS: Record<string, ColumnKey> = tableOf({ 'primary-key': 'primary', primary_key: 'primary', 'foreign-key': 'foreign', foreign_key: 'foreign', unique: 'unique' })
/** D2's older spellings of shapes, with an underscore. */
const UNDERSCORED: Record<string, string> = tableOf({ sql_table: 'sql-table', stored_data: 'stored-data' })
const KEY_ORDER: ColumnKey[] = ['primary', 'foreign', 'unique']
const OPERATOR = new RegExp(`^(${INTERACTION_OPERATORS.filter((o) => o !== 'ref').join('|')})\\b\\s*(.*)$`, 'is')

/** A box's shape as D2 names it now: in lower case, `sql-table` for `sql_table`. */
const shapeOf = (obj: Obj) => {
  const said = obj.fields.get('shape')?.text.trim().toLowerCase()
  return said === undefined ? undefined : (UNDERSCORED[said] ?? said)
}
/** Whether a box is a sequence diagram: by its shape, in either spelling, or by its layout. */
const isSequence = (obj: Obj) => {
  const shape = shapeOf(obj)
  return shape === 'sequence_diagram' || shape === 'sequence-diagram' || obj.fields.get('layout')?.text.trim().toLowerCase() === 'sequence'
}
/** A note's shape is part of the note counted. */
const NOTE_SETTINGS: ReadonlySet<string> = new Set(['shape'])
/** The settings that make a sequence diagram one, taken when it is read as one. */
const SEQUENCE_SETTINGS = ['shape', 'layout']
const yes = (said: Said | undefined) => said !== undefined && !['false', '0', ''].includes(said.text.trim().toLowerCase())
const oneLine = (text: string) => text.replace(/\s*[\r\n]+\s*/g, ' ').trim()
const withoutBrackets = (text: string) => text.trim().replace(/^\[([\s\S]*)\]$/, '$1').trim()

/** Whether a text is a colour at all (a value, a name of CSS or of ours, transparent): else a colour of a theme of D2's, which we do not read. */
const isColour = (text: string) => {
  const said = text.trim().toLowerCase()
  return said === 'transparent' || said === 'none' || isFillColour(said) || isLineColour(said) || /^#([0-9a-f]{3,4}|[0-9a-f]{6}|[0-9a-f]{8})$/.test(colourAsHex(said))
}

/**
 * A box's name and description from its label: its first line that says something, then the rest;
 * of markdown its first heading, else its first line, without the markup. An empty label is an
 * empty name, as D2 draws it; a box without a label is named by its key.
 */
function named(said: Said | undefined, key: string): { name: string; description?: string } {
  if (said === undefined) return { name: key.trim() || 'Box' }
  const lines = said.text.split('\n')
  const first = lines.findIndex((line) => line.trim() !== '')
  if (first < 0) return { name: '' }
  const markdown = said.tag !== undefined && MARKDOWN.has(said.tag.toLowerCase())
  const heading = markdown ? lines.findIndex((line) => HEADING.test(line)) : -1
  const at = heading >= 0 ? heading : first
  const description = lines
    .filter((_, i) => i !== at)
    .join('\n')
    .trim()
  const name = markdown ? plainMarkdown(lines[at]!) : lines[at]!.trim()
  return { name, ...(description !== '' && { description }) }
}

const MARKDOWN = new Set(['md', 'markdown'])
const HEADING = /^ {0,3}#{1,6}(\s|$)/

/** A line of markdown as plain text: no heading marks, emphasis, code ticks, links or tags. */
function plainMarkdown(line: string): string {
  return line
    .replace(/^ {0,3}#{1,6}(\s+|$)/, '')
    .replace(/\s+#+\s*$/, '')
    .replace(/^\s*(>\s*)+/, '')
    .replace(/^\s*([-*+]|\d+[.)])\s+/, '')
    .replace(/!?\[([^\]]*)\]\([^)]*\)/g, '$1')
    .replace(/<[^>]+>/g, '')
    .replace(/(\*\*|__|~~)(.+?)\1/g, '$2')
    .replace(/(^|[^\w*])\*(?!\s)(.+?)\*(?![\w*])/g, '$1$2')
    .replace(/(^|\W)_(?!\s)(.+?)_(?!\w)/g, '$1$2')
    .replace(/`+([^`]*)`+/g, '$1')
    .trim()
}

/** What is left out, as it is counted while the board is read. */
class Left {
  direction?: string
  directions = 0
  layout?: string
  layouts: string[] = []
  icons = 0
  tooltips = 0
  annotations = 0
  links = 0
  positions = 0
  labelPositions = 0
  sizes = 0
  shapes: string[] = []
  grids = 0
  borders = 0
  colours: string[] = []
  animations = 0
  solid = 0
  several = 0
  opacities = 0
  styles: string[] = []
  arrowheads = 0
  bothWays = 0
  noArrows = 0
  columnEnds = 0
  constraints: string[] = []
  namelessMembers = 0
  notes = 0
  groups = 0
  sequences = 0
  settings: string[] = []

  /** The settings of a box, a connection or the board that no part of ours took, each counted where it belongs. */
  account(target: Target, what: 'box' | 'edge' | 'board', used: ReadonlySet<string>): void {
    const once = new Set<string>()
    const tally = (kind: 'icons' | 'tooltips' | 'annotations' | 'links' | 'positions' | 'labelPositions' | 'sizes' | 'grids' | 'borders' | 'animations' | 'solid' | 'several' | 'opacities' | 'arrowheads' | 'directions', key: string = kind) => {
      if (once.has(key)) return
      once.add(key)
      this[kind]++
    }
    for (const [key, said] of target.fields) {
      if (used.has(key) || key === 'label' || key === 'class') continue
      if (key === 'icon' || (key.startsWith('icon.') && key !== 'icon.near')) tally('icons')
      else if (key === 'tooltip' || key.startsWith('tooltip.')) tally('tooltips')
      else if (key === 'annotation' || key.startsWith('annotation.')) tally('annotations')
      else if (key === 'link' || key.startsWith('link.')) tally('links')
      else if (key === 'near' || key === 'top' || key === 'left') tally('positions')
      else if (key === 'label.near' || key === 'icon.near') tally('labelPositions')
      else if (key === 'width' || key === 'height') tally('sizes')
      else if (key === 'direction') {
        if (what === 'board') this.direction = said.text.trim()
        else tally('directions')
      } else if (key === 'layout') {
        const layout = said.text.trim()
        if (layout.toLowerCase() === 'grid') tally('grids')
        else if (what === 'board') this.layout = layout
        else this.layouts.push(layout)
      } else if (key.startsWith('layout.')) {
        // How the layout is set up (a grid's columns): counted with it.
      } else if (key === 'elk-layer-constraint') tally('positions')
      else if (key.startsWith('grid-') || key === 'vertical-gap' || key === 'horizontal-gap') tally('grids')
      else if (key.startsWith('source-arrowhead')) tally('arrowheads', 'source')
      else if (key.startsWith('target-arrowhead')) tally('arrowheads', 'target')
      else if (key === 'style.stroke' && what === 'box') tally('borders')
      else if (key === 'style.animated') {
        if (yes(said)) tally('animations')
      } else if (key === 'style.3d') {
        if (yes(said)) tally('solid')
      } else if (key === 'style.multiple') {
        if (yes(said)) tally('several')
      } else if (key === 'style.opacity') tally('opacities')
      else if (key.startsWith('style.')) {
        if (said.text.trim().toLowerCase() !== 'false') this.styles.push(key.slice('style.'.length))
      } else this.settings.push(key)
    }
  }

  words(board: Board): string[] {
    const names = (list: readonly string[]) => [...new Set(list)].map((name) => JSON.stringify(name)).join(', ')
    const listedCount = (list: readonly string[], one: string, many: string) => (list.length > 0 ? [`${counted(list.length, one, many)} (${names(list)})`] : [])
    const count = (n: number, one: string, many: string) => (n > 0 ? [counted(n, one, many)] : [])
    return [
      ...listedCount(board.boards.layers, 'layer', 'layers'),
      ...listedCount(board.boards.scenarios, 'scenario', 'scenarios'),
      ...listedCount(board.boards.steps, 'step', 'steps'),
      ...listedCount(board.imports, 'import', 'imports'),
      ...(this.direction !== undefined ? [`the direction ${JSON.stringify(this.direction)}`] : []),
      ...count(this.directions, 'direction of a container', 'directions of containers'),
      ...(this.layout !== undefined ? [`the layout ${JSON.stringify(this.layout)}`] : []),
      ...listedCount(this.layouts, 'layout of a container', 'layouts of containers'),
      ...(board.settings.length > 0 ? [`the D2 settings (${names(board.settings)})`] : []),
      ...count(this.icons, 'icon', 'icons'),
      ...count(this.tooltips, 'tooltip', 'tooltips'),
      ...count(this.annotations, 'annotation', 'annotations'),
      ...count(this.links, 'link', 'links'),
      ...count(this.positions, 'position', 'positions'),
      ...count(this.labelPositions, 'position of a label', 'positions of labels'),
      ...count(this.sizes, 'size', 'sizes'),
      ...listedCount(this.shapes, 'shape Drillgram does not have', 'shapes Drillgram does not have'),
      ...count(this.grids, 'grid', 'grids'),
      ...count(this.borders, 'border colour', 'border colours'),
      ...listedCount(this.colours, 'colour Drillgram does not read', 'colours Drillgram does not read'),
      ...count(this.animations, 'animation', 'animations'),
      ...count(this.solid, 'box drawn in 3D', 'boxes drawn in 3D'),
      ...count(this.several, 'box drawn as several', 'boxes drawn as several'),
      ...count(this.opacities, 'opacity', 'opacities'),
      ...listedCount(this.styles, 'other style', 'other styles'),
      ...count(this.arrowheads, 'arrowhead', 'arrowheads'),
      ...(this.bothWays > 0 ? [`the back ${this.bothWays === 1 ? 'arrow' : 'arrows'} of ${counted(this.bothWays, 'two-way connection', 'two-way connections')}`] : []),
      ...count(this.noArrows, 'connection without arrows', 'connections without arrows'),
      ...count(board.branches.length, 'connection to a connection', 'connections to connections'),
      ...(this.columnEnds > 0 ? [`the columns at the ends of ${counted(this.columnEnds, 'connection', 'connections')}`] : []),
      ...listedCount(this.constraints, 'column constraint', 'column constraints'),
      ...count(this.namelessMembers, 'class member without a name', 'class members without a name'),
      ...count(this.notes, 'note', 'notes'),
      ...count(this.groups, 'group of messages', 'groups of messages'),
      ...(this.sequences > 0 ? [`the order of the messages of ${counted(this.sequences, 'sequence diagram', 'sequence diagrams')}`] : []),
      ...(board.globsNotApplied > 0
        ? [
            `${counted(board.globsNotApplied, 'glob with a filter Drillgram does not read', 'globs with filters Drillgram does not read')}${board.globSettingsNotApplied.length > 0 ? ` (setting ${names(board.globSettingsNotApplied)})` : ''}`,
          ]
        : []),
      ...listedCount(this.settings, 'other setting', 'other settings'),
    ]
  }
}

/** A sequence diagram's parts: its actors, what in its groups stands for them, its groups, and the notes and spans on its actors. */
interface Sequence {
  actors: Obj[]
  /** Each actor, and each key in a group that names one, to its actor. */
  actorOf: Map<Obj, Obj>
  groups: Set<Obj>
  notes: Obj[]
  /** The edges of its messages, in their order. */
  messages: Edge[]
}

function analyseSequence(sequence: Obj, edges: readonly Edge[]): Sequence {
  const inside = (obj: Obj) => {
    for (let at: Obj | undefined = obj; at; at = at.parent) if (at === sequence) return true
    return false
  }
  const messages = edges.filter((edge) => inside(edge.scope))
  // A group holds messages; a key under the diagram that holds none is an actor.
  const holding = new Set<Obj>()
  for (const edge of messages) for (let at: Obj | undefined = edge.scope; at && at !== sequence; at = at.parent) holding.add(at)
  const actors: Obj[] = []
  const actorOf = new Map<Obj, Obj>()
  const byKey = new Map<string, Obj>()
  const groups = new Set<Obj>()
  const walk = (container: Obj) => {
    for (const child of [...container.children.values()].sort((a, b) => a.seq - b.seq)) {
      if (holding.has(child)) {
        groups.add(child)
        walk(child)
        continue
      }
      const actor = byKey.get(child.lower)
      if (actor) actorOf.set(child, actor)
      else {
        byKey.set(child.lower, child)
        actors.push(child)
        actorOf.set(child, child)
      }
    }
  }
  walk(sequence)
  // Under an actor: a span where a message starts or ends, else a note.
  const reached = new Set<Obj>()
  for (const edge of messages) for (const end of [edge.from, edge.to]) for (let at: Obj | undefined = end; at && !actorOf.has(at); at = at.parent) reached.add(at)
  const notes = [...actorOf.keys()].flatMap((actor) => [...actor.children.values()].filter((child) => !reached.has(child))).sort((a, b) => a.seq - b.seq)
  return { actors: actors.sort((a, b) => a.seq - b.seq), actorOf, groups, notes, messages }
}

/** The actor a message's end stands for: its actor, or the actor of the span it is on. */
function actorFor(sequence: Sequence, end: Obj): Obj | undefined {
  for (let at: Obj | undefined = end; at; at = at.parent) {
    const actor = sequence.actorOf.get(at)
    if (actor) return actor
    if (sequence.groups.has(at)) return undefined
  }
  return undefined
}

class Builder {
  readonly left = new Left()
  /** The groups of sequence diagrams read as boxes, as messages run to them. */
  private readonly groupBoxes = new Set<Obj>()
  private readonly ids = new Map<Obj, string>()
  private readonly taken = new Set<string>()

  constructor(private readonly board: Board) {}

  private idOf(obj: Obj): string {
    let id = this.ids.get(obj)
    if (id !== undefined) return id
    let base = obj.key.replace(/[^A-Za-z0-9_]/g, '_')
    if (!ELEMENT_ID.test(base)) base = `n_${base}`
    id = base
    for (let n = 2; this.taken.has(id.toLowerCase()); n++) id = `${base}_${n}`
    this.taken.add(id.toLowerCase())
    this.ids.set(obj, id)
    return id
  }

  /** A box of ours: its kind, name, shape, fill, and for a table its columns, for a class its UML. */
  private element(obj: Obj, inside: Obj | undefined): DiagramElement {
    const used = new Set(['shape', 'style.fill'])
    const shape = shapeOf(obj)
    const label = obj.fields.get('label')
    const { name, description } = named(label, obj.key)
    let ours: BoxShape | 'person' | undefined
    let columns: TableColumn[] | undefined
    let uml: UmlElement | undefined
    if (shape === 'sql-table') {
      ours = 'table'
      columns = [...obj.children.values()].sort((a, b) => a.seq - b.seq).map((column) => this.column(column))
    } else if (shape === 'class') {
      uml = this.umlClass(obj)
    } else if (isSequence(obj)) {
      // Read as a box with its actors in it (the caller says so).
      for (const setting of SEQUENCE_SETTINGS) used.add(setting)
    } else if (shape !== undefined) {
      const found = SHAPES[shape]
      if (found === undefined) this.left.shapes.push(shape)
      else if (found !== 'plain') ours = found
    } else if (label?.tag !== undefined) ours = 'text'
    const fill = this.fill(obj)
    this.left.account(obj, 'box', used)
    return {
      id: this.idOf(obj),
      kind: ours === 'person' ? 'person' : 'box',
      name,
      ...(description !== undefined && { description }),
      ...(ours !== undefined && ours !== 'person' && { shape: ours }),
      ...(columns !== undefined && columns.length > 0 && { columns }),
      ...(fill !== undefined && { fill }),
      ...(inside !== undefined && { inside: this.idOf(inside) }),
      ...(uml !== undefined && { uml }),
    }
  }

  private fill(obj: Obj) {
    const said = obj.fields.get('style.fill')
    if (!said) return undefined
    const fill = nearestFillColour(said.text)
    if (fill === undefined && !isColour(said.text)) this.left.colours.push(said.text.trim())
    return fill
  }

  private column(obj: Obj): TableColumn {
    const type = obj.fields.get('label')?.text.trim()
    const said = obj.fields.get('constraint')
    const constraints = said ? (said.list ?? [said.text]).map((one) => one.trim()).filter((one) => one !== '') : []
    const keys = constraints.map((one) => COLUMN_KEYS[one.toLowerCase()])
    const key = KEY_ORDER.find((one) => keys.includes(one))
    constraints.forEach((one, i) => {
      if (keys[i] === undefined || keys[i] !== key || keys.indexOf(key) !== i) this.left.constraints.push(one)
    })
    this.left.account(obj, 'box', new Set(['constraint']))
    this.accountBelow(obj)
    return { name: obj.key.trim() || 'column', ...(type && { type }), ...(key && { key }) }
  }

  /** A D2 class as a UML class: its keys with brackets its operations, the others its attributes, their values the types. */
  private umlClass(obj: Obj): UmlElement {
    const attributes: UmlAttribute[] = []
    const operations: UmlOperation[] = []
    for (const field of [...obj.children.values()].sort((a, b) => a.seq - b.seq)) {
      const key = field.key.trim()
      if (key === '') {
        this.left.namelessMembers++
        continue
      }
      const type = field.fields.get('label')?.text.trim() ?? ''
      if (isOperationText(key)) {
        // D2 writes a parameter as Go does, its type after its name: `scale(factor float)`.
        const text = `${goParameters(key)}${type ? `: ${type}` : ''}`
        operations.push(parseOperation(text) ?? parseOperation(text, { mermaid: true }) ?? { name: key })
      } else {
        const attribute = parseAttribute(key) ?? { name: key }
        attributes.push(type ? { ...attribute, type } : attribute)
      }
      this.left.account(field, 'box', new Set())
      this.accountBelow(field)
    }
    return tidyUmlElement({ metaclass: 'Class', attributes, operations })!
  }

  /** What stands under a part that holds nothing of ours (a column, a field): its settings counted. */
  private accountBelow(obj: Obj): void {
    for (const child of obj.children.values()) {
      this.left.account(child, 'box', new Set())
      this.accountBelow(child)
    }
  }

  /** A connection of ours: its label, colour and dashes. */
  private relationship(edge: Edge, from: string, to: string): Relationship {
    const used = new Set<string>()
    const label = edge.fields.get('label')
    const text = label ? oneLine(label.text) : ''
    let colour: LineColour | undefined
    const stroke = edge.fields.get('style.stroke')
    if (stroke) {
      colour = nearestLineColour(stroke.text)
      if (colour === undefined && !isColour(stroke.text)) this.left.colours.push(stroke.text.trim())
      used.add('style.stroke')
    }
    const line = this.dashes(edge, used)
    if (edge.arrow === '<->') this.left.bothWays++
    if (edge.arrow === '--') this.left.noArrows++
    this.left.account(edge, 'edge', used)
    return { from, to, ...(text !== '' && { label: text }), ...(colour !== undefined && { colour }), ...(line !== undefined && { line }) }
  }

  /** A connection's dashes: up to 2 dotted, more dashed, as D2 draws them. */
  private dashes(edge: Edge, used: Set<string>): LineStyle | undefined {
    const said = edge.fields.get('style.stroke-dash')
    if (!said) return undefined
    const dash = Number(said.text.trim())
    if (!Number.isFinite(dash)) return undefined
    used.add('style.stroke-dash')
    return dash <= 0 ? undefined : dash <= 2 ? 'dotted' : 'dashed'
  }

  /** The text near the top of the board, alone and joined to nothing: the diagram's title. */
  private title(boxes: readonly Obj[], ends: ReadonlySet<Obj>): Obj | undefined {
    return boxes.find(
      (obj) => obj.parent === this.board.root && obj.children.size === 0 && shapeOf(obj) === 'text' && /^top-/.test(obj.fields.get('near')?.text.trim().toLowerCase() ?? '') && !ends.has(obj),
    )
  }

  build(): Diagram {
    const root = this.board.root
    const edges = this.board.edges.filter((edge) => !edge.deleted && !edge.from.deleted && !edge.to.deleted)
    // A sequence diagram that is the whole file: an interaction.
    const only = [...root.children.values()]
    const whole = isSequence(root) ? root : only.length === 1 && isSequence(only[0]!) && edges.every((edge) => edge.scope !== root) ? only[0] : undefined
    if (whole) {
      const diagram = this.interaction(whole, edges)
      if (diagram) return diagram
    }
    return this.boxes(edges)
  }

  private boxes(edges: readonly Edge[]): Diagram {
    const root = this.board.root
    // Which box each key is: a table's columns, a class's fields and a sequence diagram's groups,
    // notes and spans are none.
    const boxes: { obj: Obj; inside?: Obj }[] = []
    const boxOf = new Map<Obj, Obj>()
    const sequences: Sequence[] = []
    const visit = (container: Obj, inside: Obj | undefined) => {
      for (const child of container.children.values()) {
        boxes.push({ obj: child, ...(inside && { inside }) })
        boxOf.set(child, child)
        const shape = shapeOf(child)
        if (shape === 'sql-table' || shape === 'class') {
          for (const part of allObjects(child)) boxOf.set(part, child)
        } else if (isSequence(child)) this.sequenceBoxes(child, edges, boxes, boxOf, sequences)
        else visit(child, child)
      }
    }
    if (isSequence(root)) this.sequenceBoxes(root, edges, boxes, boxOf, sequences)
    else visit(root, undefined)
    const boxFor = (obj: Obj): Obj | undefined => {
      for (let at: Obj | undefined = obj; at && at !== root; at = at.parent) {
        const box = boxOf.get(at)
        if (box) return box
      }
      return undefined
    }
    const ends = new Set(edges.flatMap((edge) => [boxFor(edge.from), boxFor(edge.to)]).filter((o): o is Obj => o !== undefined))
    boxes.sort((a, b) => a.obj.seq - b.obj.seq)
    const title = this.title(
      boxes.map((box) => box.obj),
      ends,
    )
    const elements: DiagramElement[] = []
    for (const { obj, inside } of boxes) {
      if (obj === title) continue
      elements.push(this.element(obj, inside))
    }
    const relationships: Relationship[] = []
    for (const edge of edges) {
      const [from, to] = [boxFor(edge.from), boxFor(edge.to)]
      if (!from || !to || from === title || to === title) continue
      const atColumn = (end: Obj) => boxFor(end) !== end && shapeOf(boxFor(end)!) === 'sql-table'
      if (atColumn(edge.from) || atColumn(edge.to)) this.left.columnEnds++
      relationships.push(this.relationship(edge, this.idOf(from), this.idOf(to)))
    }
    for (const sequence of sequences) {
      this.left.sequences++
      this.left.notes += sequence.notes.length
      this.left.groups += sequence.groups.size
      for (const group of sequence.groups) if (!this.groupBoxes.has(group)) this.left.account(group, 'box', new Set())
    }
    this.left.account(root, 'board', new Set(isSequence(root) ? SEQUENCE_SETTINGS : []))
    if (title) this.left.account(title, 'box', new Set(['shape', 'near']))
    const notation = elements.length > 0 && elements.every((element) => element.uml?.metaclass === 'Class') ? 'umlClass' : undefined
    return {
      level: 'context',
      ...(title && { title: oneLine(title.fields.get('label')?.text ?? title.key) || title.key }),
      elements,
      relationships,
      ...(notation && { notation }),
    }
  }

  /** A sequence diagram among other boxes: its actors are boxes in it, its messages connections. */
  private sequenceBoxes(sequence: Obj, edges: readonly Edge[], boxes: { obj: Obj; inside?: Obj }[], boxOf: Map<Obj, Obj>, sequences: Sequence[]): void {
    const read = analyseSequence(sequence, edges)
    sequences.push(read)
    const inside = sequence === this.board.root ? undefined : sequence
    for (const actor of read.actors) {
      boxes.push({ obj: actor, ...(inside && { inside }) })
      boxOf.set(actor, actor)
    }
    for (const [key, actor] of read.actorOf) {
      boxOf.set(key, actor)
      for (const below of allObjects(key)) boxOf.set(below, actor)
    }
    // A group a message runs to is a box, inside the nearest box around it, so that the message lands.
    const reached = new Set([...read.groups].filter((group) => read.messages.some((edge) => edge.from === group || edge.to === group)))
    for (const group of [...reached].sort((a, b) => a.seq - b.seq)) {
      let around: Obj | undefined = group.parent
      while (around && around !== sequence && !reached.has(around)) around = around.parent
      const box = around === sequence ? inside : around
      boxes.push({ obj: group, ...(box && { inside: box }) })
      boxOf.set(group, group)
      this.groupBoxes.add(group)
    }
    for (const group of read.groups) if (inside && !reached.has(group)) boxOf.set(group, sequence)
    for (const note of read.notes) this.left.account(note, 'box', NOTE_SETTINGS)
    for (const [key, actor] of read.actorOf) {
      if (key !== actor) this.left.account(key, 'box', new Set())
      for (const below of allObjects(key)) if (!read.notes.includes(below)) this.left.account(below, 'box', new Set())
    }
  }

  /** A sequence diagram that is the whole file, as an interaction; none when a message runs to what is no actor. */
  private interaction(sequence: Obj, edges: readonly Edge[]): Diagram | undefined {
    const read = analyseSequence(sequence, edges)
    if (read.messages.length !== edges.length) return undefined
    if (read.messages.some((edge) => !actorFor(read, edge.from) || !actorFor(read, edge.to))) return undefined
    const used = new Set<string>()
    for (const actor of read.actors) this.idOf(actor)
    const fragmentIds = new Set<string>()
    const groupsLeft: Obj[] = []
    const notesLeft: Obj[] = []
    type Item = { seq: number; make: () => InteractionFragment[] }

    const message = (edge: Edge): InteractionFragment => {
      const label = edge.fields.get('label')
      let text = label ? oneLine(label.text) : ''
      const usedHere = new Set<string>()
      const dashed = this.dashes(edge, usedHere) !== undefined
      let kind: MessageKind = dashed ? 'reply' : 'sync'
      for (const [mark, said] of [['«create»', 'create'], ['«destroy»', 'destroy']] as const) {
        if (text.startsWith(mark)) {
          kind = said
          text = text.slice(mark.length).trim()
        }
      }
      if (edge.arrow === '<->') this.left.bothWays++
      if (edge.arrow === '--') this.left.noArrows++
      this.left.account(edge, 'edge', usedHere)
      return { id: '', kind, from: this.idOf(actorFor(read, edge.from)!), to: this.idOf(actorFor(read, edge.to)!), text: text || 'message' }
    }
    const fragmentId = (obj: Obj) => {
      let id = obj.key.trim() || 'f'
      for (let n = 2; fragmentIds.has(id); n++) id = `${obj.key.trim() || 'f'}_${n}`
      fragmentIds.add(id)
      return id
    }
    const items = (container: Obj): InteractionFragment[] => {
      const found: Item[] = []
      for (const edge of read.messages) if (edge.scope === container) found.push({ seq: edge.seq, make: () => [message(edge)] })
      for (const child of container.children.values()) {
        if (read.groups.has(child)) {
          found.push({ seq: child.seq, make: () => group(child) })
          continue
        }
        for (const note of child.children.values()) {
          if (!read.notes.includes(note)) continue
          const ref = /^ref\s+([\s\S]+)$/i.exec(oneLine(note.fields.get('label')?.text ?? ''))
          if (!ref) {
            notesLeft.push(note)
            continue
          }
          found.push({
            seq: note.seq,
            make: () => {
              this.left.account(note, 'box', NOTE_SETTINGS)
              return [{ id: fragmentId(note), operator: 'ref', operands: [], text: ref[1]!.trim(), covers: [this.idOf(read.actorOf.get(child)!)] }]
            },
          })
        }
      }
      return found.sort((a, b) => a.seq - b.seq).flatMap((item) => item.make())
    }
    const operatorOf = (obj: Obj) => OPERATOR.exec(oneLine(obj.fields.get('label')?.text ?? ''))
    const group = (obj: Obj): InteractionFragment[] => {
      const operator = operatorOf(obj)
      this.left.account(obj, 'box', new Set())
      if (!operator) {
        groupsLeft.push(obj)
        return items(obj)
      }
      const id = fragmentId(obj)
      const guard = withoutBrackets(operator[2] ?? '')
      const own = read.messages.some((edge) => edge.scope === obj)
      const inner = [...obj.children.values()].filter((child) => read.groups.has(child))
      const asOperands = !own && inner.length > 0 && inner.every((child) => !operatorOf(child)) && [...obj.children.values()].every((child) => read.groups.has(child) || child.children.size === 0)
      const operands: InteractionOperand[] = asOperands
        ? inner
            .sort((a, b) => a.seq - b.seq)
            .map((child, at) => {
              this.left.account(child, 'box', new Set())
              const said = withoutBrackets(oneLine(child.fields.get('label')?.text ?? ''))
              const guarded = said !== '' ? said : at === 0 && guard !== '' ? guard : ''
              return { ...(guarded !== '' && { guard: guarded }), fragments: items(child) }
            })
        : [{ ...(guard !== '' && { guard }), fragments: items(obj) }]
      return [{ id, operator: operator[1]!.toLowerCase() as InteractionOperator, operands }]
    }
    // Ids of groups first, so that a message never takes one.
    const fragments = items(sequence)
    let n = 0
    const number = (list: InteractionFragment[]) => {
      for (const fragment of list) {
        if ('kind' in fragment) {
          let id: string
          do id = `m${++n}`
          while (fragmentIds.has(id))
          fragment.id = id
        } else fragment.operands.forEach((operand) => number(operand.fragments))
      }
    }
    number(fragments)
    this.left.notes += notesLeft.length
    for (const note of notesLeft) this.left.account(note, 'box', NOTE_SETTINGS)
    this.left.groups += groupsLeft.length
    const elements = read.actors.map((actor) => this.element(actor, undefined))
    // Spans on the actors draw what the messages say: nothing more to count than their settings.
    for (const [key, actor] of read.actorOf) {
      if (key !== actor) this.left.account(key, 'box', new Set())
      for (const below of allObjects(key)) if (!read.notes.includes(below)) this.left.account(below, 'box', new Set())
    }
    if (sequence !== this.board.root) {
      this.left.account(this.board.root, 'board', used)
      this.left.account(sequence, 'box', new Set(SEQUENCE_SETTINGS))
    } else this.left.account(sequence, 'board', new Set(SEQUENCE_SETTINGS))
    const label = sequence !== this.board.root ? sequence.fields.get('label') : undefined
    const interaction: Interaction = { lifelines: elements.map((element) => ({ object: element.id })), fragments }
    return {
      level: 'context',
      ...(label && oneLine(label.text) !== '' && { title: oneLine(label.text) }),
      elements,
      relationships: [],
      notation: 'umlSequence',
      interaction,
    }
  }
}

/** A method's parameters as UML writes them: `scale(factor float)` as `scale(factor: float)`. */
function goParameters(key: string): string {
  const open = key.indexOf('(')
  const close = key.lastIndexOf(')')
  if (open < 0 || close < open) return key
  const parameters = key
    .slice(open + 1, close)
    .split(',')
    .map((part) => {
      const trimmed = part.trim()
      if (trimmed.includes(':')) return trimmed
      const pair = /^(\S+)\s+(\S[\s\S]*)$/.exec(trimmed)
      return pair ? `${pair[1]}: ${pair[2]}` : trimmed
    })
  return `${key.slice(0, open)}(${parameters.filter((p) => p !== '').join(', ')})${key.slice(close + 1)}`
}

/** What Drillgram's own export writes at its top: the C4 level in `vars`. */
const OUR_EXPORT = /^vars: \{\r?\n {2}c4-level: \w+\r?$/m

/**
 * Reads D2 from anywhere (d2lang.com) for the import: the diagram, and in words what it left out.
 * A file Drillgram wrote is read exactly as written. Throws `DiagramFormatError` with a 1-based
 * `line` where the text does not read as D2.
 */
export function readD2(text: string): TextRead {
  if (OUR_EXPORT.test(text)) {
    try {
      return { diagram: d2Format.parse(text), left: [] }
    } catch {
      // Edited by hand: read as D2 in general.
    }
  }
  const board = new Board()
  board.run(new Reader(text).document())
  const builder = new Builder(board)
  const diagram = builder.build()
  validateDiagram(diagram)
  return { diagram, left: builder.left.words(board) }
}
