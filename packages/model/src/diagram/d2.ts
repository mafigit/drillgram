import type { C4Level } from '../index'
import type { DiagramFormat } from './format'
import { refuseTimingDiagram } from '../uml/timing'
import { DiagramFormatError, ELEMENT_ID, LINE_COLOUR_HEX, canHaveShape, isGroupStyle, nearestLineColour, validateDiagram } from './model'
import type { Boundary, BoxShape, ColumnKey, Diagram, DiagramElement, DiagramFrame, ElementKind, LineColour, LinkedMessage, LineStyle, Relationship } from './model'
import { isOperationText, parseAttribute, parseOperation, printAttribute, printOperation } from '../uml/members'
import { CLASSIFIER_KEYWORD, CONNECTION_KEYWORD, NOTATION_LABEL, UML_CONNECTION_METACLASSES, UML_METACLASSES, isClassifier, isViewNotation, tidyAttribute, tidyUmlConnection, tidyUmlElement } from '../uml/model'
import type { UmlAttribute, UmlClassifier, UmlConnection, UmlConnectionMetaclass, UmlElement, UmlEnd, UmlMetaclass, UmlOperation, ViewNotation } from '../uml/model'
import { parseTransitionLabel } from '../uml/state'
import { typedName } from '../uml/component'
import { printSlot } from '../uml/instance'
import { constraintText } from '../uml/constraint'
import { umlLineKeyword } from '../uml/useCase'
import { interactionOfOutline, outlineComment, outlineOfComment } from '../uml/communicationText'
import { plainSysmlKeyword } from '../sysml/plain'
import { isSysmlMetaclass } from '../sysml/model'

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

/** A box's block, and beside it the lollipops and sockets of the interfaces it provides and requires. */
const elementBlock = (element: DiagramElement, indent: string): string[] => [...boxBlock(element, indent), ...lollipops(element, indent), ...sockets(element, indent)]

function boxBlock(element: DiagramElement, indent: string): string[] {
  const colour = element.external ? (element.kind === 'person' ? EXTERNAL_PERSON : EXTERNAL) : COLOURS[element.kind]
  if (isClass(element)) {
    return [
      `${indent}${quote(element.id)}: ${quote(classLabel(element))} {`,
      `${indent}  shape: class`,
      ...(element.description !== undefined ? [`${indent}  tooltip: ${quote(element.description)}`] : []),
      ...classFields(element.uml, `${indent}  `),
      ...umlComments(element, true, `${indent}  `),
      `${indent}  style: {fill: "${colour.fill}"; stroke: "${colour.stroke}"; font-color: "${colour.font}"}`,
      `${indent}}`,
    ]
  }
  // A sticky note is a page, as UML draws a note (#43); a comment says it is a note.
  const d2Shape = element.shape === 'stickyNote' ? 'page' : element.shape !== undefined ? D2_SHAPE[element.shape] : undefined
  // A node is UML's 3D box (J110): D2 draws a rectangle so.
  const solid = d2Shape === undefined && element.kind !== 'person' && (element.uml?.metaclass === 'Node' || element.uml?.metaclass === 'ExecutionEnvironment')
  return [
    `${indent}${quote(element.id)}: ${quote(element.uml ? decorated(elementLabel(element), drawnUml(element.uml)) : decorated(elementLabel(element), drawnSysml(element)))} {`,
    ...(element.kind === 'person' ? [`${indent}  shape: c4-person`] : []),
    ...(d2Shape ? [`${indent}  shape: ${d2Shape}`] : []),
    // A table's columns: each a line, its type as its value, its key as its constraint.
    ...(element.columns ?? []).map(
      (column) => `${indent}  ${quote(column.name)}: ${quote(column.type ?? '')}${column.key ? ` {constraint: ${D2_KEY[column.key]}}` : ''}`,
    ),
    ...umlComments(element, false, `${indent}  `),
    ...sysmlComment(element, `${indent}  `),
    `${indent}  style: {fill: "${colour.fill}"; stroke: "${colour.stroke}"; font-color: "${colour.font}"${solid ? '; 3d: true' : ''}}`,
    `${indent}}`,
  ]
}

// UML on a box that is no D2 class (issue #42): its label draws what UML writes on it (its keyword
// and stereotypes over its name, a port's or a part's type after it, an object's classifier and its
// slots, a constraint's text in braces under it), and comments, which D2 does not draw, keep it
// whole: `# UML <metaclass>`, `# UML {…}` with the parts the rest of the block does not say, and
// `# UML port of <box>` for the box a port is on. A class says its metaclass only where its
// keywords would say another, and its comment only the parts its label and fields do not.
//
// A sticky note (a constraint is one) is drawn as D2's page, UML's note, and says so in its block:
// `# UML note on <box>` when it is stuck on a box, joined to it by a dashed line that is drawn
// only (`# UML the line of a note`), else `# UML note` (#43). D2 joins no line to a line: the
// constraints on a line are said in its block, `# UML constrained by <note>, …`.

/** One line of text, for what a label draws of a part that could span lines: the comment keeps it as it is. */
const oneLine = (text: string) => text.replace(/\s*[\r\n]+\s*/g, ' ')

/** What a label draws of a box's UML: a line over its name, text after it, lines under it. */
interface Drawn {
  over?: string
  after: string
  under: string[]
}

function drawnUml(uml: UmlElement): Drawn {
  // An actor and a use case say what they are by their look: a person, an oval.
  const keyword = uml.metaclass === 'Actor' || uml.metaclass === 'UseCase' ? undefined : CLASSIFIER_KEYWORD[uml.metaclass]
  const keywords = [...(keyword ? [keyword] : []), ...(uml.stereotypes ?? [])]
  const typed = uml.metaclass === 'Port' || uml.metaclass === 'Property'
  return {
    ...(keywords.length > 0 && { over: oneLine(keywords.map((word) => `«${word}»`).join(' ')) }),
    after: oneLine(typed ? typedName('', uml) : uml.metaclass === 'InstanceSpecification' && uml.classifier !== undefined ? ` : ${uml.classifier}` : ''),
    under: [...(uml.slots ?? []).map((slot) => oneLine(printSlot(slot))), ...(constraintText(uml)?.split('\n') ?? [])],
  }
}

// SysML v2 on a box (SysML 1/10, `sysml/plain.ts`): D2 draws a plain box with its «keyword» over
// its name, as the canvas heads the card, and a SysML line as a plain line. A comment `# SysML
// <metaclass>` says the label's first line is that keyword, so that it is read back as the name
// alone; the box read back is a plain box. SysML's own text is SysML 3/10's (#95). A box that is
// UML too is written as UML.

/** What a label draws of a box's SysML: its keyword over its name; nothing for a box that is no SysML, or UML too. */
function drawnSysml(element: DiagramElement): Drawn {
  const keyword = plainSysmlKeyword(element)
  return { ...(keyword !== undefined && { over: keyword }), after: '', under: [] }
}

