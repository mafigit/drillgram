import type { C4Level } from '../index'
import type { DiagramFormat } from './format'
import { DiagramFormatError, ELEMENT_ID, LINE_COLOUR_HEX, canHaveShape, nearestLineColour, validateDiagram } from './model'
import type { Boundary, BoxShape, ColumnKey, Diagram, DiagramElement, ElementKind, LineColour, LineStyle, Relationship } from './model'
import { isOperationText, parseAttribute, parseOperation, printAttribute, printOperation } from '../uml/members'
import { CLASSIFIER_KEYWORD, NOTATION_LABEL, UML_CONNECTION_METACLASSES, isClassifier, isViewNotation, tidyAttribute, tidyUmlConnection, tidyUmlElement } from '../uml/model'
import type { UmlAttribute, UmlClassifier, UmlConnection, UmlConnectionMetaclass, UmlElement, UmlEnd, UmlOperation, ViewNotation } from '../uml/model'
import { parseTransitionLabel } from '../uml/state'

// D2 (d2lang.com), in the C4 notation: every element is a box whose label says its name, its
// kind and technology in brackets and its description, coloured as C4's own examples are; a
// person has D2's `c4-person` shape. The object the diagram is about is a dashed container around
// its parts. The C4 level rides in `vars`, which D2 keeps and does not draw.
// `parse` reads what `serialize` writes, not D2 in general.

const KIND_WORDS: Record<ElementKind, string> = {
  box: 'Box',
  person: 'Person',
  softwareSystem: 'Software System',
  container: 'Container',
  component: 'Component',
  code: 'Code',
  infrastructureNode: 'Infrastructure Node',
  deploymentNode: 'Deployment Node',
}

/** Fill, border and text of each kind, as in C4's own examples; grey for what is not ours. */
const COLOURS: Record<ElementKind, { fill: string; stroke: string; font: string }> = {
  box: { fill: '#ffffff', stroke: '#666666', font: '#222222' },
  person: { fill: '#08427b', stroke: '#073b6f', font: '#ffffff' },
  softwareSystem: { fill: '#1168bd', stroke: '#0b4884', font: '#ffffff' },
  container: { fill: '#438dd5', stroke: '#3c7fc0', font: '#ffffff' },
  component: { fill: '#85bbf0', stroke: '#78a8d8', font: '#000000' },
  code: { fill: '#f4f4f5', stroke: '#52525b', font: '#18181b' },
  // White with a grey line, as C4's examples draw what the software is deployed on.
  infrastructureNode: { fill: '#ffffff', stroke: '#888888', font: '#000000' },
  deploymentNode: { fill: '#ffffff', stroke: '#888888', font: '#000000' },
}
const EXTERNAL = { fill: '#999999', stroke: '#8a8a8a', font: '#ffffff' }
const EXTERNAL_PERSON = { fill: '#686868', stroke: '#5c5c5c', font: '#ffffff' }

const LEVELS: readonly C4Level[] = ['context', 'container', 'component', 'code']

/** The key of the title: not an element id, which has no hyphen. */
const TITLE_KEY = 'diagram-title'

/** A D2 double-quoted string. */
function quote(text: string): string {
  return `"${text.replace(/\\/g, '\\\\').replace(/"/g, '\\"').replace(/\r?\n/g, '\\n').replace(/\t/g, '\\t')}"`
}

function noBreak(value: string | undefined, what: string): void {
  if (value !== undefined && /[\r\n]/.test(value)) {
    throw new DiagramFormatError(`D2 cannot write a line break in ${what}`)
  }
}

/** A C4 element says its kind in brackets under its name; a plain box only its name. */
function elementLabel(element: DiagramElement): string {
  if (element.kind === 'box') return [element.name, ...(element.description !== undefined ? ['', element.description] : [])].join('\n')
  const kind = `${element.external ? 'External ' : ''}${KIND_WORDS[element.kind]}`
  // A deployment node's instance count after the bracket, as C4 writes it: "x1..10" (J84).
  const said = `[${kind}${element.technology !== undefined ? `: ${element.technology}` : ''}]${element.instances !== undefined ? ` x${element.instances}` : ''}`
  return [element.name, said, ...(element.description !== undefined ? ['', element.description] : [])].join('\n')
}

/** D2's name for each of our shapes that it has. A subroutine it has not: written as a plain box. */
const D2_SHAPE: Partial<Record<BoxShape, string>> = {
  cylinder: 'cylinder',
  queue: 'queue',
  document: 'document',
  hexagon: 'hexagon',
  diamond: 'diamond',
  circle: 'circle',
  stadium: 'oval',
  parallelogram: 'parallelogram',
  cloud: 'cloud',
  page: 'page',
  folder: 'package',
  step: 'step',
  callout: 'callout',
  storedData: 'stored_data',
  text: 'text',
  table: 'sql_table',
}
/** D2's `stroke-dash` (0 to 10) for each line style; read back, up to `DOTTED_UP_TO` is dotted (J85). */
const STROKE_DASH: Record<LineStyle, number> = { dashed: 5, dotted: 2 }
const DOTTED_UP_TO = 3

