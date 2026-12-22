import type { Boundary, Diagram, DiagramElement, DiagramFrame, ElementKind, ReferredInteraction, Relationship } from '../diagram/model'
import { DiagramFormatError, isGroupStyle, nearestFillColour, nearestLineColour, validateDiagram } from '../diagram/model'
import { C4_PROFILE_URI, C4_STEREOTYPES } from '../diagram/xmi'
import { isViewNotation, tidyUmlConnection, tidyUmlElement } from './model'
import type { UmlAttribute, UmlConnection, UmlElement, UmlEnd, UmlOperation, UmlParameter, ViewNotation } from './model'
import { printMultiplicity } from './multiplicity'
import { isStateVertex } from './state'
import { isActivityNode } from './activity'
import { isUmlNamespace, isXmiNamespace, parseXml, xmiChildren, xmiHref, xmiRef, xmiRefs, xmiTypeOf, xmiWalk } from './xmiDom'
import type { XmiElement } from './xmiDom'
import { readOwnLayout, readXmiLayout, readXmiLooks } from './xmiReadLayout'
import { readXmiInteraction } from './xmiReadInteraction'
import { XMI_INTERACTION_ID, referredInteraction } from './xmiInteraction'
import { isInteractionNode } from './interactionOverview'
import { XmiNotes } from './xmiReport'
import type { XmiPlaces, XmiRead } from './xmiReport'
export * from './xmiReport'
import { parseOcl } from './ocl'
import { constraintName } from './constraint'
import { tableOf } from '../own'

// XMI read back (issue #37), the other way of diagram/xmi.ts:
//
// - **Drillgram's own file** (its model says so in Drillgram's extension) gives back the diagram it
//   was written from, without loss: the boxes and relationships the model's extension names, in
//   their order; each read from what UML says of it and what Drillgram kept beside (a box that is
//   no UML element, its drawing, the frames). A relationship's ends are in its id. Where its boxes
//   stood, with their sizes, is its diagram of UMLDI when it has one (#42, `readOwnLayout`).
// - **Any other tool's file** (Enterprise Architect's XMI 2.1, Papyrus's Eclipse UML2, MagicDraw's
//   and Cameo's XMI 2.5.1) is read as far as Drillgram has the same: every element of a metaclass
//   it has is a box, standing in the box around it (a package, a component, a state's region);
//   every relationship between two boxes a relationship. What it skips or reads otherwise is
//   counted in the report (`XmiReport.notes`): an element of a metaclass it has not, a junction
//   read as a choice, a constraint in another language than OCL read as a note (one in OCL is a
//   constraint, J113). An activity whose call behavior actions call interactions is an interaction
//   overview (#42), each interaction it calls read whole (`Diagram.referred`).
//   The layout is UMLDI's when the file has it, else Enterprise Architect's; else the editor
//   arranges what comes in (xmiReadLayout.ts).
// - **A file that is a profile** (a `uml:Profile` at its root: OMG's SysML.xmi, Eclipse's
//   Standard profile) is its model: the profile a box, its packages and stereotypes in it, each
//   metaclass its extensions reach a box, each extension a line; what else it holds is counted, as
//   of a profile in a model, whose stereotypes are read where they are applied.
// - An interaction (a sequence diagram) is read when asked (`interaction: true`): into an open
//   sequence diagram, its lifelines as boxes (xmiReadInteraction.ts); and from a file that holds
//   nothing else, which then becomes a sequence diagram of its own wherever it is imported (#42),
//   a timing diagram when its lifelines have state invariants or a timing diagram shows it.

/** The file read: its root, its model, its elements by id, the stereotypes applied at its root. */
export interface XmiTree {
  root: XmiElement
  model: XmiElement
  byId: Map<string, XmiElement>
  applications: XmiElement[]
}

function treeOf(text: string): XmiTree {
  if (text.trim() === '') throw new DiagramFormatError('This file is empty: XMI of a UML model was expected.')
  const root = parseXml(text)
  const top = isXmiNamespace(root.ns) && root.local === 'XMI' ? root.children : [root]
  // A model or a package; else a profile, which is then the model (OMG's SysML.xmi, Eclipse's profiles).
  const umlRoot = (locals: string[]) => top.find((one) => isUmlNamespace(one.ns) && locals.includes(one.local))
  const model = umlRoot(['Model', 'Package']) ?? umlRoot(['Profile'])
  // XMI 1.x (UML 1.x: StarUML's and older MagicDraw's files) says its version as `xmi.version`, at
  // a root of no namespace, or in a root of its own (an ArgoUML project, `<uml><argo/><XMI/></uml>`).
  const xmi1 = [root, ...root.children].find((one) => one.local === 'XMI' && one.ns === '' && one.attributes['xmi.version'] !== undefined)
  if (!model && xmi1) throw new DiagramFormatError(`This is XMI ${xmi1.attributes['xmi.version']}, of UML 1.x, which Drillgram does not read: export the model as XMI 2.1 or later.`)
  if (!model) throw new DiagramFormatError('This file has no UML model: XMI with a uml:Model in it was expected.')
  const byId = new Map<string, XmiElement>()
  for (const element of xmiWalk(root)) if (element.id !== undefined && !byId.has(element.id)) byId.set(element.id, element)
  const applications = top.filter((one) => !isXmiNamespace(one.ns) && !isUmlNamespace(one.ns) && Object.keys(one.attributes).some((name) => name.startsWith('base_')))
  return { root, model, byId, applications }
}

/** What Drillgram kept of an element: the attributes and the parts of its extension. */
function kept(element: XmiElement): { attributes: Record<string, string>; parts: XmiElement[] } | undefined {
  const extension = element.children.find((child) => isXmiNamespace(child.ns) && child.local === 'Extension' && child.attributes.extender === 'Drillgram')
  const drillgram = extension?.children.find((child) => child.local === 'drillgram')
  return drillgram ? { attributes: drillgram.attributes, parts: drillgram.children } : undefined
}

// What UML's elements are in Drillgram, read alike from any file.

/** The text of a value: an opaque expression's or behaviour's body, a literal's value, an instance's name. */
export function valueText(value: XmiElement | undefined, tree: XmiTree): string | undefined {
  if (!value) return undefined
  const type = xmiTypeOf(value)
  const body = value.children.find((child) => child.local === 'body')?.text ?? value.attributes.body
  if (type === 'OpaqueExpression' || type === 'OpaqueBehavior' || type === 'Comment') return body
  if (type === 'LiteralNull') return 'null'
  if (type === 'InstanceValue') return tree.byId.get(xmiRef(value, 'instance') ?? '')?.attributes.name
  if (type === 'LiteralString') return value.attributes.value ?? ''
  if (type?.startsWith('Literal')) return value.attributes.value ?? (type === 'LiteralBoolean' ? 'false' : '0')
  return body ?? value.attributes.value
}

/** The multiplicity of an element from its bounds; none when it states neither. */
function boundsOf(element: XmiElement): string | undefined {
  const [lower, upper] = ['lowerValue', 'upperValue'].map((name) => element.children.find((child) => child.local === name))
  if (!lower && !upper) return undefined
  const low = lower ? Number(lower.attributes.value ?? '0') : 1
  const high = upper ? (upper.attributes.value ?? '0') : '1'
  const top = high === '*' || high === '-1' ? '*' : Number(high)
  return Number.isInteger(low) && (top === '*' || Number.isInteger(top)) ? printMultiplicity({ lower: low, upper: top }) : undefined
}

/** A name for what an id refers to, when the file has no element of it: Enterprise Architect's `EAJava_String` is `String`. */
const nameOfUnknown = (id: string) => id.replace(/^EA(Java|none|CSharp|C\+\+|VB)?_/, '')

/** The name of what a property refers to: the element's name, or what follows the `#` of an `href`. */
export function referredName(element: XmiElement, property: string, tree: XmiTree): string | undefined {
  const id = xmiRef(element, property)
  if (id !== undefined) {
    const found = tree.byId.get(id)
    return found ? (kept(found)?.attributes.name ?? found.attributes.name) : nameOfUnknown(id)
  }
  return xmiHref(element, property)
}

const flags = <K extends string>(element: XmiElement, names: readonly K[]) =>
  Object.fromEntries(names.filter((name) => element.attributes[name] === 'true').map((name) => [name, true as const])) as Partial<Record<K, true>>

