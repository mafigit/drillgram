import type { Diagram, DiagramElement, Relationship } from '../diagram/model'
import { parseMultiplicity, printMultiplicity } from './multiplicity'

// What every XMI mapping (diagram/xmi.ts) writes with: the nodes of the file, how they are written
// as XML, the ids, and what a mapping is given and gives back.

export const XMI_NAMESPACE = 'http://www.omg.org/spec/XMI/20131001'
export const UML_NAMESPACE = 'http://www.omg.org/spec/UML/20161101'
/** Where UML's primitive types and metaclasses are, for an `href`. */
export const UML_PRIMITIVES = `${UML_NAMESPACE}/PrimitiveTypes.xmi#`
export const UML_METAMODEL = `${UML_NAMESPACE}/UML.xmi#`
/**
 * A reference to a metaclass of UML by 'href', as the property 'tag': it says it is a class ('xmi:type'),
 * as a reader makes an element of the type it is told before it reads UML.xmi, and Element, Type and
 * PackageableElement, the types of such properties, are abstract (#43, found by Eclipse UML2).
 */
export const metaclassHref = (tag: string, metaclass: string): XmiNode => ({ tag, attributes: { 'xmi:type': 'uml:Class', href: `${UML_METAMODEL}${metaclass}` } })
export const UML_PRIMITIVE_TYPES: readonly string[] = ['Boolean', 'Integer', 'Real', 'String', 'UnlimitedNatural']
/** Who wrote what is in an `xmi:Extension`: the app, by its name and its home. */
export const DRILLGRAM_EXTENDER = { extender: 'Drillgram', extenderID: 'https://github.com/mafigit/drillgram' }

/**
 * The concrete classifiers of UML 2.5.1: what a feature's type can be. A box written as one of
 * these is a type its name stands for.
 */
export const UML_TYPE_METACLASSES: readonly string[] = [
  'Class', 'Interface', 'Enumeration', 'DataType', 'PrimitiveType', 'Signal', 'Component', 'Actor', 'UseCase',
  'Artifact', 'Node', 'Device', 'ExecutionEnvironment', 'Collaboration', 'Association', 'AssociationClass',
  'StateMachine', 'Activity', 'Interaction', 'OpaqueBehavior', 'ProtocolStateMachine', 'InformationItem', 'Stereotype',
]

/** An element of the file. */
export interface XmiNode {
  /** Its tag: a property (`packagedElement`, `ownedAttribute`) or, at the root, `uml:Model`. */
  tag: string
  /** Written in this order; `undefined` ones are left out. */
  attributes?: Record<string, string | undefined>
  children?: XmiNode[]
  /** Its text, for a property that is a string written as an element (`body`). */
  text?: string
  /**
   * What only Drillgram reads back (#37), where UML has no place for it or says it otherwise: the
   * attributes of a `drillgram` element in an `xmi:Extension`, its first child. `undefined` ones are
   * left out; with none, and no `drillgramParts`, there is no extension.
   */
  drillgram?: Record<string, string | undefined>
  /** Elements inside that `drillgram` element: a table's columns, the ends of a generalization. */
  drillgramParts?: XmiNode[]
  /**
   * For a relationship UML keeps in one of its ends (a generalization in its specific classifier):
   * the id of that end, in whose node it is written.
   */
  owner?: string
  /**
   * With `owner`: the attribute of the owner that names this node besides holding it, its id added
   * there (an operation's `precondition` names the rule it owns, #42).
   */
  ownerAttribute?: string
}

/**
 * A character that `xmlAttribute` or `xmlText` changes: one it escapes, one XML 1.0 has no place
 * for, half of a pair. A text without one is written as it is (most are: every attribute asks, #43).
 */
// eslint-disable-next-line no-control-regex
const NEEDS_ESCAPING = /[&<>"\n\r\t\u0000-\u001F\uD800-\uDFFF\uFFFE\uFFFF]/

/** A text as XML has it in an attribute's value: no character XML 1.0 refuses, the rest escaped. */
export function xmlAttribute(value: string): string {
  if (!NEEDS_ESCAPING.test(value)) return value
  return legal(value)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/\n/g, '&#10;')
    .replace(/\r/g, '&#13;')
    .replace(/\t/g, '&#9;')
}

/** A text as XML has it between tags. */
export function xmlText(value: string): string {
  if (!NEEDS_ESCAPING.test(value)) return value
  return legal(value).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/\r/g, '&#13;')
}

/** Without the characters XML 1.0 has no place for: control characters and halves of a pair. */
function legal(value: string): string {
  // eslint-disable-next-line no-control-regex
  return value.replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F￾￿]|[\uD800-\uDBFF](?![\uDC00-\uDFFF])|(?<![\uD800-\uDBFF])[\uDC00-\uDFFF]/g, '')
}

/** The lines of a node and what is in it, indented by two spaces a level. */
export function writeXmiNode(node: XmiNode, depth = 0): string[] {
  const lines: string[] = []
  writeXmiLines(node, depth, lines)
  return lines
}