/** A column's key as D2 says it, as the constraint of the column. */
const D2_KEY: Record<ColumnKey, string> = { primary: 'primary_key', foreign: 'foreign_key', unique: 'unique' }
const OUR_KEY = new Map(Object.entries(D2_KEY).map(([ours, d2]) => [d2, ours as ColumnKey]))
const OUR_SHAPE = new Map(Object.entries(D2_SHAPE).map(([ours, d2]) => [d2, ours as BoxShape]))

function elementBlock(element: DiagramElement, indent: string): string[] {
  const colour = element.external ? (element.kind === 'person' ? EXTERNAL_PERSON : EXTERNAL) : COLOURS[element.kind]
  if (isClass(element)) {
    return [
      `${indent}${quote(element.id)}: ${quote(classLabel(element))} {`,
      `${indent}  shape: class`,
      ...(element.description !== undefined ? [`${indent}  tooltip: ${quote(element.description)}`] : []),
      ...classFields(element.uml, `${indent}  `),
      `${indent}  style: {fill: "${colour.fill}"; stroke: "${colour.stroke}"; font-color: "${colour.font}"}`,
      `${indent}}`,
    ]
  }
  return [
    `${indent}${quote(element.id)}: ${quote(elementLabel(element))} {`,
    ...(element.kind === 'person' ? [`${indent}  shape: c4-person`] : []),
    ...(element.shape !== undefined && D2_SHAPE[element.shape] ? [`${indent}  shape: ${D2_SHAPE[element.shape]}`] : []),
    // A table's columns: each a line, its type as its value, its key as its constraint.
    ...(element.columns ?? []).map(
      (column) => `${indent}  ${quote(column.name)}: ${quote(column.type ?? '')}${column.key ? ` {constraint: ${D2_KEY[column.key]}}` : ''}`,
    ),
    `${indent}  style: {fill: "${colour.fill}"; stroke: "${colour.stroke}"; font-color: "${colour.font}"}`,
    `${indent}}`,
  ]
}

/** A bracketed line, which the label of a relationship ends with when it has a technology. */
const BRACKETED = /^\[(.*)\]$/s

function relationshipLabel(relationship: Relationship): string | undefined {
  const lines = [
    ...(relationship.label !== undefined ? [relationship.label] : []),
    ...(relationship.technology !== undefined ? [`[${relationship.technology}]`] : []),
  ]
  return lines.length > 0 ? lines.join('\n') : undefined
}

// UML (issue #41). A box with UML data and no shape of its own is a D2 class: its label says its
// keywords in guillemets over its name, `{abstract}` under it, and its C4 kind in brackets when it
// is more than a box; its description is its tooltip; its literals, attributes and operations are
// its fields and methods. A field's key is the feature as UML writes it without its type
// (`+total [0..1] = 0 {readOnly}`), its value the type or the return type; `{static}` and
// `{abstract}` stand at its end, where D2 still sees the sign of its visibility. A literal is a
// key alone. A UML relationship is a block: a comment says what it is in UML and which ends are
// not navigable (D2 has no cross), its arrowheads draw the triangle, the arrow and the diamonds,
// and their labels say the role over the multiplicity (a role alone ends in an empty line).

/** The keyword each classifier has over its name, read back to its metaclass. */
const CLASS_KEYWORD = new Map<string, UmlClassifier>(
  (Object.entries(CLASSIFIER_KEYWORD) as [UmlClassifier, string | undefined][]).flatMap(([metaclass, keyword]) => (keyword ? [[keyword, metaclass]] : [])),
)

/**
 * Whether a box is written as a D2 class: a classifier with no outline of its own, and not an
 * actor that is a person, drawn as one (UML 3/15). A state or a node of an activity is no class.
 */
const isClass = (element: DiagramElement): element is DiagramElement & { uml: UmlElement } =>
  element.uml !== undefined && isClassifier(element.uml.metaclass) && element.shape === undefined && !(element.uml.metaclass === 'Actor' && element.kind === 'person')

/** The bracket a C4 element has under its name: `[Container: Go]`; none for a box. */
function kindBracket(element: DiagramElement): string[] {
  if (element.kind === 'box') return []
  const kind = `${element.external ? 'External ' : ''}${KIND_WORDS[element.kind]}`
  return [`[${kind}${element.technology !== undefined ? `: ${element.technology}` : ''}]${element.instances !== undefined ? ` x${element.instances}` : ''}`]
}

function classLabel(element: DiagramElement & { uml: UmlElement }): string {
  const keyword = CLASSIFIER_KEYWORD[element.uml.metaclass]
  const keywords = [...(keyword ? [keyword] : []), ...(element.uml.stereotypes ?? [])]
  return [
    ...(keywords.length > 0 ? [keywords.map((word) => `«${word}»`).join(' ')] : []),
    element.name,
    ...(element.uml.isAbstract ? ['{abstract}'] : []),
    ...kindBracket(element),
  ].join('\n')
}

const modifiers = (said: (string | false | undefined)[]) => {
  const kept = said.filter(Boolean)
  return kept.length > 0 ? ` {${kept.join(', ')}}` : ''
}