function attribute(element: XmiElement, tree: XmiTree): UmlAttribute {
  const keep = kept(element)?.attributes
  return defined({
    name: element.attributes.name ?? '',
    type: referredName(element, 'type', tree),
    visibility: element.attributes.visibility as UmlAttribute['visibility'],
    multiplicity: keep?.multiplicity ?? boundsOf(element),
    defaultValue: valueText(element.children.find((child) => child.local === 'defaultValue'), tree),
    ...flags(element, ['isStatic', 'isReadOnly', 'isDerived'] as const),
  })
}

function parameter(element: XmiElement, tree: XmiTree): UmlParameter {
  const keep = kept(element)?.attributes
  return defined({
    name: element.attributes.name ?? '',
    type: referredName(element, 'type', tree),
    direction: element.attributes.direction as UmlParameter['direction'],
    multiplicity: keep?.multiplicity ?? boundsOf(element),
    defaultValue: valueText(element.children.find((child) => child.local === 'defaultValue'), tree),
  })
}

function operation(element: XmiElement, tree: XmiTree): UmlOperation {
  const parameters = xmiChildren(element, 'ownedParameter')
  const returned = parameters.find((one) => one.attributes.direction === 'return')
  const given = parameters.filter((one) => one !== returned).map((one) => parameter(one, tree))
  return defined({
    name: element.attributes.name ?? '',
    parameters: given.length > 0 ? given : undefined,
    returnType: returned ? referredName(returned, 'type', tree) : undefined,
    visibility: element.attributes.visibility as UmlOperation['visibility'],
    ...flags(element, ['isStatic', 'isAbstract', 'isQuery'] as const),
  })
}

/** Without the keys whose value is `undefined`. */
export function defined<T extends object>(object: T): T {
  return Object.fromEntries(Object.entries(object).filter(([, value]) => value !== undefined)) as T
}
const nonEmpty = <T>(list: T[]) => (list.length > 0 ? list : undefined)

/** A box's UML data, from its element and what Drillgram kept of it: its features, parts and stereotypes. */
function umlOf(element: XmiElement, metaclass: string, tree: XmiTree, boxes: ReadonlySet<XmiElement>, keep: Record<string, string>, parts: XmiElement[]): UmlElement {
  const own = (name: string) => xmiChildren(element, name).filter((child) => !boxes.has(child))
  const literals = [...own('ownedLiteral').map((one) => one.attributes.name ?? ''), ...parts.filter((part) => part.local === 'literal').map((part) => part.attributes.name ?? '')]
  // Drillgram's kept in its extension; Enterprise Architect's its component's `provided` and `required`, each by its name or the interface it refers to.
  const listed = (way: string) =>
    xmiChildren(element, way).flatMap((one) => {
      const name = one.attributes.name ?? tree.byId.get(one.idref ?? '')?.attributes.name
      return name === undefined || name === '' ? [] : [name]
    })
  const interfaces = (way: string) => nonEmpty([...listed(way), ...parts.filter((part) => part.local === 'interface' && part.attributes.way === way).map((part) => part.attributes.name ?? '')])
  const slots = [
    ...own('slot').map((slot) => defined({ feature: tree.byId.get(xmiRef(slot, 'definingFeature') ?? '')?.attributes.name ?? '', value: valueText(slot.children.find((child) => child.local === 'value'), tree) })),
    ...parts.filter((part) => part.local === 'slot').map((part) => defined({ feature: part.attributes.feature ?? '', value: part.attributes.value })),
  ]
  const typed = metaclass === 'Port' || metaclass === 'Property'
  // A part of no type with ports is typed by a class of the file's own that says so (#43): no type of it.
  const typeNode = tree.byId.get(xmiRef(element, 'type') ?? '')
  const ownPartType = typeNode !== undefined && kept(typeNode)?.attributes.role === 'partType'
  return defined({
    metaclass,
    kind: (keep.kind ?? (metaclass === 'Pseudostate' ? (element.attributes.kind ?? 'initial') : undefined)) as UmlElement['kind'],
    visibility: element.attributes.visibility as UmlElement['visibility'],
    isAbstract: element.attributes.isAbstract === 'true' || keep.isAbstract === 'true' ? (true as const) : undefined,
    attributes: nonEmpty(own('ownedAttribute').filter((one) => xmiRef(one, 'association') === undefined && xmiTypeOf(one) !== 'Port').map((one) => attribute(one, tree))),
    operations: nonEmpty(own('ownedOperation').map((one) => operation(one, tree))),
    literals: nonEmpty(literals),
    classifier: keep.classifier ?? (metaclass === 'InstanceSpecification' ? referredName(element, 'classifier', tree) : undefined),
    slots: nonEmpty(slots),
    applied: keep.applied === 'true' ? (true as const) : undefined,
    type: keep.type ?? (typed && !ownPartType ? referredName(element, 'type', tree) : undefined),
    multiplicity: keep.multiplicity ?? (typed ? boundsOf(element) : undefined),
    provided: interfaces('provided'),
    required: interfaces('required'),
    // An interaction overview's node names its interaction (J116); a constraint has its OCL (J113),
    // the body of its specification (an empty one is none: UML asks for one), or what Drillgram kept
    // when it was written as a class.
    interaction: keep.interaction,
    specification: keep.specification ?? (metaclass === 'Constraint' ? valueText(element.children.find((child) => child.local === 'specification'), tree) || undefined : undefined),
  }) as UmlElement
}

/**
 * The stereotypes applied at the root of a file by the elements they apply to (`base_…`), in the
 * file's order, and the stereotypes of its profiles by the profile's URI and their names: found
 * once a file, not once a box.
 */
const APPLIED = new WeakMap<XmiTree, { on: Map<string, XmiElement[]>; stereotypes: Map<string, Map<string, XmiElement>> }>()
function appliedIn(tree: XmiTree) {
  let found = APPLIED.get(tree)
  if (found) return found
  const on = new Map<string, XmiElement[]>()
  for (const application of tree.applications) {
    const bases = new Set(Object.entries(application.attributes).flatMap(([name, value]) => (name.startsWith('base_') ? [value] : [])))
    for (const base of bases) on.set(base, [...(on.get(base) ?? []), application])
  }
  const stereotypes = new Map<string, Map<string, XmiElement>>()
  for (const profile of tree.root.children) {
    const uri = profile.attributes.URI
    if (!isUmlNamespace(profile.ns) || profile.local !== 'Profile' || uri === undefined || stereotypes.has(uri)) continue
    const named = new Map<string, XmiElement>()
    for (const one of xmiWalk(profile)) if (xmiTypeOf(one) === 'Stereotype' && one.attributes.name !== undefined && !named.has(one.attributes.name)) named.set(one.attributes.name, one)
    stereotypes.set(uri, named)
  }
  found = { on, stereotypes }
  APPLIED.set(tree, found)
  return found
}

/** The stereotypes applied to an element at the root of the file, in their order, with their tagged values. */
function stereotypesOf(id: string, tree: XmiTree): { names: string[]; tagged: Record<string, Record<string, string>>; c4?: XmiElement } {
  const names: string[] = []
  // By a map: a stereotype may have any name, `__proto__` too.
  const tagged = new Map<string, Record<string, string>>()
  let c4: XmiElement | undefined
  const applied = appliedIn(tree)
  const on = applied.on.get(id) ?? []
  // Drillgram's are numbered (`Order.stereotype.2`): in that order.
  const at = (one: XmiElement) => Number(/\.stereotype\.(\d+)$/.exec(one.id ?? '')?.[1] ?? 0)
  for (const application of [...on].sort((a, b) => at(a) - at(b))) {
    if (application.ns === C4_PROFILE_URI) {
      c4 = application
      continue
    }
    // The name as given, when the file made it an XML name: the stereotype's in its profile says it.
    const stereotype = applied.stereotypes.get(application.ns)?.get(application.local)
    const name = (stereotype && kept(stereotype)?.attributes.name) ?? application.local
    names.push(name)
    const values = {
      ...Object.fromEntries(Object.entries(application.attributes).filter(([tag]) => !tag.includes(':') && !tag.startsWith('base_') && !tag.startsWith('xmlns'))),
      ...Object.fromEntries((kept(application)?.parts ?? []).filter((part) => part.local === 'tag').map((part) => [part.attributes.name ?? '', part.attributes.value ?? ''])),
    }
    if (Object.keys(values).length > 0) tagged.set(name, { ...tagged.get(name), ...values })
  }
  return { names, tagged: Object.fromEntries(tagged), ...(c4 && { c4 }) }
}

