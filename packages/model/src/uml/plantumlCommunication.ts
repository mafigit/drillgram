import type { Diagram, DiagramElement } from '../diagram/model'
import { plantumlName, plantumlNote, plantumlText } from './plantumlText'

// A UML communication diagram (J112) in PlantUML, written only (diagram/plantuml.ts): what a view
// with the notation "UML communication diagram" is written as. PlantUML has no diagram of its own
// for it; its boxes and arrows draw one as UML does: the lifelines as boxes, a link between each
// pair that exchange messages, the messages on it by their numbers.
//
// Laid out from left to right. A person (or a box with the metaclass Actor) is an `actor`, any
// other box a `rectangle`. Each link of the diagram is a plain line (`--`): its messages go both
// ways along it, each with its arrow in the label ("1: placeOrder() → / 1.2: confirmed ←",
// `flowLines`), written for a link drawn from left to right, as this direction draws it. A box's
// description is a note under it. Written from the boxes and lines alone, so any view in this
// notation is written so.
//
// Not written: the kinds of the messages (a reply's dashed arrow), the guards of the operands.

function declaration(element: DiagramElement): string {
  const actor = element.uml?.metaclass === 'Actor' || (element.uml === undefined && element.kind === 'person')
  return `${actor ? 'actor' : 'rectangle'} ${plantumlName(element)}`
}

/** The lines of a UML communication diagram in PlantUML, between `@startuml` (and its title) and `@enduml`. */
export function plantumlCommunicationDiagram(diagram: Diagram): string[] {
  return [
    'left to right direction',
    ...diagram.elements.map(declaration),
    ...diagram.elements.flatMap(plantumlNote),
    ...diagram.relationships.map((r) => {
      const label = plantumlText(r.label ?? '')
      return `${r.from} -- ${r.to}${label ? ` : ${label}` : ''}`
    }),
  ]
}
