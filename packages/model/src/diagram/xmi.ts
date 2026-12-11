import type { DiagramFormat } from './format'
import { DiagramFormatError, validateDiagram } from './model'
import type { Boundary, Diagram, DiagramElement, ElementKind, Relationship } from './model'
import { withoutSysml } from '../sysml/plain'
import { xmiClassMapper } from '../uml/xmiClass'
import { xmiUnmappedMapper } from '../uml/xmiUnmapped'
import { xmiPackageMapper } from '../uml/xmiPackage'
import { xmiConstraintMapper } from '../uml/xmiConstraint'
import { nestInPackages, xmiPackageImportMapper } from '../uml/xmiPackageImport'
import { xmiUseCaseMapper } from '../uml/xmiUseCase'
import { xmiStateMapper } from '../uml/xmiState'
import { xmiActivityMapper } from '../uml/xmiActivity'
import { xmiInteractionMapper } from '../uml/xmiInteraction'
import { xmiStructureMapper } from '../uml/xmiStructure'
import { STRUCTURED_METACLASSES } from '../uml/xmiParts'
import { xmiDeploymentMapper } from '../uml/xmiDeployment'
import { xmiObjectMapper } from '../uml/xmiObject'
import { LOOSE_PROFILE_URI, planProfiles } from '../uml/xmiProfile'
import { DC_NAMESPACE, UMLDI_NAMESPACE, umlDiagramInterchange } from '../uml/xmiDiagramInterchange'
import type { ProfilePlan } from '../uml/xmiProfile'
import {
  metaclassHref,
  UML_NAMESPACE,
  UML_PRIMITIVES,
  UML_PRIMITIVE_TYPES,
  UML_TYPE_METACLASSES,
  XMI_NAMESPACE,
  writeXmiNode,
  xmlName,
} from '../uml/xmiWrite'
import type { XmiContext, XmiMapper, XmiNode, XmiTypeRef } from '../uml/xmiWrite'

// XMI 2.5.1 (OMG formal/15-06-07) of a UML 2.5.1 model, written (issue #36) and read back (#37,
// uml/xmiRead.ts). A view becomes a `uml:Model` named after its title, whatever its notation: each
// box a packaged element or kept by the element it stands in, each relationship one too or kept by
// one of its ends.
//
// - What a box or a relationship is in UML is written by a mapping (`XmiMapper`, uml/xmiWrite.ts):
//   the first of `XMI_MAPPERS` that takes it. `xmiPackageMapper` (uml/xmiPackage.ts) takes a
//   package, a `uml:Package`, and its «apply» to a profile, the package's `profileApplication`
//   (J110 with J111). `xmiClassMapper` (uml/xmiClass.ts) takes the
//   classifiers of a class diagram, their relationships, and any box or relationship that is no UML
//   element at all, as a `uml:Class` and a `uml:Usage`. Each later slice has its mapping before it
//   (#37: use cases, state machines, activities, the interaction, components, deployments, objects,
//   packages' imports). `xmiUnmappedMapper` (uml/xmiUnmapped.ts), last, takes what a mapping has no
//   place for (a use case with operations, a connector between two boxes' ports) as a `uml:Class`
//   and a `uml:Dependency`, its metaclass and parts in Drillgram's extension.
// - Everything else is written here, alike for every mapping:
//   - C4's kinds are stereotypes of a profile `C4` in the file (`C4_STEREOTYPES`), applied to the
//     box, with its technology, `external` and instances as tags; a relationship's technology is a
//     tag of the stereotype `Relationship`, applied to it, and to every relationship that is no UML one.
//   - A box's stereotypes (`uml.stereotypes`) are stereotypes of a profile `Stereotypes` in the file.
//   - A box's description is a comment of it.
//   - What UML has no place for, and only Drillgram reads back, is in an `xmi:Extension` of the
//     element (`XmiNode.drillgram`): of the model, the level, the notation and the order of the
//     relationships; of a box, that it is no UML element (`uml="none"`), its shape, fill, columns,
//     the box it stands in or is stuck on; of a relationship, that it is no UML one, its colour and
//     line; the frame and the box around it (`role`, `members`); the package of types (`role="types"`).
// - The layout of the view, when the editor gives what it draws (`Diagram.layout`, #42), is UML's
//   diagram interchange: a diagram of UMLDI at the root, a shape of each box, an edge of each line
//   (uml/xmiDiagramInterchange.ts). The import reads it back as the places of the boxes.
// - Ids stay from one export to the next: a box's is its id, a relationship's its ends'
//   (`context.relationshipId`), a feature's its box's and its place (`Order.attribute.2`); what the
//   file needs besides has an id with a `-`, which none of those has (`drillgram-model`).
//
// A later UML slice adds its mapping: a file `uml/xmi<Diagram>.ts` with an `XmiMapper` that takes the
// boxes and relationships of its metaclasses, and one line in `XMI_MAPPERS`, before the class
// diagram's (which takes what has no UML data) and so before the one of what no slice maps yet. Its metaclasses go into the structural check
// (uml/testing/xmiSchema.ts) with its tests.

