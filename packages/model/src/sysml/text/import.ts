import { parseSysml } from './document'
import { isSysmlLayoutPackage, readSysmlDrawing, readSysmlLayout, SYSML_NO_SHAPE } from './layout'
import { INTERCONNECTION_BOXES, isJunctionStatement, junctionEnds, junctionFlows, junctionLines, readInterconnection } from './importInterconnection'
import { SYSML_BEHAVIOUR_BOXES, SysmlBehaviourReader } from './importBehaviour'
import { isRequirementRow, REQUIREMENT_BOXES, requirementData, requirementIsBox, requirementLines } from './importRequirements'
import { readAllocation } from './importAllocation'
import { isExposingSubview, isSysmlViewElement, readSysmlView } from './importViews'
import { withContext } from './filterContext'
import { sysmlLeftOut } from './leftOut'
import type { SysmlLostName } from './leftOut'
import { CASE_BOXES, caseBoxMetaclass, caseData, caseIsBox, caseObjective, includeLine, isCaseRow, messageOrderPairs, messageSuccession, sysmlMessage } from './importCases'
import type { SysmlTextMessage } from './importCases'
import { SYSML_KEYWORD, sysmlShape, tidySysmlElement, tidySysmlFeature } from '../model'
import { ELEMENT_KINDS, isBoxShape, isFillColour, isLineColour, isLineStyle } from '../../diagram/model'
import { isViewNotation } from '../../uml/model'
import { MESSAGE_KINDS } from '../../uml/interaction'
import { sysmlMessageOrder } from '../sequence'
import type { MessageKind } from '../../uml/interaction'
import type { SysmlDrawing } from './layout'
import type { SysmlTextDocument, SysmlTextElement, SysmlTextReference } from './document'
import type { SysmlConnectionMetaclass, SysmlElement, SysmlFeature, SysmlMetaclass, SysmlSource } from '../model'
import type { Diagram, DiagramElement, ElementKind, ReferredInteraction, Relationship } from '../../diagram/model'
import type { C4Level } from '../../index'

// A SysML v2 text read into boxes and lines (SysML 2/10), for the import. What the general view
// draws (SysML 1/10) becomes boxes with `sysml` data, nested in their owners, and lines between
// them; everything else is kept as its text, untouched, on its owner (`SysmlElement.unmapped`), or
// at the top of the file on the source (`SysmlSource.unmapped`). The text itself goes along whole
// (`Diagram.sysmlSource`), and each box says where in it it was read from (`SysmlElement.origin`):
// the export (SysML 3/10) writes an unedited file back byte for byte and edits only what changed.
//
// - A package, and a part, port, attribute or item, each a definition or a usage, is a box. A
//   package is a folder, the rest are drawn the SysML way.
// - An attribute owned by a box that lists attributes is a row of its compartment when a row says
//   all of its header but its value: its own name, at most one type, a multiplicity, a direction,
//   a short name, and no members. Else it is a box of its own, inside its owner. A port is a box on
//   its owner's border, as one drawn in the editor (J140).
// - The first `doc` of a box is its doc; another one is kept text.
// - A definition's `:>` that names a box of the file is a specialization; a usage's `:>` a
//   subsetting, its `:>>` a redefinition. A usage's type is said on its card (`type`), not drawn.
//   A dependency between boxes is a line from each client to each supplier, named as it is; one
//   with an end that is no box is kept text.
// - Names that are not in the file (the standard library's) stay as written, and draw no line.
// - The layout annotation (SysML 3/10, `DiagramLayouts`) is no box and no kept text: its places
//   come back as `places`. A view inside a box is named by that box's qualified name; the view the
//   file's top-level boxes stand on by any other name (its title).
// - The rest of that package says what the export's diagram drew beyond SysML (SysML 3/10): a
//   box's id and C4 kind, that it is no SysML element (a C4 person written as a part), the frame of
//   a C4 boundary and the box around it (J96), a dependency that is a plain line, the diagram's level
//   and notation, the colour, shape and icons of a box and the colour and line of a line, and which
//   ports are rows of the compartment "ports" (each a port of its owner that a row says all of).

/** The id the source of a read text has, until the import gives it one of the workspace's. */
export const SYSML_SOURCE_ID = 's1'