/** A class's fields and methods: its literals, attributes and operations. */
function classFields(uml: UmlElement, indent: string): string[] {
  const attribute = (a: UmlAttribute) =>
    `${quote(printAttribute({ ...a, type: undefined, isStatic: undefined, isReadOnly: undefined }, { marks: false }) + modifiers([a.isStatic && 'static', a.isReadOnly && 'readOnly']))}: ${quote(a.type ?? '')}`
  const operation = (o: UmlOperation) => {
    const key = quote(printOperation({ ...o, returnType: undefined, isStatic: undefined, isAbstract: undefined, isQuery: undefined }, { marks: false }) + modifiers([o.isStatic && 'static', o.isAbstract && 'abstract', o.isQuery && 'query']))
    return o.returnType === undefined ? key : `${key}: ${quote(o.returnType)}`
  }
  return [...(uml.literals ?? []).map(quote), ...(uml.attributes ?? []).map(attribute), ...(uml.operations ?? []).map(operation)].map((line) => `${indent}${line}`)
}

/** What D2 draws at an end of a UML relationship; nothing for an end without a mark. */
function arrowhead(uml: UmlConnection, side: 'source' | 'target'): string | undefined {
  if (side === 'target' && (uml.metaclass === 'Generalization' || uml.metaclass === 'Realization')) return '{shape: triangle; style.filled: false}'
  if (side === 'target' && (uml.metaclass === 'Dependency' || uml.metaclass === 'Include' || uml.metaclass === 'Extend' || uml.metaclass === 'Transition')) return '{shape: arrow}'
  // An activity's flow (J106) runs into an open arrow; an object flow is dashed too.
  if (side === 'target' && (uml.metaclass === 'ControlFlow' || uml.metaclass === 'ObjectFlow')) return '{shape: arrow}'
  if (uml.metaclass !== 'Association') return undefined
  const end = uml[side]
  if (end?.aggregation) return `{shape: diamond; style.filled: ${end.aggregation === 'composite'}}`
  return end?.navigable === true ? '{shape: arrow}' : undefined
}

/** The label at an end: its role over its multiplicity. */
function endLabel(end: UmlEnd | undefined): string | undefined {
  if (end?.role !== undefined) return `${end.role}\n${end.multiplicity ?? ''}`
  return end?.multiplicity
}

const DASHED = new Set(['Realization', 'Dependency', 'Include', 'Extend', 'ObjectFlow'])
/** The dash D2 draws a realization, a dependency, an include, an extend and an object flow with; a line's own style (J85) goes over it. */
const UML_DASH = STROKE_DASH.dashed

/** A UML relationship as a block: its line with its arrowheads, what it is in UML, its labels and style. */
function umlRelationshipBlock(relationship: Relationship & { uml: UmlConnection }, from: string, to: string): string[] {
  const { uml } = relationship
  const heads = { source: arrowhead(uml, 'source'), target: arrowhead(uml, 'target') }
  const deaf = (['source', 'target'] as const).filter((side) => uml.metaclass === 'Association' && uml[side]?.navigable === false && !uml[side]?.aggregation)
  const label = relationshipLabel(relationship)
  const end = (side: 'source' | 'target') => {
    const said = endLabel(uml[side])
    const parts = [...(said !== undefined ? [quote(said)] : []), ...(heads[side] ? [heads[side]] : [])]
    return parts.length > 0 ? [`  ${side}-arrowhead: ${parts.join(' ')}`] : []
  }
  const dash = relationship.line ? STROKE_DASH[relationship.line] : DASHED.has(uml.metaclass) ? UML_DASH : undefined
  return [
    `${from} ${heads.source ? (heads.target ? '<->' : '<-') : heads.target ? '->' : '--'} ${to}: ${label !== undefined ? `${quote(label)} ` : ''}{`,
    `  # UML ${uml.metaclass}${deaf.length > 0 ? `, ${deaf.join(' and ')} not navigable` : ''}${uml.extensionPoint !== undefined ? `, extension point ${uml.extensionPoint}` : ''}`,
    ...end('source'),
    ...end('target'),
    ...(relationship.colour ? [`  style.stroke: "${LINE_COLOUR_HEX[relationship.colour]}"`] : []),
    ...(dash !== undefined ? [`  style.stroke-dash: ${dash}`] : []),
    '}',
  ]
}