/**
 * The mappings, each of a part of UML; the first that takes a box or a relationship writes it. The
 * last writes what a mapping has no place for, keeping its metaclass.
 */
export const XMI_MAPPERS: readonly XmiMapper[] = [
  xmiPackageMapper,
  xmiPackageImportMapper,
  xmiConstraintMapper,
  xmiUseCaseMapper,
  xmiStateMapper,
  xmiActivityMapper,
  xmiStructureMapper,
  xmiDeploymentMapper,
  xmiObjectMapper,
  xmiInteractionMapper,
  xmiClassMapper,
  xmiUnmappedMapper,
]

/** The version of what Drillgram keeps in its extensions, for the import to read. */
export const XMI_DRILLGRAM_VERSION = '1'

/** The namespaces of the two profiles the file defines, their `URI`. */
export const C4_PROFILE_URI = 'https://github.com/mafigit/drillgram/xmi/C4'
export const STEREOTYPES_PROFILE_URI = LOOSE_PROFILE_URI

/** The stereotype of each kind of C4 (a plain box has none), and of a relationship. */
export const C4_STEREOTYPES: Record<Exclude<ElementKind, 'box'>, string> & { relationship: 'Relationship' } = {
  person: 'Person',
  softwareSystem: 'SoftwareSystem',
  container: 'Container',
  component: 'Component',
  code: 'Code',
  infrastructureNode: 'InfrastructureNode',
  deploymentNode: 'DeploymentNode',
  relationship: 'Relationship',
}

interface Stereotype {
  id: string
  name: string
  tags: { name: string; type: 'String' | 'Boolean' }[]
  /** The name as given, when it is no XML name and `name` is made one. */
  given?: string
}

/** A profile in the file: its stereotypes, each extending any element of UML. */
function profile(id: string, name: string, uri: string, stereotypes: Stereotype[]): XmiNode {
  const optional = (owner: string) => ({ tag: 'lowerValue', attributes: { 'xmi:type': 'uml:LiteralInteger', 'xmi:id': `${owner}-lower`, value: '0' } })
  return {
    tag: 'uml:Profile',
    attributes: { 'xmi:id': id, name, URI: uri },
    children: [
      { tag: 'metaclassReference', attributes: { 'xmi:type': 'uml:ElementImport', 'xmi:id': `${id}-Element` }, children: [metaclassHref('importedElement', 'Element')] },
      ...stereotypes.flatMap((stereotype): XmiNode[] => {
        const [base, extension, end] = [`${stereotype.id}-base_Element`, `${stereotype.id}-extension`, `${stereotype.id}-extension-end`]
        return [
          {
            tag: 'packagedElement',
            attributes: { 'xmi:type': 'uml:Stereotype', 'xmi:id': stereotype.id, name: stereotype.name },
            drillgram: { name: stereotype.given },
            children: [
              { tag: 'ownedAttribute', attributes: { 'xmi:type': 'uml:Property', 'xmi:id': base, name: 'base_Element', association: extension }, children: [metaclassHref('type', 'Element')] },
              ...stereotype.tags.map((tag) => {
                const tagId = `${stereotype.id}-${tag.name}`
                return { tag: 'ownedAttribute', attributes: { 'xmi:type': 'uml:Property', 'xmi:id': tagId, name: tag.name }, children: [{ tag: 'type', attributes: { href: `${UML_PRIMITIVES}${tag.type}` } }, optional(tagId)] }
              }),
            ],
          },
          {
            tag: 'packagedElement',
            attributes: { 'xmi:type': 'uml:Extension', 'xmi:id': extension, name: `E_${stereotype.name}_Element`, memberEnd: `${base} ${end}` },
            children: [
              {
                tag: 'ownedEnd',
                attributes: { 'xmi:type': 'uml:ExtensionEnd', 'xmi:id': end, name: `extension_${stereotype.name}`, type: stereotype.id, aggregation: 'composite', association: extension },
                children: [optional(end)],
              },
            ],
          },
        ]
      }),
    ],
  }
}