const BOXES: Readonly<Record<string, SysmlMetaclass>> = {
  Package: 'Package',
  LibraryPackage: 'Package',
  PartDefinition: 'PartDefinition',
  PortDefinition: 'PortDefinition',
  AttributeDefinition: 'AttributeDefinition',
  ItemDefinition: 'ItemDefinition',
  PartUsage: 'PartUsage',
  PortUsage: 'PortUsage',
  AttributeUsage: 'AttributeUsage',
  ItemUsage: 'ItemUsage',
  ...INTERCONNECTION_BOXES,
  // Behaviour (SysML 6/10): importBehaviour.ts.
  ...SYSML_BEHAVIOUR_BOXES,
  // Requirements (SysML 5/10): importRequirements.ts.
  ...REQUIREMENT_BOXES,
  ...CASE_BOXES,
}


/** Where the layout annotation places a box, on the view inside its owner. */
export interface SysmlReadPlace {
  x: number
  y: number
  width: number
  height: number
}

export interface SysmlRead {
  /** The boxes and lines, `sysmlGeneral`, with the text and what stands at its top (`sysmlSource`). */
  diagram: Diagram
  /** By the ids of the diagram's elements: where the text's layout annotation places them. */
  places: Record<string, SysmlReadPlace>
  /** How many members were kept as text, on boxes and at the top. */
  kept: number
  /**
   * The lines of headers left out because their name finds nothing, though the text has a box so
   * named, in words: a line for each of the first few, then how many more. A name that may come from
   * outside the text (the standard library's) is not told (`leftOut.ts`).
   */
  leftOut: string[]
}

/** Reads a SysML v2 text for the import. Throws `SysmlSyntaxError`, with the line and the column, where it does not read: then nothing is read. */
export function readSysmlDiagram(text: string, options: SysmlReadOptions = {}): SysmlRead {
  return readSysmlDocument(parseSysml(text), options.context).read
}

/** How a text is read: with the other SysML texts of the workspace (#103), where its views' filters find names too. */
export interface SysmlReadOptions {
  context?: readonly string[]
}

/**
 * What the import reads of a parsed text, and where in the text each box is: its path of member
 * indexes, also for a box with no SysML data. Its views' filters find names in the texts of
 * `context` too (`withContext`).
 */
export function readSysmlDocument(document: SysmlTextDocument, context?: readonly string[]): { read: SysmlRead; paths: Map<string, number[]>; title?: string } {
  return new Reading(document, withContext(document, context)).read()
}

/** Whether a row of a compartment says all of an element's header but its value. */
function isRow(element: SysmlTextElement): boolean {
  const { modifiers } = element
  return (
    element.name !== undefined &&
    element.members.length === 0 &&
    element.references.length <= 1 &&
    element.references.every((reference) => reference.role === 'typing' && (element.metaclass === 'PortUsage' || !reference.conjugated)) &&
    element.visibility === undefined &&
    element.membership === undefined &&
    !element.afterThen &&
    !(modifiers.isAbstract || modifiers.isVariation || modifiers.isIndividual || modifiers.isDerived || modifiers.isConstant || modifiers.isReference || modifiers.isEnd) &&
    !(modifiers.isOrdered || modifiers.isNonunique || modifiers.portion !== undefined)
  )
}

class Reading {
  private readonly ids = new Map<SysmlTextElement, string>()
  private readonly elements: DiagramElement[] = []
  private readonly relationships: Relationship[] = []
  private readonly kept: string[] = []
  private keptCount = 0
  /** The headers' names that found nothing. */
  private readonly lost: SysmlLostName[] = []
  /** The names of the boxes read so far, their owners' first. */
  private readonly called = new Map<SysmlTextElement, string[]>()
  private readonly paths = new Map<string, number[]>()
  /** The messages of each owner's sequence (SysML 7/10), in the order of the text; undefined: the top of the file. */
  private readonly sequences = new Map<SysmlTextElement | undefined, SysmlTextMessage[]>()
  /** The successions between messages (SysML 7/10): each the message before and the message after. */
  private readonly successions: { first: SysmlTextElement; then: SysmlTextElement }[] = []
  private made = 0
  private readonly behaviour: SysmlBehaviourReader
  /** What the package at the end of the text says beyond SysML. */
  private readonly drawing: SysmlDrawing
  /** The ports it lists as rows of the compartment "ports", by their qualified names. */
  private readonly portRows: Set<string>
  /** The junctions of n-ary connections (SysML 4/10): boxes, each with a line to each of its ends. */
  private readonly junctions = new Set<SysmlTextElement>()
  /** The parameters of actions and states it lists as rows of the compartment "parameters" (SysML 6/10), by their qualified names. */
  private readonly parameterRows: Set<string>
  /** SysML v2's views (SysML 8/10), with where each is in the text. */
  private readonly views: { element: SysmlTextElement; path: number[]; within?: number }[] = []

