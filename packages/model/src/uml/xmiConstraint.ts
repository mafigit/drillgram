import type { DiagramElement, Relationship } from '../diagram/model'
import { constraintClauses } from './constraint'
import type { ConstraintClause } from './constraint'
import { hasOnly, NAMED_PARTS } from './xmiParts'
import type { XmiContext, XmiMapper, XmiNode } from './xmiWrite'

// OCL constraints in XMI 2.5.1 (UML 10/15, constraint.ts; #42): each clause of a constraint is a
// `uml:Constraint`, its OCL a `uml:OpaqueExpression` in the language `OCL` whose body is the
// expression alone (`self.age >= 0`, not `inv: self.age >= 0`), as other tools read it. Its
// clauses are read off its words (`constraintClauses`), not parsed: the parser is loaded only to
// check. The first clause has the box's id, the others `<id>.2`, `<id>.3`.
//
// - A pre- or postcondition and a body are rules of their operation (`ownedRule`), which names
//   them its `precondition`, `postcondition` or `bodyCondition` and which they constrain.
// - A constraint on a connection (#42) constrains that relationship: the rule of an association
//   (a namespace), a packaged element beside any other.
// - Any other clause is the `ownedRule` of the box it is stuck on when that is written as a
//   namespace, else a packaged element of the model; it constrains the classifier its context
//   names, else that box.
//
// The whole text as written, the kind of a clause where UML has no place for it (a pre- or
// postcondition of an operation the class has not), and the note's look (its shape, the box it is
// stuck on) are Drillgram's extension. One with what a constraint has no place for (features,
// abstract), or one an association, a generalization or a realization touches (they join
// classifiers), is left to the mapping of what no slice maps (xmiUnmapped.ts), its OCL in the
// extension. Read back by uml/xmiRead.ts, other tools' OCL too.

/** What UML keeps rules in: the metaclasses of the file that are namespaces. */
const NAMESPACES = new Set([
  'Class', 'Interface', 'DataType', 'PrimitiveType', 'Enumeration', 'Stereotype', 'Package', 'Model', 'Profile',
  'Component', 'Node', 'Device', 'ExecutionEnvironment', 'Artifact', 'Actor', 'UseCase', 'Association',
  'StateMachine', 'Activity', 'Interaction', 'State', 'Operation',
])

/** What joins classifiers only, and so no constraint. */
const CLASSIFIERS_ONLY: readonly string[] = ['Association', 'Generalization', 'Realization']

/** The relationships that are namespaces, which keep their rules: an association, a communication path. */
const RULING_RELATIONSHIPS: readonly string[] = ['Association', 'CommunicationPath']

/** Where UML keeps an operation's rule of each kind. */
const OPERATION_ROLE = { pre: 'precondition', post: 'postcondition', body: 'bodyCondition' } as const

/**
 * A constraint's own box: nothing but what a `uml:Constraint` has a place for (no features, not
 * abstract: `hasOnly`, as every mapping asks), and no line that joins classifiers.
 */
const isConstraint = (element: DiagramElement, context?: XmiContext) =>
  element.uml?.metaclass === 'Constraint' &&
  hasOnly(element.uml, [...NAMED_PARTS, 'specification']) &&
  !(context?.diagram.relationships ?? []).some((link) => (link.from === element.id || link.to === element.id) && CLASSIFIERS_ONLY.includes(link.uml?.metaclass ?? ''))

/** The box a constraint is stuck on, when it is written as a namespace. */
function namespaceOf(id: string | undefined, context: XmiContext): string | undefined {
  if (id === undefined || !context.diagram.elements.some((one) => one.id === id)) return undefined
  return NAMESPACES.has(context.metaclassOf(id) ?? '') ? id : undefined
}

/** The box a clause's context names: a box of the diagram of that name written as a namespace. */
function classifierOf(clause: ConstraintClause, context: XmiContext): string | undefined {
  const name = clause.context?.classifier
  if (name === undefined) return undefined
  return context.diagram.elements.find((one) => one.name === name && NAMESPACES.has(context.metaclassOf(one.id) ?? ''))?.id
}

