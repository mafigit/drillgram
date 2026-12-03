import type { DiagramElement } from '../diagram/model'
import { xmiClassifier, xmiEndsKept } from './xmiClass'
import { CLASSIFIER_PARTS, connectionHasOnly, hasOnly, interfacesKept, isStructured, NAMED_PARTS } from './xmiParts'
import { xmiMultiplicity } from './xmiWrite'
import type { XmiContext, XmiMapper, XmiNode } from './xmiWrite'

// The component diagram and the composite structure in XMI 2.5.1 (UML 8/15, J109; its mapping #37,
// part A):
//
// - A component is a `uml:Component`, with its features as a class has them; the interfaces it
//   provides and requires, which UML derives from its realizations and usages, are kept by name in
//   Drillgram's extension.
// - A port is a `uml:Port` its box owns (`ownedAttribute`): the box it is stuck on on this view, else
//   the box it stands in (the frame of the composite structure). A part is a `uml:Property` its box
//   owns, `aggregation="composite"`. Both are typed (`type`) and have their multiplicity. Their box
//   must be one written as a class or a kind of it (`isStructured`); a port or a part of any other is
//   left to the mapping of what no slice maps.
// - A port stuck on a part is one of the part's type (UML 2.5.1 11.3.3: a part's ports are its
//   type's), a box of the diagram written as a structured classifier or a class of the file's own in
//   "Types" (`classifierOf`). A part of no type has no such class: its ports are left to the mapping
//   of what no slice maps.
// - A connector is a `uml:Connector`, its ends `uml:ConnectorEnd`s whose `role` is the port or part
//   at each end and, for a port of a part, `partWithPort` that part (11.8.2). The classifier whose
//   roles its ends are owns it (`ownedConnector`): the box a part stands in, the box a port is
//   stuck on or whose frame it is on. Between the ports of two boxes (two components on the
//   Overview) no box has both as its roles, which UML asks; the box of its source owns it then.
//   UML 2.5.1 derives its kind (assembly, delegation): Drillgram keeps it as drawn in its extension,
//   with the ends' multiplicities.

const COMPONENT_PARTS = [...CLASSIFIER_PARTS, 'provided', 'required']
const PORT_PARTS = [...NAMED_PARTS, 'type', 'multiplicity', 'provided', 'required']
const PART_PARTS = [...NAMED_PARTS, 'type', 'multiplicity']

/** The box a port or a part belongs to: the one a port is stuck on, else the one it stands in. */
function holderOf(element: DiagramElement, context: XmiContext): string | undefined {
  return element.uml?.metaclass === 'Port' && element.attachedTo !== undefined ? element.attachedTo : context.ownerOf(element.id)
}

/** The part a port is stuck on, when the box it is stuck on is written as a part. */
function partOf(element: DiagramElement, context: XmiContext): string | undefined {
  if (element.uml?.metaclass !== 'Port' || element.attachedTo === undefined) return undefined
  return context.metaclassOf(element.attachedTo) === 'Property' ? element.attachedTo : undefined
}

/** The classifier that owns a port or a part: a port of a part is its type's; any other its box's. */
function ownerOf(element: DiagramElement, context: XmiContext): string | undefined {
  const part = partOf(element, context)
  return part === undefined ? holderOf(element, context) : context.classifierOf(context.boxOf(part)?.uml?.type)
}

/** What a connector's end is: the classifier whose role it is, and the part it is reached through. */
function endOf(id: string, context: XmiContext): { roleOf: string | undefined; part?: string } {
  const box = context.boxOf(id)!
  const part = partOf(box, context)
  return part === undefined ? { roleOf: holderOf(box, context) } : { roleOf: context.ownerOf(part), part }
}

function feature(element: DiagramElement, context: XmiContext): XmiNode {
  const uml = element.uml!
  const type = context.typeOf(uml.type)
  const multiplicity = xmiMultiplicity(uml.multiplicity, element.id)
  const port = uml.metaclass === 'Port'
  return {
    tag: 'ownedAttribute',
    owner: ownerOf(element, context),
    attributes: {
      'xmi:type': `uml:${uml.metaclass}`,
      'xmi:id': element.id,
      name: element.name,
      visibility: uml.visibility,
      aggregation: port ? undefined : 'composite',
      type: type.attribute,
    },
    children: [...type.children, ...multiplicity.children],
    drillgram: { multiplicity: multiplicity.written },
    drillgramParts: interfacesKept(uml),
  }
}

/** Components, ports and parts in their boxes, and the connectors between them. */
export const xmiStructureMapper: XmiMapper = {
  name: 'components, their ports, parts and connectors',
  takesElement: (element, context) => {
    const uml = element.uml
    if (uml?.metaclass === 'Component') return hasOnly(uml, COMPONENT_PARTS)
    if (uml?.metaclass !== 'Port' && uml?.metaclass !== 'Property') return false
    if (!hasOnly(uml, uml.metaclass === 'Port' ? PORT_PARTS : PART_PARTS) || !context) return false
    if (partOf(element, context) !== undefined) return ownerOf(element, context) !== undefined
    const holder = holderOf(element, context)
    return holder !== element.id && isStructured(context.boxOf(holder))
  },
  metaclass: (element) => element.uml!.metaclass,
  takesRelationship: (link, context) => {
    if (link.uml?.metaclass !== 'Connector' || !connectionHasOnly(link) || !context) return false
    const ends = [link.from, link.to].map((id) => context.boxOf(id))
    if (ends.some((end) => end === undefined || !['Port', 'Property'].includes(context.metaclassOf(end.id) ?? ''))) return false
    return endOf(link.from, context).roleOf !== undefined
  },
  write: ({ elements, relationships }, context) => [
    ...elements.map((element) => (element.uml!.metaclass === 'Component' ? xmiClassifier(context, element, 'Component') : feature(element, context))),
    ...relationships.map((link): XmiNode => {
      const id = context.relationshipId(link)
      const end = (at: 'source' | 'target', role: string): XmiNode => ({
        tag: 'end',
        attributes: { 'xmi:type': 'uml:ConnectorEnd', 'xmi:id': `${id}.${at}`, role, partWithPort: endOf(role, context).part },
      })
      return {
        tag: 'ownedConnector',
        owner: endOf(link.from, context).roleOf,
        attributes: { 'xmi:type': 'uml:Connector', 'xmi:id': id, name: link.label },
        children: [end('source', link.from), end('target', link.to)],
        drillgram: { kind: link.uml!.kind },
        drillgramParts: xmiEndsKept(link.uml!),
      }
    }),
  ],
}