  constructor(
    private readonly document: SysmlTextDocument,
    /** The text read with the other texts of the workspace, for its views' filters (#103). */
    private readonly context: SysmlTextDocument = document,
  ) {
    this.drawing = readSysmlDrawing(document)
    this.portRows = new Set((this.drawing.rows ?? []).filter((row) => row.compartment === 'ports').map((row) => row.element))
    this.parameterRows = new Set((this.drawing.rows ?? []).filter((row) => row.compartment === 'parameters').map((row) => row.element))
    this.behaviour = new SysmlBehaviourReader({
      document,
      idOf: (element) => this.ids.get(element),
      addBox: (box) => this.elements.push(box),
      newId: () => `e${this.ids.size + ++this.made}`,
      isRow,
      feature: (element) => this.feature(element),
      isParameterRow: (element) => element.qualifiedName !== undefined && this.parameterRows.has(element.qualifiedName),
    })
  }

  /** What an element is as a box, its metaclass; undefined for no box. */
  private metaclassOf(element: SysmlTextElement, owner: SysmlTextElement | undefined): SysmlMetaclass | undefined {
    // The junction of an n-ary connection (SysML 4/10), a usage of the connection's metaclass.
    if (this.junctions.has(element)) return element.metaclass as SysmlMetaclass
    const behaviour = this.behaviour.metaclass(element, owner)
    // An actor by its membership too (SysML 7/10).
    return behaviour === null ? undefined : (behaviour ?? caseBoxMetaclass(element) ?? BOXES[element.metaclass])
  }

  read(): { read: SysmlRead; paths: Map<string, number[]>; title?: string } {
    const top = this.document.elements.filter((element) => !isSysmlLayoutPackage(element))
    // The boxes first, all of them: a line may run to a box later in the file.
    this.findBoxes(top, undefined)
    this.findJunctions(top)
    this.walk(top, undefined, [])
    const source: SysmlSource = { id: SYSML_SOURCE_ID, text: this.document.text, ...(this.kept.length > 0 && { unmapped: this.kept }) }
    this.keptCount += this.kept.length
    const diagram: Diagram = { level: 'context', notation: 'sysmlGeneral', elements: this.elements, relationships: this.relationships, sysmlSource: source }
    const places = this.places()
    const drawing = this.drawing
    const named = new Map<string, string>()
    for (const [element, id] of this.ids) if (element.qualifiedName !== undefined && !named.has(element.qualifiedName)) named.set(element.qualifiedName, id)
    // An action's start and done by their names in the layout (`Drive::start`), for the rows of their lines' styles.
    for (const [name, id] of this.ends()) if (!named.has(name)) named.set(name, id)
    const ids = drawn(diagram, drawing, named)
    const boxes = new Set(diagram.elements.map((element) => element.id))
    const layout = readSysmlLayout(this.document)
    const idOf = (element: SysmlTextElement) => {
      const id = this.ids.get(element)
      return id === undefined || !boxes.has(ids(id)) ? undefined : ids(id)
    }
    const views = this.views.map(({ element, path, within }) => ({ ...readSysmlView(this.document, element, path, SYSML_SOURCE_ID, idOf, layout, this.context), ...(within !== undefined && { within }) }))
    if (views.length > 0) diagram.sysmlViews = views
    // The view the top of the file stands on: the layout's view whose name is no element's.
    const qualified = new Set(this.document.all().flatMap((element) => (element.qualifiedName === undefined ? [] : [element.qualifiedName])))
    const title = drawing.views.find((view) => !qualified.has(view.view))?.view
    const referred = this.referred(diagram, ids)
    if (referred !== undefined) diagram.referred = referred
    return {
      read: { diagram, places: Object.fromEntries(Object.entries(places).flatMap(([id, place]) => (boxes.has(ids(id)) ? [[ids(id), place]] : []))), kept: this.keptCount, leftOut: sysmlLeftOut(this.document, this.lost, this.ids.keys()) },
      paths: new Map([...this.paths].map(([id, path]) => [ids(id), path])),
      ...(title !== undefined && title !== '' && { title }),
    }
  }

  /** Which elements are boxes, and their ids. */
  private findBoxes(members: SysmlTextElement[], owner: SysmlTextElement | undefined): void {
    for (const member of members) {
      if (!this.isBox(member, owner)) continue
      this.ids.set(member, `e${this.ids.size + 1}`)
      this.findBoxes(member.members, member)
    }
  }