const C4_KINDS = (): Record<string, ElementKind> => tableOf(Object.fromEntries(Object.entries(C4_STEREOTYPES).filter(([kind]) => kind !== 'relationship').map(([kind, name]) => [name, kind as ElementKind])))

/** A description: the body of the first comment the element owns. */
const descriptionOf = (element: XmiElement, tree: XmiTree) => valueText(xmiChildren(element, 'ownedComment')[0], tree)

// Drillgram's own file.

const OWN_ID = /^([A-Za-z_][A-Za-z0-9_]*)\.to\.([A-Za-z_][A-Za-z0-9_]*)(?:\.\d+)?$/

/** What each concrete metaclass of the file is read as in Drillgram, where they differ. */
const READ_AS: Record<string, string> = tableOf({
  OpaqueAction: 'Action',
  CentralBufferNode: 'ObjectNode',
  ElementImport: 'Metaclass',
  InterfaceRealization: 'Realization',
  Usage: 'Dependency',
  Abstraction: 'Dependency',
})

/** The relationships UML has no name for: their label is Drillgram's. */
const NAMELESS = ['Generalization', 'ProfileApplication', 'PackageImport', 'PackageMerge', 'Extension']

function readOwn(tree: XmiTree): XmiRead {
  const model = kept(tree.model)!.attributes
  const ids = (said: string | undefined) => (said ? said.split(' ') : [])
  const element = (id: string) => {
    const found = tree.byId.get(id)
    if (!found) throw new DiagramFormatError(`This file names a box it does not have: ${id}`)
    return found
  }
  // A frame may be written in a profile (a metaclass, a stereotype): anywhere in the file.
  const frameNodes = [...xmiWalk(tree.root)].filter((one) => kept(one)?.attributes.role === 'boundary' || kept(one)?.attributes.role === 'enclosing')
  const boxNodes = [...ids(model.elements).map(element), ...frameNodes]
  const boxes = new Set(boxNodes)

  const box = (node: XmiElement): DiagramElement => {
    const keep = kept(node)?.attributes ?? {}
    const parts = kept(node)?.parts ?? []
    const id = node.id!
    const { names, tagged, c4 } = stereotypesOf(id, tree)
    const kind = (c4 && C4_KINDS()[c4.local]) ?? 'box'
    const metaclass = keep.metaclass ?? READ_AS[xmiTypeOf(node) ?? ''] ?? xmiTypeOf(node) ?? 'Class'
    const uml = keep.uml === 'none' ? undefined : { ...umlOf(node, metaclass, tree, boxes, keep, parts), ...(names.length > 0 && { stereotypes: names }), ...(Object.keys(tagged).length > 0 && { taggedValues: tagged }) }
    const columns = parts.filter((part) => part.local === 'column').map((part) => defined({ name: part.attributes.name ?? '', type: part.attributes.type, key: part.attributes.key as never }))
    return defined({
      id,
      kind,
      name: keep.name ?? node.attributes.name ?? '',
      description: descriptionOf(node, tree),
      technology: c4?.attributes.technology,
      external: c4?.attributes.external === 'true' || keep.external === 'true' ? true : undefined,
      shape: keep.shape as DiagramElement['shape'],
      columns: nonEmpty(columns),
      inside: keep.inside,
      region: keep.region,
      attachedTo: keep.attachedTo,
      fill: keep.fill as DiagramElement['fill'],
      instances: c4?.attributes.instances,
      uml,
    }) as DiagramElement
  }
  const elements = ids(model.elements).map((id) => box(element(id)))
  const frame = (role: string): Boundary | undefined => {
    const node = frameNodes.find((one) => kept(one)?.attributes.role === role)
    if (!node) return undefined
    const read = box(node)
    if (node.id === undefined) throw new DiagramFormatError(`This file has a boundary without an id: ${read.name}`)
    return defined({ id: read.id, kind: read.kind as Boundary['kind'], name: read.name, members: ids(kept(node)!.attributes.members), uml: read.uml })
  }

  const relationships = ids(model.relationships).map((id): Relationship => {
    const node = element(id)
    const ends = OWN_ID.exec(id)
    if (!ends) throw new DiagramFormatError(`This file has a relationship of no known ends: ${id}`)
    const keep = kept(node)?.attributes ?? {}
    const type = xmiTypeOf(node) ?? 'Dependency'
    const technology = tree.applications.find((one) => one.ns === C4_PROFILE_URI && one.attributes.base_Element === id)?.attributes.technology
    // The constraints on it (#42): the boxes that are constraints of it, in their order.
    const constraints = elements.filter((one) => one.uml?.metaclass === 'Constraint' && xmiRefs(element(one.id), 'constrainedElement').includes(id)).map((one) => one.id)
    return defined({
      from: ends[1]!,
      to: ends[2]!,
      label: keep.label ?? (NAMELESS.includes(type) ? undefined : node.attributes.name),
      technology,
      colour: keep.colour as Relationship['colour'],
      line: keep.line as Relationship['line'],
      uml: keep.uml === 'none' ? undefined : connectionOf(node, tree, keep.metaclass ?? READ_AS[type] ?? (type === 'InstanceSpecification' ? 'Link' : type), true),
      constraints: nonEmpty(constraints),
    }) as Relationship
  })

  const frames = (kept(tree.model)?.parts ?? [])
    .filter((part) => part.local === 'frame')
    .map((part): DiagramFrame => defined({ id: part.attributes.id ?? '', name: part.attributes.name ?? '', style: part.attributes.style as DiagramFrame['style'], parent: part.attributes.parent, members: ids(part.attributes.members) }))
  const interactionNode = [...xmiWalk(tree.model)].find((one) => xmiTypeOf(one) === 'Interaction' && one.id === XMI_INTERACTION_ID)
  // The interactions it names, whole (#42): those written with lifelines or fragments, not by their names only.
  const referred: Record<string, ReferredInteraction> = tableOf({})
  for (const node of xmiWalk(tree.model)) {
    const id = xmiTypeOf(node) === 'Interaction' ? referredInteraction(node.id) : undefined
    if (id === undefined || xmiChildren(node, 'lifeline').length + xmiChildren(node, 'fragment').length === 0) continue
    const read = readXmiInteraction(node, tree, { own: true, prefix: node.id })
    referred[id] = { name: node.attributes.name ?? '', boxes: read.boxes, interaction: read.interaction }
  }
  const diagram: Diagram = defined({
    level: (model.level ?? 'context') as Diagram['level'],
    title: tree.model.attributes.name,
    elements,
    relationships,
    boundary: frame('boundary'),
    enclosing: frame('enclosing'),
    notation: model.notation as ViewNotation | undefined,
    interaction: interactionNode ? readXmiInteraction(interactionNode, tree, { own: true }).interaction : undefined,
    frames: nonEmpty(frames),
    referred: Object.keys(referred).length > 0 ? referred : undefined,
  })
  validated(diagram)
  // Where its boxes stood, when the file has its layout (#42): those on the diagram, not those inside another.
  const laidOut = readOwnLayout(tree)
  const places: XmiPlaces = Object.fromEntries(elements.flatMap((box) => (box.inside === undefined && laidOut[box.id] ? [[box.id, laidOut[box.id]!]] : [])))
  const layout = Object.keys(places).length > 0 ? ('umldi' as const) : ('none' as const)
  return { diagram, places, report: { flavour: 'Drillgram', elements: elements.length, relationships: relationships.length, layout, notes: [] } }
}

/** The edges that interrupt a region of an activity, by their ids: found once a file, not once a relationship. */
const INTERRUPTING = new WeakMap<XmiTree, Set<string>>()
function interruptingEdges(tree: XmiTree): Set<string> {
  let found = INTERRUPTING.get(tree)
  if (!found) {
    found = new Set([...xmiWalk(tree.model)].flatMap((one) => (xmiTypeOf(one) === 'InterruptibleActivityRegion' ? xmiRefs(one, 'interruptingEdge') : [])))
    INTERRUPTING.set(tree, found)
  }
  return found
}

