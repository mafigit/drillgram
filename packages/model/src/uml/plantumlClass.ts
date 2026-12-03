import type { Diagram, DiagramElement, Relationship } from '../diagram/model'
import { printAttribute, printOperation } from './members'
import { CLASSIFIER_KEYWORD } from './model'
import type { UmlConnection, UmlElement, UmlEnd } from './model'
import { plantumlName, plantumlNote, plantumlText } from './plantumlText'
import { umlLineKeyword } from './useCase'
import { constraintText } from './constraint'

// A UML class diagram in PlantUML (plantuml.com/class-diagram), written only (diagram/plantuml.ts):
// what a view with the notation "UML class diagram" is written as.
//
// A classifier is declared by its keyword (`class`, `abstract class`, `interface`, `enum`; a data
// type is a class), its name and id, UML's keyword (`<<interface>>`) and its stereotypes; its
// features in its body as UML writes them (`+place(items: Item [*]): Order {query}`, `{static}`
// and `{abstract}` before them). An enumeration's literals stand in a compartment of their own,
// over its attributes and operations. PlantUML's circle in the header is hidden and the
// visibility written as its sign, as UML draws them. A relationship is written with what stands at
// each end (`--|>`, `..|>`, `..>`; an association's diamonds `*` and `o`, a navigable end `>`, one
// that is not `x`) and the role and the multiplicity of each end in quotes beside it; its label
// after the colon, its technology in brackets. A box's description is a note under it. An OCL
// constraint (#42) is a note that says its OCL in braces (`note "{inv: …}" as id`), tied to the box
// it is stuck on (`id .. Person`); one on a relationship is `note on link : {…}` right after it.
//
// Not written: the visibility of a classifier, colours and line styles, the C4 kind and
// technology of a box that is a class too, a navigable end that also has a diamond (the diamond
// is written), and, as in Mermaid, the frame of the box the view is inside and what runs to it.

const KEYWORD = { Interface: 'interface', Enumeration: 'enum' } as const

function declaration(uml: UmlElement | undefined): string {
  if (uml?.metaclass === 'Interface' || uml?.metaclass === 'Enumeration') return KEYWORD[uml.metaclass]
  return uml?.isAbstract ? 'abstract class' : 'class'
}

/**
 * The keywords after the name: the classifier's own («interface», «enumeration», «dataType»), which
 * UML writes over the name and PlantUML shows only in the circle it hides, then the stereotypes.
 */
function stereotypes(uml: UmlElement | undefined): string {
  const keyword = uml && CLASSIFIER_KEYWORD[uml.metaclass]
  const names = [...(keyword ? [keyword] : []), ...(uml?.stereotypes ?? [])]
  return names.map((name) => ` <<${plantumlText(name).replace(/[<>]/g, '')}>>`).join('')
}

/**
 * The lines of a classifier's body. PlantUML puts attributes and operations in a compartment each
 * by itself; with literals, all three are parted by a line (`--`).
 */
function body(uml: UmlElement | undefined): string[] {
  if (!uml) return []
  const literals = (uml.literals ?? []).map(plantumlText)
  const attributes = (uml.attributes ?? []).map((attribute) => printAttribute(attribute))
  const operations = (uml.operations ?? []).map((operation) => printOperation(operation))
  if (literals.length === 0) return [...attributes, ...operations]
  return [literals, attributes, operations].filter((part) => part.length > 0).flatMap((part, at) => (at === 0 ? part : ['--', ...part]))
}

/** A classifier as the class diagram writes it, with its body and its note; the package and object diagrams (J110) write theirs so too. */
export function plantumlClassifier(element: DiagramElement): string[] {
  // An OCL constraint (#42) is a note that says its OCL in braces, tied to the box it is stuck on.
  const constraint = constraintText(element.uml)
  if (constraint !== undefined) return [`note "${plantumlText(constraint)}" as ${element.id}`, ...(element.attachedTo !== undefined ? [`${element.id} .. ${element.attachedTo}`] : [])]
  const head = `${declaration(element.uml)} ${plantumlName(element)}${stereotypes(element.uml)}`
  const inside = body(element.uml)
  return [...(inside.length > 0 ? [`${head} {`, ...inside.map((line) => `  ${line}`), '}'] : [head]), ...plantumlNote(element)]
}

