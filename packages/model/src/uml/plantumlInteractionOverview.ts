import type { Diagram } from '../diagram/model'
import { INTERACTION_NODE_TAG, isInteractionNode } from './interactionOverview'
import { plantumlActivityDiagram } from './plantumlActivity'
import { plantumlText } from './plantumlText'
import { ownOf } from '../own'

// A UML interaction overview diagram (UML 14/15, J116) in PlantUML, written only
// (diagram/plantuml.ts). PlantUML has no diagram of its own for it: UML draws it as an activity,
// and so it is written as one (plantumlActivity.ts), each node that stands for an interaction a
// step that says what it is before the interaction's name, as its frame does: `:ref Checkout;`
// for an interaction use, `:sd Refund;` for an inline interaction. An inline interaction's
// messages are the lines of its step under its name, as its frame shows them (#42):
// `:sd Refund\nShop → Customer: refund();`. PlantUML draws no sequence inside a step, so they
// are text.

/** A line of a step: on one line, with no `;` that would end the step and no `\n` of its own. */
const stepLine = (line: string) => plantumlText(line).replace(/\\n/g, ' ').replace(/;/g, ',')

export function plantumlInteractionOverviewDiagram(diagram: Diagram): string[] {
  return plantumlActivityDiagram({
    ...diagram,
    elements: diagram.elements.map((element) => {
      const metaclass = element.uml?.metaclass
      if (!isInteractionNode(metaclass)) return element
      const lines = metaclass === 'Interaction' ? (ownOf(diagram.inlineMessages, element.id) ?? []) : []
      return { ...element, name: [`${INTERACTION_NODE_TAG[metaclass]} ${stepLine(element.name)}`, ...lines.map(stepLine)].join('\\n') }
    }),
  })
}