/** A connection's UML data, from its element; what Drillgram kept, when it is its own file. */
function connectionOf(node: XmiElement, tree: XmiTree, metaclass: string, own: boolean): UmlConnection {
  const keep = (own && kept(node)?.attributes) || {}
  const parts = (own && kept(node)?.parts) || []
  const type = xmiTypeOf(node)
  const id = node.id ?? ''
  let ends: { source?: UmlEnd; target?: UmlEnd } = {}
  if (type === 'Association' || type === 'CommunicationPath') ends = associationEnds(node, tree, own)
  else {
    for (const part of parts.filter((one) => one.local === 'end')) {
      const at = part.attributes.at === 'source' ? 'source' : 'target'
      ends[at] = defined({
        multiplicity: part.attributes.multiplicity,
        role: part.attributes.role,
        navigable: part.attributes.navigable === undefined ? undefined : part.attributes.navigable === 'true',
        aggregation: part.attributes.aggregation as UmlEnd['aggregation'] | undefined,
      })
    }
  }
  const guard =
    type === 'Transition'
      ? valueText(tree.byId.get(xmiRef(node, 'guard') ?? '')?.children.find((child) => child.local === 'specification'), tree)
      : valueText(node.children.find((child) => child.local === 'guard'), tree)
  const trigger = xmiChildren(node, 'trigger')[0]
  const interrupted = interruptingEdges(tree).has(id)
  const location = tree.byId.get(xmiRef(node, 'extensionLocation') ?? '')
  const association = type === 'InstanceSpecification' ? tree.byId.get(xmiRef(node, 'classifier') ?? '') : undefined
  return defined({
    metaclass,
    ...ends,
    extensionPoint: keep.extensionPoint ?? location?.attributes.name,
    trigger: keep.trigger ?? (trigger ? (trigger.attributes.name ?? tree.byId.get(xmiRef(trigger, 'event') ?? '')?.attributes.name) : undefined),
    guard: keep.guard ?? guard,
    effect: keep.effect ?? valueText(node.children.find((child) => child.local === 'effect'), tree),
    interrupting: keep.interrupting === 'true' || interrupted ? (true as const) : undefined,
    visibility: (keep.visibility ?? (type === 'PackageImport' ? node.attributes.visibility : undefined)) as UmlConnection['visibility'],
    association: keep.association ?? association?.attributes.name,
    kind: (keep.kind ?? (own ? undefined : node.attributes.kind)) as UmlConnection['kind'],
  }) as UmlConnection
}

/** The ends of an association: the source's first, as Drillgram writes them; their diamonds the other end's aggregation. */
function associationEnds(node: XmiElement, tree: XmiTree, own: boolean): { source?: UmlEnd; target?: UmlEnd } {
  const [first, second] = memberEnds(node, tree)
  const navigable = new Set(xmiRefs(node, 'navigableOwnedEnd'))
  const end = (one: XmiElement | undefined, other: XmiElement | undefined): UmlEnd | undefined => {
    if (!one) return undefined
    const keep = (own && kept(one)?.attributes) || {}
    const aggregation = other?.attributes.aggregation
    const said = defined({
      multiplicity: keep.multiplicity ?? boundsOf(one),
      role: one.attributes.name,
      navigable: keep.navigable === 'false' ? false : navigable.has(one.id ?? '') || (!own && one.parent?.local === 'ownedAttribute') || (!own && one.local === 'ownedAttribute') ? true : undefined,
      aggregation: aggregation === 'shared' || aggregation === 'composite' ? (aggregation as UmlEnd['aggregation']) : undefined,
    })
    return Object.keys(said).length > 0 ? said : undefined
  }
  return defined({ source: end(first, second), target: end(second, first) })
}

/** An association's member ends, the source's first: Enterprise Architect writes its destination's first. */
export function memberEnds(node: XmiElement, tree: XmiTree): XmiElement[] {
  const ends = xmiRefs(node, 'memberEnd').map((id) => tree.byId.get(id)).filter((one): one is XmiElement => one !== undefined)
  if (ends.length === 2 && /dst/i.test(ends[0]!.id ?? '') && /src/i.test(ends[1]!.id ?? '')) return [ends[1]!, ends[0]!]
  return ends
}

function validated(diagram: Diagram): void {
  try {
    validateDiagram(diagram)
  } catch (error) {
    throw new DiagramFormatError(`This file does not give a diagram Drillgram can show: ${error instanceof Error ? error.message : String(error)}`)
  }
}

// Any other tool's file.

/** The metaclasses of UML read as boxes, and what each is in Drillgram. */
const BOX_METACLASSES: Record<string, string> = tableOf({
  Class: 'Class',
  Interface: 'Interface',
  Enumeration: 'Enumeration',
  DataType: 'DataType',
  Actor: 'Actor',
  UseCase: 'UseCase',
  Component: 'Component',
  Artifact: 'Artifact',
  Node: 'Node',
  Device: 'Node',
  ExecutionEnvironment: 'ExecutionEnvironment',
  Package: 'Package',
  Model: 'Package',
  State: 'State',
  FinalState: 'FinalState',
  Pseudostate: 'Pseudostate',
  CallBehaviorAction: 'CallBehaviorAction',
  CentralBufferNode: 'ObjectNode',
  DataStoreNode: 'ObjectNode',
  ActivityParameterNode: 'ObjectNode',
  InitialNode: 'InitialNode',
  ActivityFinalNode: 'ActivityFinalNode',
  FlowFinalNode: 'FlowFinalNode',
  DecisionNode: 'DecisionNode',
  MergeNode: 'MergeNode',
  ForkNode: 'ForkNode',
  JoinNode: 'JoinNode',
  Port: 'Port',
  InstanceSpecification: 'InstanceSpecification',
})

/** What is no box and no relationship but holds or serves them: read through, never reported. */
const CONTAINERS = ['StateMachine', 'Region', 'Activity', 'Interaction', 'OpaqueBehavior', 'Collaboration']
const SERVING = /Event$|^(PrimitiveType|Comment|Constraint|Trigger|ExtensionPoint|Profile|Stereotype|ProfileApplication|ElementImport|Lifeline|Message|Slot|InputPin|OutputPin|ValuePin|ActionInputPin|ConnectorEnd|InteractionOperand|ActivityPartition|InterruptibleActivityRegion)$|Specification$|^Literal|Expression$|Value$|Fragment$|Use$|Observation$|Interval$|^Duration$|^(Time|Duration|Interval)Constraint$/
/** The relationships read, and what each is in Drillgram. */
const RELATIONSHIP_METACLASSES: Record<string, string> = tableOf({
  Association: 'Association',
  CommunicationPath: 'CommunicationPath',
  Generalization: 'Generalization',
  InterfaceRealization: 'Realization',
  Realization: 'Realization',
  Dependency: 'Dependency',
  Usage: 'Dependency',
  Abstraction: 'Dependency',
  Include: 'Include',
  Extend: 'Extend',
  Transition: 'Transition',
  ControlFlow: 'ControlFlow',
  ObjectFlow: 'ObjectFlow',
  Connector: 'Connector',
  Manifestation: 'Manifestation',
  Deployment: 'Deployment',
  PackageImport: 'PackageImport',
  PackageMerge: 'PackageMerge',
  Extension: 'Extension',
})

/** The properties whose elements are model elements of their own: an unknown one among them is reported. */
const MODEL_PROPERTIES = ['packagedElement', 'ownedMember', 'nestedClassifier', 'ownedBehavior', 'node', 'structuredNode', 'edge', 'subvertex', 'ownedConnector', 'ownedReception']

/** An activity's nodes that hold nodes (UML 2.5.1, 16.11): Drillgram reads what they hold, not themselves. */
const STRUCTURED_NODES = ['StructuredActivityNode', 'LoopNode', 'ConditionalNode', 'SequenceNode', 'ExpansionRegion']

/**
 * An id of the file as a box's id: what an id may not have becomes `_`, one each; the same id of the
 * file gives the same. `fresh` gives an id no other has, for an element whose id of the file an
 * element before had too (or that has none).
 */