/** What stands at an association's end: a diamond, else an arrow when it is navigable, a cross when not. */
function associationEnd(end: UmlEnd | undefined, side: 'source' | 'target'): string {
  if (end?.aggregation === 'composite') return '*'
  if (end?.aggregation === 'shared') return 'o'
  if (end?.navigable === true) return side === 'source' ? '<' : '>'
  if (end?.navigable === false) return 'x'
  return ''
}

/** The arrow between the two boxes: what stands at the source, the line, what stands at the target. */
function arrow(uml: UmlConnection | undefined): string {
  // A relationship that is no UML one is drawn with its arrow, as on the canvas.
  if (!uml) return '-->'
  switch (uml.metaclass) {
    case 'Generalization':
      return '--|>'
    case 'Realization':
      return '..|>'
    case 'Dependency':
    case 'Include':
    case 'Extend':
      return '..>'
    case 'Transition':
      return '-->'
    case 'Association':
      return `${associationEnd(uml.source, 'source')}--${associationEnd(uml.target, 'target')}`
    // A flow of an activity (J106) on a class diagram: an arrow, an object flow dotted.
    case 'ControlFlow':
      return '-->'
    case 'ObjectFlow':
      return '..>'
    // A deployment, a package and a profile diagram's (J110, J111): dependencies with their keyword
    // (`CONNECTION_KEYWORD`), dashed with an open arrow; a communication path and a link plain
    // lines, as an association without its marks.
    case 'Manifestation':
    case 'Deployment':
    case 'PackageImport':
    case 'PackageMerge':
    case 'ProfileApplication':
      return '..>'
    case 'CommunicationPath':
    case 'Link':
      return '--'
    // A profile's extension (UML 15/15): a solid arrow to the metaclass (PlantUML has no filled triangle).
    case 'Extension':
      return '-->'
    // A connector (J109) on a class diagram: a line, a delegation an arrow.
    case 'Connector':
      return uml.kind === 'delegation' ? '-->' : '--'
  }
}

/** The role and the multiplicity of an end, in quotes, one over the other; nothing when it has neither. */
function endText(end: UmlEnd | undefined): string {
  const said = [end?.role, end?.multiplicity].flatMap((text) => (text === undefined ? [] : [plantumlText(text)])).filter(Boolean)
  return said.length > 0 ? `"${said.join('\\n')}"` : ''
}

/**
 * A relationship as every PlantUML writer writes it: the ends, the arrow and the label, an
 * include's or an extend's keyword first (UML 3/15).
 */
export function plantumlRelationship(relationship: Relationship): string {
  const { from, to, uml } = relationship
  const [left, right] = [endText(uml?.source), endText(uml?.target)]
  const said = [umlLineKeyword(uml, ['<<', '>>']), relationship.label, relationship.technology !== undefined ? `[${relationship.technology}]` : undefined]
  const label = plantumlText(said.filter(Boolean).join(' '))
  return `${from}${left ? ` ${left}` : ''} ${arrow(uml)} ${right ? `${right} ` : ''}${to}${label ? ` : ${label}` : ''}`
}

/** The lines of a UML class diagram in PlantUML, between `@startuml` (and its title) and `@enduml`. */
export function plantumlClassDiagram(diagram: Diagram): string[] {
  const boundary = diagram.boundary?.id
  // A constraint on a relationship (#42) is a note on that link, right after it.
  const onLinks = new Set(diagram.relationships.flatMap((r) => (r.from !== boundary && r.to !== boundary ? (r.constraints ?? []) : [])))
  const linkNotes = (r: Relationship) =>
    (r.constraints ?? []).flatMap((id) => {
      const said = constraintText(diagram.elements.find((element) => element.id === id)?.uml)
      return said === undefined ? [] : [`note on link : ${plantumlText(said)}`]
    })
  return [
    'hide circle',
    'skinparam classAttributeIconSize 0',
    ...diagram.elements.filter((element) => !onLinks.has(element.id)).flatMap(plantumlClassifier),
    ...diagram.relationships.filter((r) => r.from !== boundary && r.to !== boundary).flatMap((r) => [plantumlRelationship(r), ...linkNotes(r)]),
  ]
}