  /**
   * The n-ary connections whose ends are all boxes (SysML 4/10), at the top or in a box: each a box,
   * its junction, once every other box is known, since an end may name a box later in the file.
   */
  private findJunctions(top: SysmlTextElement[]): void {
    const walk = (members: SysmlTextElement[]) => {
      for (const member of members) {
        if (this.ids.has(member)) walk(member.members)
        else if (isJunctionStatement(member) && junctionEnds(member, this.document, (one) => this.ids.get(one)) !== undefined) this.junctions.add(member)
      }
    }
    walk(top)
    for (const junction of this.junctions) this.ids.set(junction, `e${this.ids.size + 1}`)
  }

  private isBox(element: SysmlTextElement, owner: SysmlTextElement | undefined): boolean {
    const metaclass = this.metaclassOf(element, owner)
    if (metaclass === undefined || !requirementIsBox(element) || !caseIsBox(element)) return false
    if (owner !== undefined && this.isPortRow(element, owner)) return false
    if (element.metaclass !== 'AttributeUsage' || owner === undefined) return true
    return !(this.listsAttributes(owner) && isRow(element))
  }

  private listsAttributes(owner: SysmlTextElement): boolean {
    const metaclass = this.metaclassOf(owner, owner.owner)
    return metaclass !== undefined && tidySysmlElement({ metaclass, attributes: [{ name: 'a' }] })?.attributes !== undefined
  }

  /** A port that the package at the end lists as a row of its owner's compartment "ports", and that a row says all of. */
  private isPortRow(element: SysmlTextElement, owner: SysmlTextElement): boolean {
    if (element.metaclass !== 'PortUsage' || element.qualifiedName === undefined || !this.portRows.has(element.qualifiedName) || !isRow(element)) return false
    const metaclass = BOXES[owner.metaclass]
    return metaclass !== undefined && tidySysmlElement({ metaclass, ports: [{ name: 'a' }] })?.ports !== undefined
  }

  /** The members of an owner (undefined: the top of the file), each a box, a row, a doc, a line or kept text. */
  private walk(members: SysmlTextElement[], owner: SysmlTextElement | undefined, path: number[]): string[] {
    const kept: string[] = []
    const keep = (element: SysmlTextElement) => (owner === undefined ? this.kept : kept).push(element.text)
    const all = owner === undefined ? this.document.elements : owner.members
    for (const member of members) {
      const at = [...path, all.indexOf(member)]
      if (this.ids.has(member)) this.box(member, owner, at)
      else if (isSysmlViewElement(member)) this.view(member, at, undefined)
      else if (this.requirementLines(member, owner)) continue
      else if (owner !== undefined && isRequirementRow(member, owner)) continue
      else if (this.caseMember(member, owner)) continue
      else if (member.metaclass === 'Dependency' && this.dependency(member)) continue
      else if (this.interconnection(member)) continue
      else if (owner !== undefined && member.metaclass === 'Documentation' && this.isFirstDoc(member, owner)) continue
      else if (owner !== undefined && member.metaclass === 'AttributeUsage' && this.listsAttributes(owner) && isRow(member)) continue
      else if (owner !== undefined && this.isPortRow(member, owner)) continue
      else if (this.behaviour.consumes(member, owner, this.relationships)) continue
      else if (this.allocation(member)) continue
      else keep(member)
    }
    return kept
  }

  /** A view, and the views inside it: each a view of its own, noting the one it stands in; an unnamed one that only exposes is a part of it. */
  private view(element: SysmlTextElement, path: number[], within: number | undefined): void {
    const at = this.views.length
    this.views.push({ element, path, ...(within !== undefined && { within }) })
    element.members.forEach((member, index) => {
      if (isSysmlViewElement(member) && !isExposingSubview(member)) this.view(member, [...path, index], at)
    })
  }

  private isFirstDoc(element: SysmlTextElement, owner: SysmlTextElement): boolean {
    return owner.members.find((member) => member.metaclass === 'Documentation') === element
  }