/** The same, onto one list: a list a level copied into the one above made writing a deep file slow (#43). */
function writeXmiLines(node: XmiNode, depth: number, lines: string[]): void {
  const pad = '  '.repeat(depth)
  const attributes = Object.entries(node.attributes ?? {})
    .filter((entry): entry is [string, string] => entry[1] !== undefined)
    .map(([name, value]) => ` ${name}="${xmlAttribute(value)}"`)
    .join('')
  const kept = Object.values(node.drillgram ?? {}).some((value) => value !== undefined) || (node.drillgramParts ?? []).length > 0
  const inside: XmiNode[] = [
    ...(kept ? [{ tag: 'xmi:Extension', attributes: DRILLGRAM_EXTENDER, children: [{ tag: 'drillgram', attributes: node.drillgram, children: node.drillgramParts }] }] : []),
    ...(node.children ?? []),
  ]
  if (node.text !== undefined) lines.push(`${pad}<${node.tag}${attributes}>${xmlText(node.text)}</${node.tag}>`)
  else if (inside.length === 0) lines.push(`${pad}<${node.tag}${attributes}/>`)
  else {
    lines.push(`${pad}<${node.tag}${attributes}>`)
    for (const child of inside) writeXmiLines(child, depth + 1, lines)
    lines.push(`${pad}</${node.tag}>`)
  }
}

/** `'true'` for a flag that is set, nothing for one that is not. */
export const xmiFlag = (value: boolean | undefined): string | undefined => (value ? 'true' : undefined)

/** A name XML takes for a tag: what it is not allowed becomes `_`, and it starts with a letter or `_`. */
export function xmlName(value: string): string {
  const name = value.replace(/[^A-Za-z0-9_.-]/g, '_')
  return /^[A-Za-z_]/.test(name) ? name : `_${name}`
}

/**
 * The bounds of a multiplicity as UML keeps them (`lowerValue`, `upperValue`) on the element with
 * the id `owner`, and the text as written when the bounds print otherwise (`1..1`, `0..*`) or it
 * has none (`many`): `drillgram.multiplicity`.
 */
export function xmiMultiplicity(text: string | undefined, owner: string): { children: XmiNode[]; written?: string } {
  if (text === undefined) return { children: [] }
  const bounds = parseMultiplicity(text)
  if (!bounds) return { children: [], written: text }
  return {
    children: [
      { tag: 'lowerValue', attributes: { 'xmi:type': 'uml:LiteralInteger', 'xmi:id': `${owner}.lower`, value: String(bounds.lower) } },
      { tag: 'upperValue', attributes: { 'xmi:type': 'uml:LiteralUnlimitedNatural', 'xmi:id': `${owner}.upper`, value: String(bounds.upper) } },
    ],
    written: printMultiplicity(bounds) === text ? undefined : text,
  }
}

/** A value as written (a default), as UML keeps a text it does not read: an opaque expression. */
export function xmiOpaque(tag: string, id: string, text: string | undefined): XmiNode[] {
  return text === undefined ? [] : [{ tag, attributes: { 'xmi:type': 'uml:OpaqueExpression', 'xmi:id': id }, children: [{ tag: 'body', text }] }]
}

/** How a typed element refers to its type: by id as an attribute, or by `href` as a child. */
export interface XmiTypeRef {
  attribute?: string
  children: XmiNode[]
}

/** What a mapping is given besides its part of the diagram. */
export interface XmiContext {
  readonly diagram: Diagram
  /**
   * The id a relationship is written with: `<from>.to.<to>`, and `.2`, `.3` for the second and
   * third between the same two in the same direction. It stays when others are added elsewhere.
   */
  relationshipId(relationship: Relationship): string
  /** The UML metaclass the box with this id is written as, by whichever mapping writes it. */
  metaclassOf(id: string): string | undefined
  /**
   * The type a feature names, as written: the box of the diagram of that name that is written as a
   * classifier, else UML's primitive type of that name, else a primitive type of its own in the
   * package "Types" (one per name).
   */
  typeOf(name: string | undefined): XmiTypeRef
  /**
   * The classifier of that name as a type that owns ports (J109: in UML a port of a part is one of the
   * part's type): the type `typeOf` gives, when it is a box written as a structured
   * classifier or a type of the file's own, which is then written as a class. `undefined` for no
   * name, a primitive type of UML, and a box that cannot own ports (an interface).
   */
  classifierOf(name: string | undefined): string | undefined
  /**
   * The class of the file's own that types a part of no type whose ports are written (#43): in UML a
   * port is a feature of a classifier (11.8.14), and a part's ports are its type's. Named as the part,
   * in the package "Types", marked as no type of the part's in Drillgram's extension. `make` makes it
   * (a port of the part asks so); without, it is the one made, if any.
   */
  partTypeOf(part: string, make?: boolean): string | undefined
  /** The box with this id: an element of the diagram or one of its frames. */
  boxOf(id: string | undefined): DiagramElement | undefined
  /**
   * The box a box stands in: the one it says it is `inside`, else the frame it is a member of (the
   * boundary, which stands in the boundary around it). What the mappings nest a box in.
   */
  ownerOf(id: string): string | undefined
}

/**
 * Writes one part of UML: the boxes and relationships it takes, as nodes of the model (its packaged
 * elements; a relationship UML keeps in an end with that end as its `owner`). Each box's node has
 * the box's id as its `xmi:id`, each relationship's `context.relationshipId`: the stereotypes, the
 * description and what Drillgram keeps of the drawing are added to them by diagram/xmi.ts.
 */
export interface XmiMapper {
  /** What it writes, in words: "classifiers and their relationships". */
  name: string
  /** Whether it writes a box; `context` gives the diagram (a package is one only where no association touches it). */
  takesElement(element: DiagramElement, context?: XmiContext): boolean
  /** The metaclass it writes a box it takes as: `Class`, `Interface`. */
  metaclass(element: DiagramElement): string
  /**
   * Whether it writes a relationship; `context` says what its ends are written as (a package's
   * «apply» is a profile application only between a package and a profile).
   */
  takesRelationship(relationship: Relationship, context?: XmiContext): boolean
  write(part: { elements: DiagramElement[]; relationships: Relationship[] }, context: XmiContext): XmiNode[]
}
