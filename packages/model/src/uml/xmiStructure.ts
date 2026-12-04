import type { DiagramElement, Relationship } from '../diagram/model'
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
// - A port stuck on a part is one of the part's type (in UML 2.5.1 a part's ports are its
//   type's), a box of the diagram written as a structured classifier or a class of the file's own in
//   "Types" (`classifierOf`). A part of no type gets a class of its own there, named as the part,
//   which types it and owns its ports (`partTypeOf`, #43): the part itself stays of no type, which
//   Drillgram's extension of that class says. A port is composite, as UML asks (`port_aggregation`).
// - A connector is a `uml:Connector`, its ends `uml:ConnectorEnd`s whose `role` is the port or part
//   at each end and, for a port of a part, `partWithPort` that part. The classifier whose
//   roles its ends are owns it (`ownedConnector`): the box a part stands in, the box a port is
//   stuck on or whose frame it is on. UML asks it to own both roles, or the parts whose ports they
//   are (`roles`, 11.8.10). Between the ports of two boxes (two components on the Overview) no box
//   does: a class of the file's own named after the diagram ("Orders context", `drillgram-context`)
//   has a part for each of the two boxes, owns the connector, and each end reaches its port through
//   its part (#43, found by Eclipse UML2). A connector UML has no owner for (a port of one box and
//   a part in another) is left to the mapping of what no slice maps.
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

/**
 * The classifier that owns a port or a part: a port of a part is its type's, a class of the part's
 * own when it has no type (#43); any other its box's.
 */
function ownerOf(element: DiagramElement, context: XmiContext): string | undefined {
  const part = partOf(element, context)
  if (part === undefined) return holderOf(element, context)
  const type = context.boxOf(part)?.uml?.type
  return type === undefined ? context.partTypeOf(part, true) : context.classifierOf(type)
}

/** What a connector's end is: the classifier whose role it is, and the part it is reached through. */
function endOf(id: string, context: XmiContext): { roleOf: string | undefined; part?: string } {
  const box = context.boxOf(id)!
  const part = partOf(box, context)
  return part === undefined ? { roleOf: holderOf(box, context) } : { roleOf: context.ownerOf(part), part }
}

/** The class of the file's own that owns the connectors between the ports of two boxes (#43). */
export const CONTEXT_ID = 'drillgram-context'
/** Its part for a box: a property typed by the box. */
const contextPart = (box: string) => `${CONTEXT_ID}-${box}`

/**
 * The name of the class of the context: the diagram's, "Orders context", unlike any box's, as UML asks
 * of the members of a namespace (`members_distinguishable`, found by Eclipse UML2).
 */
function contextName(context: XmiContext): string {
  const taken = new Set(context.diagram.elements.map((one) => one.name))
  const base = `${context.diagram.title?.trim() || 'Diagram'} context`
  let name = base
  for (let n = 2; taken.has(name); n++) name = `${base} ${n}`
  return name
}

/**
 * Who owns a connector and through which part each end is reached: the classifier whose roles both
 * ends are; between the ports of two boxes no box owns, the class of the context, through its part
 * for each box; none when UML has no owner for it.
 */
function placed(link: Relationship, context: XmiContext): { owner: string; parts: [string | undefined, string | undefined]; viaContext: boolean } | undefined {
  const [from, to] = [endOf(link.from, context), endOf(link.to, context)]
  if (from.roleOf !== undefined && from.roleOf === to.roleOf) return { owner: from.roleOf, parts: [from.part, to.part], viaContext: false }
  const portOfBox = (id: string, end: { roleOf: string | undefined; part?: string }) => end.part === undefined && end.roleOf !== undefined && context.metaclassOf(id) === 'Port'
  if (portOfBox(link.from, from) && portOfBox(link.to, to)) return { owner: CONTEXT_ID, parts: [contextPart(from.roleOf!), contextPart(to.roleOf!)], viaContext: true }
  return undefined
}

function feature(element: DiagramElement, context: XmiContext): XmiNode {
  const uml = element.uml!
  const type = context.typeOf(uml.type)
  const multiplicity = xmiMultiplicity(uml.multiplicity, element.id)
  // A part of no type whose ports are written is typed by the class of its own that owns them (#43).
  const own = uml.metaclass === 'Property' && uml.type === undefined ? context.partTypeOf(element.id) : undefined
  return {
    tag: 'ownedAttribute',
    owner: ownerOf(element, context),
    attributes: {
      'xmi:type': `uml:${uml.metaclass}`,
      'xmi:id': element.id,
      name: element.name,
      visibility: uml.visibility,
      // A port too (`port_aggregation`, 11.8.14).
      aggregation: 'composite',
      type: own ?? type.attribute,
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
    return placed(link, context) !== undefined
  },
  write: ({ elements, relationships }, context) => {
    const connectors = relationships.map((link) => ({ link, at: placed(link, context)! }))
    // The class of the context, when a connector needs it: a part for each box whose port it joins, in their order.
    const joined = connectors.filter(({ at }) => at.viaContext).flatMap(({ link }) => [link.from, link.to].map((end) => endOf(end, context).roleOf!))
    const boxes = [...new Set(joined)]
    const owner: XmiNode[] =
      boxes.length === 0
        ? []
        : [
            {
              tag: 'packagedElement',
              attributes: { 'xmi:type': 'uml:Class', 'xmi:id': CONTEXT_ID, name: contextName(context) },
              drillgram: { role: 'context' },
              children: boxes.map((box): XmiNode => ({
                tag: 'ownedAttribute',
                attributes: { 'xmi:type': 'uml:Property', 'xmi:id': contextPart(box), name: context.boxOf(box)?.name, aggregation: 'composite', type: box },
              })),
            },
          ]
    return [
      ...elements.map((element) => (element.uml!.metaclass === 'Component' ? xmiClassifier(context, element, 'Component') : feature(element, context))),
      ...owner,
      ...connectors.map(({ link, at }): XmiNode => {
        const id = context.relationshipId(link)
        const end = (side: 'source' | 'target', role: string, part: string | undefined): XmiNode => ({
          tag: 'end',
          attributes: { 'xmi:type': 'uml:ConnectorEnd', 'xmi:id': `${id}.${side}`, role, partWithPort: part },
        })
        return {
          tag: 'ownedConnector',
          owner: at.owner,
          attributes: { 'xmi:type': 'uml:Connector', 'xmi:id': id, name: link.label },
          children: [end('source', link.from, at.parts[0]), end('target', link.to, at.parts[1])],
          drillgram: { kind: link.uml!.kind },
          drillgramParts: xmiEndsKept(link.uml!),
        }
      }),
    ]
  },
}
