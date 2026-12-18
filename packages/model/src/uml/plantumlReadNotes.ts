import { DiagramFormatError } from '../diagram/model'
import type { PumlLine } from './plantumlReadLines'

// A note as PlantUML writes it in any of its diagrams: on one line after a colon or over several
// up to `end note`; beside a thing (`note left of Order`), over lifelines (`note over A, B`), on
// the line before it (`note on link`), on its own with an alias (`note "…" as N1`), after a step of
// an activity (`note right: …`); with its colour. Each reader makes it a sticky note, stuck on what
// it is beside when there is one thing.

export interface ReadNote {
  line: number
  /** Where it stands: `left`, `right`, `top`, `bottom`, `over`, `across`; none when it says not. */
  position?: string
  /** The names of what it stands beside or over, as written. */
  targets: string[]
  /** On the line just before it (`note on link`). */
  onLink: boolean
  /** A note of its own, `floating note` in an activity. */
  floating: boolean
  alias?: string
  colour?: string
  text: string
}

const HEAD = /^(floating\s+)?([hr]?note)\b\s*(.*)$/i
const END = /^end\s?[hr]?note$/i
/** A colon that ends what is said before the text: not one of `::`. */
const COLON = /(?<!:):(?!:)/

/** The text of a note as kept: its lines, a `\n` it writes a line break. */
const noteText = (lines: readonly string[]) => lines.join('\n').replace(/\\n/g, '\n').trim()

/** The note that starts at `lines[at]`, and the index of the line after it; none when that line is no note. */
export function readNote(lines: readonly PumlLine[], at: number): { note: ReadNote; next: number } | undefined {
  const { text, line } = lines[at]!
  const head = HEAD.exec(text)
  if (!head) return undefined
  const floating = head[1] !== undefined
  let rest = head[3]!.trim()
  const note: ReadNote = { line, targets: [], onLink: false, floating, text: '' }

  const quoted = /^"((?:[^"\\]|\\.)*)"\s*as\s+(\S+)\s*(#\S+)?$/.exec(rest)
  if (quoted) return { note: { ...note, text: noteText([quoted[1]!]), alias: quoted[2]!, ...(quoted[3] && { colour: quoted[3] }) }, next: at + 1 }
  const named = /^as\s+(\S+)\s*(#\S+)?$/.exec(rest)
  if (named) {
    note.alias = named[1]!
    if (named[2]) note.colour = named[2]
    rest = ''
  } else {
    const colon = COLON.exec(rest)
    const before = colon ? rest.slice(0, colon.index).trim() : rest
    const after = colon ? rest.slice(colon.index + 1) : undefined
    const where = /^(left|right|top|bottom|over|across)\b\s*(?:(of|on)\b)?\s*(.*)$/i.exec(before)
    let targets = before
    if (where) {
      note.position = where[1]!.toLowerCase()
      targets = where[3]!.trim()
    } else if (/^on\s+link\b/i.test(before)) {
      targets = before.replace(/^on\s+/i, '')
    } else if (/^of\b/i.test(before)) targets = before.replace(/^of\s+/i, '')
    const colour = /\s*(#\S+)$/.exec(targets)
    if (colour) {
      note.colour = colour[1]!
      targets = targets.slice(0, colour.index).trim()
    }
    if (/^link$/i.test(targets)) {
      note.onLink = true
      targets = ''
    }
    note.targets = targets === '' ? [] : targets.split(/\s*,\s*/).map((one) => one.replace(/^"(.*)"$/, '$1'))
    if (after !== undefined) return { note: { ...note, text: noteText([after.trim()]) }, next: at + 1 }
  }
  // A note over several lines, up to its end.
  const body: string[] = []
  for (let next = at + 1; next < lines.length; next++) {
    if (END.test(lines[next]!.text)) return { note: { ...note, text: noteText(body) }, next: next + 1 }
    body.push(lines[next]!.text)
  }
  throw new DiagramFormatError('This note is not closed with end note', line)
}
