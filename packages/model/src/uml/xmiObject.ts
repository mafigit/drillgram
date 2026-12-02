import type { DiagramElement, Relationship } from '../diagram/model'
import { xmiClassMapper, xmiEndsKept } from './xmiClass'
import { connectionHasOnly, hasOnly, NAMED_PARTS, xmiBody } from './xmiParts'
import { UML_TYPE_METACLASSES } from './xmiWrite'
import type { XmiContext, XmiMapper, XmiNode } from './xmiWrite'

// The object diagram in XMI 2.5.1 (UML 9/15, J110; its mapping #37, part A):
//
// - An object is a `uml:InstanceSpecification`; its class (`classifier`) is the classifier of that
//   name, as a feature's type is. Its slots are `uml:Slot`s whose `definingFeature` is the attribute
//   of that name of its class, each value an opaque expression with the text as written (`42`,
//   `"Ann"`). When a slot names no attribute of a class of the diagram, all its slots are kept in
//   Drillgram's extension instead, as before.
// - A link is an instance specification too, whose classifier is the association it is an instance of
//   (the association of the diagram labelled as its `association`), with a slot for each end of the
//   association whose value is the object at that end (`uml:InstanceValue`). A link of no such
//   association, or between what are no objects, is left to the mapping of what no slice maps.

const PARTS = [...NAMED_PARTS, 'classifier', 'slots']

/** The box an object's classifier names: the first of that name written as a classifier, as `typeOf` finds it. */
function classifierBox(context: XmiContext, name: string | undefined): DiagramElement | undefined {
  return name === undefined ? undefined : context.diagram.elements.find((one) => one.name === name && UML_TYPE_METACLASSES.includes(context.metaclassOf(one.id) ?? ''))
}

/** The association a link is an instance of: the first of its name the class diagram's mapping writes. */
function associationOf(context: XmiContext, link: Relationship): Relationship | undefined {
  const name = link.uml?.association
  return context.diagram.relationships.find((one) => one.uml?.metaclass === 'Association' && one.label === name && xmiClassMapper.takesRelationship(one, context))
}

function instance(context: XmiContext, element: DiagramElement): XmiNode {
  const uml = element.uml!
  const type = context.typeOf(uml.classifier)
  const of = classifierBox(context, uml.classifier)
  const attributes = of?.uml?.attributes ?? []
  const slots = uml.slots ?? []
  const native = slots.every((slot) => attributes.some((attribute) => attribute.name === slot.feature))
  return {
    tag: 'packagedElement',
    attributes: { 'xmi:type': 'uml:InstanceSpecification', 'xmi:id': element.id, name: element.name, visibility: uml.visibility, classifier: type.attribute },
    children: [
      ...type.children.map((child) => ({ ...child, tag: 'classifier' })),
      ...(native
        ? slots.map((slot, at): XmiNode => {
            const id = `${element.id}.slot.${at + 1}`
            return {
              tag: 'slot',
              attributes: { 'xmi:type': 'uml:Slot', 'xmi:id': id, definingFeature: `${of!.id}.attribute.${attributes.findIndex((attribute) => attribute.name === slot.feature) + 1}` },
              children: slot.value === undefined ? [] : [{ tag: 'value', attributes: { 'xmi:type': 'uml:OpaqueExpression', 'xmi:id': `${id}.value` }, children: [xmiBody(slot.value)] }],
            }
          })
        : []),
    ],
    drillgramParts: native ? [] : slots.map((slot): XmiNode => ({ tag: 'slot', attributes: { feature: slot.feature, value: slot.value } })),
  }
}

function link(context: XmiContext, relationship: Relationship): XmiNode {
  const id = context.relationshipId(relationship)
  const association = context.relationshipId(associationOf(context, relationship)!)
  const slot = (at: 'source' | 'target', object: string): XmiNode => ({
    tag: 'slot',
    attributes: { 'xmi:type': 'uml:Slot', 'xmi:id': `${id}.${at}`, definingFeature: `${association}.${at}` },
    children: [{ tag: 'value', attributes: { 'xmi:type': 'uml:InstanceValue', 'xmi:id': `${id}.${at}.value`, instance: object } }],
  })
  return {
    tag: 'packagedElement',
    attributes: { 'xmi:type': 'uml:InstanceSpecification', 'xmi:id': id, name: relationship.label, classifier: association },
    children: [slot('source', relationship.from), slot('target', relationship.to)],
    drillgramParts: xmiEndsKept(relationship.uml!),
  }
}

/** Objects with their slots, and the links between them. */
export const xmiObjectMapper: XmiMapper = {
  name: 'objects and their links',
  takesElement: (element) => element.uml?.metaclass === 'InstanceSpecification' && hasOnly(element.uml, PARTS),
  metaclass: () => 'InstanceSpecification',
  takesRelationship: (relationship, context) =>
    relationship.uml?.metaclass === 'Link' &&
    connectionHasOnly(relationship) &&
    context !== undefined &&
    context.metaclassOf(relationship.from) === 'InstanceSpecification' &&
    context.metaclassOf(relationship.to) === 'InstanceSpecification' &&
    associationOf(context, relationship) !== undefined,
  write: ({ elements, relationships }, context) => [...elements.map((element) => instance(context, element)), ...relationships.map((one) => link(context, one))],
}
