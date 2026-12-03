import { DiagramFormatError, validateDiagram } from '../diagram/model'
import type { Diagram } from '../diagram/model'
import { isMessage } from './interaction'
import { refuseTimingDiagram } from './timing'
import type { InteractionFragment } from './interaction'

// A UML sequence diagram (J107) as D2's `sequence_diagram` (d2lang.com/tour/sequence-diagrams),
// written only, in a container that carries the title, as a flow is (J97, diagram/sequence.ts).
// The lifelines are its actors in their order, a person with the shape of one; each message an
// edge in its row, a reply and a create dashed, a create and a destroy saying so; a combined
// fragment is one of D2's groups, labelled with its operator, an operand a group inside it
// labelled with its guard; a `ref` a note on the first lifeline it covers, `ref` and its name.
// Not written: activations (D2 draws spans of its own), operations, connections.

/** A D2 double-quoted string. */
function quote(text: string): string {
  return `"${text.replace(/\\/g, '\\\\').replace(/"/g, '\\"').replace(/\r?\n/g, '\\n').replace(/\t/g, '\\t')}"`
}

const STYLE = { reply: ' {style.stroke-dash: 3}', create: ' {style.stroke-dash: 3}' } as const

/** A sequence diagram's view as D2. */
export function sequenceDiagramAsD2(diagram: Diagram): string {
  validateDiagram(diagram)
  refuseTimingDiagram(diagram, 'D2')
  const interaction = diagram.interaction
  if (!interaction) throw new DiagramFormatError('Only a sequence diagram is written as a D2 sequence_diagram: this diagram has no interaction')
  const elements = new Map(diagram.elements.map((element) => [element.id, element]))
  const title = diagram.title ?? 'Sequence diagram'
  const lines = [
    `# ${title.replace(/\s*[\r\n]+\s*/g, ' ')}: a UML sequence diagram`,
    'sequence: {',
    `  label: ${quote(title)}`,
    '  shape: sequence_diagram',
    ...interaction.lifelines.map(({ object }) => {
      const element = elements.get(object)
      return `  ${quote(object)}: ${quote(element?.name ?? object)}${element?.kind === 'person' ? ' {shape: person}' : ''}`
    }),
  ]
  const write = (items: readonly InteractionFragment[], indent: string) => {
    for (const item of items) {
      if (isMessage(item)) {
        const text = item.kind === 'create' ? `«create» ${item.text}` : item.kind === 'destroy' ? `«destroy» ${item.text}` : item.text
        const style = item.kind === 'reply' || item.kind === 'create' ? STYLE[item.kind] : ''
        lines.push(`${indent}${quote(item.from)} -> ${quote(item.to)}: ${quote(text)}${style}`)
        continue
      }
      if (item.operator === 'ref') {
        // A note on the first lifeline it covers: in a sequence diagram, what is no actor and holds no message is one.
        const first = item.covers?.[0] ?? interaction.lifelines[0]?.object
        if (first !== undefined) lines.push(`${indent}${quote(first)}.${quote(item.id)}: ${quote(`ref ${item.text ?? ''}`)}`)
        continue
      }
      lines.push(`${indent}${quote(item.id)}: {`, `${indent}  label: ${quote(item.operator)}`)
      item.operands.forEach((operand, at) => {
        lines.push(`${indent}  ${quote(`${item.id}_${at + 1}`)}: {`, `${indent}    label: ${quote(operand.guard ? `[${operand.guard}]` : ' ')}`)
        write(operand.fragments, `${indent}    `)
        lines.push(`${indent}  }`)
      })
      lines.push(`${indent}}`)
    }
  }
  write(interaction.fragments, '  ')
  lines.push('}', '')
  return lines.join('\n')
}