function serialize(diagram: Diagram): string {
  validateDiagram(diagram)
  // A deployment view is written as its cards (`diagramOfView`); its nodes nested are Mermaid's (J91).
  if (diagram.level === 'deployment') throw new DiagramFormatError("D2 writes the cards of a deployment view, not C4's nested deployment diagram")
  const boundary = diagram.boundary
  const enclosing = diagram.enclosing
  // D2 keys are the same in upper and lower case.
  const keys = new Set<string>()
  for (const id of [...diagram.elements.map((e) => e.id), ...(boundary ? [boundary.id] : []), ...(enclosing ? [enclosing.id] : [])]) {
    const key = id.toLowerCase()
    if (keys.has(key)) throw new DiagramFormatError(`D2 cannot tell ${id} from another id in other case`)
    keys.add(key)
  }
  for (const element of diagram.elements) {
    noBreak(element.name, `the name of ${element.id}`)
    noBreak(element.technology, `the technology of ${element.id}`)
  }
  if (boundary) noBreak(boundary.name, 'the name of the boundary')
  if (enclosing) noBreak(enclosing.name, 'the name of the boundary around')
  for (const relationship of diagram.relationships) {
    const what = `the relationship ${relationship.from} -> ${relationship.to}`
    noBreak(relationship.label, what)
    noBreak(relationship.technology, what)
    if (relationship.technology === undefined && relationship.label !== undefined && BRACKETED.test(relationship.label)) {
      throw new DiagramFormatError(`D2 cannot write a label in brackets without a technology: ${what}`)
    }
  }

  const members = new Set(boundary?.members)
  const around = new Set(enclosing?.members)
  // The boundary around (J96) holds the boundary and its own members: D2 nests them, and names
  // what is inside by its way down.
  const down = (id: string) => (enclosing ? `${quote(enclosing.id)}.${id}` : id)
  const path = (id: string) =>
    members.has(id)
      ? down(`${quote(boundary!.id)}.${quote(id)}`)
      : around.has(id) || (enclosing && id === boundary?.id)
        ? down(quote(id))
        : quote(id)
  const lines = [
    `# ${diagram.notation && diagram.notation !== 'c4' ? NOTATION_LABEL[diagram.notation] : `C4 ${diagram.level} diagram`}`,
    'vars: {',
    `  c4-level: ${diagram.level}`,
    // The notation of the view (J89), read back as the notation of the view it is brought onto.
    ...(diagram.notation ? [`  notation: ${diagram.notation}`] : []),
    '}',
    'direction: right',
  ]
  if (diagram.title !== undefined) {
    lines.push(
      `${TITLE_KEY}: ${quote(diagram.title)} {`,
      '  shape: text',
      '  near: top-center',
      '  style: {font-size: 24; bold: true}',
      '}',
    )
  }
  const block = (b: Boundary, indent: string, inside: string[]) => [
    `${indent}${quote(b.id)}: ${quote(`${b.name}\n[${KIND_WORDS[b.kind]}]`)} {`,
    `${indent}  style: {fill: transparent; stroke: "#666666"; stroke-dash: 4; font-color: "#444444"}`,
    ...inside,
    `${indent}}`,
  ]
  const boundaryBlock = (indent: string) =>
    block(boundary!, indent, diagram.elements.filter((e) => members.has(e.id)).flatMap((e) => elementBlock(e, `${indent}  `)))
  const outerBlock = () =>
    block(enclosing!, '', [...diagram.elements.filter((e) => around.has(e.id)).flatMap((e) => elementBlock(e, '  ')), ...boundaryBlock('  ')])
  const first = diagram.elements.find((e) => members.has(e.id) || around.has(e.id))
  // The members are written together, inside the boundary, where the first of them stands.
  for (const element of diagram.elements) {
    if (!members.has(element.id) && !around.has(element.id)) lines.push(...elementBlock(element, ''))
    else if (element === first) lines.push(...(enclosing ? outerBlock() : boundaryBlock('')))
  }
  if (boundary && first === undefined) lines.push(...(enclosing ? outerBlock() : boundaryBlock('')))
  for (const relationship of diagram.relationships) {
    if (relationship.uml) {
      lines.push(...umlRelationshipBlock(relationship as Relationship & { uml: UmlConnection }, path(relationship.from), path(relationship.to)))
      continue
    }
    const label = relationshipLabel(relationship)
    // A coloured or dashed line says so as its stroke, in a block after what it says (J55, J85).
    const style = [
      ...(relationship.colour ? [`style.stroke: "${LINE_COLOUR_HEX[relationship.colour]}"`] : []),
      ...(relationship.line ? [`style.stroke-dash: ${STROKE_DASH[relationship.line]}`] : []),
    ]
    const said = [...(label !== undefined ? [quote(label)] : []), ...(style.length > 0 ? [`{${style.join('; ')}}`] : [])]
    lines.push(`${path(relationship.from)} -> ${path(relationship.to)}${said.length > 0 ? `: ${said.join(' ')}` : ''}`)
  }
  return `${lines.join('\n')}\n`
}

/** Reads a D2 double-quoted string at the start of `text`: its value and what follows it. */
function readString(text: string, line: number): { value: string; rest: string } {
  if (!text.startsWith('"')) throw new DiagramFormatError('Expected a string in double quotes', line)
  let value = ''
  for (let i = 1; i < text.length; i++) {
    const c = text[i]!
    if (c === '"') return { value, rest: text.slice(i + 1) }
    if (c !== '\\') {
      value += c
      continue
    }
    const next = text[++i]
    const escapes: Record<string, string> = { n: '\n', t: '\t', '"': '"', '\\': '\\' }
    if (next === undefined || !(next in escapes)) throw new DiagramFormatError('Unknown escape in a string', line)
    value += escapes[next]
  }
  throw new DiagramFormatError('Unterminated string', line)
}

