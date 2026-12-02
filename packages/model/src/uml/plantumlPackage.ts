import type { Diagram, DiagramElement } from '../diagram/model'
import { plantumlClassifier, plantumlRelationship } from './plantumlClass'
import { plantumlName, plantumlNote, plantumlText } from './plantumlText'

// A UML package diagram in PlantUML (plantuml.com/class-diagram, its packages), written only
// (diagram/plantuml.ts): what a view with the notation "UML package diagram" is written as (J110).
//
// It is a class diagram with packages. A package is a `package` with braces (PlantUML takes a
// package without them for a component diagram, and then no class), with its stereotypes. The box
// the view is inside is the package around what stands in it: its members in its braces. Any
// other box is written as the class diagram writes it. A package import is dashed with an open
// arrow and «import», a private one «access», a merge «merge», as every relationship is written.
//
// Not written: what a package holds that is not on the view (its view inside), colours and line
// styles.

function packageHead(element: Pick<DiagramElement, 'id' | 'name' | 'uml'>): string {
  const stereotypes = (element.uml?.stereotypes ?? []).map((name) => ` <<${plantumlText(name).replace(/[<>]/g, '')}>>`).join('')
  return `package ${plantumlName(element)}${stereotypes} {`
}

function box(element: DiagramElement): string[] {
  return element.uml?.metaclass === 'Package' ? [packageHead(element), '}', ...plantumlNote(element)] : plantumlClassifier(element)
}

/** The lines of a UML package diagram in PlantUML, between `@startuml` (and its title) and `@enduml`. */
export function plantumlPackageDiagram(diagram: Diagram): string[] {
  const { boundary } = diagram
  const inside = new Set(boundary?.members ?? [])
  return [
    'hide circle',
    'skinparam classAttributeIconSize 0',
    ...diagram.elements.filter((element) => !inside.has(element.id)).flatMap(box),
    ...(boundary
      ? [packageHead(boundary), ...diagram.elements.filter((element) => inside.has(element.id)).flatMap(box).map((line) => `  ${line}`), '}']
      : []),
    ...diagram.relationships.map(plantumlRelationship),
  ]
}
