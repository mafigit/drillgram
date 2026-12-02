import { xmiClassifier, xmiEndsKept } from './xmiClass'
import type { XmiMapper, XmiNode } from './xmiWrite'

// What no mapping of a UML slice writes yet, in XMI 2.5.1 (issue #36): the boxes and connections of
// the diagrams that came after the class diagram (an actor, a use case, a state, a node of an
// activity; an include, an extend, a transition, a flow) until each slice brings its own mapping.
//
// - A box is a `uml:Class` with its features, as the class diagram writes one.
// - A connection is a `uml:Dependency` from its source to its target, its label its name.
// - Its metaclass and its parts (a pseudostate's kind, a port's or a part's type and multiplicity,
//   the interfaces provided and required, an object's classifier and slots; an extension point, a
//   trigger, a guard, an effect, interrupting, an import's visibility, a link's association, a
//   connector's kind, the ends) are in Drillgram's extension, so that the import (#37) gets the
//   same diagram back. Its stereotypes are applied as any box's.
//
// It comes last in `XMI_MAPPERS`: a slice's own mapping, before it, takes its metaclasses first.

/** Every box and connection with `uml` data that no mapping before this one takes. */
export const xmiUnmappedMapper: XmiMapper = {
  name: 'what no slice maps yet',
  takesElement: (element) => element.uml !== undefined,
  metaclass: () => 'Class',
  takesRelationship: (link) => link.uml !== undefined,
  write: ({ elements, relationships }, context) => [
    ...elements.map((element): XmiNode => {
      const uml = element.uml
      const node = xmiClassifier(context, element, 'Class')
      // A port's or a part's type and multiplicity (J109; the interfaces are xmiClassifier's), an
      // object's classifier and its slots (J110), the interaction an interaction overview's node names
      // (J116), each as it is kept.
      return {
        ...node,
        drillgram: { metaclass: uml?.metaclass, kind: uml?.kind, classifier: uml?.classifier, type: uml?.type, multiplicity: uml?.multiplicity, interaction: uml?.interaction, specification: uml?.specification },
        drillgramParts: [...(node.drillgramParts ?? []), ...(uml?.slots ?? []).map((slot): XmiNode => ({ tag: 'slot', attributes: { feature: slot.feature, value: slot.value } }))],
      }
    }),
    ...relationships.map((link): XmiNode => {
      const uml = link.uml!
      return {
        tag: 'packagedElement',
        attributes: { 'xmi:type': 'uml:Dependency', 'xmi:id': context.relationshipId(link), name: link.label, client: link.from, supplier: link.to },
        drillgram: {
          metaclass: uml.metaclass,
          extensionPoint: uml.extensionPoint,
          trigger: uml.trigger,
          guard: uml.guard,
          effect: uml.effect,
          interrupting: uml.interrupting ? 'true' : undefined,
          visibility: uml.visibility,
          association: uml.association,
          kind: uml.kind,
        },
        drillgramParts: xmiEndsKept(uml),
      }
    }),
  ],
}