/** The id of an operation as the classifiers write it (xmiClass.ts): `<box>.operation.<n>`. */
function operationOf(box: string | undefined, name: string | undefined, context: XmiContext): string | undefined {
  if (box === undefined || name === undefined) return undefined
  const at = (context.boxOf(box)?.uml?.operations ?? []).findIndex((operation) => operation.name === name)
  return at < 0 ? undefined : `${box}.operation.${at + 1}`
}

/** Where a clause is written, and what it constrains. */
interface Placed {
  tag: 'ownedRule' | 'packagedElement'
  owner?: string
  ownerAttribute?: string
  constrained?: string
  /** Its kind, where UML has no place that says it. */
  kind?: string
}

function place(element: DiagramElement, clause: ConstraintClause | undefined, link: Relationship | undefined, context: XmiContext): Placed {
  const stuck = namespaceOf(element.attachedTo, context)
  const named = clause ? classifierOf(clause, context) : undefined
  if (clause && (clause.kind === 'pre' || clause.kind === 'post' || clause.kind === 'body')) {
    const operation = operationOf(named ?? stuck, clause.context?.operation, context)
    if (operation !== undefined) return { tag: 'ownedRule', owner: operation, ownerAttribute: OPERATION_ROLE[clause.kind], constrained: operation }
  }
  const kind = clause && clause.kind !== 'inv' ? clause.kind : undefined
  if (link) {
    const id = context.relationshipId(link)
    return RULING_RELATIONSHIPS.includes(link.uml?.metaclass ?? '') ? { tag: 'ownedRule', owner: id, constrained: id, kind } : { tag: 'packagedElement', constrained: id, kind }
  }
  if (stuck !== undefined) return { tag: 'ownedRule', owner: stuck, constrained: named ?? stuck, kind }
  return { tag: 'packagedElement', constrained: named ?? element.attachedTo, kind }
}

function constraintNodes(element: DiagramElement, context: XmiContext): XmiNode[] {
  const specification = element.uml?.specification ?? ''
  const clauses = constraintClauses(specification)
  const link = context.diagram.relationships.find((one) => one.constraints?.includes(element.id))
  // A text with no clause it can read off (one that does not parse): written whole, as it is.
  const parts: (ConstraintClause | undefined)[] = clauses.length > 0 ? clauses : [undefined]
  return parts.map((clause, at): XmiNode => {
    const id = at === 0 ? element.id : `${element.id}.${at + 1}`
    const placed = place(element, clause, link, context)
    const body = clause?.expression ?? specification
    return {
      tag: placed.tag,
      attributes: {
        'xmi:type': 'uml:Constraint',
        'xmi:id': id,
        name: at === 0 ? element.name : clause?.name,
        visibility: at === 0 ? element.uml?.visibility : undefined,
        constrainedElement: placed.constrained,
      },
      children: [
        {
          tag: 'specification',
          attributes: { 'xmi:type': 'uml:OpaqueExpression', 'xmi:id': `${id}.specification` },
          children: [
            { tag: 'body', text: body },
            { tag: 'language', text: 'OCL' },
          ],
        },
      ],
      // The whole text on the first; the others are its clauses, which Drillgram reads with it.
      drillgram: at === 0 ? { specification: body === specification ? undefined : specification, clause: placed.kind } : { clauseOf: element.id, clause: placed.kind },
      ...(placed.owner !== undefined && { owner: placed.owner }),
      ...(placed.ownerAttribute !== undefined && { ownerAttribute: placed.ownerAttribute }),
    }
  })
}

export const xmiConstraintMapper: XmiMapper = {
  name: 'OCL constraints',
  takesElement: isConstraint,
  metaclass: () => 'Constraint',
  takesRelationship: () => false,
  write: ({ elements }, context) => elements.flatMap((element) => constraintNodes(element, context)),
}
