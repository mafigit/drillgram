import type { Diagram, DiagramElement } from '../diagram/model'
import { plantumlRelationship } from './plantumlClass'
import { plantumlName, plantumlNote } from './plantumlText'

// A UML use case diagram in PlantUML (plantuml.com/use-case-diagram), written only
// (diagram/plantuml.ts): what a view with the notation "UML use case diagram" is written as.
//
// Laid out from left to right, the actors first. An actor (a box with the metaclass Actor, or a
// C4 person) is an `actor`, a use case a `usecase`, any other box a `rectangle`. The subject is
// the box the view is inside: a `rectangle` with its use cases (the boundary's members) in it. A
// relationship is written as in the class diagram (`--`, `--|>`), an include and an extend
// dashed with an open arrow (`..>`) and their keyword as the label, an extend's extension point
// after it. A box's description is a note under it, after all boxes are declared.
//
// Not written: an abstract actor or use case slanted, a use case's stereotypes, colours and line
// styles, the box around the subject (J96).

function declaration(element: DiagramElement): string {
  const metaclass = element.uml?.metaclass
  const keyword = metaclass === 'Actor' || (metaclass === undefined && element.kind === 'person') ? 'actor' : metaclass === 'UseCase' ? 'usecase' : 'rectangle'
  return `${keyword} ${plantumlName(element)}`
}

/** The lines of a UML use case diagram in PlantUML, between `@startuml` (and its title) and `@enduml`. */
export function plantumlUseCaseDiagram(diagram: Diagram): string[] {
  const { boundary } = diagram
  const inside = new Set(boundary?.members ?? [])
  const outside = diagram.elements.filter((element) => !inside.has(element.id))
  const members = diagram.elements.filter((element) => inside.has(element.id))
  return [
    'left to right direction',
    ...outside.map(declaration),
    ...(boundary ? [`rectangle ${plantumlName(boundary)} {`, ...members.map((element) => `  ${declaration(element)}`), '}'] : []),
    ...diagram.elements.flatMap(plantumlNote),
    ...diagram.relationships.map(plantumlRelationship),
  ]
}
