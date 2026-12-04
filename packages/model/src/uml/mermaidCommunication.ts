import type { DiagramFormat } from '../diagram/format'
import { DiagramFormatError, ELEMENT_KINDS, validateDiagram } from '../diagram/model'
import type { Diagram, DiagramElement, ElementKind, LinkedMessage, Relationship } from '../diagram/model'
import { flowchartFormat, isFlowchart } from '../diagram/flowchart'
import { interactionOfOutline, outlineComment, outlineOfComment } from './communicationText'
import type { ReadLink } from './communicationText'
import { tidyUmlElement } from './model'

// A UML communication diagram (J112) as a Mermaid flowchart (mermaid.js.org/syntax/flowchart.html):
// what the Mermaid export writes for a view with the notation "UML communication diagram" (#43).
// Mermaid has no communication diagram, but a communication diagram is a graph, which its
// flowchart draws: each lifeline a box, each link a line each way it carries messages, its arrow
// at the receiver, labelled with those messages by number, one a row (`1: placeOrder()`,
// `1.1: new`). UML draws the one link with a small arrow beside each message; Mermaid puts no
// arrow beside a label, so the way a message goes is the way its line points.
//
// What the picture cannot say, Mermaid's comments keep (#44): `%% UML interaction {…}`, the
// interaction beyond its lines (`communicationText.ts`), and after a box `%% UML <id> {…}`, its
// kind and its UML (a person, an object of a class). Its title is its accessible title
// (`accTitle`), which Mermaid does not draw. Read back with them, it is the interaction again; a
// flowchart without the comment is read as boxes and labelled lines (flowchart.ts).

/** Words Mermaid's flowchart takes as its own, which no node can be called. */
const KEYWORDS = new Set(['end', 'graph', 'subgraph', 'flowchart', 'style', 'class', 'classdef', 'click', 'default', 'direction', 'linkstyle'])

/** A text in double quotes, on one line, with no double quote in it. */
const quoted = (value: string) => `"${oneLine(value).replace(/"/g, "'")}"`
const oneLine = (value: string) => value.replace(/\s*[\r\n]+\s*/g, ' ').trim()
const idOf = (id: string) => (KEYWORDS.has(id.toLowerCase()) ? `${id}_` : id)

/** The messages of a link that go one way, as a label: one a row. */
const said = (messages: readonly LinkedMessage[]) => messages.map((m) => quoted(`${m.number}: ${m.text}`).slice(1, -1)).join('<br>')

/** A link as its lines: one each way it carries messages; a link without them, a line as it says. */
function lines(link: Relationship): string[] {
  const [from, to] = [idOf(link.from), idOf(link.to)]
  if (link.messages === undefined) return [`${from} ---${link.label !== undefined ? `|${quoted(link.label)}|` : ''} ${to}`]
  const ahead = link.messages.filter((m) => !m.back)
  const back = link.messages.filter((m) => m.back)
  return [...(ahead.length > 0 ? [`${from} -->|"${said(ahead)}"| ${to}`] : []), ...(back.length > 0 ? [`${to} -->|"${said(back)}"| ${from}`] : [])]
}

/** A box, and after it the comment of what it does not draw: its kind, its UML. */
function box(element: DiagramElement): string[] {
  const kept = { ...(element.kind !== 'box' && { kind: element.kind }), ...(element.uml && { uml: element.uml }) }
  return [`${idOf(element.id)}[${quoted(element.name)}]`, ...(Object.keys(kept).length > 0 ? [`%% UML ${idOf(element.id)} ${JSON.stringify(kept)}`] : [])]
}

function serialize(diagram: Diagram): string {
  validateDiagram(diagram)
  const outline = diagram.communication && {
    lifelines: diagram.communication.lifelines.map(idOf),
    fragments: diagram.communication.fragments,
  }
  return `${[
    'flowchart LR',
    ...(diagram.title !== undefined && oneLine(diagram.title) !== '' ? [`accTitle: ${oneLine(diagram.title)}`] : []),
    ...(outline ? [`%% ${outlineComment(outline)}`] : []),
    ...diagram.elements.flatMap(box),
    ...diagram.relationships.flatMap(lines),
  ]
    .map((line, at) => (at === 0 ? line : `  ${line}`))
    .join('\n')}\n`
}