/** A path of quoted keys, `"a"` or `"a"."b"`, at the start of `text`. */
function readPath(text: string, line: number): { keys: string[]; rest: string } {
  const keys: string[] = []
  let rest = text
  for (;;) {
    const read = readString(rest, line)
    keys.push(read.value)
    rest = read.rest
    if (!rest.startsWith('.')) return { keys, rest }
    rest = rest.slice(1)
  }
}

const ELEMENT_KIND = /^\[(External )?(Person|Software System|Container|Component|Code|Infrastructure Node|Deployment Node)(?:: (.*))?\](?: x([^\]\r\n]+))?$/s
const BOUNDARY_KIND = /^\[(Software System|Container)\]$/

function parseId(value: string, line: number): string {
  if (!ELEMENT_ID.test(value)) throw new DiagramFormatError(`Invalid element id: ${JSON.stringify(value)}`, line)
  return value
}

function kindOf(words: string): ElementKind {
  return (Object.entries(KIND_WORDS) as [ElementKind, string][]).find(([, w]) => w === words)![0]
}

function parseElement(id: string, label: string, line: number): DiagramElement {
  const [name = '', said = '', gap, ...description] = label.split('\n')
  if (said === '') {
    // A plain box: its name, then after an empty line its description.
    const rest = label.split('\n').slice(2)
    if (name === '' || (label.includes('\n') && rest.length === 0)) {
      throw new DiagramFormatError(`Not the label of a box: ${JSON.stringify(label)}`, line)
    }
    return { id, kind: 'box', name, ...(rest.length > 0 && { description: rest.join('\n') }) }
  }
  const match = ELEMENT_KIND.exec(said)
  if (!match || name === '') throw new DiagramFormatError(`Not the label of a C4 element: ${JSON.stringify(label)}`, line)
  if (gap !== undefined && (gap !== '' || description.length === 0)) {
    throw new DiagramFormatError('The description follows an empty line', line)
  }
  const [, external, words = '', technology, instances] = match
  if (instances !== undefined && words !== 'Deployment Node') throw new DiagramFormatError(`Only a deployment node has instances: ${id}`, line)
  return {
    id,
    kind: kindOf(words),
    name,
    ...(description.length > 0 && { description: description.join('\n') }),
    ...(technology !== undefined && { technology }),
    ...(instances !== undefined && { instances }),
    ...(external !== undefined && { external: true }),
  }
}

function parseRelationship(from: string, to: string, label: string | undefined): Relationship {
  if (label === undefined) return { from, to }
  const lines = label.split('\n')
  const technology = lines.length > 0 ? BRACKETED.exec(lines.at(-1)!)?.[1] : undefined
  const text = (technology !== undefined ? lines.slice(0, -1) : lines).join('\n')
  return {
    from,
    to,
    ...(text !== '' && { label: text }),
    ...(technology !== undefined && { technology }),
  }
}

/** Lines of a block that only style or shape what it opens, and say nothing of the model. */
const STYLE_LINE = /^(shape|near|style(\.[\w-]+)?|direction)\s*:/

