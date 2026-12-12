import { parseSysml } from './document'
import { isSysmlLayoutPackage, readSysmlLayout } from './layout'
import { SYSML_KEYWORD, sysmlShape, tidySysmlElement, tidySysmlFeature } from '../model'
import type { SysmlTextDocument, SysmlTextElement } from './document'
import type { SysmlConnectionMetaclass, SysmlElement, SysmlFeature, SysmlMetaclass, SysmlSource } from '../model'
import type { Diagram, DiagramElement, Relationship } from '../../diagram/model'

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
//   its owner's border, as one drawn in the editor (J139).
// - The first `doc` of a box is its doc; another one is kept text.
// - A definition's `:>` that names a box of the file is a specialization; a usage's `:>` a
//   subsetting, its `:>>` a redefinition. A usage's type is said on its card (`type`), not drawn.
//   A dependency between boxes is a line from each client to each supplier, named as it is; one
//   with an end that is no box is kept text.
// - Names that are not in the file (the standard library's) stay as written, and draw no line.
// - The layout annotation (SysML 3/10, `DiagramLayouts`) is no box and no kept text: its places
//   come back as `places`. A view inside a box is named by that box's qualified name; the view the
//   file's top-level boxes stand on by any other name (its title).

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
}

/** Reads a SysML v2 text for the import. Throws `SysmlSyntaxError`, with the line and the column, where it does not read: then nothing is read. */
export function readSysmlDiagram(text: string): SysmlRead {
  return new Reading(parseSysml(text)).read()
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

  constructor(private readonly document: SysmlTextDocument) {}

  read(): SysmlRead {
    const top = this.document.elements.filter((element) => !isSysmlLayoutPackage(element))
    // The boxes first, all of them: a line may run to a box later in the file.
    this.findBoxes(top, undefined)
    this.walk(top, undefined, [])
    const source: SysmlSource = { id: SYSML_SOURCE_ID, text: this.document.text, ...(this.kept.length > 0 && { unmapped: this.kept }) }
    this.keptCount += this.kept.length
    const diagram: Diagram = { level: 'context', notation: 'sysmlGeneral', elements: this.elements, relationships: this.relationships, sysmlSource: source }
    return { diagram, places: this.places(), kept: this.keptCount }
  }

  /** Which elements are boxes, and their ids. */
  private findBoxes(members: SysmlTextElement[], owner: SysmlTextElement | undefined): void {
    for (const member of members) {
      if (!this.isBox(member, owner)) continue
      this.ids.set(member, `e${this.ids.size + 1}`)
      this.findBoxes(member.members, member)
    }
  }

  private isBox(element: SysmlTextElement, owner: SysmlTextElement | undefined): boolean {
    const metaclass = BOXES[element.metaclass]
    if (metaclass === undefined) return false
    if (element.metaclass !== 'AttributeUsage' || owner === undefined) return true
    return !(this.listsAttributes(owner) && isRow(element))
  }

  private listsAttributes(owner: SysmlTextElement): boolean {
    const metaclass = BOXES[owner.metaclass]
    return metaclass !== undefined && tidySysmlElement({ metaclass, attributes: [{ name: 'a' }] })?.attributes !== undefined
  }

  /** The members of an owner (undefined: the top of the file), each a box, a row, a doc, a line or kept text. */
  private walk(members: SysmlTextElement[], owner: SysmlTextElement | undefined, path: number[]): string[] {
    const kept: string[] = []
    const keep = (element: SysmlTextElement) => (owner === undefined ? this.kept : kept).push(element.text)
    const all = owner === undefined ? this.document.elements : owner.members
    for (const member of members) {
      const at = [...path, all.indexOf(member)]
      if (this.ids.has(member)) this.box(member, owner, at)
      else if (member.metaclass === 'Dependency' && this.dependency(member)) continue
      else if (owner !== undefined && member.metaclass === 'Documentation' && this.isFirstDoc(member, owner)) continue
      else if (owner !== undefined && member.metaclass === 'AttributeUsage' && this.listsAttributes(owner) && isRow(member)) continue
      else keep(member)
    }
    return kept
  }

  private isFirstDoc(element: SysmlTextElement, owner: SysmlTextElement): boolean {
    return owner.members.find((member) => member.metaclass === 'Documentation') === element
  }

  private box(element: SysmlTextElement, owner: SysmlTextElement | undefined, path: number[]): void {
    const id = this.ids.get(element)!
    const metaclass = BOXES[element.metaclass]!
    const at = this.elements.length
    // Its place first, so that the boxes come in the order of the text, an owner before its members.
    this.elements.push(undefined as unknown as DiagramElement)
    this.lines(element)
    const unmapped = this.walk(element.members, element, path)
    this.keptCount += unmapped.length
    const typing = element.references.find((reference) => reference.role === 'typing')
    const doc = element.members.find((member) => member.metaclass === 'Documentation')?.annotation?.body
    const rows = element.members.filter((member) => member.metaclass === 'AttributeUsage' && !this.ids.has(member))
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
      origin: { source: SYSML_SOURCE_ID, path, ...(element.qualifiedName !== undefined && { qualifiedName: element.qualifiedName }) },
      unmapped,
    }) as SysmlElement
    const shape = sysmlShape(sysml)
    const ownerId = owner === undefined ? undefined : this.ids.get(owner)
    this.elements[at] = {
      id,
      kind: 'box',
      name: element.name ?? element.effectiveName ?? element.shortName ?? SYSML_KEYWORD[metaclass],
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
    }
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
    return places
  }
}
