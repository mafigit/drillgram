import type { Diagram } from './model'
import { keptAsDrawnText } from './svgDrawing'
import { isMessage } from '../uml/interaction'
import type { InteractionFragment } from '../uml/interaction'

// What an import of a text (Mermaid, D2, PlantUML) brought and what it left out, in words, as the
// imports of a drawing say it (J180, J182): the dialog "Imported from …" and the answer of the MCP
// tool `import_diagram` show the same words. A reader keeps what the file says where Drillgram has
// a place for it (a shape, a fill, a line's colour and dashes, a note) and lists the rest here,
// each counted, never dropping it without a word.

/** A text read for the import: the diagram, and what the reader left out, each said in words ("2 click actions"). */
export interface TextRead {
  diagram: Diagram
  left: readonly (string | undefined)[]
}

/** A number of things, in words: "1 note", "3 notes". */
export const counted = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`

/**
 * Things as a list in words: "a", "a and b", "a, b and c". When one of them holds a comma ("1 thick
 * arrow, drawn plain") they are separated by semicolons, the last by "; and", so that each reads
 * as one: "1 thick arrow, drawn plain; 2 icons; and 1 note".
 */
export const listed = (parts: readonly string[]) => {
  if (parts.length < 2) return parts[0] ?? ''
  const commas = parts.some((part) => part.includes(','))
  return `${parts.slice(0, -1).join(commas ? '; ' : ', ')}${commas ? ';' : ''} and ${parts.at(-1)}`
}

/** What a reader left out, counted; nothing when there is none of it. */
export const leftOutCounted = (n: number, one: string, many: string): string | undefined => (n > 0 ? counted(n, one, many) : undefined)

/** The messages among fragments, those in their operands too. */
const messagesIn = (fragments: readonly InteractionFragment[]): number =>
  fragments.reduce((sum, fragment) => sum + (isMessage(fragment) ? 1 : 'operands' in fragment ? fragment.operands.reduce((inner, operand) => inner + messagesIn(operand.fragments), 0) : 0), 0)

/** The boxes, connections, messages and frames of a diagram, in words: "3 boxes, 2 connections and 1 frame". */
export function cameText(diagram: Diagram): string {
  const messages = diagram.interaction ? messagesIn(diagram.interaction.fragments) : 0
  return listed([
    counted(diagram.elements.length, 'box', 'boxes'),
    ...(diagram.relationships.length > 0 ? [counted(diagram.relationships.length, 'connection', 'connections')] : []),
    ...(messages > 0 ? [counted(messages, 'message', 'messages')] : []),
    ...((diagram.frames?.length ?? 0) > 0 ? [counted(diagram.frames!.length, 'frame', 'frames')] : []),
  ])
}

/** What an import of a text brought and what it left out, in words. */
export function textReportText(read: TextRead): string {
  const { diagram } = read
  const left = read.left.filter((said): said is string => said !== undefined && said !== '')
  const where = diagram.layout ? 'each where the file has it' : 'laid out by Drillgram'
  const kept = keptAsDrawnText(diagram.elements.filter((element) => element.svg !== undefined).length)
  return `${cameText(diagram)} came in, ${where}. ${kept}${left.length > 0 ? `Left out: ${listed(left)}.` : 'Nothing was left out.'}`
}
