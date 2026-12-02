import { xmiClassifier, xmiEndsKept } from './xmiClass'
import { connectionHasOnly, hasOnly, NAMED_PARTS } from './xmiParts'
import { UML_TYPE_METACLASSES } from './xmiWrite'
import type { XmiMapper, XmiNode } from './xmiWrite'

// The use case diagram in XMI 2.5.1 (UML 3/15; its mapping #37, part A):
//
// - An actor is a `uml:Actor`, a use case a `uml:UseCase`. Neither owns attributes or operations in
//   UML: one that has them is left to the mapping of what no slice maps (a class, its metaclass kept).
// - A use case's subject is the box it stands in (the frame of a use case diagram opened inside its
//   subject), when that is written as a classifier: `subject`.
// - An include is kept by its base, the source (`include`, `addition` the use case it includes); an
//   extend by the extension, the source (`extend`, `extendedCase` the one it extends). An extend's
//   extension point is a `uml:ExtensionPoint` of the extended use case, one per name, which the extend
//   names as its `extensionLocation`. Both need use cases at their ends; any other is left as a dependency.
// - Their ends (a relationship's multiplicities, as drawn) are kept in Drillgram's extension.

const USE_CASE_METACLASSES = ['Actor', 'UseCase']
/** An actor and a use case: abstract, literals (kept aside), but no features. */
const PARTS = [...NAMED_PARTS, 'isAbstract', 'literals']

/** Actors and use cases, and the includes and extends between use cases. */
export const xmiUseCaseMapper: XmiMapper = {
  name: 'actors, use cases, their includes and extends',
  takesElement: (element) => USE_CASE_METACLASSES.includes(element.uml?.metaclass ?? '') && hasOnly(element.uml, PARTS),
  metaclass: (element) => element.uml!.metaclass,
  takesRelationship: (link, context) =>
    (link.uml?.metaclass === 'Include' || link.uml?.metaclass === 'Extend') &&
    connectionHasOnly(link) &&
    context?.metaclassOf(link.from) === 'UseCase' &&
    context.metaclassOf(link.to) === 'UseCase',
  write: ({ elements, relationships }, context) => {
    const nodes = new Map<string, XmiNode>()
    for (const element of elements) {
      const node = xmiClassifier(context, element, element.uml!.metaclass)
      const subject = context.ownerOf(element.id)
      if (element.uml!.metaclass === 'UseCase' && subject !== undefined && UML_TYPE_METACLASSES.includes(context.metaclassOf(subject) ?? '')) {
        node.attributes = { ...node.attributes, subject }
      }
      nodes.set(element.id, node)
    }
    // The extension points of each extended use case, by name, in the order of the extends.
    const points = new Map<string, string[]>()
    const pointId = (useCase: string, name: string) => {
      const names = points.get(useCase) ?? []
      if (!names.includes(name)) names.push(name)
      points.set(useCase, names)
      return `${useCase}.extensionPoint.${names.indexOf(name) + 1}`
    }
    const links = relationships.map((link): XmiNode => {
      const uml = link.uml!
      const id = context.relationshipId(link)
      if (uml.metaclass === 'Include') {
        return { tag: 'include', owner: link.from, attributes: { 'xmi:type': 'uml:Include', 'xmi:id': id, name: link.label, addition: link.to }, drillgramParts: xmiEndsKept(uml) }
      }
      return {
        tag: 'extend',
        owner: link.from,
        attributes: {
          'xmi:type': 'uml:Extend',
          'xmi:id': id,
          name: link.label,
          extendedCase: link.to,
          extensionLocation: uml.extensionPoint === undefined ? undefined : pointId(link.to, uml.extensionPoint),
        },
        drillgramParts: xmiEndsKept(uml),
      }
    })
    for (const [useCase, names] of points) {
      const node = nodes.get(useCase)!
      node.children = [
        ...(node.children ?? []),
        ...names.map((name, at) => ({ tag: 'extensionPoint', attributes: { 'xmi:type': 'uml:ExtensionPoint', 'xmi:id': `${useCase}.extensionPoint.${at + 1}`, name } })),
      ]
    }
    return [...nodes.values(), ...links]
  },
}
