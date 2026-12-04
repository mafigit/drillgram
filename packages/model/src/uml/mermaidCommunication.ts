import type { DiagramWriter } from '../diagram/format'
import { validateDiagram } from '../diagram/model'
import type { Diagram, LinkedMessage, Relationship } from '../diagram/model'

// A UML communication diagram (J112) as a Mermaid flowchart (mermaid.js.org/syntax/flowchart.html),
// written only (#43): what the Mermaid export writes for a view with the notation "UML
// communication diagram". Mermaid has no communication diagram, but a communication diagram is a
// graph, which its flowchart draws: each lifeline a box, each link a line each way it carries
// messages, its arrow at the receiver, labelled with those messages by number, one a row
// (`1: placeOrder()`, `1.1: new`). UML draws the one link with a small arrow beside each message;
// Mermaid puts no arrow beside a label, so the way a message goes is the way its line points.
//
// The import reads such a flowchart back as boxes and labelled lines (flowchart.ts), not as an
// interaction: the picture holds no kind of message (a call, a reply) and no order but the numbers.

/** Words Mermaid's flowchart takes as its own, which no node can be called. */
const KEYWORDS = new Set(['end', 'graph', 'subgraph', 'flowchart', 'style', 'class', 'classdef', 'click', 'default', 'direction', 'linkstyle'])

/** A text in double quotes, on one line, with no double quote in it. */
const quoted = (value: string) => `"${value.replace(/"/g, "'").replace(/\s*[\r\n]+\s*/g, ' ').trim()}"`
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

function serialize(diagram: Diagram): string {
  validateDiagram(diagram)
  return `${['flowchart LR', ...diagram.elements.map((e) => `${idOf(e.id)}[${quoted(e.name)}]`), ...diagram.relationships.flatMap(lines)].map((line, at) => (at === 0 ? line : `  ${line}`)).join('\n')}\n`
}

/** A UML communication diagram as a Mermaid flowchart; written only. */
export const mermaidCommunicationFormat: DiagramWriter = {
  id: 'mermaid',
  name: 'Mermaid',
  fileExtension: 'mmd',
  serialize,
}