/** Whether a text is a Mermaid flowchart of a communication diagram as the export writes it: with its interaction in a comment (#44). */
export function isCommunicationFlowchart(text: string): boolean {
  return isFlowchart(text) && text.split('\n').some((line) => outlineOfComment(/^\s*%%(.*)$/.exec(line)?.[1] ?? '') !== undefined)
}

const NODE = '[A-Za-z0-9_][\\w.-]*'
/** A line of messages as the export writes it: `a -->|"1: x<br>1.1: y"| b`. */
const MESSAGE_LINE = new RegExp(`^\\s*(${NODE})\\s*-->\\|"([^"]*)"\\|\\s*(${NODE})\\s*;?\\s*$`)

/**
 * A communication diagram's flowchart (#44): its boxes and lines as any flowchart's, each box of
 * the kind and with the UML its comment says, its title its accessible title; with its interaction
 * in a comment, that interaction, by the ids of its boxes. Without that comment, a flowchart.
 */
function parse(text: string): Diagram {
  const read = flowchartFormat.parse(text)
  const rows = text.split('\n')
  let outline: { json: string; line: number } | undefined
  let title: string | undefined
  const kept = new Map<string, { kind?: unknown; uml?: unknown; line: number }>()
  const links: ReadLink[] = []
  rows.forEach((raw, index) => {
    const comment = /^\s*%%(.*)$/.exec(raw)?.[1]
    if (comment !== undefined) {
      const json = outlineOfComment(comment)
      if (json !== undefined) outline = { json, line: index + 1 }
      const box = /^\s*UML\s+(\S+)\s+(\{.*\})\s*$/.exec(comment)
      if (json === undefined && box) {
        try {
          kept.set(box[1]!, { ...(JSON.parse(box[2]!) as object), line: index + 1 })
        } catch {
          throw new DiagramFormatError(`Not what a box keeps: ${box[2]}`, index + 1)
        }
      }
      return
    }
    const accessible = /^\s*accTitle\s*:\s*(.*)$/.exec(raw)?.[1]
    if (accessible !== undefined) title = accessible.trim()
    const message = MESSAGE_LINE.exec(raw)
    if (message) links.push({ from: message[1]!, to: message[3]!, rows: message[2]!.split(/<br\s*\/?>/i) })
  })
  if (!outline) return read
  const elements = read.elements.map((element): DiagramElement => {
    const box = kept.get(element.id)
    if (!box) return element
    if (box.kind !== undefined && !(ELEMENT_KINDS as readonly unknown[]).includes(box.kind)) throw new DiagramFormatError(`Unknown kind of ${element.id}: ${String(box.kind)}`, box.line)
    const uml = box.uml === undefined ? undefined : tidyUmlElement(box.uml as never)
    if (box.uml !== undefined && !uml) throw new DiagramFormatError(`Not the UML of ${element.id}`, box.line)
    return { ...element, ...(box.kind !== undefined && { kind: box.kind as ElementKind }), ...(uml && { uml }) }
  })
  const ids = new Set(elements.map((element) => element.id))
  const diagram: Diagram = {
    ...read,
    ...(title !== undefined && title !== '' && { title }),
    elements,
    notation: 'umlCommunication',
    interaction: interactionOfOutline(outline.json, links, ids, outline.line),
  }
  validateDiagram(diagram)
  return diagram
}

/** A UML communication diagram as a Mermaid flowchart, read back as its interaction (#44). */
export const mermaidCommunicationFormat: DiagramFormat = {
  id: 'mermaid',
  name: 'Mermaid',
  fileExtension: 'mmd',
  serialize,
  parse,
}