/** The comment that says a box's label begins with its SysML keyword. */
function sysmlComment(element: DiagramElement, indent: string): string[] {
  return plainSysmlKeyword(element) !== undefined ? [`${indent}# SysML ${element.sysml!.metaclass}`] : []
}

/** A label with what it draws of UML. */
function decorated(label: string, drawn: Drawn): string {
  const [name = '', ...rest] = label.split('\n')
  return [...(drawn.over !== undefined ? [drawn.over] : []), `${name}${drawn.after}`, ...drawn.under, ...rest].join('\n')
}

/** A label without what it draws of UML: what is not there as drawn is left as it stands. */
function undecorated(label: string, drawn: Drawn): string {
  const lines = label.split('\n')
  if (drawn.over !== undefined && lines.length > 1 && lines[0] === drawn.over) lines.shift()
  if (drawn.after !== '' && lines[0]!.endsWith(drawn.after) && lines[0]!.length > drawn.after.length) lines[0] = lines[0]!.slice(0, -drawn.after.length)
  const under = drawn.under.length > 0 && drawn.under.every((line, i) => lines[i + 1] === line) ? drawn.under.length : 0
  lines.splice(1, under)
  return lines.join('\n')
}

/** What a class's label and fields say of its UML: the rest goes into its comment. */
const CLASS_SAYS = new Set(['metaclass', 'isAbstract', 'stereotypes', 'attributes', 'operations', 'literals'])

/** The metaclass a class's keywords say: the first that is a classifier's, else a class. */
const keywordsSay = (keywords: readonly string[]): UmlClassifier => CLASS_KEYWORD.get(keywords[0] ?? '') ?? 'Class'

/** The comment that says a box is a sticky note, and the box it is stuck on. */
function noteComment(element: { shape?: BoxShape; attachedTo?: string }, indent: string): string[] {
  return element.shape === 'stickyNote' ? [`${indent}# UML note${element.attachedTo !== undefined ? ` on ${element.attachedTo}` : ''}`] : []
}

/**
 * The comment of what D2 draws only for the eye (#43): the line from a note to the box it is stuck
 * on, the lollipop of an interface a box provides and its line. Its block is not read back; what it
 * draws, the blocks of the note and the box say.
 */
const DRAWN_ONLY = '# UML drawn only'

/** The key of the lollipop of the interface at `index` a box provides: no element's id, which has no hyphen. */
const lollipopKey = (id: string, index: number) => `${id}-provides-${index + 1}`

/** The key of the socket of the interface at `index` a box requires (#44). */
const socketKey = (id: string, index: number) => `${id}-requires-${index + 1}`

/** The key of the ball and socket of the assembly at `index` of those a box is the source of (#44). */
const jointKey = (id: string, index: number) => `${id}-assembly-${index + 1}`

/**
 * The lollipops of the interfaces a box provides (#43), beside it in its block's container: a small
 * circle, the interface's name under it, as UML draws one.
 */
function lollipops(element: DiagramElement, indent: string): string[] {
  return (element.uml?.provided ?? []).flatMap((name, index) => [
    `${indent}${quote(lollipopKey(element.id, index))}: ${quote(name)} {`,
    `${indent}  shape: circle`,
    `${indent}  width: 16`,
    `${indent}  height: 16`,
    `${indent}  label.near: outside-bottom-center`,
    `${indent}  ${DRAWN_ONLY}`,
    `${indent}  style: {fill: "#ffffff"; stroke: "#666666"}`,
    `${indent}}`,
  ])
}

// D2 has no half circle, neither as a shape nor as an arrowhead (v0.7.1 knows triangle, arrow,
// diamond, circle, box, cross and the crow's feet). What it has is an image as a shape, which may
// be an SVG in the file itself (a `data:` address): so a socket and an assembly's ball and socket
// are drawn as UML draws them (#44), as small pictures, read back by nothing (the comments of the
// box and of the connector keep them). Which way a socket opens is fixed in its picture: it opens
// away from its line, which D2's layout runs from left to right (`direction: right`): a socket
// stands left of its box (`<socket> -- <box>`, as the canvas draws one), the ball and socket of
// an assembly between its source, which requires, and its target, which provides. D2's layouts
// (dagre, ELK) run a line from the box written first to the one written second, and turn it round
// only where it closes a cycle (#45): a socket's line is the only one of the socket, on no cycle;
// an assembly is written the other way round, its picture turned, where its target already leads
// to its source (`drawnBack`), so that no cycle passes through it either.

/** A picture in an SVG of its own, as D2 takes it for the icon of an image. */
const svgIcon = (width: number, height: number, inner: string) =>
  `data:image/svg+xml;base64,${btoa(`<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}">${inner}</svg>`)}`
const UML_STROKE = 'fill="none" stroke="#666666" stroke-width="1.5"'
/** A socket, a half circle open to the left, its back on the right, where its line comes from its box. */
const SOCKET_ICON = svgIcon(16, 16, `<path d="M10 2A6 6 0 0 1 10 14" ${UML_STROKE}/>`)
/** An assembly's socket, open to the right, with the ball in it, hollow. */
const JOINT_ICON = svgIcon(20, 16, `<path d="M10 2A6 6 0 0 0 10 14" ${UML_STROKE}/><circle cx="14" cy="8" r="4.5" fill="#ffffff" stroke="#666666" stroke-width="1.5"/>`)
/** The same, turned: open to the left, for an assembly written from its target (#45). */
const JOINT_ICON_BACK = svgIcon(20, 16, `<path d="M10 2A6 6 0 0 1 10 14" ${UML_STROKE}/><circle cx="6" cy="8" r="4.5" fill="#ffffff" stroke="#666666" stroke-width="1.5"/>`)

/** The sockets of the interfaces a box requires (#44), beside it in its block's container, the interface's name under each. */
function sockets(element: DiagramElement, indent: string): string[] {
  return (element.uml?.required ?? []).flatMap((name, index) => [
    `${indent}${quote(socketKey(element.id, index))}: ${quote(name)} {`,
    `${indent}  shape: image`,
    `${indent}  icon: "${SOCKET_ICON}"`,
    `${indent}  width: 16`,
    `${indent}  height: 16`,
    `${indent}  label.near: outside-bottom-center`,
    `${indent}  ${DRAWN_ONLY}`,
    `${indent}}`,
  ])
}

/** The ball and socket of an assembly (#44), beside its source in that one's block's container; turned when it is written from its target (#45). */
function joint(key: string, indent: string, back: boolean): string[] {
  return [`${indent}${quote(key)}: "" {`, `${indent}  shape: image`, `${indent}  icon: "${back ? JOINT_ICON_BACK : JOINT_ICON}"`, `${indent}  width: 20`, `${indent}  height: 16`, `${indent}  ${DRAWN_ONLY}`, `${indent}}`]
}

/** The comment of an assembly written from its target to its source (#45): read, its ends are turned back. */
const DRAWN_BACK = '# UML drawn back'