function idsFor(): ((id: string) => string) & { fresh: (id: string) => string } {
  const given = new Map<string, string>()
  const taken = new Set<string>()
  const make = (id: string) => {
    let base = id.replace(/[^A-Za-z0-9_]/g, '_')
    if (!/^[A-Za-z_]/.test(base)) base = `_${base}`
    let made = base
    for (let n = 2; taken.has(made); n++) made = `${base}_${n}`
    taken.add(made)
    return made
  }
  const of = (id: string) => {
    const found = given.get(id)
    if (found) return found
    const made = make(id)
    given.set(id, made)
    return made
  }
  return Object.assign(of, { fresh: make })
}

/** Who wrote the file, as far as it says. */
function flavourOf(tree: XmiTree): string {
  const documentation = tree.root.children.find((one) => isXmiNamespace(one.ns) && one.local === 'Documentation')
  const exporter = documentation ? [documentation.attributes.exporter ?? '', ...documentation.children.map((one) => one.text)].join(' ') : ''
  if (/Enterprise Architect/i.test(exporter)) return 'Enterprise Architect'
  if (/MagicDraw|Cameo/i.test(exporter)) return 'MagicDraw'
  if (/eclipse\.org\/uml2/.test(tree.model.ns)) return 'Eclipse UML2 (Papyrus)'
  if (exporter.trim() !== '') return exporter.trim()
  const version = tree.root.attributes['xmi:version'] ?? tree.model.attributes['xmi:version'] ?? (/2\.1/.test(tree.root.ns) ? '2.1' : '2.5')
  return `XMI ${version === '20131001' ? '2.5' : version}`
}

/** A message on a gate that binds to no message on the other side (#45), one with an end on no lifeline, and a state invariant of no state: skipped, and said so. */
function interactionNotes(notes: XmiNotes, read: { skipped: number; lost: number; stateless: number }) {
  for (let n = 0; n < read.skipped; n++) notes.add('message', 'skipped: on a gate that binds to no message')
  for (let n = 0; n < read.lost; n++) notes.add('message', 'skipped: an end of it is on no lifeline')
  for (let n = 0; n < read.stateless; n++) notes.add('state invariant', 'skipped: it says no state the file has')
}

/**
 * The ends of found and lost messages Enterprise Architect draws (its MessageEndpoint): a class of
 * no features in the model, which only its extension says is no class. By their ids.
 */
function messageEndpoints(tree: XmiTree): Set<string> {
  const ids = new Set<string>()
  for (const extension of tree.root.children) {
    if (!isXmiNamespace(extension.ns) || extension.local !== 'Extension' || !/Enterprise Architect/i.test(extension.attributes.extender ?? '')) continue
    for (const elements of extension.children) {
      if (elements.local !== 'elements') continue
      for (const one of elements.children) if (one.local === 'element' && one.type === 'MessageEndpoint' && one.idref !== undefined) ids.add(one.idref)
    }
  }
  return ids
}

/** The elements around one, the nearest first. */
function* ancestors(element: XmiElement): Generator<XmiElement> {
  for (let at = element.parent; at; at = at.parent) yield at
}

/** Whether an attribute of a box is a part of it: composite, of no association, in a box that has parts. */
const isPart = (element: XmiElement, owner: string | undefined) =>
  xmiTypeOf(element) === 'Property' && element.attributes.aggregation === 'composite' && xmiRef(element, 'association') === undefined && ['Class', 'Component', 'Node', 'ExecutionEnvironment'].includes(owner ?? '')

