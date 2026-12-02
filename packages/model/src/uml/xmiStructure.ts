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
// - A connector between ports and parts of one box is that box's `ownedConnector`, its ends
//   `uml:ConnectorEnd`s whose `role` is the port or part at each end. UML 2.5.1 derives its kind
//   (assembly, delegation): Drillgram keeps it as drawn in its extension, with the ends' multiplicities.
//   A connector between ports or parts of different boxes is left to the mapping of what no slice maps.

const COMPONENT_PARTS = [...CLASSIFIER_PARTS, 'provided', 'required']
const PORT_PARTS = [...NAMED_PARTS, 'type', 'multiplicity', 'provided', 'required']
const PART_PARTS = [...NAMED_PARTS, 'type', 'multiplicity']

/** The box a port or a part belongs to: the one a port is stuck on, else the one it stands in. */
function holderOf(element: DiagramElement, context: XmiContext): string | undefined {
  return element.uml?.metaclass === 'Port' && element.attachedTo !== undefined ? element.attachedTo : context.ownerOf(element.id)
}

function feature(element: DiagramElement, context: XmiContext): XmiNode {
  const uml = element.uml!
  const type = context.typeOf(uml.type)
  const multiplicity = xmiMultiplicity(uml.multiplicity, element.id)
  const port = uml.metaclass === 'Port'
  return {
    tag: 'ownedAttribute',
    owner: holderOf(element, context),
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
    const holder = context ? holderOf(element, context) : undefined
    return hasOnly(uml, uml.metaclass === 'Port' ? PORT_PARTS : PART_PARTS) && holder !== element.id && isStructured(context?.boxOf(holder))
  },
  metaclass: (element) => element.uml!.metaclass,
  takesRelationship: (link, context) => {
    if (link.uml?.metaclass !== 'Connector' || !connectionHasOnly(link) || !context) return false
    const ends = [link.from, link.to].map((id) => context.boxOf(id))
    if (ends.some((end) => end === undefined || !['Port', 'Property'].includes(context.metaclassOf(end.id) ?? ''))) return false
    return holderOf(ends[0]!, context) === holderOf(ends[1]!, context)
  },
  write: ({ elements, relationships }, context) => [
    ...elements.map((element) => (element.uml!.metaclass === 'Component' ? xmiClassifier(context, element, 'Component') : feature(element, context))),
    ...relationships.map((link): XmiNode => {
      const id = context.relationshipId(link)
      const end = (at: 'source' | 'target', role: string): XmiNode => ({ tag: 'end', attributes: { 'xmi:type': 'uml:ConnectorEnd', 'xmi:id': `${id}.${at}`, role } })
      return {
        tag: 'ownedConnector',
        owner: holderOf(context.boxOf(link.from)!, context),
        attributes: { 'xmi:type': 'uml:Connector', 'xmi:id': id, name: link.label },
        children: [end('source', link.from), end('target', link.to)],
        drillgram: { kind: link.uml!.kind },
        drillgramParts: xmiEndsKept(link.uml!),
      }
    }),
  ],
}