/**
 * The assemblies to write from their target to their source (#45): those whose target already
 * leads to their source along the lines as D2's layouts take them, each from the box written first
 * (a line with an arrowhead at that box both ways: dagre runs `a <- b` from b, ELK from a). Written
 * so, no cycle passes through an assembly, and no layout turns its ball and socket round. Where the
 * other lines lead both ways between its boxes, a cycle is there whichever way it is written: as
 * it is.
 */
function drawnBack(diagram: Diagram): Set<Relationship> {
  const next = new Map<string, Set<string>>()
  const join = (from: string, to: string) => next.set(from, new Set([...(next.get(from) ?? []), to]))
  const leads = (from: string, to: string) => {
    const seen = new Set<string>()
    const ahead = [from]
    while (ahead.length > 0) {
      const at = ahead.pop()!
      if (at === to) return true
      if (seen.has(at)) continue
      seen.add(at)
      ahead.push(...(next.get(at) ?? []))
    }
    return false
  }
  for (const relationship of diagram.relationships) {
    if (isAssembly(relationship)) continue
    const { from, to, uml, messages } = relationship
    // A link of a communication diagram is a line each way it carries messages; a line with an
    // arrowhead at its source alone is written `<-`, which the layouts take either way.
    const ahead = messages === undefined || messages.some((m) => !m.back)
    const behind = messages !== undefined ? messages.some((m) => m.back) : uml !== undefined && arrowhead(uml, 'source') !== undefined && arrowhead(uml, 'target') === undefined
    if (ahead) join(from, to)
    if (behind) join(to, from)
  }
  for (const note of diagram.elements) if (note.shape === 'stickyNote' && note.attachedTo !== undefined) join(note.id, note.attachedTo)
  const turned = new Set<Relationship>()
  for (const relationship of diagram.relationships) {
    if (!isAssembly(relationship)) continue
    const { from, to } = relationship
    const round = leads(to, from) && !leads(from, to)
    if (round) turned.add(relationship)
    join(round ? to : from, round ? from : to)
  }
  return turned
}

/** Whether a line is an assembly connector, drawn through its ball and socket. */
const isAssembly = (relationship: Relationship): relationship is Relationship & { uml: UmlConnection } =>
  relationship.uml?.metaclass === 'Connector' && relationship.uml.kind === 'assembly'

/**
 * How a frame is drawn, by its style (#44), before its font colour: a partition solid, as UML
 * draws a swimlane; an interruptible region dashed and rounded (UML 2.5.1, 15.6.4); any other
 * dashed, as the canvas draws a plain frame.
 */
const FRAME_LOOK: Record<string, string> = { umlPartition: '', umlInterruptibleRegion: 'stroke-dash: 4; border-radius: 12; ', '': 'stroke-dash: 4; ' }

/** The comments that keep a box's UML whole (or a frame's), and that it is a note, indented as its block. */
function umlComments(element: { uml?: UmlElement; attachedTo?: string; shape?: BoxShape }, asClass: boolean, indent: string): string[] {
  if (!element.uml) return noteComment(element, indent)
  const uml = tidyUmlElement(element.uml) ?? element.uml
  const keyword = CLASSIFIER_KEYWORD[uml.metaclass]
  const sayMetaclass = !asClass || keywordsSay([...(keyword ? [keyword] : []), ...(uml.stereotypes ?? [])]) !== uml.metaclass
  const parts = Object.fromEntries(Object.entries(uml).filter(([key]) => (asClass ? !CLASS_SAYS.has(key) : key !== 'metaclass')))
  return [
    ...(sayMetaclass ? [`${indent}# UML ${uml.metaclass}`] : []),
    ...(Object.keys(parts).length > 0 ? [`${indent}# UML ${JSON.stringify(parts)}`] : []),
    ...(element.attachedTo !== undefined && uml.metaclass === 'Port' ? [`${indent}# UML port of ${element.attachedTo}`] : []),
    ...noteComment(element, indent),
  ]
}

/** What the comments of a block say of its UML. */
interface UmlSaid {
  metaclass?: UmlMetaclass
  parts?: Record<string, unknown>
  portOf?: string
  /** That it is a sticky note, and the box it is stuck on. */
  note?: { on?: string }
  /** That its label begins with its SysML keyword (`# SysML <metaclass>`); SysML's data is not read back. */
  sysml?: true
}

/** Reads a comment `# UML …` of a box's block into what it says; false when it is no such comment. */
function readUmlComment(said: UmlSaid, content: string, line: number): boolean {
  const sysml = /^#\s*SysML\s+(.*)$/.exec(content)?.[1]?.trim()
  if (sysml !== undefined) {
    if (!isSysmlMetaclass(sysml)) throw new DiagramFormatError(`Unknown SysML metaclass: ${sysml}`, line)
    said.sysml = true
    return true
  }
  const comment = /^#\s*UML\s+(.*)$/.exec(content)?.[1]?.trim()
  if (comment === undefined) return false
  if (comment.startsWith('{')) {
    let parts: unknown
    try {
      parts = JSON.parse(comment)
    } catch {
      throw new DiagramFormatError(`Not the UML of a box: ${comment}`, line)
    }
    if (typeof parts !== 'object' || parts === null || Array.isArray(parts)) throw new DiagramFormatError(`Not the UML of a box: ${comment}`, line)
    said.parts = parts as Record<string, unknown>
    return true
  }
  const note = /^note(?: on (\S+))?$/.exec(comment)
  if (note) {
    said.note = note[1] === undefined ? {} : { on: parseId(note[1], line) }
    return true
  }
  const port = /^port of (\S+)$/.exec(comment)?.[1]
  if (port !== undefined) {
    said.portOf = parseId(port, line)
    return true
  }
  if (!(UML_METACLASSES as readonly string[]).includes(comment)) throw new DiagramFormatError(`Unknown UML metaclass: ${comment}`, line)
  said.metaclass = comment as UmlMetaclass
  return true
}

/** What the comments in the block opened on line `index` say of its UML: they stand among its own lines. */
function umlCommentsOf(lines: readonly string[], index: number): UmlSaid {
  const said: UmlSaid = {}
  for (let at = index + 1; at < lines.length && lines[at]!.trim() !== '}'; at++) readUmlComment(said, lines[at]!.trim(), at + 1)
  return said
}