  private box(element: SysmlTextElement, owner: SysmlTextElement | undefined, path: number[]): void {
    const id = this.ids.get(element)!
    this.paths.set(id, path)
    const metaclass = this.metaclassOf(element, owner)!
    const at = this.elements.length
    // Its place first, so that the boxes come in the order of the text, an owner before its members.
    this.elements.push(undefined as unknown as DiagramElement)
    const name = element.name ?? element.effectiveName ?? element.shortName ?? SYSML_KEYWORD[metaclass]
    this.called.set(element, [...(owner === undefined ? [] : (this.called.get(owner) ?? [])), name])
    this.lines(element)
    if (this.junctions.has(element)) this.relationships.push(...junctionLines(id, junctionEnds(element, this.document, (one) => this.ids.get(one))!))
    this.behaviour.headerLine(element, owner, this.relationships)
    // A junction's body is the flows it carries (SysML 4/10), nothing else.
    const unmapped = this.junctions.has(element) ? [] : this.walk(element.members, element, path)
    this.keptCount += unmapped.length
    const typing = element.references.find((reference) => reference.role === 'typing')
    const doc = element.members.find((member) => member.metaclass === 'Documentation')?.annotation?.body
    const rows = element.members.filter((member) => member.metaclass === 'AttributeUsage' && !this.ids.has(member))
    const ports = element.members.filter((member) => this.isPortRow(member, element))
    const sysml = tidySysmlElement({
      metaclass,
      isAbstract: element.modifiers.isAbstract || undefined,
      shortName: element.shortName,
      type: typing?.text,
      isConjugated: typing?.conjugated || undefined,
      multiplicity: element.multiplicity?.text,
      direction: element.modifiers.direction,
      doc,
      attributes: rows.map((row) => this.feature(row)),
      ports: ports.map((row) => this.feature(row)),
      ...this.behaviour.parts(element, metaclass),
      ...requirementData(element, this.document.text),
      ...caseData(element, this.boxOf, this.document.text),
      ...(this.junctions.has(element) && { flows: junctionFlows(element) }),
      origin: { source: SYSML_SOURCE_ID, path, ...(element.qualifiedName !== undefined && { qualifiedName: element.qualifiedName }) },
      unmapped,
    }) as SysmlElement
    const shape = sysmlShape(sysml)
    const ownerId = owner === undefined ? undefined : this.ids.get(owner)
    this.elements[at] = {
      id,
      kind: 'box',
      name,
      ...(shape !== undefined && { shape }),
      ...(ownerId !== undefined && { inside: ownerId }),
      sysml,
    }
  }

  /** A row of a compartment, as SysML writes it. */
  private feature(element: SysmlTextElement): SysmlFeature {
    const typing = element.references.find((reference) => reference.role === 'typing')
    return tidySysmlFeature({
      name: element.name,
      shortName: element.shortName,
      type: typing?.text,
      isConjugated: typing?.conjugated || undefined,
      multiplicity: element.multiplicity?.text,
      direction: element.modifiers.direction,
    })!
  }

  /** The lines a box's header draws: what it specializes, subsets and redefines, where that is a box. */
  private lines(element: SysmlTextElement): void {
    const isDefinition = element.category === 'definition'
    for (const reference of element.references) {
      const metaclass: SysmlConnectionMetaclass | undefined =
        reference.role === 'specialization'
          ? isDefinition
            ? 'Specialization'
            : 'Subsetting'
          : reference.role === 'subsetting'
            ? 'Subsetting'
            : reference.role === 'redefinition'
              ? 'Redefinition'
              : undefined
      if (metaclass === undefined) continue
      const target = this.document.resolve(reference)
      const to = target === undefined ? undefined : this.ids.get(target)
      if (to !== undefined) this.relationships.push({ from: this.ids.get(element)!, to, sysml: { metaclass } })
      else if (target === undefined) this.lost.push({ reference, on: this.called.get(element)! })
    }
  }

  /** A connection, an interface, a binding or a flow between boxes (SysML 4/10): a line. False, and no line, where the text says more than a line keeps. */
  private interconnection(element: SysmlTextElement): boolean {
    const line = readInterconnection(element, this.document, (one) => this.ids.get(one))
    if (line !== undefined) this.relationships.push(line)
    return line !== undefined
  }

  /** A statement of requirements (SysML 5/10): a satisfy, a verify, a derivation or a refinement, read as lines where all its ends are boxes. */
  private requirementLines(element: SysmlTextElement, owner: SysmlTextElement | undefined): boolean {
    const read = requirementLines(element, owner === undefined ? undefined : this.ids.get(owner), (reference) => {
      const target = this.document.resolve(reference)
      return target === undefined ? undefined : this.ids.get(target)
    })
    if (read === undefined) return false
    for (const line of read) this.relationships.push({ from: line!.from, to: line!.to, ...(line!.label !== undefined && { label: line!.label }), sysml: { metaclass: line!.metaclass, ...(line!.multiplicity !== undefined && { multiplicity: line!.multiplicity }) } })
    return true
  }

  /** An allocation between boxes, with those nested in it, or an allocation def between two (SysML 8/10): lines. False, and no line, where it says more than lines keep. */
  private allocation(element: SysmlTextElement): boolean {
    const lines = readAllocation(element, this.document, (one) => this.ids.get(one))
    if (lines !== undefined) this.relationships.push(...lines)
    return lines !== undefined
  }