const C4_TAGS: Stereotype['tags'] = [
  { name: 'technology', type: 'String' },
  { name: 'external', type: 'Boolean' },
  { name: 'instances', type: 'String' },
]

const C4_PROFILE = profile(
  'drillgram-C4',
  'C4',
  C4_PROFILE_URI,
  Object.values(C4_STEREOTYPES).map((name) => ({ id: `drillgram-C4-${name}`, name, tags: name === 'Relationship' ? [C4_TAGS[0]!] : C4_TAGS })),
)

/** A frame of the diagram, written as a box of its kind. */
const frame = (boundary: Boundary): DiagramElement => ({ id: boundary.id, kind: boundary.kind, name: boundary.name, ...(boundary.uml && { uml: boundary.uml }) })

function walk(node: XmiNode, each: (node: XmiNode) => void): void {
  each(node)
  for (const child of node.children ?? []) walk(child, each)
}

function serialize(given: Diagram): string {
  validateDiagram(given)
  // SysML v2 is not UML (SysML 1/10): its data is left out, a SysML box written as a box of no UML
  // (a class, `xmiUnmappedMapper`) and a SysML line as a dependency, as any box and line that is
  // nothing in UML. The view's notation stays in Drillgram's extension; its diagram interchange is
  // a class diagram's (`DIAGRAM_KINDS`). Read back, they are plain boxes and lines.
  const diagram = withoutSysml(given)
  const frames = [diagram.boundary, diagram.enclosing].filter((one): one is Boundary => one !== undefined)
  const roles = new Map(frames.map((one, at) => [one.id, { role: at === 0 ? 'boundary' : 'enclosing', members: one.members.join(' ') }]))
  const boxes = [...diagram.elements, ...frames.map(frame)]

  // Ids of relationships: their ends, and a number from the second between the same two on.
  const linkIds = new Map<Relationship, string>()
  const seen = new Map<string, number>()
  for (const link of diagram.relationships) {
    const base = `${link.from}.to.${link.to}`
    const count = (seen.get(base) ?? 0) + 1
    seen.set(base, count)
    linkIds.set(link, count === 1 ? base : `${base}.${count}`)
  }

  // Types named by features that are no box of the diagram and no primitive of UML: one each. One
  // that owns a port (the type of a part with a port, J109) is a class, else a primitive type.
  const madeTypes = new Map<string, string>()
  const madeClasses = new Set<string>()
  // The classes of the file's own that type parts of no type with ports (#43), by the part's id.
  const partTypes = new Map<string, string>()
  const mapperOf = new Map<string, XmiMapper>()
  let plan: ProfilePlan | undefined
  // The box each box stands in: its own word (`inside`), else the frame it is a member of.
  const owners = new Map<string, string>()
  if (diagram.enclosing && diagram.boundary) owners.set(diagram.boundary.id, diagram.enclosing.id)
  for (const one of frames) for (const member of one.members) owners.set(member, one.id)
  for (const box of diagram.elements) if (box.inside !== undefined) owners.set(box.id, box.inside)
  const context: XmiContext = {
    diagram,
    relationshipId: (link) => linkIds.get(link) ?? `${link.from}.to.${link.to}`,
    boxOf: (id) => boxes.find((one) => one.id === id),
    ownerOf: (id) => owners.get(id),
    metaclassOf: (id) => {
      const box = boxes.find((one) => one.id === id)
      return plan?.metaclassOf(id) ?? (box ? mapperOf.get(id)?.metaclass(box) : undefined)
    },
    typeOf: (name): XmiTypeRef => {
      if (name === undefined) return { children: [] }
      const box = diagram.elements.find((one) => one.name === name && UML_TYPE_METACLASSES.includes(context.metaclassOf(one.id) ?? ''))
      if (box) return { attribute: box.id, children: [] }
      if (UML_PRIMITIVE_TYPES.includes(name)) return { children: [{ tag: 'type', attributes: { href: `${UML_PRIMITIVES}${name}` } }] }
      if (!madeTypes.has(name)) madeTypes.set(name, `drillgram-type-${madeTypes.size + 1}`)
      return { attribute: madeTypes.get(name), children: [] }
    },
    classifierOf: (name) => {
      const id = context.typeOf(name).attribute
      if (name === undefined || id === undefined) return undefined
      if (boxes.some((one) => one.id === id)) return STRUCTURED_METACLASSES.includes(context.metaclassOf(id) ?? '') ? id : undefined
      madeClasses.add(name)
      return id
    },
    partTypeOf: (part, make) => {
      if (make && !partTypes.has(part)) partTypes.set(part, `drillgram-part-type-${part}`)
      return partTypes.get(part)
    },
  }
  // The profiles (UML 15/15, uml/xmiProfile.ts): the boxes and extensions of a profile are theirs.
  plan = planProfiles(diagram, boxes, context)
  const profiling = plan

  // Who writes what. Ports last: a port of a part belongs to the type of a box written as a part.
  const isPortBox = (box: DiagramElement) => box.uml?.metaclass === 'Port'
  for (const box of [...boxes.filter((one) => !isPortBox(one)), ...boxes.filter(isPortBox)]) {
    if (profiling.boxes.has(box.id)) continue
    const mapper = XMI_MAPPERS.find((candidate) => candidate.takesElement(box, context))
    if (!mapper) throw new DiagramFormatError(`XMI is not written for the box ${box.id} yet`)
    mapperOf.set(box.id, mapper)
  }
  const linkMapper = diagram.relationships.map((link) => {
    if (profiling.relationships.has(link)) return undefined
    const mapper = XMI_MAPPERS.find((candidate) => candidate.takesRelationship(link, context))
    if (!mapper) throw new DiagramFormatError(`XMI is not written for the relationship ${link.from} -> ${link.to} yet`)
    return mapper
  })

  const written = XMI_MAPPERS.flatMap((mapper) =>
    mapper.write(
      { elements: boxes.filter((box) => mapperOf.get(box.id) === mapper), relationships: diagram.relationships.filter((_, at) => linkMapper[at] === mapper) },
      context,
    ),
  )
  // What stands in a package is one of its packaged elements (#37).
  nestInPackages(written, context)

  // Stereotypes: C4's kinds and a relationship's technology, and those a box has, of a profile or
  // free (UML 1/15), with their tagged values.
  const applications: XmiNode[] = []
  for (const box of boxes) {
    if (box.kind !== 'box') {
      applications.push({
        tag: `C4:${C4_STEREOTYPES[box.kind]}`,
        attributes: { 'xmi:id': `${box.id}.C4`, base_Element: box.id, technology: box.technology, external: box.external ? 'true' : undefined, instances: box.instances },
      })
    }
    applications.push(...profiling.applicationsOf(box, context.metaclassOf(box.id) ?? 'Class'))
  }
  for (const link of diagram.relationships) {
    if (link.uml && link.technology === undefined) continue
    const id = context.relationshipId(link)
    applications.push({ tag: `C4:${C4_STEREOTYPES.relationship}`, attributes: { 'xmi:id': `${id}.C4`, base_Element: id, technology: link.technology } })
  }
  const usesC4 = applications.some((node) => node.tag.startsWith('C4:'))
  const profiles = profiling.written()

  const byId = new Map<string, XmiNode>()
  for (const node of [...written, ...profiles.profiles]) walk(node, (one) => one.attributes?.['xmi:id'] !== undefined && byId.set(one.attributes['xmi:id'], one))

  // The boxes: their description, and what Drillgram keeps of them.
  const keep = (node: XmiNode, kept: Record<string, string | undefined>, parts: XmiNode[] = []) => {
    node.drillgram = { ...kept, ...node.drillgram }
    node.drillgramParts = [...parts, ...(node.drillgramParts ?? [])]
  }
  for (const box of boxes) {
    const node = byId.get(box.id)
    if (!node) throw new DiagramFormatError(`XMI has no element for the box ${box.id}`)
    const role = roles.get(box.id)
    keep(
      node,
      role ? { ...role, uml: box.uml ? undefined : 'none' } : {
        uml: box.uml ? undefined : 'none',
        shape: box.shape,
        fill: box.fill,
        inside: box.inside,
        region: box.region,
        attachedTo: box.attachedTo,
        external: box.kind === 'box' && box.external ? 'true' : undefined,
      },
      (box.columns ?? []).map((column) => ({ tag: 'column', attributes: { name: column.name, type: column.type, key: column.key } })),
    )
    // The name as given, where its node says another: a stereotype's made an XML name, an import of a metaclass has none (#37).
    if ((node.drillgram?.name ?? node.attributes?.name) !== box.name) node.drillgram = { ...node.drillgram, name: box.name }
    if (box.description !== undefined) {
      const comment: XmiNode = { tag: 'ownedComment', attributes: { 'xmi:type': 'uml:Comment', 'xmi:id': `${box.id}.comment`, annotatedElement: box.id }, children: [{ tag: 'body', text: box.description }] }
      node.children = [comment, ...(node.children ?? [])]
    }
  }
  // The types of the file's own, before what they own (the ports of a part's type) goes in them.
  const types: XmiNode | undefined =
    madeTypes.size + partTypes.size > 0
      ? {
          tag: 'packagedElement',
          attributes: { 'xmi:type': 'uml:Package', 'xmi:id': 'drillgram-types', name: 'Types' },
          drillgram: { role: 'types' },
          children: [
            ...[...madeTypes].map(([name, id]): XmiNode => ({ tag: 'packagedElement', attributes: { 'xmi:type': madeClasses.has(name) ? 'uml:Class' : 'uml:PrimitiveType', 'xmi:id': id, name } })),
            ...[...partTypes].map(([part, id]): XmiNode => ({ tag: 'packagedElement', attributes: { 'xmi:type': 'uml:Class', 'xmi:id': id, name: context.boxOf(part)?.name }, drillgram: { role: 'partType' } })),
          ],
        }
      : undefined
  for (const type of types?.children ?? []) byId.set(type.attributes!['xmi:id']!, type)
  // The relationships: what Drillgram keeps of them; those UML keeps in an end, in that end.
  const packaged: XmiNode[] = []
  for (const node of written) {
    if (node.owner === undefined) {
      packaged.push(node)
      continue
    }
    const owner = byId.get(node.owner)
    if (!owner) throw new DiagramFormatError(`XMI has no element ${node.owner} to keep ${node.attributes?.['xmi:id']} in`)
    const children = owner.children ?? []
    const comments = children.filter((child) => child.tag === 'ownedComment').length
    const nested = children.filter((child, at) => at >= comments && child.owner !== undefined).length
    owner.children = [...children.slice(0, comments + nested), node, ...children.slice(comments + nested)]
    const named = node.ownerAttribute
    const id = node.attributes?.['xmi:id']
    if (named !== undefined && id !== undefined) {
      const before = owner.attributes?.[named]
      owner.attributes = { ...owner.attributes, [named]: before === undefined ? id : `${before} ${id}` }
    }
  }
  for (const link of diagram.relationships) {
    const node = byId.get(context.relationshipId(link))
    if (!node) throw new DiagramFormatError(`XMI has no element for the relationship ${link.from} -> ${link.to}`)
    keep(node, { uml: link.uml ? undefined : 'none', colour: link.colour, line: link.line })
  }

  if (types) packaged.push(types)
  const applied = (id: string, profileId: string): XmiNode => ({ tag: 'profileApplication', attributes: { 'xmi:type': 'uml:ProfileApplication', 'xmi:id': id, appliedProfile: profileId } })
  // Each profile is applied to the model: C4's, the file's own ("Stereotypes"), and those of the workspace.
  const applicationId = (profileId: string) => (profileId === 'drillgram-stereotypes' ? 'drillgram-model-stereotypes' : `drillgram-model-profile-${profileId}`)
  const model: XmiNode = {
    tag: 'uml:Model',
    attributes: { 'xmi:id': 'drillgram-model', name: diagram.title },
    drillgram: {
      version: XMI_DRILLGRAM_VERSION,
      level: diagram.level,
      notation: diagram.notation,
      // The boxes and the relationships of the diagram in their order, for the import (#37).
      elements: diagram.elements.length > 0 ? diagram.elements.map((box) => box.id).join(' ') : undefined,
      relationships: diagram.relationships.length > 0 ? diagram.relationships.map(context.relationshipId).join(' ') : undefined,
    },
    // The frames of the view, whole: an activity's are its groups besides (uml/xmiActivity.ts).
    drillgramParts: (diagram.frames ?? []).map((one) => ({ tag: 'frame', attributes: { id: one.id, name: one.name, style: one.style, parent: one.parent, members: one.members.join(' ') } })),
    children: [
      ...(usesC4 ? [applied('drillgram-model-C4', 'drillgram-C4')] : []),
      ...profiles.applied.map((id) => applied(applicationId(id), id)),
      ...packaged,
    ],
  }
  // The layout, as UML's diagram interchange (#42, uml/xmiDiagramInterchange.ts), when the editor gave it.
  const laidOut = umlDiagramInterchange(diagram, context, byId)
  const root: XmiNode = {
    tag: 'xmi:XMI',
    attributes: {
      'xmlns:xmi': XMI_NAMESPACE,
      'xmlns:uml': UML_NAMESPACE,
      'xmlns:C4': usesC4 ? C4_PROFILE_URI : undefined,
      ...Object.fromEntries(Object.entries(profiles.namespaces).map(([prefix, uri]) => [`xmlns:${prefix}`, uri])),
      'xmlns:umldi': laidOut ? UMLDI_NAMESPACE : undefined,
      'xmlns:dc': laidOut ? DC_NAMESPACE : undefined,
    },
    children: [model, ...(usesC4 ? [C4_PROFILE] : []), ...profiles.profiles, ...applications, ...(laidOut ? [laidOut] : [])],
  }
  return `<?xml version="1.0" encoding="UTF-8"?>\n${writeXmiNode(root).join('\n')}\n`
}

/**
 * XMI 2.5.1 of a UML 2.5.1 model, for any view but a flow; read back without loss, and other tools'
 * XMI as far as it goes (#37, uml/xmiRead.ts, which gives the report and the layout besides).
 */
export const xmiFormat: DiagramFormat = {
  id: 'xmi',
  name: 'XMI',
  fileExtension: 'xmi',
  serialize,
  parse: (text) => {
    if (!reader) throw new DiagramFormatError('Reading XMI is not loaded yet: import `@drillgram/model/xmi-read` first.')
    return reader(text)
  },
}

// The reader (uml/xmiRead.ts, on fast-xml-parser) is heavy and needed only for an import of XMI:
// importing `@drillgram/model/xmi-read` (xmiReadEntry.ts) puts it in place here. The import's
// worker does so at its start; on the page what reads XMI loads it first (apps/web `lib/lazyModel.ts`).
let reader: ((text: string) => Diagram) | undefined

/** Put the reader of XMI in place: xmiReadEntry.ts does, when it is imported. */
export function installXmiReader(read: (text: string) => Diagram): void {
  reader = read
}

