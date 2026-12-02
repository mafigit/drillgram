import type { DiagramElement } from '../diagram/model'
import type { XmiContext, XmiMapper, XmiNode } from './xmiWrite'

// OCL constraints in XMI 2.5.1 (UML 10/15, constraint.ts): each a `uml:Constraint`, its OCL a
// `uml:OpaqueExpression` in the language `OCL`, its text as written (the clauses with their context,
// over lines if so). One stuck on a box that is written as a namespace is that box's `ownedRule`
// and constrains it (`constrainedElement`); any other is a packaged element of the model. The
// note's look (its shape, the box it is stuck on) is Drillgram's extension, as any box's. One with
// features, or one an association, a generalization or a realization touches (they join
// classifiers), is what no slice maps yet (xmiUnmapped.ts), its OCL in the extension.

/** What UML keeps rules in: the metaclasses of the file that are namespaces. */
const NAMESPACES = new Set([
  'Class', 'Interface', 'DataType', 'PrimitiveType', 'Enumeration', 'Stereotype', 'Package', 'Model', 'Profile',
  'Component', 'Node', 'Device', 'ExecutionEnvironment', 'Artifact', 'Actor', 'UseCase', 'Association',
  'StateMachine', 'Activity', 'Interaction', 'State', 'Operation',
])

/** What joins classifiers only, and so no constraint. */
const CLASSIFIERS_ONLY: readonly string[] = ['Association', 'Generalization', 'Realization']

/** A constraint's own box: no features, which a `uml:Constraint` has no place for, and no line that joins classifiers. */
const isConstraint = (element: DiagramElement, context?: XmiContext) =>
  element.uml?.metaclass === 'Constraint' &&
  !element.uml.attributes?.length &&
  !element.uml.operations?.length &&
  !element.uml.literals?.length &&
  !(context?.diagram.relationships ?? []).some((link) => (link.from === element.id || link.to === element.id) && CLASSIFIERS_ONLY.includes(link.uml?.metaclass ?? ''))

/** The box a constraint is the rule of: the one it is stuck on, when that is a namespace. */
function ownerOf(element: DiagramElement, context: XmiContext): string | undefined {
  const on = element.attachedTo
  if (on === undefined || !context.diagram.elements.some((one) => one.id === on)) return undefined
  return NAMESPACES.has(context.metaclassOf(on) ?? '') ? on : undefined
}

export const xmiConstraintMapper: XmiMapper = {
  name: 'OCL constraints',
  takesElement: isConstraint,
  metaclass: () => 'Constraint',
  takesRelationship: () => false,
  write: ({ elements }, context) =>
    elements.map((element): XmiNode => {
      const owner = ownerOf(element, context)
      return {
        tag: owner === undefined ? 'packagedElement' : 'ownedRule',
        attributes: { 'xmi:type': 'uml:Constraint', 'xmi:id': element.id, name: element.name, constrainedElement: owner },
        children: [
          {
            tag: 'specification',
            attributes: { 'xmi:type': 'uml:OpaqueExpression', 'xmi:id': `${element.id}.specification` },
            children: [
              { tag: 'body', text: element.uml?.specification ?? '' },
              { tag: 'language', text: 'OCL' },
            ],
          },
        ],
        ...(owner !== undefined && { owner }),
      }
    }),
}