  /** The box a name of the text points to, by its id; undefined when it is no box. */
  private readonly boxOf = (reference: SysmlTextReference): string | undefined => {
    const target = this.document.resolve(reference)
    return target === undefined ? undefined : this.ids.get(target)
  }

  /**
   * A member of cases or sequences (SysML 7/10): a case's subject or objective (its verifies are
   * lines from the case), an include (a line), a message (of its owner's sequence). False when it
   * is none of them, and is kept as text.
   */
  private caseMember(element: SysmlTextElement, owner: SysmlTextElement | undefined): boolean {
    const ownerId = owner === undefined ? undefined : this.ids.get(owner)
    if (owner !== undefined && isCaseRow(element, owner, this.boxOf)) {
      for (const to of caseObjective(element, owner, this.boxOf)?.verifies ?? []) this.relationships.push({ from: ownerId!, to: to!, sysml: { metaclass: 'Verify' } })
      return true
    }
    const include = includeLine(element, ownerId, this.boxOf)
    if (include) {
      this.relationships.push({ from: include.from, to: include.to, ...(include.label !== undefined && { label: include.label }), sysml: { metaclass: 'Include' } })
      return true
    }
    const resolve = (reference: SysmlTextReference) => this.document.resolve(reference)
    const isBox = (one: SysmlTextElement) => this.ids.has(one)
    const succession = messageSuccession(element, resolve, (one) => sysmlMessage(one, resolve, isBox, this.document.elements) !== undefined)
    if (succession !== undefined) {
      this.successions.push(succession)
      return true
    }
    const message = sysmlMessage(element, resolve, isBox, this.document.elements)
    if (message === undefined) return false
    this.sequences.set(owner, [...(this.sequences.get(owner) ?? []), message])
    return true
  }

  /** The sequences read, as interactions the diagram names (SysML 7/10): one for each owner of messages, its lifelines in the order of the text. */
  private referred(diagram: Diagram, ids: (id: string) => string): Record<string, ReferredInteraction> | undefined {
    if (this.sequences.size === 0) return undefined
    const referred: Record<string, ReferredInteraction> = {}
    for (const [owner, written] of this.sequences) {
      // In the order the successions between them give, else the text's.
      const index = new Set(written.map((message) => message.element))
      const messages = sysmlMessageOrder(written, messageOrderPairs(written, this.successions))
      const follows = (message: SysmlTextMessage) => this.successions.filter(({ first, then }) => then === message.element && index.has(first)).map(({ first }) => first.name!)
      // In the order of the text, a lifeline nested in another (#103) after it.
      const lifelines = [...new Set(messages.flatMap((message) => [message.from, message.to]))].sort((a, b) => a.span.start - b.span.start)
      const idOf = (element: SysmlTextElement) => ids(this.ids.get(element)!)
      const boxes = lifelines.map((lifeline) => diagram.elements.find((element) => element.id === idOf(lifeline))!)
      const ownerId = owner === undefined ? undefined : ids(this.ids.get(owner)!)
      referred[`i${Object.keys(referred).length + 1}`] = {
        name: owner?.name ?? owner?.effectiveName ?? 'Sequence',
        notation: 'sysmlSequence',
        ...(ownerId !== undefined && { owner: ownerId }),
        boxes: boxes.map((box) => ({ id: box.id, kind: box.kind, name: box.name })),
        interaction: {
          lifelines: boxes.map((box) => ({ object: box.id })),
          fragments: messages.map((message, at) => {
            const sysml = { ...message.events, ...(follows(message).length > 0 && { follows: follows(message) }) }
            return { id: `m${at + 1}`, kind: this.messageKind(owner, at + 1), from: idOf(message.from), to: idOf(message.to), text: message.text, ...(Object.keys(sysml).length > 0 && { sysml }) }
          }),
        },
      }
    }
    return referred
  }

  /** The kind of a message, by its owner and its place there: the one the package at the end says, else asynchronous, as SysML's message is. */
  private messageKind(owner: SysmlTextElement | undefined, at: number): MessageKind {
    const sequence = owner === undefined ? '' : owner.qualifiedName
    const kind = (this.drawing.messages ?? []).find((row) => row.sequence === sequence && row.place === at)?.kind
    return (MESSAGE_KINDS as readonly string[]).includes(kind ?? '') ? (kind as MessageKind) : 'async'
  }

