import type { DiagramElement, Relationship } from '../diagram/model'
import type { UmlAttribute, UmlConnection, UmlEnd, UmlOperation, UmlParameter } from './model'
import { ELEMENT_PARTS } from './model'
import { CLASSIFIER_PARTS, connectionHasOnly, hasOnly } from './xmiParts'
import { UML_TYPE_METACLASSES, xmiFlag, xmiMultiplicity, xmiOpaque } from './xmiWrite'
import type { XmiContext, XmiMapper, XmiNode } from './xmiWrite'

// The class diagram in XMI 2.5.1 (issue #36): the mapping of classifiers, their features and the
// relationships between them, and of any box or relationship that is no UML element at all.
//
// - A classifier is a packaged element of its metaclass (`uml:Class`, `uml:Interface`,
//   `uml:Enumeration`, `uml:DataType`); a box that is no UML element is a `uml:Class` (diagram/xmi.ts
//   says so in Drillgram's extension and keeps its C4 kind as a stereotype).
// - Its attributes are `ownedAttribute`s, its operations `ownedOperation`s with their parameters and
//   the returned type as a parameter of the direction `return`, an enumeration's literals
//   `ownedLiteral`s. A multiplicity is its bounds; a default an opaque expression with its text.
// - An association has its two ends as `ownedEnd`s, the source's first: each typed by the box at
//   that end, named by its role, with its multiplicity; the navigable ones are `navigableOwnedEnd`.
//   The diamond, drawn and kept on the end of the whole, is the `aggregation` of the other end.
// - A generalization is kept by its specific classifier, the source; a realization of an interface
//   by a class as its `interfaceRealization`; any other realization, a dependency, and a relationship
//   that is no UML one (a `uml:Usage`, C4's "uses") are packaged elements of the model.
//
// What UML says otherwise or has no place for is in Drillgram's extension: a multiplicity whose
// bounds print otherwise (`1..1`), an end said not navigable (UML has navigable or not), the label of
// a generalization (it has no name), the ends of a relationship that is no association, literals of
// what is no enumeration.

const ref = (context: XmiContext, name: string | undefined) => {
  const type = context.typeOf(name)
  return { attributes: { type: type.attribute }, children: type.children }
}

function attribute(context: XmiContext, owner: string, feature: UmlAttribute, at: number): XmiNode {
  const id = `${owner}.attribute.${at + 1}`
  const type = ref(context, feature.type)
  const multiplicity = xmiMultiplicity(feature.multiplicity, id)
  return {
    tag: 'ownedAttribute',
    attributes: {
      'xmi:type': 'uml:Property',
      'xmi:id': id,
      name: feature.name,
      visibility: feature.visibility,
      isStatic: xmiFlag(feature.isStatic),
      isReadOnly: xmiFlag(feature.isReadOnly),
      isDerived: xmiFlag(feature.isDerived),
      ...type.attributes,
    },
    children: [...type.children, ...multiplicity.children, ...xmiOpaque('defaultValue', `${id}.default`, feature.defaultValue)],
    drillgram: { multiplicity: multiplicity.written },
  }
}

function parameter(context: XmiContext, id: string, feature: UmlParameter | { returnType: string }): XmiNode {
  const returned = 'returnType' in feature
  const type = ref(context, returned ? feature.returnType : feature.type)
  const multiplicity = xmiMultiplicity(returned ? undefined : feature.multiplicity, id)
  return {
    tag: 'ownedParameter',
    attributes: { 'xmi:type': 'uml:Parameter', 'xmi:id': id, name: returned ? undefined : feature.name, direction: returned ? 'return' : feature.direction, ...type.attributes },
    children: [...type.children, ...multiplicity.children, ...xmiOpaque('defaultValue', `${id}.default`, returned ? undefined : feature.defaultValue)],
    drillgram: { multiplicity: multiplicity.written },
  }
}

function operation(context: XmiContext, owner: string, feature: UmlOperation, at: number): XmiNode {
  const id = `${owner}.operation.${at + 1}`
  return {
    tag: 'ownedOperation',
    attributes: {
      'xmi:type': 'uml:Operation',
      'xmi:id': id,
      name: feature.name,
      visibility: feature.visibility,
      isStatic: xmiFlag(feature.isStatic),
      isAbstract: xmiFlag(feature.isAbstract),
      isQuery: xmiFlag(feature.isQuery),
    },
    children: [
      ...(feature.parameters ?? []).map((one, i) => parameter(context, `${id}.parameter.${i + 1}`, one)),
      ...(feature.returnType === undefined ? [] : [parameter(context, `${id}.return`, { returnType: feature.returnType })]),
    ],
  }
}

/** A box as a packaged element of a metaclass, its own (a classifier's) or `Class`, with its features. */
export function xmiClassifier(context: XmiContext, element: DiagramElement, metaclass: string = element.uml?.metaclass ?? 'Class'): XmiNode {
  const { uml } = element
  const literals = uml?.literals ?? []
  const enumeration = metaclass === 'Enumeration'
  return {
    tag: 'packagedElement',
    attributes: { 'xmi:type': `uml:${metaclass}`, 'xmi:id': element.id, name: element.name, visibility: uml?.visibility, isAbstract: xmiFlag(uml?.isAbstract) },
    children: [
      ...(uml?.attributes ?? []).map((feature, at) => attribute(context, element.id, feature, at)),
      ...(uml?.operations ?? []).map((feature, at) => operation(context, element.id, feature, at)),
      ...(enumeration ? literals.map((name, at) => ({ tag: 'ownedLiteral', attributes: { 'xmi:type': 'uml:EnumerationLiteral', 'xmi:id': `${element.id}.literal.${at + 1}`, name } })) : []),
    ],
    drillgramParts: [
      ...(enumeration ? [] : literals.map((name) => ({ tag: 'literal', attributes: { name } }))),
      // The interfaces it provides and requires (J109), by name: what UML derives from realizations and usages.
      ...(['provided', 'required'] as const).flatMap((way) => (uml?.[way] ?? []).map((name) => ({ tag: 'interface', attributes: { way, name } }))),
    ],
  }
}