function readForeign(tree: XmiTree, interaction: boolean, alone = false): XmiRead {
  const notes = new XmiNotes()
  const layout = readXmiLayout(tree)
  const looks = readXmiLooks(tree)
  // A comment a diagram shows is a note of its own (a box's other comment is its description, the first).
  const shownComment = (node: XmiElement | undefined) => node !== undefined && xmiTypeOf(node) === 'Comment' && node.id !== undefined && looks.shown.has(node.id)
  const describedBy = (node: XmiElement) => xmiChildren(node, 'ownedComment').find((comment) => !shownComment(comment))
  const describe = (node: XmiElement) => valueText(describedBy(node), tree)
  const idOf = idsFor()
  // The ids of the file elements were made for: one given again (UML says once) is made unique, and counted.
  const made = new Set<string>()
  const newId = (node: XmiElement, otherwise: string) => {
    if (node.id === undefined) return idOf.fresh(otherwise)
    if (!made.has(node.id)) {
      made.add(node.id)
      return idOf(node.id)
    }
    notes.add('duplicate id', 'made unique: the file gives one id to more than one element')
    return idOf.fresh(node.id)
  }
  if (interaction) {
    const found = [...xmiWalk(tree.model)].filter((one) => xmiTypeOf(one) === 'Interaction')
    if (found.length === 0) throw new DiagramFormatError('This file has no interaction to bring into the sequence diagram.')
    // The interactions a ref refers to (17.7.6, #43): the diagram's is one none refers to, the first
    // such; those its refs refer to, and theirs in turn, are read whole beside it, as an overview's are.
    const refersTo = (interaction: XmiElement) =>
      [...xmiWalk(interaction)].flatMap((one) => (xmiTypeOf(one) === 'InteractionUse' ? xmiRefs(one, 'refersTo') : [])).map((id) => tree.byId.get(id)).filter((one): one is XmiElement => one !== undefined && xmiTypeOf(one) === 'Interaction')
    const referredTo = new Set(found.flatMap(refersTo))
    const main = found.find((one) => !referredTo.has(one)) ?? found[0]!
    const named: XmiElement[] = []
    const add = (from: XmiElement) => {
      for (const one of refersTo(from)) if (one !== main && !named.includes(one)) named.push(one)
    }
    add(main)
    for (let at = 0; at < named.length; at++) add(named[at]!)
    for (const _other of found.filter((one) => one !== main && !named.includes(one))) notes.add('interaction', 'skipped: one is read at a time')
    const read = readXmiInteraction(main, tree, { own: false, idOf })
    const referred: Record<string, ReferredInteraction> = tableOf({})
    let messages = read.messages
    for (const one of named) {
      const whole = readXmiInteraction(one, tree, { own: false, idOf })
      referred[idOf(one.id!)] = { name: one.attributes.name ?? '', boxes: whole.boxes, interaction: whole.interaction }
      messages += whole.messages
      interactionNotes(notes, whole)
    }
    interactionNotes(notes, read)
    const diagram: Diagram = defined({
      level: 'context' as const,
      title: main.attributes.name,
      notation: alone && isTimingInteraction(main, tree) ? ('umlTiming' as const) : ('umlSequence' as const),
      elements: read.elements,
      relationships: [],
      interaction: read.interaction,
      referred: Object.keys(referred).length > 0 ? referred : undefined,
    })
    validated(diagram)
    return { diagram, places: {}, report: { flavour: flavourOf(tree), elements: read.elements.length, relationships: 0, messages, layout: 'none', notes: notes.list } }
  }

  // The boxes: every element of a metaclass Drillgram has, in the box around it.
  const boxOf = new Map<XmiElement, DiagramElement>()
  const elements: DiagramElement[] = []
  const metaclassOf = new Map<XmiElement, string>()
  const aroundOf = (node: XmiElement): XmiElement | undefined => {
    for (let at = node.parent; at; at = at.parent) if (boxOf.has(at)) return at
    return undefined
  }
  const stereotyped = (id: string) => stereotypesOf(id, tree)
  // A file that is a profile (UML 15/15): the profile is a box, its packages and stereotypes stand in
  // it; what else it holds is counted, as of a profile in a model. Its extensions are lines below.
  const profileRoot = xmiTypeOf(tree.model) === 'Profile'
  const endpoints = messageEndpoints(tree)
  const later: (() => void)[] = []
  // An interaction overview (UML 2.5.1, 17.10; #42): a call behavior action of an interaction is
  // its node, an inline interaction when its activity owns the interaction, else an interaction use.
  // The interactions called (each has an id: a call names it) are read whole, in the order they are first called.
  const calls = new Map<XmiElement, XmiElement>()
  for (const one of xmiWalk(tree.model)) {
    const behavior = xmiTypeOf(one) === 'CallBehaviorAction' ? tree.byId.get(xmiRef(one, 'behavior') ?? '') : undefined
    if (behavior && xmiTypeOf(behavior) === 'Interaction') calls.set(one, behavior)
  }
  const called = new Set(calls.values())
  const callOf = (node: XmiElement) => {
    const behavior = calls.get(node)
    if (!behavior) return undefined
    const inline = behavior.local === 'ownedBehavior' && behavior.parent !== undefined && behavior.parent === node.parent
    return { metaclass: inline ? 'Interaction' : 'InteractionUse', interaction: idOf(behavior.id!) }
  }
  // OCL constraints (J113, #42): which are in OCL, their text, what they constrain.
  const onRelationships: { relationship: string; constraint: string }[] = []
  /** The language a constraint's specification names; none when it names none, or an empty one. */
  const languageOf = (node: XmiElement) => {
    const said = node.children.find((child) => child.local === 'specification')
    const language = said && (said.children.find((child) => child.local === 'language')?.text ?? said.attributes.language)
    return language === undefined || language.trim() === '' ? undefined : language.trim()
  }
  const isOcl = (node: XmiElement) => {
    const language = languageOf(node)
    // OCL, or OCL with its version (OMG's SysML.xmi says "OCL2.0").
    return language === undefined || /^ocl\s*(\d+(\.\d+)*)?$/i.test(language)
  }
  /** A constraint's OCL: its body when that says its clauses, else the body as a clause of that kind and its name. */
  const oclOf = (node: XmiElement, kind: string) => {
    const body = valueText(node.children.find((child) => child.local === 'specification'), tree) ?? ''
    const name = node.attributes.name
    return parseOcl(body).ok ? body : `${kind}${name ? ` ${name}` : ''}: ${body}`
  }
  /**
   * The relationship a constraint constrains: the one it names, or, naming none, the association
   * whose rule it is. A transition's or a flow's guard is its guard (J105), no constraint on it.
   */
  const constrainedRelationship = (node: XmiElement): string | undefined => {
    const refs = xmiRefs(node, 'constrainedElement')
    const parent = node.local === 'ownedRule' ? node.parent : undefined
    if (parent && node.id !== undefined && xmiRefs(parent, 'guard').includes(node.id)) return undefined
    const target = refs.length === 1 ? tree.byId.get(refs[0]!) : refs.length === 0 && parent && ['Association', 'CommunicationPath'].includes(xmiTypeOf(parent) ?? '') ? parent : undefined
    return target && RELATIONSHIP_METACLASSES[xmiTypeOf(target) ?? ''] ? target.id : undefined
  }
  const visit = (node: XmiElement) => {
    // What is XMI's, and a reference to an element of another file (`href`), is no element of the model.
    if (isXmiNamespace(node.ns) || node.attributes.href !== undefined) return
    if (node.id !== undefined && endpoints.has(node.id)) {
      notes.add('found or lost message end', 'skipped: no element of the model, but where Enterprise Architect draws a message from or to')
      return
    }
    // A component's provided and required interfaces (Enterprise Architect's) are its own: read with it.
    if ((node.local === 'provided' || node.local === 'required') && node.ns === '') return
    const type = xmiTypeOf(node)
    const around = aroundOf(node)
    const aroundMetaclass = around && metaclassOf.get(around)
    let metaclass = type === undefined ? undefined : BOX_METACLASSES[type]
    if (type === 'InstanceSpecification' && tree.byId.get(xmiRef(node, 'classifier') ?? '')?.type === 'Association') metaclass = undefined
    if (type !== undefined && metaclass === undefined && /Action$/.test(type)) metaclass = 'Action'
    if (type === 'Property' && node.local === 'ownedAttribute' && isPart(node, aroundMetaclass)) metaclass = 'Property'
    const call = callOf(node)
    if (call) metaclass = call.metaclass
    if (profileRoot && node === tree.model) metaclass = 'Profile'
    else if (profileRoot && type === 'Stereotype') metaclass = 'Stereotype'
    else if (profileRoot && metaclass !== undefined && metaclass !== 'Package' && MODEL_PROPERTIES.includes(node.local)) {
      notes.add(type!, 'skipped: in a profile')
      return
    }
    if (metaclass !== undefined && (node !== tree.model || profileRoot)) {
      const id = newId(node, `${type}${elements.length + 1}`)
      const port = metaclass === 'Port'
      const vertex = isStateVertex(metaclass)
      // A vertex in a state's region stands in that state, in its region.
      const region = vertex && node.parent && xmiTypeOf(node.parent) === 'Region' && around && node.parent.parent === around ? node.parent.attributes.name : undefined
      const { names, tagged } = stereotyped(node.id ?? '')
      const junction = type === 'Pseudostate' && node.attributes.kind === 'junction'
      if (junction) notes.add('junction', 'read as a choice')
      const box: DiagramElement = defined({
        id,
        kind: 'box' as const,
        name: node.attributes.name ?? '',
        description: describe(node),
        inside: !port && around ? boxOf.get(around)!.id : undefined,
        region,
        attachedTo: port && around ? boxOf.get(around)!.id : undefined,
      })
      // Its UML data once every box is known: a part is no attribute of the box it stands in.
      const known = metaclass
      later.push(() => {
        const uml = umlOf(node, known, tree, boxNodes, {}, [])
        const tidy = tidyUmlElement({ ...uml, ...(junction && { kind: 'choice' }), ...(call && { interaction: call.interaction }), stereotypes: [...(type === 'Device' ? ['device'] : []), ...names], taggedValues: tagged })
        if (tidy) box.uml = tidy
      })
      boxOf.set(node, box)
      metaclassOf.set(node, metaclass)
      elements.push(box)
    } else if (type === 'Constraint' && constrainedRelationship(node) !== undefined && isOcl(node)) {
      // A constraint of a relationship (#42): a constraint on it, its body an invariant of its name.
      const specification = oclOf(node, 'inv')
      const id = newId(node, `constraint${elements.length + 1}`)
      elements.push(defined({ id, kind: 'box' as const, name: node.attributes.name ?? constraintName(specification), shape: 'stickyNote' as const, uml: { metaclass: 'Constraint' as const, specification } }))
      onRelationships.push({ relationship: constrainedRelationship(node)!, constraint: id })
      return
    } else if (type === 'Comment' && shownComment(node)) {
      // A comment a diagram shows (a note of EA, a comment of UMLDI): a note there, stuck on the
      // first box it annotates, else in the box around it.
      const id = newId(node, `comment${elements.length + 1}`)
      const note: DiagramElement = defined({ id, kind: 'box' as const, name: valueText(node, tree) ?? '', shape: 'stickyNote' as const, inside: around ? boxOf.get(around)!.id : undefined })
      later.push(() => {
        const on = xmiRefs(node, 'annotatedElement').map((ref) => tree.byId.get(ref)).map((one) => one && boxOf.get(one)).find((one) => one !== undefined)
        if (!on) return
        note.attachedTo = on.id
        if (on.inside === undefined) delete note.inside
        else note.inside = on.inside
      })
      boxOf.set(node, note)
      elements.push(note)
      return
    } else if (type === 'Comment') {
      const owner = node.local === 'ownedComment' ? node.parent : undefined
      if (!(owner && boxOf.has(owner) && describedBy(owner) === node)) notes.add('comment', owner && boxOf.has(owner) ? 'skipped: a box keeps one comment, as its description' : 'skipped: on no diagram and of no box')
      return
    } else if (type === 'Constraint' && node.local === 'ownedRule' && around && !RELATIONSHIP_METACLASSES[xmiTypeOf(node.parent!) ?? '']) {
      // A constraint of a box: in OCL (UML 10/15, J113) a constraint stuck on it, its body an
      // invariant of its name unless it says its clauses itself; in any other language a note. A
      // rule of an operation (#42) is its precondition, postcondition or body, as the operation
      // names it, of that operation in the class around it.
      const on = boxOf.get(around)!
      const said = node.children.find((child) => child.local === 'specification')
      const body = valueText(said, tree) ?? ''
      const name = node.attributes.name
      const id = newId(node, `constraint${elements.length + 1}`)
      if (isOcl(node)) {
        const owner = node.parent!
        const ofOperation = xmiTypeOf(owner) === 'Operation'
        const role = (['postcondition', 'bodyCondition', 'precondition'] as const).find((one) => xmiRefs(owner, one).includes(node.id ?? ''))
        const kind = !ofOperation ? 'inv' : role === 'postcondition' ? 'post' : role === 'bodyCondition' ? 'body' : 'pre'
        const specification = ofOperation && !parseOcl(body).ok ? `${operationContext(on.name, operation(owner, tree))}\n${oclOf(node, kind)}` : oclOf(node, kind)
        elements.push(defined({ id, kind: 'box' as const, name: name ?? constraintName(specification), shape: 'stickyNote' as const, attachedTo: on.id, inside: on.inside, uml: { metaclass: 'Constraint' as const, specification } }))
        return
      }
      const language = languageOf(node)
      elements.push(defined({ id, kind: 'box' as const, name: name ? `${name}: {${body}}` : `{${body}}`, shape: 'stickyNote' as const, attachedTo: on.id, inside: on.inside }))
      notes.add('constraint', `read as a note: not OCL but ${language}`)
      return
    } else if (type === 'Interaction' && MODEL_PROPERTIES.includes(node.local)) {
      // One a node of an overview calls is read whole below (#42).
      if (!called.has(node)) notes.add('interaction', 'skipped: open a sequence diagram to import it')
      return
    } else if (type !== undefined && STRUCTURED_NODES.includes(type)) {
      notes.add(type, 'read through: Drillgram has no structured node, the nodes in it are read')
    } else if (type === 'Profile') {
      // A profile's stereotypes are read where they are applied; what else it holds is counted.
      for (const one of xmiWalk(node)) {
        const held = one === node ? undefined : xmiTypeOf(one)
        if (held !== undefined && MODEL_PROPERTIES.includes(one.local) && (BOX_METACLASSES[held] !== undefined || /Action$/.test(held))) notes.add(held, 'skipped: in a profile')
      }
      return
    } else if (type !== undefined && MODEL_PROPERTIES.includes(node.local) && !RELATIONSHIP_METACLASSES[type] && !CONTAINERS.includes(type) && !SERVING.test(type) && !(type === 'InstanceSpecification')) {
      notes.add(type, 'skipped: not supported')
      return
    }
    // A stereotype is read where it is applied, unless it is a box of a profile read as the model.
    if (type === 'Stereotype' && !boxOf.has(node)) return
    for (const child of node.children) visit(child)
  }
  visit(tree.model)
  // Every box is known now: once, not once a box.
  const boxNodes: ReadonlySet<XmiElement> = new Set(boxOf.keys())
  for (const fill of later) fill()

  // A package around all is unwrapped: its parts stand on the diagram itself.
  for (;;) {
    const top = elements.filter((one) => one.inside === undefined && one.shape !== 'stickyNote')
    if (top.length !== 1 || top[0]!.uml?.metaclass !== 'Package' || elements.length < 2) break
    const unwrapped = top[0]!.id
    elements.splice(elements.indexOf(top[0]!), 1)
    for (const one of elements) if (one.inside === unwrapped) delete one.inside
    for (const [node, box] of boxOf) if (box.id === unwrapped) boxOf.delete(node)
  }

  // The relationships between two boxes.
  // An id the file gives more than one element refers to the first, as `tree.byId` has it.
  const boxById = new Map<string, DiagramElement>()
  for (const [node, box] of boxOf) if (node.id !== undefined && !boxById.has(node.id)) boxById.set(node.id, box)
  const endBox = (id: string | undefined): DiagramElement | undefined => {
    if (id === undefined) return undefined
    const found = boxById.get(id)
    if (found) return found
    // A pin is its action's.
    const node = tree.byId.get(id)
    return node && /Pin$/.test(xmiTypeOf(node) ?? '') && node.parent ? ownBox(node.parent) : undefined
  }
  /** The box of an element: by its id, which the first that has it goes by, else its own. */
  const ownBox = (node: XmiElement) => (node.id === undefined ? boxOf.get(node) : boxById.get(node.id))
  const ownerOf = (node: XmiElement) => (node.parent ? (ownBox(node.parent) ?? endBox(node.parent.id)) : undefined)
  // A connector's end at a port reached through a part (`partWithPort`, UML 2.5.1 11.8.10; #43): the
  // part's port, a box stuck on the part, made once for each part and port. In UML a part's ports
  // are its type's: the type's port stays on the type.
  const portsOfParts = new Map<string, DiagramElement>()
  const connectorEnd = (end: XmiElement): DiagramElement | undefined => {
    const role = xmiRef(end, 'role')
    const through = xmiRef(end, 'partWithPort')
    if (through === undefined) return endBox(role)
    const part = boxById.get(through)
    const port = tree.byId.get(role ?? '')
    if (!part || !port || xmiTypeOf(port) !== 'Port') return undefined
    const key = `${through} ${role}`
    const made = portsOfParts.get(key)
    if (made) return made
    const { names, tagged } = stereotyped(port.id ?? '')
    const uml = tidyUmlElement({ ...umlOf(port, 'Port', tree, new Set(boxOf.keys()), {}, []), stereotypes: names, taggedValues: tagged })
    const box: DiagramElement = defined({ id: idOf(`${through}.${role}`), kind: 'box' as const, name: port.attributes.name ?? '', description: describe(port), attachedTo: part.id, uml })
    portsOfParts.set(key, box)
    elements.push(box)
    return box
  }
  // The metaclasses a profile read as the model extends: a box each, in the profile, made once.
  const metaclassBoxes = new Map<string, DiagramElement>()
  const metaclassBox = (name: string, profile: DiagramElement) => {
    let box = metaclassBoxes.get(name)
    if (!box) {
      box = { id: idOf.fresh(`metaclass.${name}`), kind: 'box', name, inside: profile.id, uml: { metaclass: 'Metaclass' } }
      metaclassBoxes.set(name, box)
      elements.push(box)
    }
    return box
  }
  const relationships: Relationship[] = []
  const lineOf = new Map<XmiElement, Relationship>()
  for (const node of xmiWalk(tree.model)) {
    const type = xmiTypeOf(node)
    const link = type === 'InstanceSpecification' && tree.byId.get(xmiRef(node, 'classifier') ?? '')?.type === 'Association'
    const metaclass = link ? 'Link' : type === undefined ? undefined : RELATIONSHIP_METACLASSES[type]
    if (metaclass === undefined) continue
    let from: DiagramElement | undefined
    let to: DiagramElement | undefined
    switch (type) {
      case 'Association':
      case 'CommunicationPath': {
        const ends = memberEnds(node, tree)
        if (ends.length > 2) {
          notes.add('association', 'skipped: of more than two ends')
          continue
        }
        ;[from, to] = ends.map((end) => endBox(xmiRef(end, 'type')))
        break
      }
      case 'Generalization':
        ;[from, to] = [ownerOf(node), endBox(xmiRef(node, 'general'))]
        break
      case 'InterfaceRealization':
        ;[from, to] = [ownerOf(node) ?? endBox(xmiRef(node, 'client')), endBox(xmiRef(node, 'contract') ?? xmiRef(node, 'supplier'))]
        break
      case 'Include':
        ;[from, to] = [ownerOf(node), endBox(xmiRef(node, 'addition'))]
        break
      case 'Extend':
        ;[from, to] = [ownerOf(node), endBox(xmiRef(node, 'extendedCase'))]
        break
      case 'Transition':
      case 'ControlFlow':
      case 'ObjectFlow':
        ;[from, to] = [endBox(xmiRef(node, 'source')), endBox(xmiRef(node, 'target'))]
        break
      case 'Connector':
        ;[from, to] = xmiChildren(node, 'end').map(connectorEnd)
        break
      case 'Manifestation':
        ;[from, to] = [ownerOf(node) ?? endBox(xmiRef(node, 'client')), endBox(xmiRef(node, 'utilizedElement') ?? xmiRef(node, 'supplier'))]
        break
      case 'Deployment':
        ;[from, to] = [endBox(xmiRef(node, 'deployedArtifact') ?? xmiRef(node, 'supplier')), ownerOf(node) ?? endBox(xmiRef(node, 'client'))]
        break
      case 'PackageImport':
        ;[from, to] = [ownerOf(node), endBox(xmiRef(node, 'importedPackage'))]
        if (!from || !to) continue
        break
      case 'PackageMerge':
        ;[from, to] = [ownerOf(node), endBox(xmiRef(node, 'mergedPackage'))]
        break
      case 'Extension': {
        // A profile's in a model is read where its stereotypes are applied, as before; one in no profile is counted.
        if (!profileRoot) {
          if (![...ancestors(node)].some((one) => xmiTypeOf(one) === 'Profile')) notes.add(type, 'skipped: not supported')
          continue
        }
        // From the stereotype that owns the end `base_<Metaclass>` to the metaclass it is typed by.
        const base = memberEnds(node, tree).find((end) => end.parent !== node)
        const metaclass = base && (referredName(base, 'type', tree) ?? base.attributes.name?.replace(/^base_/, ''))
        // None for a profile that is a reference to another file's: it is no box.
        const profile = boxOf.get(tree.model)
        ;[from, to] = [base && ownerOf(base), metaclass && profile ? metaclassBox(metaclass, profile) : undefined]
        break
      }
      case 'InstanceSpecification':
        ;[from, to] = xmiChildren(node, 'slot').map((slot) => endBox(xmiRef(slot.children.find((child) => child.local === 'value') ?? slot, 'instance')))
        break
      default:
        ;[from, to] = [ownerOf(node) ?? endBox(xmiRef(node, 'client')), endBox(xmiRef(node, 'supplier'))]
    }
    // Enterprise Architect draws a provided or required interface of a component (read as its
    // `provided` and `required`) as a realization or a usage of it.
    const interfaceOf = tree.byId.get(xmiRef(node, 'supplier') ?? '')
    if (!to && interfaceOf && ['provided', 'required'].includes(interfaceOf.local) && interfaceOf.parent && boxOf.has(interfaceOf.parent)) continue
    if (!from || !to) {
      notes.add(type!, 'skipped: an end is no element read')
      continue
    }
    const uml = tidyUmlConnection(connectionOf(node, tree, metaclass, false))
    const constraints = onRelationships.filter((one) => one.relationship === node.id).map((one) => one.constraint)
    const relationship = defined({ from: from.id, to: to.id, label: NAMELESS.includes(type!) ? undefined : node.attributes.name, uml, constraints: nonEmpty(constraints) }) as Relationship
    lineOf.set(node, relationship)
    relationships.push(relationship)
  }

  // The looks of the file's diagrams (EA's colours): a box's fill and a line's colour, the nearest
  // of ours; what Drillgram has no place for is counted.
  const read = new Set(elements)
  for (const [node, box] of boxOf) {
    const look = node.id === undefined ? undefined : looks.boxes.get(node.id)
    if (!look || !read.has(box)) continue
    const fill = look.fill === undefined ? undefined : nearestFillColour(look.fill)
    if (fill !== undefined) box.fill = fill
    if (look.border !== undefined) notes.add('border colour', 'left out: a box has no colour of its own for its border in Drillgram')
    if (look.text !== undefined) notes.add('text colour', 'left out: a box has no colour of its own for its text in Drillgram')
    if (look.width !== undefined && look.width > 1) notes.add('line width', 'left out: Drillgram draws every line as wide')
  }
  for (const [node, relationship] of lineOf) {
    const look = node.id === undefined ? undefined : looks.lines.get(node.id)
    if (!look) continue
    const colour = look.colour === undefined ? undefined : nearestLineColour(look.colour)
    if (colour !== undefined) relationship.colour = colour
    if (look.width !== undefined && look.width > 1) notes.add('line width', 'left out: Drillgram draws every line as wide')
  }
  for (let n = 0; n < looks.fonts; n++) notes.add('font', 'of a UML style left out: Drillgram draws every text in its own font')

  // The partitions and interruptible regions of activities: frames.
  const frames: DiagramFrame[] = []
  const known = new Set(elements.map((one) => one.id))
  for (const node of xmiWalk(tree.model)) {
    const type = xmiTypeOf(node)
    if (type !== 'ActivityPartition' && type !== 'InterruptibleActivityRegion') continue
    const style = type === 'ActivityPartition' ? 'umlPartition' : 'umlInterruptibleRegion'
    const parent = node.parent && xmiTypeOf(node.parent) === 'ActivityPartition' ? idOf(node.parent.id ?? '') : undefined
    const members = xmiRefs(node, 'node').map((id) => endBox(id)?.id).filter((id): id is string => id !== undefined && known.has(id))
    if (isGroupStyle(style)) frames.push(defined({ id: idOf(node.id ?? `frame${frames.length + 1}`), name: node.attributes.name ?? '', style, parent, members }))
  }

  // Those on the diagram, and those inside another box (the editor puts each on the view inside its box).
  const places: XmiPlaces = tableOf({})
  const inside: XmiPlaces = tableOf({})
  for (const [id, at] of Object.entries(layout.places)) {
    const box = boxById.get(id)
    if (box) (box.inside === undefined ? places : inside)[box.id] = at
  }
  const laidOut = Object.keys(places).length + Object.keys(inside).length > 0
  // A file of an interaction and nothing else is that interaction, wherever it is imported (#42):
  // the editor brings it into a sequence diagram of its own, a timing diagram when it is one.
  if (elements.length === 0 && relationships.length === 0 && [...xmiWalk(tree.model)].some((one) => xmiTypeOf(one) === 'Interaction')) return readForeign(tree, true, true)
  // The interactions the nodes of an overview call, whole (#42).
  const referred: Record<string, ReferredInteraction> = tableOf({})
  for (const interaction of called) {
    const read = readXmiInteraction(interaction, tree, { own: false, idOf })
    referred[idOf(interaction.id!)] = { name: interaction.attributes.name ?? '', boxes: read.boxes, interaction: read.interaction }
    interactionNotes(notes, read)
  }
  const diagram: Diagram = defined({
    level: 'context' as const,
    title: tree.model.attributes.name,
    notation: notationOf(elements),
    elements,
    relationships,
    frames: nonEmpty(frames),
    referred: Object.keys(referred).length > 0 ? referred : undefined,
  })
  validated(diagram)
  return {
    diagram,
    places,
    ...(Object.keys(inside).length > 0 && { inside }),
    report: { flavour: flavourOf(tree), elements: elements.length, relationships: relationships.length, layout: laidOut ? layout.kind : 'none', notes: notes.list },
  }
}