function parse(text: string): Diagram {
  const lines = text.split('\n')
  let level: C4Level | undefined
  let title: string | undefined
  const elements: DiagramElement[] = []
  const relationships: Relationship[] = []
  let boundary: Boundary | undefined
  /** The boundary the boundary stands in (J96): D2 nests them. */
  let enclosing: Boundary | undefined
  /** What the open braces belong to, outermost first. */
  const open: ('vars' | 'title' | 'boundary' | 'element' | 'edge')[] = []
  /** The boundaries whose blocks are open, outermost first. */
  const opened: Boundary[] = []
  let notation: ViewNotation | undefined
  /** The UML relationship whose block is open. */
  let edge: EdgeRead | undefined

  lines.forEach((raw, index) => {
    const line = index + 1
    const content = raw.trim()
    const within = open.at(-1)
    if (within === 'edge') {
      if (content === '}') {
        open.pop()
        relationships.push(relationshipOfEdge(edge!))
        edge = undefined
      } else readEdgeLine(edge!, content, line)
      return
    }
    if (content === '' || content.startsWith('#')) return

    if (content === '}') {
      if (!within) throw new DiagramFormatError('Unexpected }', line)
      const closed = open.pop()
      if (closed === 'boundary') opened.pop()
      // A class's features as the model keeps them.
      const element = elements.at(-1)
      if (closed === 'element' && element?.uml) element.uml = tidyUmlElement(element.uml)!
      return
    }
    if (within === 'vars') {
      const said = /^notation\s*:\s*(\w+)$/.exec(content)?.[1]
      if (said !== undefined) {
        if (!isViewNotation(said)) throw new DiagramFormatError(`Unknown notation: ${said}`, line)
        notation = said
        return
      }
      const match = /^c4-level\s*:\s*(\w+)$/.exec(content)
      if (!match) throw new DiagramFormatError(`Unsupported variable: ${content}`, line)
      if (!LEVELS.includes(match[1] as C4Level)) throw new DiagramFormatError(`Unknown C4 level: ${match[1]}`, line)
      level = match[1] as C4Level
      return
    }
    // A feature of the class whose block this is (issue #41), and its description.
    if (within === 'element' && elements.at(-1)?.uml) {
      const element = elements.at(-1)!
      const tooltip = /^tooltip\s*:\s*(.*)$/.exec(content)
      if (tooltip) {
        const read = readString(tooltip[1]!, line)
        if (read.rest.trim() !== '') throw new DiagramFormatError(`Unsupported line: ${content}`, line)
        element.description = read.value
        return
      }
      if (content.startsWith('"')) {
        readFeature(element.uml!, content, line)
        return
      }
    }
    // A column of the table whose block this is: `"id": "uuid" {constraint: primary_key}`.
    if (within === 'element' && content.startsWith('"') && elements.at(-1)?.shape === 'table') {
      const name = readString(content, line)
      const after = name.rest.trimStart()
      if (!after.startsWith(':')) throw new DiagramFormatError(`Unsupported line: ${content}`, line)
      const type = readString(after.slice(1).trimStart(), line)
      const said = type.rest.trim()
      const constraint = /^\{\s*constraint\s*:\s*([\w-]+)\s*\}$/.exec(said)
      if (said !== '' && !constraint) throw new DiagramFormatError(`Unsupported line: ${content}`, line)
      const key = constraint ? OUR_KEY.get(constraint[1]!) : undefined
      const table = elements.at(-1)!
      table.columns = [...(table.columns ?? []), { name: name.value, ...(type.value !== '' && { type: type.value }), ...(key !== undefined && { key }) }]
      return
    }
    if (within === 'title' || within === 'element' || (within === 'boundary' && STYLE_LINE.test(content))) {
      if (!STYLE_LINE.test(content)) throw new DiagramFormatError(`Unsupported line: ${content}`, line)
      // The shape of the element whose block this is, when it is one of ours.
      const shape = within === 'element' ? OUR_SHAPE.get(/^shape\s*:\s*([\w-]+)/.exec(content)?.[1] ?? '') : undefined
      const element = elements.at(-1)
      if (shape && element && canHaveShape(element.kind)) element.shape = shape
      return
    }
    if (within === undefined && content === 'vars: {') {
      open.push('vars')
      return
    }
    if (within === undefined && STYLE_LINE.test(content)) return
    if (within === undefined && content.startsWith(`${TITLE_KEY}:`)) {
      const read = readString(content.slice(TITLE_KEY.length + 1).trimStart(), line)
      if (title !== undefined) throw new DiagramFormatError('Duplicate title', line)
      title = read.value
      if (read.rest.trim() === '{') open.push('title')
      else if (read.rest.trim() !== '') throw new DiagramFormatError(`Unsupported line: ${content}`, line)
      return
    }

    const path = readPath(content, line)
    const rest = path.rest.trimStart()
    const operator = /^(<->|<-|->|--)/.exec(rest)?.[1]
    if (operator) {
      if (within) throw new DiagramFormatError('Relationships go at the top level', line)
      const to = readPath(rest.slice(operator.length).trimStart(), line)
      const after = to.rest.trim()
      let label: string | undefined
      let colour: LineColour | undefined
      let lineStyle: LineStyle | undefined
      const end = (keys: string[]) => {
        // Inside the boundary around (J96): one step further down.
        if (enclosing && keys.length > 1 && keys[0] === enclosing.id) keys = keys.slice(1)
        if (keys.length === 2 && boundary && keys[0] === boundary.id) return parseId(keys[1]!, line)
        if (keys.length !== 1) throw new DiagramFormatError(`Unknown path: ${keys.join('.')}`, line)
        return parseId(keys[0]!, line)
      }
      // Arrowheads at both ends, or none, are a UML relationship's: in a block.
      if (operator !== '->' && !after.endsWith('{')) throw new DiagramFormatError(`Unsupported line: ${content}`, line)
      if (after !== '') {
        if (!after.startsWith(':')) throw new DiagramFormatError(`Unsupported line: ${content}`, line)
        let said = after.slice(1).trimStart()
        if (!said.startsWith('{')) {
          const read = readString(said, line)
          label = read.value
          said = read.rest.trim()
        }
        // A UML relationship (issue #41): a block of its own, read line by line.
        if (said === '{') {
          edge = { relationship: parseRelationship(end(path.keys), end(to.keys), label), heads: {}, deaf: [] }
          open.push('edge')
          return
        }
        // The stroke of the line, as the export writes it: the nearest of our colours; its dash,
        // short dotted, longer dashed (J85).
        const block = /^\{(.*)\}$/.exec(said)
        if (said !== '' && !block) throw new DiagramFormatError(`Unsupported line: ${content}`, line)
        for (const part of block ? block[1]!.split(';').map((p) => p.trim()).filter(Boolean) : []) {
          const stroke = /^style\.stroke\s*:\s*"?([^"}\s]+)"?$/.exec(part)
          const dash = /^style\.stroke-dash\s*:\s*(\d+(?:\.\d+)?)$/.exec(part)
          if (stroke) colour = nearestLineColour(stroke[1]!)
          else if (dash) lineStyle = Number(dash[1]) === 0 ? undefined : Number(dash[1]) <= DOTTED_UP_TO ? 'dotted' : 'dashed'
          else throw new DiagramFormatError(`Unsupported line: ${content}`, line)
        }
      }
      relationships.push({
        ...parseRelationship(end(path.keys), end(to.keys), label),
        ...(colour !== undefined && { colour }),
        ...(lineStyle !== undefined && { line: lineStyle }),
      })
      return
    }

    // A box: an element, or the boundary when it holds elements or is dashed.
    if (path.keys.length !== 1 || !rest.startsWith(':')) throw new DiagramFormatError(`Unsupported line: ${content}`, line)
    const id = parseId(path.keys[0]!, line)
    const read = readString(rest.slice(1).trimStart(), line)
    if (read.rest.trim() !== '{') throw new DiagramFormatError(`Expected { after ${id}`, line)
    const label = read.value
    const isBoundary = (within === undefined || within === 'boundary') && isDashed(lines, index)
    if (isBoundary) {
      // One boundary, or one inside another (J96).
      if (within === undefined ? boundary !== undefined : opened.length > 1 || enclosing !== undefined) {
        throw new DiagramFormatError('Only one boundary, or one inside another, is supported', line)
      }
      const [name = '', said = '', ...more] = label.split('\n')
      const match = BOUNDARY_KIND.exec(said)
      if (!match || name === '' || more.length > 0) {
        throw new DiagramFormatError(`Not the label of a boundary: ${JSON.stringify(label)}`, line)
      }
      if (within === 'boundary') enclosing = boundary
      boundary = { id, kind: kindOf(match[1]!) as Boundary['kind'], name, members: [] }
      opened.push(boundary)
      open.push('boundary')
      return
    }
    if (within !== undefined && within !== 'boundary') throw new DiagramFormatError(`Unsupported line: ${content}`, line)
    elements.push(isClassBlock(lines, index) ? parseClass(id, label, line) : parseElement(id, label, line))
    if (within === 'boundary') opened.at(-1)!.members.push(id)
    open.push('element')
  })

  if (open.length > 0) throw new DiagramFormatError('A block is not closed with }', lines.length)
  if (level === undefined) throw new DiagramFormatError('Missing the C4 level (vars: { c4-level: ... })', lines.length)
  const diagram: Diagram = {
    level,
    ...(title !== undefined && { title }),
    elements,
    relationships,
    ...(boundary && { boundary }),
    ...(enclosing && { enclosing }),
    ...(notation && { notation }),
  }
  validateDiagram(diagram)
  return diagram
}