/** One end of an association: typed by the box at that end. The diamond of the other end is its aggregation. */
function associationEnd(id: string, association: string, type: string, end: UmlEnd | undefined, other: UmlEnd | undefined): XmiNode {
  const multiplicity = xmiMultiplicity(end?.multiplicity, id)
  return {
    tag: 'ownedEnd',
    attributes: { 'xmi:type': 'uml:Property', 'xmi:id': id, name: end?.role, type, association, aggregation: other?.aggregation },
    children: multiplicity.children,
    drillgram: { navigable: end?.navigable === false ? 'false' : undefined, multiplicity: multiplicity.written },
  }
}

/** The ends of a relationship that is no association, kept as they were said. */
export function xmiEndsKept(uml: UmlConnection): XmiNode[] {
  return (['source', 'target'] as const).flatMap((at) => {
    const end = uml[at]
    if (!end) return []
    return [{ tag: 'end', attributes: { at, multiplicity: end.multiplicity, role: end.role, navigable: end.navigable === undefined ? undefined : String(end.navigable), aggregation: end.aggregation } }]
  })
}

/**
 * An association, or a kind of it (a communication path, J110), with its two ends as `ownedEnd`s, the
 * source's first: each typed by the box at that end, named by its role, with its multiplicity; the
 * navigable ones are `navigableOwnedEnd`. The diamond is the other end's `aggregation`.
 */
export function xmiAssociation(context: XmiContext, relationship: Relationship, metaclass = 'Association'): XmiNode {
  const id = context.relationshipId(relationship)
  const { from, to, label, uml } = relationship
  const [source, target] = [`${id}.source`, `${id}.target`]
  const navigable = [uml?.source?.navigable && source, uml?.target?.navigable && target].filter(Boolean).join(' ')
  return {
    tag: 'packagedElement',
    attributes: { 'xmi:type': `uml:${metaclass}`, 'xmi:id': id, name: label, memberEnd: `${source} ${target}`, navigableOwnedEnd: navigable || undefined },
    children: [associationEnd(source, id, from, uml?.source, uml?.target), associationEnd(target, id, to, uml?.target, uml?.source)],
  }
}

function relationship(context: XmiContext, relationship: Relationship): XmiNode {
  const id = context.relationshipId(relationship)
  const { from, to, label, uml } = relationship
  const ends = { client: from, supplier: to }
  if (!uml) return { tag: 'packagedElement', attributes: { 'xmi:type': 'uml:Usage', 'xmi:id': id, name: label, ...ends } }
  const kept = xmiEndsKept(uml)
  switch (uml.metaclass as ClassRelationship) {
    case 'Association':
      return xmiAssociation(context, relationship)
    case 'Generalization':
      return { tag: 'generalization', owner: from, attributes: { 'xmi:type': 'uml:Generalization', 'xmi:id': id, general: to }, drillgram: { label }, drillgramParts: kept }
    case 'Realization':
      if (context.metaclassOf(from) === 'Class' && context.metaclassOf(to) === 'Interface') {
        return {
          tag: 'interfaceRealization',
          owner: from,
          attributes: { 'xmi:type': 'uml:InterfaceRealization', 'xmi:id': id, name: label, ...ends, contract: to, implementingClassifier: from },
          drillgramParts: kept,
        }
      }
      return { tag: 'packagedElement', attributes: { 'xmi:type': 'uml:Realization', 'xmi:id': id, name: label, ...ends }, drillgramParts: kept }
    case 'Dependency':
      return { tag: 'packagedElement', attributes: { 'xmi:type': 'uml:Dependency', 'xmi:id': id, name: label, ...ends }, drillgramParts: kept }
  }
}

/** The classifiers this mapping writes as themselves: a class diagram's. */
const CLASSIFIERS = ['Class', 'Interface', 'Enumeration', 'DataType'] as const
/** The relationships this mapping writes as themselves: a class diagram's. */
const RELATIONSHIPS = ['Association', 'Generalization', 'Realization', 'Dependency'] as const
type ClassRelationship = (typeof RELATIONSHIPS)[number]

/** The classifiers of a class diagram and their relationships; and every box and relationship that is no UML element. */
export const xmiClassMapper: XmiMapper = {
  name: 'classifiers and their relationships',
  // A classifier with a part its metaclass has no place for (a type, a slot) is left to the mapping of what no slice maps.
  takesElement: (element) =>
    element.uml === undefined || ((CLASSIFIERS as readonly string[]).includes(element.uml.metaclass) && hasOnly(element.uml, [...CLASSIFIER_PARTS, ...(ELEMENT_PARTS[element.uml.metaclass] ?? [])])),
  metaclass: (element) => element.uml?.metaclass ?? 'Class',
  // An association and a generalization join classifiers: between a port, a state or an object they
  // are left to the mapping of what no slice maps, which keeps them as dependencies.
  takesRelationship: (link, context) =>
    link.uml === undefined ||
    ((RELATIONSHIPS as readonly string[]).includes(link.uml.metaclass) &&
      connectionHasOnly(link) &&
      (!['Association', 'Generalization'].includes(link.uml.metaclass) || [link.from, link.to].every((id) => UML_TYPE_METACLASSES.includes(context?.metaclassOf(id) ?? '')))),
  write: ({ elements, relationships }, context) => [
    ...elements.map((element) => xmiClassifier(context, element)),
    ...relationships.map((link) => relationship(context, link)),
  ],
}