/** A box's UML from its comments, over what its label and fields said. */
function umlOfSaid(said: UmlSaid, given: Partial<UmlElement> | undefined, line: number): UmlElement {
  const uml = tidyUmlElement({ ...given, ...said.parts, ...(said.metaclass && { metaclass: said.metaclass }) })
  if (!uml) throw new DiagramFormatError(`Not the UML of a box: ${JSON.stringify({ ...said.parts, metaclass: said.metaclass })}`, line)
  return uml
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
// key alone. A UML relationship is a block: a comment says what it is in UML, its arrowheads draw
// the triangle, the arrow, the diamonds and the cross of an end that is not navigable (#43; D2's
// `cross`, checked with v0.7.1), and their labels say the role over the multiplicity (a role alone
// ends in an empty line). A file written before says an end not navigable in the comment.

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
    `${quote(printAttribute({ ...a, type: undefined, isStatic: undefined, isReadOnly: undefined }, { marks: false, quoted: true }) + modifiers([a.isStatic && 'static', a.isReadOnly && 'readOnly']))}: ${quote(a.type ?? '')}`
  const operation = (o: UmlOperation) => {
    const key = quote(printOperation({ ...o, returnType: undefined, isStatic: undefined, isAbstract: undefined, isQuery: undefined }, { marks: false, quoted: true }) + modifiers([o.isStatic && 'static', o.isAbstract && 'abstract', o.isQuery && 'query']))
    return o.returnType === undefined ? key : `${key}: ${quote(o.returnType)}`
  }
  return [...(uml.literals ?? []).map(quote), ...(uml.attributes ?? []).map(attribute), ...(uml.operations ?? []).map(operation)].map((line) => `${indent}${line}`)
}

/**
 * What D2 draws at an end of a UML relationship, as the canvas draws it (`endMark`); nothing for an
 * end without a mark, nor for a flow's lightning, which D2 has not.
 */
function arrowhead(uml: UmlConnection, side: 'source' | 'target'): string | undefined {
  if (side === 'target' && (uml.metaclass === 'Generalization' || uml.metaclass === 'Realization')) return '{shape: triangle; style.filled: false}'
  // A stereotype's extension of a metaclass (UML 15/15): a filled triangle at the metaclass.
  if (side === 'target' && uml.metaclass === 'Extension') return '{shape: triangle; style.filled: true}'
  // A dependency, a transition, and every line UML writes with a keyword (an include, an extend, a
  // manifestation, a deployment, a package import and merge, an «apply») run into an open arrow.
  if (side === 'target' && (uml.metaclass === 'Dependency' || uml.metaclass === 'Transition' || CONNECTION_KEYWORD[uml.metaclass] !== undefined)) return '{shape: arrow}'
  // An activity's flow (J106) runs into an open arrow; an object flow is dashed too.
  if (side === 'target' && (uml.metaclass === 'ControlFlow' || uml.metaclass === 'ObjectFlow')) return '{shape: arrow}'
  // A delegation (J109) runs into an open arrow at what does the work.
  if (side === 'target' && uml.metaclass === 'Connector' && uml.kind === 'delegation') return '{shape: arrow}'
  if (uml.metaclass !== 'Association') return undefined
  const end = uml[side]
  if (end?.aggregation) return `{shape: diamond; style.filled: ${end.aggregation === 'composite'}}`
  return end?.navigable === true ? '{shape: arrow}' : end?.navigable === false ? '{shape: cross}' : undefined
}

/** The label at an end: its role over its multiplicity. */
function endLabel(end: UmlEnd | undefined): string | undefined {
  if (end?.role !== undefined) return `${end.role}\n${end.multiplicity ?? ''}`
  return end?.multiplicity
}

/** What a flow that interrupts has over its label in D2. */
const INTERRUPTING = '⚡'

/** Whether a line is dashed for what it is in UML, as the canvas draws it (`umlDashed`). */
const umlDashed = (metaclass: UmlConnectionMetaclass) =>
  metaclass === 'Realization' || metaclass === 'Dependency' || metaclass === 'ObjectFlow' || CONNECTION_KEYWORD[metaclass] !== undefined
/** The dash D2 draws a line dashed for what it is in UML with; a line's own style (J85) goes over it. */
const UML_DASH = STROKE_DASH.dashed

/**
 * What a line's label draws of its UML (issue #42), as the canvas says it, over its own label: its
 * keyword (`«include»`, `«access»`, `«delegate»`, a link's association), an activity's guard in
 * brackets. Its comment keeps those parts; they are taken off the label when it is read.
 */
function drawnOnLine(uml: UmlConnection): string[] {
  const keyword = umlLineKeyword(uml)
  const flow = uml.metaclass === 'ControlFlow' || uml.metaclass === 'ObjectFlow'
  const guard = flow && uml.guard !== undefined ? `[${uml.guard}]` : undefined
  // A flow that interrupts (#43): UML's lightning, which D2 cannot draw on the line, over its label.
  const lightning = flow && uml.interrupting ? INTERRUPTING : undefined
  return [lightning, keyword, guard].flatMap((said) => (said === undefined ? [] : [oneLine(said)]))
}

/** Whether what a line's arrowheads, their labels and its first comment say of an end is all of it. */
function endSaid(uml: UmlConnection, side: 'source' | 'target'): boolean {
  const end = uml[side]
  if (end === undefined || (end.navigable === undefined && end.aggregation === undefined)) return true
  // An association says navigability by an arrow or a cross, aggregation by a diamond: not both.
  return uml.metaclass === 'Association' && !(end.aggregation !== undefined && end.navigable !== undefined)
}

/** The parts of a line's UML its block says otherwise than in its JSON comment. */
function partsSaid(uml: UmlConnection): Set<string> {
  return new Set([
    'metaclass',
    'extensionPoint',
    ...(uml.metaclass === 'Transition' ? ['trigger', 'guard', 'effect'] : []),
    ...(['source', 'target'] as const).filter((side) => endSaid(uml, side)),
  ])
}

/** The comment of a line's block that names the constraints on it (#43). */
const constrainedBy = (relationship: Relationship) => (relationship.constraints !== undefined ? [`  # UML constrained by ${relationship.constraints.join(', ')}`] : [])

/**
 * A UML relationship as a block: its line with its arrowheads, what it is in UML, its labels and
 * style. An assembly (#44) is drawn `through` its ball and socket, two lines drawn only, its label
 * on the second; its own line is kept, for what it says, but not drawn (`style.opacity: 0`).
 * `back`: written from its target, its ends turned, and says so (#45); `from` and `to` are its
 * source's and its target's all the same.
 */
