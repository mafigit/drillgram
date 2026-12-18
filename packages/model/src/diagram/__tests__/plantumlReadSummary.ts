import type { Diagram, DiagramElement } from '../model'

// What a PlantUML diagram read back says, in a few words each, for the tests of the reader
// (plantumlRead*.spec.ts): its boxes by their names and what they are, its lines between those
// names. Ids are the reader's to make; these say what matters without them.

/** What a box is: its UML metaclass (a pseudostate's kind), else its kind; a sticky note `note`. */
function what(element: DiagramElement): string {
  if (element.shape === 'stickyNote' && element.uml === undefined) return 'note'
  if (element.uml?.metaclass === 'Pseudostate') return `Pseudostate ${element.uml.kind}`
  return element.uml?.metaclass ?? element.kind
}

/** Each box: `Name Metaclass`, then ` in Holder` when it stands inside another, ` on Owner` when stuck on one. */
export function boxesOf(diagram: Diagram): string[] {
  const names = new Map(diagram.elements.map((element) => [element.id, element.name]))
  return diagram.elements.map((element) =>
    [
      `${element.name} ${what(element)}`,
      element.inside !== undefined ? ` in ${names.get(element.inside)}` : '',
      element.attachedTo !== undefined ? ` on ${names.get(element.attachedTo)}` : '',
    ].join(''),
  )
}

/** Each line: `From -> To Metaclass`, then ` : label` when it has one. */
export function linesOf(diagram: Diagram): string[] {
  const names = new Map(diagram.elements.map((element) => [element.id, element.name]))
  if (diagram.boundary) names.set(diagram.boundary.id, diagram.boundary.name)
  return diagram.relationships.map((r) => `${names.get(r.from) ?? r.from} -> ${names.get(r.to) ?? r.to} ${r.uml?.metaclass ?? '-'}${r.label !== undefined ? ` : ${r.label}` : ''}`)
}

/** The element of a diagram by its name; fails when there is none or more than one. */
export function named(diagram: Diagram, name: string): DiagramElement {
  const found = diagram.elements.filter((element) => element.name === name)
  if (found.length !== 1) throw new Error(`expected one box named ${name}, found ${found.length}`)
  return found[0]!
}
