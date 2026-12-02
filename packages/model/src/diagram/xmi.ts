import type { DiagramWriter } from './format'
import { DiagramFormatError, validateDiagram } from './model'
import type { Boundary, Diagram, DiagramElement, ElementKind, Relationship } from './model'
import { xmiClassMapper } from '../uml/xmiClass'
import { xmiUnmappedMapper } from '../uml/xmiUnmapped'
import {
  UML_METAMODEL,
  UML_NAMESPACE,
  UML_PRIMITIVES,
  UML_PRIMITIVE_TYPES,
  UML_TYPE_METACLASSES,
  XMI_NAMESPACE,
  writeXmiNode,
  xmlName,
} from '../uml/xmiWrite'
import type { XmiContext, XmiMapper, XmiNode, XmiTypeRef } from '../uml/xmiWrite'

// XMI 2.5.1 (OMG formal/15-06-07) of a UML 2.5.1 model, written only (issue #36; the import is
// #37). A view becomes a `uml:Model` named after its title, whatever its notation: each box a
// packaged element, each relationship one too or kept by one of its ends.
//
// - What a box or a relationship is in UML is written by a mapping (`XmiMapper`, uml/xmiWrite.ts):
//   the first of `XMI_MAPPERS` that takes it. `xmiClassMapper` (uml/xmiClass.ts) takes the
//   classifiers of a class diagram, their relationships, and any box or relationship that is no UML
//   element at all, as a `uml:Class` and a `uml:Usage`. `xmiUnmappedMapper` (uml/xmiUnmapped.ts),
//   last, takes what no slice maps yet (an actor, a use case, a state, a node of an activity; an
//   include, an extend, a transition, a flow) as a `uml:Class` and a `uml:Dependency`, its metaclass
//   and parts in Drillgram's extension. A sequence diagram's interaction is not written yet.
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
 * last writes what no slice maps yet (an actor, a state, a flow), keeping its metaclass.
 */
export const XMI_MAPPERS: readonly XmiMapper[] = [xmiClassMapper, xmiUnmappedMapper]

/** The version of what Drillgram keeps in its extensions, for the import to read. */
export const XMI_DRILLGRAM_VERSION = '1'

