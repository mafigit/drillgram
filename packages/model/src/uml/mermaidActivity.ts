import type { DiagramWriter } from '../diagram/format'
import { validateDiagram } from '../diagram/model'
import type { Diagram, DiagramElement, DiagramFrame, Relationship } from '../diagram/model'

// A UML activity diagram as a Mermaid flowchart (mermaid.js.org/syntax/flowchart.html), written
// only: what the Mermaid export writes for a view with the notation "UML activity diagram". Mermaid
// has no activity diagram; its flowchart draws one well. A node has the shape UML gives it, by
// Mermaid's name for it (Mermaid 11.3 and later): an initial node a filled circle (`f-circ`), an
// activity final a framed one (`fr-circ`), a flow final a crossed one (`cross-circ`), a decision or
// a merge a diamond, a fork a bar (`fork`, `join`), a call behavior action a framed rectangle; an
// action is rounded, an object node square. Each frame of the view (a partition, an interruptible
// region) is a subgraph with its nodes. A flow is an arrow, an object flow dotted, a flow that
// interrupts thick; its guard in brackets, then its label, on the arrow.
//
// The import reads such a flowchart back as boxes (flowchart.ts), not as UML.

const SHAPE: Record<string, string> = {
  CallBehaviorAction: 'fr-rect',
  InitialNode: 'f-circ',
  ActivityFinalNode: 'fr-circ',
  FlowFinalNode: 'cross-circ',
  DecisionNode: 'diam',
  MergeNode: 'diam',
  ForkNode: 'fork',
  JoinNode: 'join',
}

/** Words Mermaid's flowchart takes as its own, which no node can be called. */
const KEYWORDS = new Set(['end', 'graph', 'subgraph', 'flowchart', 'style', 'class', 'classdef', 'click', 'default', 'direction', 'linkstyle'])

/** A text in double quotes, on one line, with no double quote in it. */
const quoted = (value: string) => `"${value.replace(/"/g, "'").replace(/\s*[\r\n]+\s*/g, ' ').trim()}"`
const idOf = (id: string) => (KEYWORDS.has(id.toLowerCase()) ? `${id}_` : id)

function node(element: DiagramElement): string {
  const id = idOf(element.id)
  const kind = element.uml?.metaclass ?? 'Action'
  const shape = SHAPE[kind]
  if (shape) return `${id}@{ shape: ${shape}, label: ${quoted(element.name)} }`
  return kind === 'ObjectNode' ? `${id}[${quoted(element.name)}]` : `${id}(${quoted(element.name)})`
}

function arrow(flow: Relationship): string {
  const said = [flow.uml?.guard ? `[${flow.uml.guard}]` : '', flow.label ?? ''].filter(Boolean).join(' ')
  const line = flow.uml?.interrupting ? '==>' : flow.uml?.metaclass === 'ObjectFlow' ? '-.->' : '-->'
  return `${idOf(flow.from)} ${line}${said ? `|${quoted(said)}|` : ''} ${idOf(flow.to)}`
}

function serialize(diagram: Diagram): string {
  validateDiagram(diagram)
  const frames = diagram.frames ?? []
  const framed = new Set(frames.flatMap((frame) => frame.members))
  const lines = ['flowchart TD']
  const frameLines = (frame: DiagramFrame, indent: string): string[] => [
    `${indent}subgraph frame_${frame.id} [${quoted(frame.name)}]`,
    ...diagram.elements.filter((e) => frame.members.includes(e.id)).map((e) => `${indent}  ${node(e)}`),
    ...frames.filter((inner) => inner.parent === frame.id).flatMap((inner) => frameLines(inner, `${indent}  `)),
    `${indent}end`,
  ]
  for (const frame of frames.filter((f) => f.parent === undefined || !frames.some((other) => other.id === f.parent))) lines.push(...frameLines(frame, '  '))
  for (const element of diagram.elements) if (!framed.has(element.id)) lines.push(`  ${node(element)}`)
  for (const flow of diagram.relationships) lines.push(`  ${arrow(flow)}`)
  return `${lines.join('\n')}\n`
}

/** A UML activity as a Mermaid flowchart; written only. */
export const mermaidActivityFormat: DiagramWriter = {
  id: 'mermaid',
  name: 'Mermaid',
  fileExtension: 'mmd',
  serialize,
}
