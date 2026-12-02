import type { Diagram, DiagramElement } from '../diagram/model'
import { isInstance, instanceTitle, printSlot } from './instance'
import { plantumlClassifier, plantumlRelationship } from './plantumlClass'
import { plantumlNote, plantumlText } from './plantumlText'

// A UML object diagram in PlantUML (plantuml.com/object-diagram), written only
// (diagram/plantuml.ts): what a view with the notation "UML object diagram" is written as (J110).
//
// An object is an `object` titled `name : Class`, as UML writes it, with its slots in its body
// (`total = 42`); any other box (a class beside its objects) as the class diagram writes it. A
// link is a plain line with the roles at its ends and the name of its association as its label.
// A box's description is a note under it.
//
// Not written, as in the class diagram: the frame of the box the view is inside and what runs to
// it, colours and line styles.

function object(element: DiagramElement): string[] {
  const title = plantumlText(instanceTitle(element))
  const head = `object ${title === element.id ? element.id : `"${title}" as ${element.id}`}`
  const slots = (element.uml?.slots ?? []).map((slot) => `  ${plantumlText(printSlot(slot))}`)
  return [...(slots.length > 0 ? [`${head} {`, ...slots, '}'] : [head]), ...plantumlNote(element)]
}

/** The lines of a UML object diagram in PlantUML, between `@startuml` (and its title) and `@enduml`. */
export function plantumlObjectDiagram(diagram: Diagram): string[] {
  const boundary = diagram.boundary?.id
  return [
    'hide circle',
    'skinparam classAttributeIconSize 0',
    ...diagram.elements.flatMap((element) => (isInstance(element.uml?.metaclass) ? object(element) : plantumlClassifier(element))),
    ...diagram.relationships.filter((r) => r.from !== boundary && r.to !== boundary).map(plantumlRelationship),
  ]
}