/**
 * Whether another tool's interaction is a timing diagram's (UML 2.5.1, 17.12; #42): its lifelines
 * have state invariants, or a diagram of the kind `timing` shows it (UMLDI).
 */
function isTimingInteraction(interaction: XmiElement, tree: XmiTree): boolean {
  if ([...xmiWalk(interaction)].some((one) => xmiTypeOf(one) === 'StateInvariant')) return true
  return [...xmiWalk(tree.root)].some((one) => /UMLDI/i.test(one.ns) && one.local === 'UMLInteractionDiagram' && one.attributes.kind === 'timing' && xmiRef(one, 'modelElement') === interaction.id)
}

/** The notation the boxes ask for: a state machine's or an activity's when they are all of one, else a class diagram's. */
function notationOf(elements: readonly DiagramElement[]): ViewNotation | undefined {
  const uml = elements.flatMap((one) => (one.uml ? [one.uml.metaclass] : []))
  if (uml.length === 0) return undefined
  if (uml.every(isStateVertex)) return 'umlState'
  // An activity whose nodes call interactions is an interaction overview (J116, #42).
  if (uml.some(isInteractionNode) && uml.every((one) => isActivityNode(one) || isInteractionNode(one))) return 'umlInteractionOverview'
  if (uml.every(isActivityNode)) return 'umlActivity'
  const notation = 'umlClass'
  return isViewNotation(notation) ? notation : undefined
}

/**
 * Reads XMI: Drillgram's own file without loss, any other as far as it goes, with a report and the
 * file's layout. `interaction`: read the file's first interaction, for a sequence diagram.
 * Throws `DiagramFormatError` on what is no XMI of a UML model.
 */
export function readXmiDiagram(text: string, options: { interaction?: boolean } = {}): XmiRead {
  const tree = treeOf(text)
  if (kept(tree.model)?.attributes.version !== undefined) return readOwn(tree)
  return readForeign(tree, options.interaction === true)
}

/** The context of an operation's rule as OCL writes it: `context Account::withdraw(amount : Integer) : Integer`. */
function operationContext(classifier: string, operation: UmlOperation): string {
  const parameters = (operation.parameters ?? []).map((one) => (one.type === undefined ? one.name : `${one.name} : ${one.type}`)).join(', ')
  return `context ${classifier}::${operation.name}(${parameters})${operation.returnType === undefined ? '' : ` : ${operation.returnType}`}`
}