function umlRelationshipBlock(relationship: Relationship & { uml: UmlConnection }, from: string, to: string, through?: string, back = false): string[] {
  if (back) {
    const { source, target, ...rest } = relationship.uml
    const turned = { ...relationship, uml: { ...rest, ...(target && { source: target }), ...(source && { target: source }) } }
    const block = umlRelationshipBlock(turned, to, from, through)
    return [...block.slice(0, -1), `  ${DRAWN_BACK}`, '}']
  }
  const uml = tidyUmlConnection(relationship.uml) ?? relationship.uml
  const heads = { source: arrowhead(uml, 'source'), target: arrowhead(uml, 'target') }
  const own = relationshipLabel(relationship)
  const drawn = drawnOnLine(uml)
  const label = drawn.length > 0 || own !== undefined ? [...drawn, ...(own !== undefined ? [own] : [])].join('\n') : undefined
  const said = partsSaid(uml)
  // A label that ends in brackets of its own, with no technology (a transition's guard alone):
  // `"technology":null` says the brackets are no technology.
  const ownBrackets = relationship.technology === undefined && relationship.label !== undefined && BRACKETED.test(relationship.label.split('\n').at(-1)!)
  const parts = { ...Object.fromEntries(Object.entries(uml).filter(([key]) => !said.has(key))), ...(ownBrackets && { technology: null }) }
  const end = (side: 'source' | 'target') => {
    const said = endLabel(uml[side])
    const parts = [...(said !== undefined ? [quote(said)] : []), ...(heads[side] ? [heads[side]] : [])]
    return parts.length > 0 ? [`  ${side}-arrowhead: ${parts.join(' ')}`] : []
  }
  const dash = relationship.line ? STROKE_DASH[relationship.line] : umlDashed(uml.metaclass) ? UML_DASH : undefined
  const style = [...(relationship.colour ? [`  style.stroke: "${LINE_COLOUR_HEX[relationship.colour]}"`] : []), ...(dash !== undefined ? [`  style.stroke-dash: ${dash}`] : [])]
  const halves =
    through === undefined
      ? []
      : [`${from} -- ${through}: {`, `  ${DRAWN_ONLY}`, ...style, '}', `${through} -- ${to}: ${label !== undefined ? `${quote(label)} ` : ''}{`, `  ${DRAWN_ONLY}`, ...style, '}']
  return [
    ...halves,
    `${from} ${heads.source ? (heads.target ? '<->' : '<-') : heads.target ? '->' : '--'} ${to}: ${label !== undefined ? `${quote(label)} ` : ''}{`,
    `  # UML ${uml.metaclass}${uml.extensionPoint !== undefined ? `, extension point ${uml.extensionPoint}` : ''}`,
    ...(Object.keys(parts).length > 0 ? [`  # UML ${JSON.stringify(parts)}`] : []),
    ...constrainedBy(relationship),
    ...end('source'),
    ...end('target'),
    ...style,
    ...(through !== undefined ? ['  style.opacity: 0'] : []),
    '}',
  ]
}