  /** A dependency between boxes: a line from each client to each supplier. False, and no line, when an end is no box. */
  private dependency(element: SysmlTextElement): boolean {
    const ends = (role: 'client' | 'supplier') =>
      element.references.filter((reference) => reference.role === role).map((reference) => {
        const target = this.document.resolve(reference)
        return target === undefined ? undefined : this.ids.get(target)
      })
    const [clients, suppliers] = [ends('client'), ends('supplier')]
    if (clients.length === 0 || suppliers.length === 0 || [...clients, ...suppliers].some((id) => id === undefined)) return false
    for (const from of clients) {
      for (const to of suppliers) {
        this.relationships.push({ from: from!, to: to!, ...(element.name !== undefined && { label: element.name }), sysml: { metaclass: 'Dependency' } })
      }
    }
    return true
  }

  /** The places of the layout annotation, by the ids of the boxes. */
  private places(): Record<string, SysmlReadPlace> {
    const layout = readSysmlLayout(this.document)
    if (layout.length === 0) return {}
    const named = new Set(this.document.all().flatMap((element) => (element.qualifiedName === undefined ? [] : [element.qualifiedName])))
    const places: Record<string, SysmlReadPlace> = {}
    for (const [element, id] of this.ids) {
      if (element.qualifiedName === undefined) continue
      const owner = element.owner?.qualifiedName
      const view = layout.find((one) => (element.owner === undefined ? !named.has(one.view) : one.view === owner) && one.boxes.some((box) => box.element === element.qualifiedName))
      const box = view?.boxes.find((one) => one.element === element.qualifiedName)
      if (box !== undefined) places[id] = { x: box.x, y: box.y, width: box.width, height: box.height }
    }
    for (const [name, id, owner] of this.ends()) {
      const place = layout.find((one) => one.view === owner)?.boxes.find((one) => one.element === name)
      if (place !== undefined) places[id] = { x: place.x, y: place.y, width: place.width, height: place.height }
    }
    return places
  }

  /**
   * The boxes of no qualified name in the text, named after their owner (SysML 6/10): an action's
   * start and done (`Drive::start`, the first of each), and a box of no name of its own by the name
   * the import gives it (`decide;` is `CheckFuel::decide`), a second of that name in the owner
   * numbered (`CheckFuel::decide2`), past the names an element there has. Each its name, its id and
   * its owner's name.
   */
  private ends(): [string, string, string][] {
    const owners = new Map([...this.ids].map(([element, id]) => [id, element]))
    const qualified = new Set([...this.ids.keys()].flatMap((element) => (element.qualifiedName === undefined ? [] : [element.qualifiedName])))
    const found = new Map<string, [string, string, string]>()
    for (const box of this.elements) {
      const metaclass = box.sysml?.metaclass
      const owner = box.inside === undefined ? undefined : owners.get(box.inside)
      if (owner?.qualifiedName === undefined) continue
      const own = owners.get(box.id)
      const last = metaclass === 'StartNode' || metaclass === 'DoneNode' ? (metaclass === 'StartNode' ? 'start' : 'done') : own !== undefined && own.qualifiedName === undefined ? box.name : undefined
      if (last === undefined) continue
      const base = `${owner.qualifiedName}::${last}`
      if (metaclass === 'StartNode' || metaclass === 'DoneNode') {
        if (!found.has(base) && !qualified.has(base)) found.set(base, [base, box.id, owner.qualifiedName])
        continue
      }
      let name = base
      for (let at = 2; found.has(name) || qualified.has(name); at++) name = `${base}${at}`
      found.set(name, [name, box.id, owner.qualifiedName])
    }
    return [...found.values()]
  }
}

const C4_LEVELS: readonly C4Level[] = ['context', 'container', 'component', 'code', 'deployment']

/**
 * What the package at the end of the text says beyond SysML, put on what was read: each box of a
 * row its id and what C4 says of it, without SysML data where it has none; the frame of a boundary
 * out of the elements; a plain line without SysML data; the diagram's level and notation. Gives
 * the id each read box has now. The ids the reading gave that a row takes are given anew.
 */
