import type { Diagram } from '../diagram/model'
import { INTERACTION_NODE_TAG, isInteractionNode } from './interactionOverview'
import { plantumlActivityDiagram } from './plantumlActivity'

// A UML interaction overview diagram (UML 14/15, J116) in PlantUML, written only
// (diagram/plantuml.ts). PlantUML has no diagram of its own for it: UML draws it as an activity,
// and so it is written as one (plantumlActivity.ts), each node that stands for an interaction a
// step that says what it is before the interaction's name, as its frame does: `:ref Checkout;`
// for an interaction use, `:sd Refund;` for an inline interaction. An inline interaction's
// messages are not written: PlantUML draws no sequence inside a step.

export function plantumlInteractionOverviewDiagram(diagram: Diagram): string[] {
  return plantumlActivityDiagram({
    ...diagram,
    elements: diagram.elements.map((element) => {
      const metaclass = element.uml?.metaclass
      return isInteractionNode(metaclass) ? { ...element, name: `${INTERACTION_NODE_TAG[metaclass]} ${element.name}` } : element
    }),
  })
}