/** The namespaces of the two profiles the file defines, their `URI`. */
export const C4_PROFILE_URI = 'https://github.com/mafigit/drillgram/xmi/C4'
export const STEREOTYPES_PROFILE_URI = 'https://github.com/mafigit/drillgram/xmi/stereotypes'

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
      { tag: 'metaclassReference', attributes: { 'xmi:type': 'uml:ElementImport', 'xmi:id': `${id}-Element` }, children: [{ tag: 'importedElement', attributes: { href: `${UML_METAMODEL}Element` } }] },
      ...stereotypes.flatMap((stereotype): XmiNode[] => {
        const [base, extension, end] = [`${stereotype.id}-base_Element`, `${stereotype.id}-extension`, `${stereotype.id}-extension-end`]
        return [
          {
            tag: 'packagedElement',
            attributes: { 'xmi:type': 'uml:Stereotype', 'xmi:id': stereotype.id, name: stereotype.name },
            drillgram: { name: stereotype.given },
            children: [
              { tag: 'ownedAttribute', attributes: { 'xmi:type': 'uml:Property', 'xmi:id': base, name: 'base_Element', association: extension }, children: [{ tag: 'type', attributes: { href: `${UML_METAMODEL}Element` } }] },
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
const frame = (boundary: Boundary): DiagramElement => ({ id: boundary.id, kind: boundary.kind, name: boundary.name })

function walk(node: XmiNode, each: (node: XmiNode) => void): void {
  each(node)
  for (const child of node.children ?? []) walk(child, each)
}

function serialize(diagram: Diagram): string {
  validateDiagram(diagram)
  const frames = [diagram.boundary, diagram.enclosing].filter((one): one is Boundary => one !== undefined)
  const roles = new Map(frames.map((one, at) => [one.id, { role: at === 0 ? 'boundary' : 'enclosing', members: one.members.join(' ') }]))
  const boxes = [...diagram.elements, ...frames.map(frame)]

  // Who writes what.
  const mapperOf = new Map<string, XmiMapper>()
  for (const box of boxes) {
    const mapper = XMI_MAPPERS.find((candidate) => candidate.takesElement(box))
    if (!mapper) throw new DiagramFormatError(`XMI is not written for the box ${box.id} yet`)
    mapperOf.set(box.id, mapper)
  }
  const linkMapper = diagram.relationships.map((link) => {
    const mapper = XMI_MAPPERS.find((candidate) => candidate.takesRelationship(link))
    if (!mapper) throw new DiagramFormatError(`XMI is not written for the relationship ${link.from} -> ${link.to} yet`)
    return mapper
  })

  // Ids of relationships: their ends, and a number from the second between the same two on.
  const linkIds = new Map<Relationship, string>()
  const seen = new Map<string, number>()
  for (const link of diagram.relationships) {
    const base = `${link.from}.to.${link.to}`
    const count = (seen.get(base) ?? 0) + 1
    seen.set(base, count)
    linkIds.set(link, count === 1 ? base : `${base}.${count}`)
  }

  // Types named by features that are no box of the diagram and no primitive of UML: one each.
  const madeTypes = new Map<string, string>()
  const context: XmiContext = {
    diagram,
    relationshipId: (link) => linkIds.get(link) ?? `${link.from}.to.${link.to}`,
    metaclassOf: (id) => {
      const box = boxes.find((one) => one.id === id)
      return box ? mapperOf.get(id)?.metaclass(box) : undefined
    },
    typeOf: (name): XmiTypeRef => {
      if (name === undefined) return { children: [] }
      const box = diagram.elements.find((one) => one.name === name && UML_TYPE_METACLASSES.includes(context.metaclassOf(one.id) ?? ''))
      if (box) return { attribute: box.id, children: [] }
      if (UML_PRIMITIVE_TYPES.includes(name)) return { children: [{ tag: 'type', attributes: { href: `${UML_PRIMITIVES}${name}` } }] }
      if (!madeTypes.has(name)) madeTypes.set(name, `drillgram-type-${madeTypes.size + 1}`)
      return { attribute: madeTypes.get(name), children: [] }
    },
  }

  const written = XMI_MAPPERS.flatMap((mapper) =>
    mapper.write(
      { elements: boxes.filter((box) => mapperOf.get(box.id) === mapper), relationships: diagram.relationships.filter((_, at) => linkMapper[at] === mapper) },
      context,
    ),
  )
  const byId = new Map<string, XmiNode>()
  for (const node of written) walk(node, (one) => one.attributes?.['xmi:id'] !== undefined && byId.set(one.attributes['xmi:id'], one))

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
      role ?? {
        uml: box.uml ? undefined : 'none',
        shape: box.shape,
        fill: box.fill,
        inside: box.inside,
        attachedTo: box.attachedTo,
        external: box.kind === 'box' && box.external ? 'true' : undefined,
      },
      (box.columns ?? []).map((column) => ({ tag: 'column', attributes: { name: column.name, type: column.type, key: column.key } })),
    )
    if (box.description !== undefined) {
      const comment: XmiNode = { tag: 'ownedComment', attributes: { 'xmi:type': 'uml:Comment', 'xmi:id': `${box.id}.comment`, annotatedElement: box.id }, children: [{ tag: 'body', text: box.description }] }
      node.children = [comment, ...(node.children ?? [])]
    }
  }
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
  }
  for (const link of diagram.relationships) {
    const node = byId.get(context.relationshipId(link))
    if (!node) throw new DiagramFormatError(`XMI has no element for the relationship ${link.from} -> ${link.to}`)
    keep(node, { uml: link.uml ? undefined : 'none', colour: link.colour, line: link.line })
  }

  // Stereotypes: C4's kinds and a relationship's technology, and those given to boxes.
  const applications: XmiNode[] = []
  const given: Stereotype[] = []
  const stereotypeNamed = (name: string): Stereotype => {
    const found = given.find((one) => (one.given ?? one.name) === name)
    if (found) return found
    let tagName = xmlName(name)
    for (let n = 2; given.some((one) => one.name === tagName); n++) tagName = `${xmlName(name)}_${n}`
    const made: Stereotype = { id: `drillgram-stereotype-${given.length + 1}`, name: tagName, tags: [], ...(tagName !== name && { given: name }) }
    given.push(made)
    return made
  }
  for (const box of boxes) {
    if (box.kind !== 'box') {
      applications.push({
        tag: `C4:${C4_STEREOTYPES[box.kind]}`,
        attributes: { 'xmi:id': `${box.id}.C4`, base_Element: box.id, technology: box.technology, external: box.external ? 'true' : undefined, instances: box.instances },
      })
    }
    const stereotypes = (box.uml as { stereotypes?: string[] } | undefined)?.stereotypes ?? []
    stereotypes.forEach((name, at) => {
      applications.push({ tag: `stereotypes:${stereotypeNamed(name).name}`, attributes: { 'xmi:id': `${box.id}.stereotype.${at + 1}`, base_Element: box.id } })
    })
  }
  for (const link of diagram.relationships) {
    if (link.uml && link.technology === undefined) continue
    const id = context.relationshipId(link)
    applications.push({ tag: `C4:${C4_STEREOTYPES.relationship}`, attributes: { 'xmi:id': `${id}.C4`, base_Element: id, technology: link.technology } })
  }
  const usesC4 = applications.some((node) => node.tag.startsWith('C4:'))

  if (madeTypes.size > 0) {
    packaged.push({
      tag: 'packagedElement',
      attributes: { 'xmi:type': 'uml:Package', 'xmi:id': 'drillgram-types', name: 'Types' },
      drillgram: { role: 'types' },
      children: [...madeTypes].map(([name, id]) => ({ tag: 'packagedElement', attributes: { 'xmi:type': 'uml:PrimitiveType', 'xmi:id': id, name } })),
    })
  }
  const applied = (id: string, profileId: string): XmiNode => ({ tag: 'profileApplication', attributes: { 'xmi:type': 'uml:ProfileApplication', 'xmi:id': id, appliedProfile: profileId } })
  const model: XmiNode = {
    tag: 'uml:Model',
    attributes: { 'xmi:id': 'drillgram-model', name: diagram.title },
    drillgram: {
      version: XMI_DRILLGRAM_VERSION,
      level: diagram.level,
      notation: diagram.notation,
      relationships: diagram.relationships.length > 0 ? diagram.relationships.map(context.relationshipId).join(' ') : undefined,
    },
    children: [
      ...(usesC4 ? [applied('drillgram-model-C4', 'drillgram-C4')] : []),
      ...(given.length > 0 ? [applied('drillgram-model-stereotypes', 'drillgram-stereotypes')] : []),
      ...packaged,
    ],
  }
  const root: XmiNode = {
    tag: 'xmi:XMI',
    attributes: {
      'xmlns:xmi': XMI_NAMESPACE,
      'xmlns:uml': UML_NAMESPACE,
      'xmlns:C4': usesC4 ? C4_PROFILE_URI : undefined,
      'xmlns:stereotypes': given.length > 0 ? STEREOTYPES_PROFILE_URI : undefined,
    },
    children: [
      model,
      ...(usesC4 ? [C4_PROFILE] : []),
      ...(given.length > 0 ? [profile('drillgram-stereotypes', 'Stereotypes', STEREOTYPES_PROFILE_URI, given)] : []),
      ...applications,
    ],
  }
  return `<?xml version="1.0" encoding="UTF-8"?>\n${writeXmiNode(root).join('\n')}\n`
}

/** XMI 2.5.1 of a UML 2.5.1 model, for any view but a flow; not read (the import is #37). */
export const xmiFormat: DiagramWriter = {
  id: 'xmi',
  name: 'XMI',
  fileExtension: 'xmi',
  serialize,
}