/** Whether the block opened on line `index` is drawn dashed: the boundary's own style line. */
function isDashed(lines: readonly string[], index: number): boolean {
  const next = lines[index + 1]?.trim() ?? ''
  return /^style\s*:.*stroke-dash/.test(next)
}


/** Whether the block opened on line `index` is a class: its first line says so. */
function isClassBlock(lines: readonly string[], index: number): boolean {
  return /^shape\s*:\s*class$/.test(lines[index + 1]?.trim() ?? '')
}

/** A class's label: its keywords, its name, `{abstract}`, its C4 kind (issue #41). */
function parseClass(id: string, label: string, line: number): DiagramElement {
  const rows = label.split('\n')
  const keywords = /^«.*»$/.test(rows[0] ?? '') ? [...rows.shift()!.matchAll(/«([^»]*)»/g)].map((match) => match[1]!.trim()) : []
  const name = rows.shift() ?? ''
  const isAbstract = rows[0] === '{abstract}' && rows.shift() !== undefined
  const bracket = rows.shift()
  const kind = bracket === undefined ? undefined : ELEMENT_KIND.exec(bracket)
  if (name === '' || rows.length > 0 || (bracket !== undefined && !kind)) throw new DiagramFormatError(`Not the label of a class: ${JSON.stringify(label)}`, line)
  const metaclass = CLASS_KEYWORD.get(keywords[0] ?? '')
  const [, external, words = '', technology, instances] = kind ?? []
  return {
    id,
    kind: kind ? kindOf(words) : 'box',
    name,
    ...(technology !== undefined && { technology }),
    ...(instances !== undefined && { instances }),
    ...(external !== undefined && { external: true }),
    uml: {
      metaclass: metaclass ?? 'Class',
      ...(isAbstract && { isAbstract: true as const }),
      stereotypes: metaclass ? keywords.slice(1) : keywords,
    },
  }
}

/** A field or method of a class: a literal alone, else an attribute or an operation, its type after the colon. */
function readFeature(uml: UmlElement, content: string, line: number): void {
  const key = readString(content, line)
  const after = key.rest.trim()
  if (after === '' && !isOperationText(key.value)) {
    uml.literals = [...(uml.literals ?? []), key.value]
    return
  }
  if (after !== '' && !after.startsWith(':')) throw new DiagramFormatError(`Unsupported line: ${content}`, line)
  const value = after === '' ? '' : readString(after.slice(1).trimStart(), line)
  if (typeof value !== 'string' && value.rest.trim() !== '') throw new DiagramFormatError(`Unsupported line: ${content}`, line)
  const type = typeof value === 'string' ? '' : value.value
  // The modifiers stand at the end of the key: the type goes before them.
  const [, bare = '', modifiers = ''] = /^(.*?)\s*(\{[^{}]*\})?$/.exec(key.value)!
  if (isOperationText(bare)) {
    const text = `${bare}${type ? `: ${type}` : ''}${modifiers ? ` ${modifiers}` : ''}`
    uml.operations = [...(uml.operations ?? []), parseOperation(text) ?? { name: text }]
    return
  }
  const attribute = parseAttribute(key.value) ?? { name: key.value }
  uml.attributes = [...(uml.attributes ?? []), tidyAttribute({ ...attribute, type })!]
}