function serialize(diagram: Diagram): string {
  validateDiagram(diagram)
  refuseTimingDiagram(diagram, 'D2')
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
    // A UML line says in its comment that its label ends in brackets of its own (issue #42).
    if (relationship.uml === undefined && relationship.technology === undefined && relationship.label !== undefined && BRACKETED.test(relationship.label)) {
      throw new DiagramFormatError(`D2 cannot write a label in brackets without a technology: ${what}`)
    }
  }

  const members = new Set(boundary?.members)
  const around = new Set(enclosing?.members)
  // The frames of the view (#44): an activity's partitions and interruptible regions, any group of
  // a view in a UML notation. D2 draws a container by nesting the keys of what it holds, so each
  // frame is a block, `frame-<id>`, with its elements and the frames in it, and everything in it
  // is named by its way down. A frame stands in the boundary when every element it holds is the
  // boundary's; else at the top, and so do its elements.
  const frames = diagram.frames ?? []
  const frameKey = (frame: DiagramFrame) => `frame-${frame.id}`
  const frameOf = new Map<string, DiagramFrame>()
  for (const frame of frames) for (const id of frame.members) if (!frameOf.has(id)) frameOf.set(id, frame)
  const innerFrames = (frame: DiagramFrame | undefined) => frames.filter((f) => (frame === undefined ? f.parent === undefined || !frames.some((o) => o.id === f.parent) : f.parent === frame.id))
  const held = (frame: DiagramFrame): string[] => [...frame.members.filter((id) => frameOf.get(id) === frame), ...innerFrames(frame).flatMap(held)]
  const framesInBoundary = new Set(boundary ? frames.filter((frame) => held(frame).every((id) => members.has(id))).map((frame) => frame.id) : [])
  const topFrame = (frame: DiagramFrame): DiagramFrame => {
    let at = frame
    for (let step = 0; at.parent !== undefined && step < frames.length; step++) at = frames.find((f) => f.id === at.parent) ?? at
    return at
  }
  const inBoundary = (frame: DiagramFrame) => framesInBoundary.has(topFrame(frame).id)
  /** The way down to a frame's block, its key last. */
  const framePath = (frame: DiagramFrame): string => {
    const outer = frame.parent === undefined ? undefined : frames.find((f) => f.id === frame.parent)
    const above = outer ? `${framePath(outer)}.` : inBoundary(frame) ? down(`${quote(boundary!.id)}.`) : ''
    return `${above}${quote(frameKey(frame))}`
  }
  // The boundary around (J96) holds the boundary and its own members: D2 nests them, and names
  // what is inside by its way down.
  const down = (id: string) => (enclosing ? `${quote(enclosing.id)}.${id}` : id)
  const path = (id: string) =>
    frameOf.has(id)
      ? `${framePath(frameOf.get(id)!)}.${quote(id)}`
      : members.has(id)
        ? down(`${quote(boundary!.id)}.${quote(id)}`)
        : around.has(id) || (enclosing && id === boundary?.id)
          ? down(quote(id))
          : quote(id)
  /** The way to a key beside a box, in its block's container: a lollipop, a socket, a ball and socket. */
  const beside = (id: string, key: string) => {
    const at = path(id)
    return `${at.slice(0, at.length - quote(id).length)}${quote(key)}`
  }
  // An assembly's ball and socket stands beside its source (#44).
  const joints = new Map<string, string[]>()
  const jointOf = new Map<Relationship, string>()
  for (const relationship of diagram.relationships) {
    if (!isAssembly(relationship)) continue
    const keys = joints.get(relationship.from) ?? []
    const key = jointKey(relationship.from, keys.length)
    joints.set(relationship.from, [...keys, key])
    jointOf.set(relationship, key)
  }
  // Each written so that no cycle of D2's layout passes through it (#45).
  const turnedRound = drawnBack(diagram)
  const turnedJoints = new Set([...turnedRound].map((relationship) => jointOf.get(relationship)!))
  /** A box's block, what stands beside it, and the balls and sockets of the assemblies it is the source of. */
  const boxAndJoints = (element: DiagramElement, indent: string) => [...elementBlock(element, indent), ...(joints.get(element.id) ?? []).flatMap((key) => joint(key, indent, turnedJoints.has(key)))]
  const lines = [
    `# ${diagram.notation && diagram.notation !== 'c4' ? NOTATION_LABEL[diagram.notation] : `C4 ${diagram.level} diagram`}`,
    'vars: {',
    `  c4-level: ${diagram.level}`,
    // The notation of the view (J89), read back as the notation of the view it is brought onto.
    ...(diagram.notation ? [`  notation: ${diagram.notation}`] : []),
    '}',
    'direction: right',
    // What a communication diagram's lines do not say of its interaction (#44): read back with them.
    ...(diagram.communication ? [`# ${outlineComment(diagram.communication)}`] : []),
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
    // What the box the frame stands for is in UML (a package, a component): kept, as XMI keeps it.
    ...umlComments(b, false, `${indent}  `),
    ...inside,
    `${indent}}`,
  ]
  const at = new Map(diagram.elements.map((e, index) => [e.id, index]))
  /** Where a block comes among others: where the first element it holds stands; at the end when it holds none. */
  const firstOf = (ids: readonly string[]) => Math.min(Infinity, ...ids.map((id) => at.get(id) ?? Infinity))
  /** Blocks in the order of their first elements. */
  const ordered = (blocks: { first: number; lines: () => string[] }[]) => [...blocks].sort((a, b) => a.first - b.first).flatMap((one) => one.lines())
  const frameBlock = (frame: DiagramFrame, indent: string): string[] => [
    `${indent}${quote(frameKey(frame))}: ${quote(frame.name)} {`,
    `${indent}  # UML frame${frame.style !== undefined ? ` ${frame.style}` : ''}`,
    `${indent}  style: {fill: transparent; stroke: "#666666"; ${FRAME_LOOK[frame.style ?? ''] ?? FRAME_LOOK['']}font-color: "#444444"}`,
    ...ordered([
      ...diagram.elements.filter((e) => frameOf.get(e.id) === frame).map((e) => ({ first: at.get(e.id)!, lines: () => boxAndJoints(e, `${indent}  `) })),
      ...innerFrames(frame).map((inner) => ({ first: firstOf(held(inner)), lines: () => frameBlock(inner, `${indent}  `) })),
    ]),
    `${indent}}`,
  ]
  const framesOf = (inBoundaryBlock: boolean, indent: string) =>
    innerFrames(undefined)
      .filter((frame) => inBoundary(frame) === inBoundaryBlock)
      .map((frame) => ({ first: firstOf(held(frame)), lines: () => frameBlock(frame, indent) }))
  const boundaryBlock = (indent: string) =>
    block(
      boundary!,
      indent,
      ordered([
        ...diagram.elements.filter((e) => members.has(e.id) && !frameOf.has(e.id)).map((e) => ({ first: at.get(e.id)!, lines: () => boxAndJoints(e, `${indent}  `) })),
        ...framesOf(true, `${indent}  `),
      ]),
    )
  const outerBlock = () =>
    block(enclosing!, '', [...diagram.elements.filter((e) => around.has(e.id) && !frameOf.has(e.id)).flatMap((e) => boxAndJoints(e, '  ')), ...boundaryBlock('  ')])
  // The members are written together, inside the boundary, where the first of them stands.
  const inside = diagram.elements.filter((e) => members.has(e.id) || around.has(e.id)).map((e) => e.id)
  lines.push(
    ...ordered([
      ...diagram.elements.filter((e) => !members.has(e.id) && !around.has(e.id) && !frameOf.has(e.id)).map((e) => ({ first: at.get(e.id)!, lines: () => boxAndJoints(e, '') })),
      ...(boundary ? [{ first: firstOf(inside), lines: () => (enclosing ? outerBlock() : boundaryBlock('')) }] : []),
      ...framesOf(false, ''),
    ]),
  )
  // A note stuck on a box: a dashed line to it, as UML ties a note (#43).
  for (const note of diagram.elements) {
    if (note.shape !== 'stickyNote' || note.attachedTo === undefined) continue
    lines.push(`${path(note.id)} -- ${path(note.attachedTo)}: {`, `  ${DRAWN_ONLY}`, `  style.stroke-dash: ${UML_DASH}`, '}')
  }
  // A box's lollipops and sockets: a plain line to each, beside it; a socket's runs to the box, so it stands left of it.
  for (const element of diagram.elements) {
    for (const [index] of (element.uml?.provided ?? []).entries()) lines.push(`${path(element.id)} -- ${beside(element.id, lollipopKey(element.id, index))}: {`, `  ${DRAWN_ONLY}`, '}')
    for (const [index] of (element.uml?.required ?? []).entries()) lines.push(`${beside(element.id, socketKey(element.id, index))} -- ${path(element.id)}: {`, `  ${DRAWN_ONLY}`, '}')
  }
  for (const relationship of diagram.relationships) {
    if (relationship.uml) {
      const through = jointOf.get(relationship)
      lines.push(...umlRelationshipBlock(relationship as Relationship & { uml: UmlConnection }, path(relationship.from), path(relationship.to), through && beside(relationship.from, through), turnedRound.has(relationship)))
      continue
    }
    // A link of a communication diagram (J112, #43): a line each way it carries messages, its
    // arrow at the receiver, a message a row. UML's arrow beside each message is the line's own.
    if (relationship.messages !== undefined) {
      const said = (messages: LinkedMessage[]) => quote(messages.map((m) => `${m.number}: ${m.text}`).join('\n'))
      const ahead = relationship.messages.filter((m) => !m.back)
      const back = relationship.messages.filter((m) => m.back)
      if (ahead.length > 0) lines.push(`${path(relationship.from)} -> ${path(relationship.to)}: ${said(ahead)}`)
      if (back.length > 0) lines.push(`${path(relationship.to)} -> ${path(relationship.from)}: ${said(back)}`)
      continue
    }
    // A line with constraints (#43) says them in a block, its style there too.
    if (relationship.constraints !== undefined) {
      const label = relationshipLabel(relationship)
      lines.push(
        `${path(relationship.from)} -> ${path(relationship.to)}: ${label !== undefined ? `${quote(label)} ` : ''}{`,
        ...constrainedBy(relationship),
        ...(relationship.colour ? [`  style.stroke: "${LINE_COLOUR_HEX[relationship.colour]}"`] : []),
        ...(relationship.line ? [`  style.stroke-dash: ${STROKE_DASH[relationship.line]}`] : []),
        '}',
      )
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

/** A line from its label: its last line in brackets is its technology, unless `technology` is false. */
function parseRelationship(from: string, to: string, label: string | undefined, technologyLast = true): Relationship {
  if (label === undefined) return { from, to }
  const lines = label.split('\n')
  const technology = technologyLast && lines.length > 0 ? BRACKETED.exec(lines.at(-1)!)?.[1] : undefined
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
  const open: ('vars' | 'title' | 'boundary' | 'frame' | 'element' | 'edge' | 'drawn')[] = []
  /** The frames of the view read (#44), and those whose blocks are open, outermost first. */
  const frames: DiagramFrame[] = []
  const openFrames: DiagramFrame[] = []
  /** The boundaries whose blocks are open, outermost first. */
  const opened: Boundary[] = []
  let notation: ViewNotation | undefined
  /** The UML relationship whose block is open. */
  let edge: EdgeRead | undefined
  /** What the comments of each open boundary say of the box it stands for in UML (issue #42). */
  const framesSaid: UmlSaid[] = []
  /** Whether the element whose block is open is a class: its lines are its features. */
  let openClass = false
  /** What the comments of the element whose block is open say of it as a note (#43). */
  let openNote: UmlSaid['note']
  /** A communication diagram's interaction beyond its lines (#44): the JSON of its comment. */
  let outline: { json: string; line: number } | undefined

  lines.forEach((raw, index) => {
    const line = index + 1
    const content = raw.trim()
    const within = open.at(-1)
    if (within === 'edge') {
      if (content === '}') {
        open.pop()
        relationships.push(relationshipOfEdge(edge!.back ? turnedEdge(edge!) : edge!))
        edge = undefined
      } else readEdgeLine(edge!, content, line)
      return
    }
    // What is drawn only for the eye (#43): its block says nothing of the model.
    if (within === 'drawn') {
      if (content === '}') open.pop()
      return
    }
    if (within === 'boundary' && readUmlComment(framesSaid.at(-1)!, content, line)) return
    // A communication diagram's interaction beyond its lines (#44), in a comment at the top.
    const outlined = within === undefined && content.startsWith('#') ? outlineOfComment(content.slice(1)) : undefined
    if (outlined !== undefined) {
      outline = { json: outlined, line }
      return
    }
    if (content === '' || content.startsWith('#')) return

    if (content === '}') {
      if (!within) throw new DiagramFormatError('Unexpected }', line)
      const closed = open.pop()
      if (closed === 'boundary') {
        const said = framesSaid.pop()!
        if (said.metaclass !== undefined) opened.at(-1)!.uml = umlOfSaid(said, undefined, line)
        opened.pop()
      }
      if (closed === 'frame') openFrames.pop()
      // A class's features as the model keeps them.
      const element = elements.at(-1)
      if (closed === 'element' && element?.uml) element.uml = tidyUmlElement(element.uml)!
      // A note: a page drawn, a sticky note kept, stuck where its comment says (#43).
      if (closed === 'element' && element && openNote) {
        element.shape = 'stickyNote'
        if (openNote.on !== undefined) element.attachedTo = openNote.on
      }
      if (closed === 'element') openNote = undefined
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
    if (within === 'element' && openClass) {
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
    if (within === 'title' || within === 'element' || ((within === 'boundary' || within === 'frame') && STYLE_LINE.test(content))) {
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

    if (content.endsWith('{') && drawnOnly(lines, index)) {
      open.push('drawn')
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
        // Inside the boundary around (J96), the boundary, frames (#44): one step further down each.
        const container = (key: string) => key === enclosing?.id || key === boundary?.id || frames.some((frame) => `frame-${frame.id}` === key)
        while (keys.length > 1 && container(keys[0]!)) keys = keys.slice(1)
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
          edge = { from: end(path.keys), to: end(to.keys), label, heads: {}, deaf: [] }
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
    // A frame of the view (#44): its first line says so, and its style.
    const frameSaid = /^#\s*UML frame(?:\s+(\S+))?$/.exec(lines[index + 1]?.trim() ?? '')
    if (frameSaid && path.keys[0]!.startsWith('frame-') && (within === undefined || within === 'boundary' || within === 'frame')) {
      const read = readString(rest.slice(1).trimStart(), line)
      if (read.rest.trim() !== '{') throw new DiagramFormatError(`Expected { after ${path.keys[0]}`, line)
      const style = frameSaid[1]
      if (style !== undefined && !isGroupStyle(style)) throw new DiagramFormatError(`Unknown style of a frame: ${style}`, line)
      const id = path.keys[0]!.slice('frame-'.length)
      if (id === '' || frames.some((frame) => frame.id === id)) throw new DiagramFormatError(`Not the id of a frame: ${JSON.stringify(id)}`, line)
      const frame: DiagramFrame = { id, name: read.value, ...(style !== undefined && { style }), ...(openFrames.length > 0 && { parent: openFrames.at(-1)!.id }), members: [] }
      frames.push(frame)
      openFrames.push(frame)
      open.push('frame')
      return
    }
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
      framesSaid.push({})
      open.push('boundary')
      return
    }
    if (within !== undefined && within !== 'boundary' && within !== 'frame') throw new DiagramFormatError(`Unsupported line: ${content}`, line)
    // What its comments say of it in UML (issue #42), which its label and fields draw.
    const said = umlCommentsOf(lines, index)
    openNote = said.note
    openClass = isClassBlock(lines, index)
    elements.push(openClass ? parseClass(id, label, line, said) : parseUmlElement(id, label, line, said))
    // A member of the boundary whose block it is in, through any frames (#44), and of the frame it stands in.
    if (open.includes('boundary')) opened.at(-1)!.members.push(id)
    if (within === 'frame') openFrames.at(-1)!.members.push(id)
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
    // The frames of the view (#44), outer frames first.
    ...(frames.length > 0 && { frames: [...frames].sort((a, b) => frameDepth(frames, a) - frameDepth(frames, b)) }),
    // A communication diagram (#44): its comment and its lines are its interaction, by the ids of its boxes.
    ...(outline && {
      interaction: interactionOfOutline(
        outline.json,
        relationships.map((r) => ({ from: r.from, to: r.to, rows: relationshipLabel(r)?.split('\n') ?? [] })),
        new Set(elements.map((e) => e.id)),
        outline.line,
      ),
    }),
  }
  validateDiagram(diagram)
  return diagram
}

/** How many frames a frame stands in. */
function frameDepth(frames: readonly DiagramFrame[], frame: DiagramFrame): number {
  let depth = 0
  for (let at = frame.parent; at !== undefined && depth < frames.length; at = frames.find((f) => f.id === at)?.parent) depth++
  return depth
}

/** Whether the block opened on line `index` is drawn only for the eye: it says so itself, not in a block inside it. */
function drawnOnly(lines: readonly string[], index: number): boolean {
  for (let at = index + 1, depth = 0; at < lines.length && depth >= 0; at++) {
    const content = lines[at]!.trim()
    if (depth === 0 && content === DRAWN_ONLY) return true
    if (content === '}') depth--
    else if (content.endsWith('{')) depth++
  }
  return false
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

/**
 * A box that is no class (issue #42): its UML is what its comments say, and its label without what
 * it draws of that is the label of any box. Without a comment `# UML <metaclass>` it is no UML element.
 */
function parseUmlElement(id: string, label: string, line: number, said: UmlSaid): DiagramElement {
  if (said.metaclass === undefined) {
    if (said.parts !== undefined || said.portOf !== undefined) throw new DiagramFormatError(`The UML of ${id} does not say its metaclass (# UML <metaclass>)`, line)
    // A SysML box (SysML 1/10): its keyword over its name is no part of its name.
    const keyword = said.sysml ? /^«[^»\n]*»(?=\n)/.exec(label)?.[0] : undefined
    return parseElement(id, keyword === undefined ? label : undecorated(label, { over: keyword, after: '', under: [] }), line)
  }
  const uml = umlOfSaid(said, undefined, line)
  return { ...parseElement(id, undecorated(label, drawnUml(uml)), line), ...(said.portOf !== undefined && { attachedTo: said.portOf }), uml }
}

/**
 * A class's label: its keywords, its name, `{abstract}`, its C4 kind (issue #41). Its comments say
 * its metaclass where its keywords would say another, and the parts its label and fields do not.
 */
function parseClass(id: string, label: string, line: number, said: UmlSaid = {}): DiagramElement {
  const rows = label.split('\n')
  const keywords = /^«.*»$/.test(rows[0] ?? '') ? [...rows.shift()!.matchAll(/«([^»]*)»/g)].map((match) => match[1]!.trim()) : []
  const name = rows.shift() ?? ''
  const isAbstract = rows[0] === '{abstract}' && rows.shift() !== undefined
  const bracket = rows.shift()
  const kind = bracket === undefined ? undefined : ELEMENT_KIND.exec(bracket)
  if (name === '' || rows.length > 0 || (bracket !== undefined && !kind)) throw new DiagramFormatError(`Not the label of a class: ${JSON.stringify(label)}`, line)
  const metaclass = said.metaclass ?? keywordsSay(keywords)
  // Its metaclass's own keyword comes first; the others are its stereotypes.
  const own = CLASSIFIER_KEYWORD[metaclass]
  const [, external, words = '', technology, instances] = kind ?? []
  return {
    id,
    kind: kind ? kindOf(words) : 'box',
    name,
    ...(technology !== undefined && { technology }),
    ...(instances !== undefined && { instances }),
    ...(external !== undefined && { external: true }),
    ...(said.portOf !== undefined && { attachedTo: said.portOf }),
    uml: {
      ...(said.parts as Partial<UmlElement> | undefined),
      metaclass,
      ...(isAbstract && { isAbstract: true as const }),
      stereotypes: own !== undefined && keywords[0] === own ? keywords.slice(1) : keywords,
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
  from: string
  to: string
  /** Its label as written: what it draws of its UML over its own label and technology. */
  label?: string
  metaclass?: UmlConnectionMetaclass
  /** The parts its JSON comment says (issue #42). */
  parts?: Record<string, unknown>
  /** The ends said not to be navigable in its comment, as a file written before the cross says it. */
  deaf: ('source' | 'target')[]
  /** An extend's extension point (UML 3/15). */
  extensionPoint?: string
  heads: Partial<Record<'source' | 'target', { label?: string; shape?: string; filled?: boolean }>>
  colour?: LineColour
  dash?: number
  /** The constraints its block names (#43). */
  constraints?: string[]
  /** Written from its target to its source, its ends turned (#45). */
  back?: boolean
}

// Every metaclass a connection can have, so that what `serialize` writes is read back.
const UML_RELATIONSHIP = new RegExp(`^# UML (${UML_CONNECTION_METACLASSES.join('|')})(?:, (source|target|source and target) not navigable)?(?:, extension point (.+))?$`)

/** A line of a UML relationship's block. */
function readEdgeLine(edge: EdgeRead, content: string, line: number): void {
  if (content === '') return
  if (content === DRAWN_BACK) {
    edge.back = true
    return
  }
  const constrained = /^#\s*UML\s+constrained by\s+(.+)$/.exec(content)?.[1]
  if (constrained !== undefined) {
    edge.constraints = constrained.split(',').map((id) => parseId(id.trim(), line))
    return
  }
  const said = UML_RELATIONSHIP.exec(content)
  if (said) {
    edge.metaclass = said[1] as UmlConnectionMetaclass
    edge.deaf = said[2] === undefined ? [] : (said[2].split(' and ') as ('source' | 'target')[])
    edge.extensionPoint = said[3]
    return
  }
  const parts = /^#\s*UML\s+(\{.*\})$/.exec(content)?.[1]
  if (parts !== undefined) {
    try {
      edge.parts = JSON.parse(parts) as Record<string, unknown>
    } catch {
      throw new DiagramFormatError(`Not the UML of a line: ${parts}`, line)
    }
    if (typeof edge.parts !== 'object' || edge.parts === null || Array.isArray(edge.parts)) throw new DiagramFormatError(`Not the UML of a line: ${parts}`, line)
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
  // An assembly's own line is not drawn (#44): what it is, it says all the same.
  else if (/^style\.opacity\s*:\s*0$/.test(content)) return
  else throw new DiagramFormatError(`Unsupported line: ${content}`, line)
}

/** A line's label without the lines it draws of its UML, as far as they stand there as drawn; none when nothing is left. */
function withoutDrawn(label: string, drawn: readonly string[]): string | undefined {
  const lines = label.split('\n')
  for (const said of drawn) if (lines[0] === said) lines.shift()
  return lines.length > 0 ? lines.join('\n') : undefined
}

/** A block written from its target (#45), as if written from its source: its boxes, arrowheads and the ends its JSON comment says, turned. */
function turnedEdge(edge: EdgeRead): EdgeRead {
  const { source, target, ...parts } = edge.parts ?? {}
  return {
    ...edge,
    from: edge.to,
    to: edge.from,
    deaf: edge.deaf.map((side) => (side === 'source' ? 'target' : 'source')),
    heads: { ...(edge.heads.target && { source: edge.heads.target }), ...(edge.heads.source && { target: edge.heads.source }) },
    ...(edge.parts && { parts: { ...parts, ...(target !== undefined && { source: target }), ...(source !== undefined && { target: source }) } }),
    back: false,
  }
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
      ...(association && head?.shape === 'cross' && { navigable: false }),
      ...(association && edge.deaf.includes(side) && { navigable: false }),
    }
  }
  // What its arrowheads and comments say; its JSON comment says the rest, and the ends they do not say whole.
  const said = metaclass === undefined ? undefined : tidyUmlConnection({ metaclass, source: end('source'), target: end('target'), extensionPoint: edge.extensionPoint, ...edge.parts })
  // Its label without what it draws of that (its keyword, a flow's guard), then its own label and technology.
  // `"technology":null` in its JSON comment: the brackets at its end are its label's own (a guard of a transition).
  const relationship = parseRelationship(edge.from, edge.to, said && edge.label !== undefined ? withoutDrawn(edge.label, drawnOnLine(said)) : edge.label, edge.parts?.technology !== null)
  // A transition (J105) has no ends: its parts are what its label says.
  const parts = metaclass === 'Transition' ? parseTransitionLabel(relationship.label ?? '') : {}
  const uml = said && tidyUmlConnection({ ...said, ...parts })
  // A realization, a dependency, an include and an extend are dashed of themselves: the usual dash says nothing more.
  const implied = metaclass !== undefined && umlDashed(metaclass) && edge.dash === UML_DASH
  const dash = implied || edge.dash === undefined || edge.dash === 0 ? undefined : edge.dash <= DOTTED_UP_TO ? ('dotted' as const) : ('dashed' as const)
  return {
    ...relationship,
    ...(edge.colour !== undefined && { colour: edge.colour }),
    ...(dash !== undefined && { line: dash }),
    ...(uml && { uml }),
    ...(edge.constraints !== undefined && { constraints: edge.constraints }),
  }
}

export const d2Format: DiagramFormat = {
  id: 'd2',
  name: 'D2',
  fileExtension: '.d2',
  serialize,
  parse,
}
