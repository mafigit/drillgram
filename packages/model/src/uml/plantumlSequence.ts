import type { Diagram } from '../diagram/model'
import { isMessage } from './interaction'
import type { CombinedFragment, InteractionFragment, MessageKind } from './interaction'
import { plantumlName, plantumlText } from './plantumlText'

// A UML sequence diagram (J107) in PlantUML (plantuml.com/sequence-diagram), written only
// (diagram/plantuml.ts): what a view with the notation "UML sequence diagram" is written as.
//
// The lifelines are declared in their order, a person as an `actor`, any other box as a
// `participant`. A synchronous call `->`, an asynchronous message `->>`, a reply `-->`; a create
// message after `create` and its lifeline, a destroy before `destroy`. The activations follow
// from the messages, as on the canvas: `activate` after a call, `deactivate` after its reply. A
// combined fragment as PlantUML's group of that name, its operands parted by `else`; a `ref` as
// `ref over` the lifelines it covers.
//
// Not written: the operation a message names, the connection it goes along, the descriptions of
// the boxes.

const ARROW: Record<MessageKind, string> = { sync: '->', async: '->>', reply: '-->', create: '-->', destroy: '->' }

export function plantumlSequenceDiagram(diagram: Diagram): string[] {
  const interaction = diagram.interaction
  if (!interaction) return []
  const elements = new Map(diagram.elements.map((element) => [element.id, element]))
  const declared = (id: string) => {
    const element = elements.get(id) ?? { id, name: id, kind: 'box' as const }
    return `${element.kind === 'person' ? 'actor' : 'participant'} ${plantumlName(element)}`
  }
  // A lifeline a message creates is declared there, unless something happens with it before.
  const created = new Set<string>()
  const seen = new Set<string>()
  const look = (items: readonly InteractionFragment[]) => {
    for (const item of items) {
      if (!isMessage(item)) {
        item.operands.forEach((operand) => look(operand.fragments))
        continue
      }
      if (item.kind === 'create' && !seen.has(item.to) && item.from !== item.to) created.add(item.to)
      seen.add(item.from)
      seen.add(item.to)
    }
  }
  look(interaction.fragments)
  const lines = interaction.lifelines.filter((lifeline) => !created.has(lifeline.object)).map((lifeline) => declared(lifeline.object))
  const active = new Map<string, number>()
  const covered = (fragment: CombinedFragment) =>
    (fragment.covers && fragment.covers.length > 0 ? fragment.covers : interaction.lifelines.map((lifeline) => lifeline.object)).join(', ')
  const write = (items: readonly InteractionFragment[], indent: string) => {
    for (const item of items) {
      if (isMessage(item)) {
        if (item.kind === 'create' && created.delete(item.to)) {
          const element = elements.get(item.to)
          lines.push(`${indent}create ${element?.kind === 'person' ? 'actor ' : ''}${plantumlName(element ?? { id: item.to, name: item.to })}`)
        }
        lines.push(`${indent}${item.from} ${ARROW[item.kind]} ${item.to} : ${plantumlText(item.text)}`)
        if (item.kind === 'sync' && item.from !== item.to) {
          lines.push(`${indent}activate ${item.to}`)
          active.set(item.to, (active.get(item.to) ?? 0) + 1)
        } else if (item.kind === 'reply' && (active.get(item.from) ?? 0) > 0) {
          lines.push(`${indent}deactivate ${item.from}`)
          active.set(item.from, active.get(item.from)! - 1)
        } else if (item.kind === 'destroy') {
          lines.push(`${indent}destroy ${item.to}`)
          active.delete(item.to)
        }
        continue
      }
      if (item.operator === 'ref') {
        lines.push(`${indent}ref over ${covered(item)} : ${plantumlText(item.text ?? '')}`)
        continue
      }
      item.operands.forEach((operand, at) => {
        const guard = operand.guard ? ` ${plantumlText(operand.guard)}` : ''
        lines.push(`${indent}${at === 0 ? item.operator : 'else'}${guard}`)
        write(operand.fragments, `${indent}  `)
      })
      lines.push(`${indent}end`)
    }
  }
  write(interaction.fragments, '')
  return lines
}
