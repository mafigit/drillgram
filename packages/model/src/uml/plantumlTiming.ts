import type { Diagram } from '../diagram/model'
import { interactionMessages } from './interaction'
import type { MessageKind } from './interaction'
import { plantumlText } from './plantumlText'
import { messageTimes, timelineStyle } from './timing'

// A UML timing diagram (J115) in PlantUML (plantuml.com/timing-diagram), written only
// (diagram/plantuml.ts): what a view with the notation "UML timing diagram" is written as.
//
// Each lifeline is declared in its order with its name in quotes `as` its id (PlantUML drops the
// name of a lifeline declared by a bare name): a state line `robust`, a value lifeline `concise`.
// Then each time once, `@3`, with what happens then: each lifeline's new state (`Customer is
// Waiting`, in quotes when it is more than a word), then the messages sent then, in their rows
// (`Customer -> Shop : order()`, a reply `-->`). Last the constraints, under the lifeline they
// stand over: `@Customer`, then `@0 <-> @3 : {t..t+3}`; a time constraint from and to its time.
// Checked with PlantUML 1.2026.10.
//
// Not written: the kinds of messages but a reply, the combined fragments, the descriptions of the
// boxes.

const ARROW: Partial<Record<MessageKind, string>> = { reply: '-->' }

/** A state as PlantUML reads it: a word as it is, anything else in quotes. */
const stateText = (state: string) => {
  const said = plantumlText(state)
  return /^[\w.-]+$/.test(said) ? said : `"${said}"`
}

export function plantumlTimingDiagram(diagram: Diagram): string[] {
  const interaction = diagram.interaction
  if (!interaction) return []
  const names = new Map(diagram.elements.map((element) => [element.id, plantumlText(element.name)]))
  const order = interaction.lifelines.map((lifeline) => lifeline.object)
  const lines = interaction.lifelines.map((lifeline) => `${timelineStyle(lifeline) === 'value' ? 'concise' : 'robust'} "${names.get(lifeline.object) || lifeline.object}" as ${lifeline.object}`)

  // What happens at each time: the states first, in the order of the lifelines, then the messages.
  const moments = new Map<number, { states: string[]; messages: string[] }>()
  const at = (time: number) => moments.get(time) ?? moments.set(time, { states: [], messages: [] }).get(time)!
  const changes = [...(interaction.stateChanges ?? [])].sort((a, b) => a.at - b.at || order.indexOf(a.lifeline) - order.indexOf(b.lifeline))
  for (const change of changes) at(change.at).states.push(`${change.lifeline} is ${stateText(change.state)}`)
  const times = messageTimes(interaction)
  for (const message of interactionMessages(interaction)) {
    at(times.get(message.id)!).messages.push(`${message.from} ${ARROW[message.kind] ?? '->'} ${message.to} : ${plantumlText(message.text)}`)
  }
  for (const time of [...moments.keys()].sort((a, b) => a - b)) {
    const { states, messages } = moments.get(time)!
    lines.push(`@${time}`, ...states, ...messages)
  }

  // The constraints, under the lifeline each stands over.
  for (const lifeline of order) {
    const own = (interaction.timeConstraints ?? []).filter((constraint) => constraint.lifeline === lifeline)
    if (own.length === 0) continue
    lines.push(`@${lifeline}`, ...own.map((constraint) => `@${constraint.from} <-> @${constraint.to ?? constraint.from} : ${plantumlText(constraint.text)}`))
  }
  return lines
}