/** What the block of a UML relationship has said so far. */
interface EdgeRead {
  relationship: Relationship
  metaclass?: UmlConnectionMetaclass
  /** The ends said not to be navigable. */
  deaf: ('source' | 'target')[]
  /** An extend's extension point (UML 3/15). */
  extensionPoint?: string
  heads: Partial<Record<'source' | 'target', { label?: string; shape?: string; filled?: boolean }>>
  colour?: LineColour
  dash?: number
}

// Every metaclass a connection can have, so that what `serialize` writes is read back.
const UML_RELATIONSHIP = new RegExp(`^# UML (${UML_CONNECTION_METACLASSES.join('|')})(?:, (source|target|source and target) not navigable)?(?:, extension point (.+))?$`)

/** A line of a UML relationship's block. */
function readEdgeLine(edge: EdgeRead, content: string, line: number): void {
  if (content === '') return
  const said = UML_RELATIONSHIP.exec(content)
  if (said) {
    edge.metaclass = said[1] as UmlConnectionMetaclass
    edge.deaf = said[2] === undefined ? [] : (said[2].split(' and ') as ('source' | 'target')[])
    edge.extensionPoint = said[3]
    return
  }
  if (content.startsWith('#')) return
  const head = /^(source|target)-arrowhead\s*:\s*(.*)$/.exec(content)
  if (head) {
    let rest = head[2]!.trim()
    const read: { label?: string; shape?: string; filled?: boolean } = {}
    if (rest.startsWith('"')) {
      const label = readString(rest, line)
      read.label = label.value
      rest = label.rest.trim()
    }
    const block = /^\{(.*)\}$/.exec(rest)
    if (rest !== '' && !block) throw new DiagramFormatError(`Unsupported line: ${content}`, line)
    for (const part of block ? block[1]!.split(';').map((p) => p.trim()).filter(Boolean) : []) {
      const shape = /^shape\s*:\s*([\w-]+)$/.exec(part)
      const filled = /^style\.filled\s*:\s*(true|false)$/.exec(part)
      if (shape) read.shape = shape[1]
      else if (filled) read.filled = filled[1] === 'true'
      else throw new DiagramFormatError(`Unsupported line: ${content}`, line)
    }
    edge.heads[head[1] as 'source' | 'target'] = read
    return
  }
  const stroke = /^style\.stroke\s*:\s*"?([^"}\s]+)"?$/.exec(content)
  const dash = /^style\.stroke-dash\s*:\s*(\d+(?:\.\d+)?)$/.exec(content)
  if (stroke) edge.colour = nearestLineColour(stroke[1]!)
  else if (dash) edge.dash = Number(dash[1])
  else throw new DiagramFormatError(`Unsupported line: ${content}`, line)
}

/** The relationship a block said: its ends from the labels and arrowheads, its style. */
function relationshipOfEdge(edge: EdgeRead): Relationship {
  const { metaclass } = edge
  const end = (side: 'source' | 'target'): UmlEnd => {
    const head = edge.heads[side]
    const [first, second] = head?.label?.split('\n') ?? []
    const association = metaclass === 'Association'
    return {
      ...(second !== undefined ? { role: first, multiplicity: second } : { multiplicity: first }),
      ...(association && head?.shape === 'diamond' && { aggregation: head.filled ? ('composite' as const) : ('shared' as const) }),
      ...(association && head?.shape === 'arrow' && { navigable: true }),
      ...(association && edge.deaf.includes(side) && { navigable: false }),
    }
  }
  // A transition (J105) has no ends: its parts are what its label says.
  const parts = metaclass === 'Transition' ? parseTransitionLabel(edge.relationship.label ?? '') : {}
  const uml = metaclass === undefined ? undefined : tidyUmlConnection({ metaclass, source: end('source'), target: end('target'), extensionPoint: edge.extensionPoint, ...parts })
  // A realization, a dependency, an include and an extend are dashed of themselves: the usual dash says nothing more.
  const implied = metaclass !== undefined && DASHED.has(metaclass) && edge.dash === UML_DASH
  const dash = implied || edge.dash === undefined || edge.dash === 0 ? undefined : edge.dash <= DOTTED_UP_TO ? ('dotted' as const) : ('dashed' as const)
  return {
    ...edge.relationship,
    ...(edge.colour !== undefined && { colour: edge.colour }),
    ...(dash !== undefined && { line: dash }),
    ...(uml && { uml }),
  }
}

export const d2Format: DiagramFormat = {
  id: 'd2',
  name: 'D2',
  fileExtension: '.d2',
  serialize,
  parse,
}
