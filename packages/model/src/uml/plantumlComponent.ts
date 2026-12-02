import type { Diagram, DiagramElement, Relationship } from '../diagram/model'
import { isPort, typedName } from './component'
import { plantumlRelationship } from './plantumlClass'
import { plantumlName, plantumlNote, plantumlText } from './plantumlText'
import { umlLineKeyword } from './useCase'

// A UML component diagram, or a composite structure diagram, in PlantUML
// (plantuml.com/component-diagram), written only (diagram/plantuml.ts): what a view with the
// notation "UML component diagram" or "UML composite structure diagram" is written as.
//
// - A component is a `component`, an interface an `interface`, any other box (a part, a class) a
//   `rectangle`; a part and a port say their type and multiplicity, `engine : Engine [2]`.
// - A port stuck on its box (J109) is a `port` in that box's block: PlantUML draws it on the border.
//   The box the view is inside, its frame, is a `component` around its parts, its own ports (loose
//   cards in the frame) on its border.
// - An interface a box or a port provides is a lollipop, `() "IOrders" as IOrders` joined to it
//   with `--`; one it requires a socket, `--(` to the same lollipop. The interface is the box of
//   that name when the diagram has one.
// - An assembly connector is PlantUML's ball and socket, from the box that provides (the target)
//   to the one that requires (the source): `provider -0)- requirer`. A delegation is an arrow with
//   «delegate», a plain connector a line. Any other relationship as the class diagram writes it.
// - A box's description is a note under it, after all boxes are declared.
//
// Not written: compartments (PlantUML's component diagram has none), stereotypes, colours and line
// styles, the box around the frame (J96), a connector's multiplicities and roles.

function keyword(element: DiagramElement): string {
  const metaclass = element.uml?.metaclass
  return metaclass === 'Component' ? 'component' : metaclass === 'Interface' ? 'interface' : 'rectangle'
}

/** Its name as PlantUML writes it: a part's and a port's with their type and multiplicity. */
const named = (element: DiagramElement) => plantumlName({ id: element.id, name: typedName(element.name, element.uml) })

/** The lines of a UML component or composite structure diagram in PlantUML, between `@startuml` (and its title) and `@enduml`. */
export function plantumlComponentDiagram(diagram: Diagram): string[] {
  const { boundary, elements } = diagram
  const stuck = (element: DiagramElement) => isPort(element) && element.attachedTo !== undefined
  const portsOf = (id: string) => elements.filter((element) => stuck(element) && element.attachedTo === id)
  const inside = new Set(boundary?.members ?? [])

  const declare = (element: DiagramElement, indent: string): string[] => {
    // A port of no box on the view, outside a frame: PlantUML has no port on its own.
    if (isPort(element)) return [`${indent}${indent === '' ? `rectangle ${named(element)} <<port>>` : `port ${named(element)}`}`]
    const ports = portsOf(element.id)
    const head = `${indent}${keyword(element)} ${named(element)}`
    if (ports.length === 0) return [head]
    return [`${head} {`, ...ports.map((port) => `${indent}  port ${named(port)}`), `${indent}}`]
  }
  const free = (element: DiagramElement) => !stuck(element)
  const outside = elements.filter((element) => free(element) && !inside.has(element.id))
  const members = elements.filter((element) => free(element) && inside.has(element.id))

  // The interfaces provided and required, a lollipop each: the box of that name, else one of its own.
  const ids = new Set(elements.map((element) => element.id))
  const lollipops = new Map<string, { id: string; declared: boolean }>()
  const interfaceOf = (name: string) => {
    const known = lollipops.get(name)
    if (known) return known.id
    const box = elements.find((element) => element.uml?.metaclass === 'Interface' && element.name === name)
    if (box) {
      lollipops.set(name, { id: box.id, declared: true })
      return box.id
    }
    const base = name.replace(/[^\p{L}\p{N}_]/gu, '') || 'Interface'
    let id = base
    for (let n = 2; ids.has(id); n++) id = `${base}${n}`
    ids.add(id)
    lollipops.set(name, { id, declared: false })
    return id
  }
  const lines = new Set<string>()
  for (const element of elements) {
    for (const name of element.uml?.provided ?? []) lines.add(`${element.id} -- ${interfaceOf(name)}`)
    for (const name of element.uml?.required ?? []) lines.add(`${element.id} --( ${interfaceOf(name)}`)
  }
  const ownLollipops = [...lollipops].filter(([, lollipop]) => !lollipop.declared).map(([name, { id }]) => `() ${plantumlName({ id, name })}`)

  return [
    ...outside.flatMap((element) => declare(element, '')),
    ...(boundary ? [`component ${plantumlName(boundary)} {`, ...members.flatMap((element) => declare(element, '  ')), '}'] : []),
    ...ownLollipops,
    ...elements.flatMap(plantumlNote),
    ...lines,
    ...diagram.relationships.map(connector),
  ]
}

/** A relationship: a connector as UML draws it (J109), anything else as the class diagram writes it. */
function connector(relationship: Relationship): string {
  const { from, to, uml } = relationship
  if (uml?.metaclass !== 'Connector') return plantumlRelationship(relationship)
  const said = [umlLineKeyword(uml, ['<<', '>>']), relationship.label, relationship.technology !== undefined ? `[${relationship.technology}]` : undefined]
  const label = plantumlText(said.filter(Boolean).join(' '))
  const line = uml.kind === 'assembly' ? `${to} -0)- ${from}` : uml.kind === 'delegation' ? `${from} --> ${to}` : `${from} -- ${to}`
  return `${line}${label ? ` : ${label}` : ''}`
}