function drawn(diagram: Diagram, drawing: SysmlDrawing, named: Map<string, string>): (id: string) => string {
  const renamed = new Map<string, string>()
  const rows = (drawing.boxes ?? []).filter((row) => named.has(row.element) && /^[A-Za-z_][A-Za-z0-9_]*$/.test(row.id))
  const rowIds = new Set<string>()
  for (const row of rows) {
    const id = named.get(row.element)!
    if (renamed.has(id) || rowIds.has(row.id)) continue
    renamed.set(id, row.id)
    rowIds.add(row.id)
  }
  const taken = new Set([...diagram.elements.map((element) => element.id), ...rowIds])
  let next = diagram.elements.length + 1
  for (const element of diagram.elements) {
    if (renamed.has(element.id) || !rowIds.has(element.id)) continue
    while (taken.has(`e${next}`)) next++
    renamed.set(element.id, `e${next}`)
    taken.add(`e${next}`)
  }
  const ids = (id: string) => renamed.get(id) ?? id
  if (renamed.size > 0) {
    for (const element of diagram.elements) {
      element.id = ids(element.id)
      if (element.inside !== undefined) element.inside = ids(element.inside)
      if (element.attachedTo !== undefined) element.attachedTo = ids(element.attachedTo)
    }
    for (const line of diagram.relationships) {
      line.from = ids(line.from)
      line.to = ids(line.to)
    }
  }
  const byId = new Map(diagram.elements.map((element) => [element.id, element]))
  let enclosing: DiagramElement | undefined
  for (const row of rows) {
    const element = byId.get(ids(named.get(row.element)!))
    if (element === undefined || element.id !== row.id) continue
    if ((ELEMENT_KINDS as readonly string[]).includes(row.kind)) element.kind = row.kind as ElementKind
    if (row.description !== undefined) element.description = row.description
    if (row.technology !== undefined) element.technology = row.technology
    if (row.external) element.external = true
    if (row.instances !== undefined) element.instances = row.instances
    if (row.sysml === false) {
      delete element.sysml
      delete element.shape
    }
    if (row.fill !== undefined && isFillColour(row.fill)) element.fill = row.fill
    if (row.shape !== undefined && isBoxShape(row.shape)) element.shape = row.shape
    // A box with no outline of its own where its metaclass gives one: a package without its folder.
    if (row.shape === SYSML_NO_SHAPE) delete element.shape
    const icons = row.icons?.split(' ').filter((icon) => /^[a-z0-9][a-z0-9-]*$/.test(icon)) ?? []
    if (icons.length > 0) element.icons = [...new Set(icons)]
    const frame = element.kind === 'softwareSystem' || element.kind === 'container' ? element.kind : undefined
    if (row.role === 'enclosing' && frame !== undefined) enclosing = element
    // The frame of the diagram: its members stand in it, not inside a box.
    if (row.role === 'boundary' && frame !== undefined) {
      const members = diagram.elements.filter((other) => other.inside === element.id)
      for (const member of members) delete member.inside
      diagram.elements.splice(diagram.elements.indexOf(element), 1)
      diagram.boundary = { id: element.id, kind: frame, name: element.name, members: members.map((member) => member.id) }
    }
  }
  // The box around the boundary (J96): around it and its siblings, once the boundary is out of the elements.
  if (enclosing !== undefined && diagram.boundary !== undefined && diagram.elements.includes(enclosing) && !diagram.boundary.members.includes(enclosing.id)) {
    const around = enclosing
    const members = diagram.elements.filter((other) => other.inside === around.id)
    for (const member of members) delete member.inside
    diagram.elements.splice(diagram.elements.indexOf(around), 1)
    diagram.enclosing = { id: around.id, kind: around.kind as 'softwareSystem' | 'container', name: around.name, members: members.map((member) => member.id) }
  }
  const matched = new Set<Relationship>()
  for (const row of drawing.lines ?? []) {
    const [from, to] = [named.get(row.source), named.get(row.target)].map((id) => (id === undefined ? undefined : ids(id)))
    // A plain line, written as a dependency; or a line of SysML drawn its own way.
    const metaclass = row.metaclass ?? 'Dependency'
    const line = diagram.relationships.find((one) => !matched.has(one) && one.from === from && one.to === to && one.sysml?.metaclass === metaclass && (metaclass !== 'Dependency' || one.label === row.label))
    if (line === undefined) continue
    matched.add(line)
    if (row.metaclass === undefined) delete line.sysml
    if (row.technology !== undefined) line.technology = row.technology
    if (row.colour !== undefined && isLineColour(row.colour)) line.colour = row.colour
    if (row.style !== undefined && isLineStyle(row.style)) line.line = row.style
  }
  // The switch of the box around the view inside a box (J96), kept in that view's layout.
  for (const view of drawing.views) {
    const id = view.enclosing === undefined ? undefined : named.get(view.view)
    const element = id === undefined ? undefined : byId.get(ids(id))
    if (element !== undefined && diagram.elements.includes(element)) element.viewEnclosing = view.enclosing
  }
  if (drawing.view !== undefined && (C4_LEVELS as readonly string[]).includes(drawing.view.level)) {
    diagram.level = drawing.view.level as C4Level
    if (drawing.view.notation !== undefined && isViewNotation(drawing.view.notation)) diagram.notation = drawing.view.notation
    else delete diagram.notation
  }
  return ids
}
