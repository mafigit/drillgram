import { CLASSIFIER_KEYWORD, CONNECTION_PARTS, elementHas, isClassifier, isInstance, isOperationText, parseAttribute, parseOperation, parseSlot, printAttribute, printOperation, printSlot, tidyTaggedValues, tidyUmlConnection } from '@drillgram/model'
import type { oclProblemText, parseOcl } from '@drillgram/model/ocl'
import type { BoxShape, ConnectorKind, ElementKind, PseudostateKind, UmlAttribute, UmlClassifier, UmlConnection, UmlConnectionMetaclass, UmlElement, UmlEnd, UmlMetaclass, UmlOperation, UmlStateVertex } from '@drillgram/model'

// What a box is in UML as its form holds it (AddObjectForm.vue, UmlMembersField.vue): every
// feature a line of text as UML writes it, a row each, as the columns of a table are (J56).

export interface UmlForm {
  /** `''`: the box is nothing in UML. */
  metaclass: UmlMetaclass | ''
  /** The kind of a pseudostate (J105); `''` for what is none. */
  kind: PseudostateKind | ''
  isAbstract: boolean
  /** The stereotypes, by name, with commas between them. */
  stereotypes: string
  attributes: string[]
  operations: string[]
  literals: string[]
  /** Of an object (J110): the name of its class, as typed. */
  classifier: string
  /** Of an object (J110): its slots, a row each as UML writes them, `total = 42`. */
  slots: string[]
  /**
   * The values of the tags of its stereotypes (UML 15/15), by stereotype and tag, as typed: saved
   * for the stereotypes it still has. Absent until there is one.
   */
  taggedValues?: Record<string, Record<string, string>>
  /** A profile's (UML 15/15): applied to the workspace. Absent for what is no profile. */
  applied?: boolean
  /** A port's or a part's type and multiplicity (J109), as written; none, or `''`, for none. */
  type?: string
  multiplicity?: string
  /** The interfaces it provides and requires (J109), by name, with commas between them. */
  provided?: string
  required?: string
  /** Of an interaction overview's node (J116): the interaction it names, by its id; none, or `''`, for a new one made when it is opened. */
  interaction?: string
  /** A constraint's OCL (UML 10/15), as typed, over lines if so. Absent for what is no constraint. */
  specification?: string
}

/** The names the form and the libraries give each classifier. */
export const CLASSIFIER_LABEL: Record<UmlClassifier, string> = {
  Class: 'Class',
  Interface: 'Interface',
  Enumeration: 'Enumeration',
  DataType: 'Data Type',
  Actor: 'Actor',
  UseCase: 'Use Case',
  // A component diagram's (J109).
  Component: 'Component',
  // A deployment diagram's (J110).
  Artifact: 'Artifact',
  // A profile diagram's (UML 15/15).
  Stereotype: 'Stereotype',
  Metaclass: 'Metaclass',
}

/**
 * Whether a card is drawn as a classifier, with its compartments: a box whose metaclass is a
 * classifier and that has no outline of its own. An actor that is a person keeps the person's
 * look, a use case its oval (the shape `circle`, UML 3/15); an actor on any other box is a
 * classifier with the keyword «actor», as UML draws it too. What is no classifier (a state, J105)
 * is drawn by its own outline.
 */
export function drawnAsClassifier(card: { kind: ElementKind; shape?: BoxShape | ''; uml?: UmlElement }): boolean {
  if (!card.uml || card.shape || !isClassifier(card.uml.metaclass)) return false
  return !(card.uml.metaclass === 'Actor' && card.kind === 'person')
}

/**
 * Whether a card is drawn as an object (J110): an instance specification with no outline of its
 * own, as a classifier is drawn, its title `name : Class` underlined and its slots under a line.
 */
export function drawnAsObject(card: { shape?: BoxShape | ''; uml?: UmlElement }): boolean {
  return !card.shape && isInstance(card.uml?.metaclass)
}

/** The names the form gives the vertices of a state machine (J105). */
export const VERTEX_LABEL: Record<UmlStateVertex, string> = {
  State: 'State',
  FinalState: 'Final state',
  Pseudostate: 'Pseudostate',
}

/** The names the form gives each kind of pseudostate (J105). */
export const PSEUDOSTATE_LABEL: Record<PseudostateKind, string> = {
  initial: 'Initial',
  choice: 'Choice',
  fork: 'Fork',
  join: 'Join',
  shallowHistory: 'Shallow history',
  deepHistory: 'Deep history',
  entryPoint: 'Entry point',
  exitPoint: 'Exit point',
  terminate: 'Terminate',
}

export function emptyUmlForm(metaclass: UmlMetaclass | '' = '', kind: PseudostateKind | '' = ''): UmlForm {
  return { metaclass, kind, isAbstract: false, stereotypes: '', attributes: [], operations: [], literals: [], classifier: '', slots: [] }
}

/** The form of what a box is in UML; an empty one for a box that is nothing in UML. */
export function umlFormOf(uml: UmlElement | undefined): UmlForm {
  if (!uml) return emptyUmlForm()
  return {
    metaclass: uml.metaclass,
    kind: uml.kind ?? '',
    isAbstract: uml.isAbstract === true,
    stereotypes: (uml.stereotypes ?? []).join(', '),
    attributes: (uml.attributes ?? []).map((attribute) => printAttribute(attribute)),
    operations: (uml.operations ?? []).map((operation) => printOperation(operation)),
    literals: [...(uml.literals ?? [])],
    classifier: uml.classifier ?? '',
    slots: (uml.slots ?? []).map(printSlot),
    ...(uml.taggedValues && { taggedValues: structuredClone(uml.taggedValues) }),
    ...(uml.metaclass === 'Profile' && { applied: uml.applied === true }),
    ...(uml.type && { type: uml.type }),
    ...(uml.multiplicity && { multiplicity: uml.multiplicity }),
    ...(uml.provided && { provided: uml.provided.join(', ') }),
    ...(uml.required && { required: uml.required.join(', ') }),
    ...(uml.interaction && { interaction: uml.interaction }),
    ...(uml.metaclass === 'Constraint' && { specification: uml.specification ?? '' }),
  }
}

/** OCL's parser, as `@drillgram/model/ocl` gives it: loaded when a constraint's form opens (J72). */
export interface OclParser {
  parseOcl: typeof parseOcl
  oclProblemText: typeof oclProblemText
}

/** Where what is typed as a constraint (UML 10/15) does not parse, in a sentence; nothing while it parses or says nothing. */
export function constraintProblem(text: string, ocl: OclParser): string | undefined {
  if (text.trim() === '') return undefined
  const parsed = ocl.parseOcl(text)
  return parsed.ok ? undefined : `Does not parse at ${ocl.oclProblemText(parsed.error)}`
}

/**
 * What a form says a box is in UML: `null` for nothing. A row that is as it was keeps the feature
 * it was made from (`before`), so saving the form changes only what was changed in it; one that
 * reads as no feature is kept as its name, what was typed. What the form has no field for stays while
 * the metaclass does: an import or an agent gave a package its visibility.
 */
export function umlOfForm(form: UmlForm, before?: UmlElement): UmlElement | null {
  if (form.metaclass === '') return null
  const kept = <T>(features: readonly T[] | undefined, print: (feature: T) => string) => new Map((features ?? []).map((feature) => [print(feature), feature]))
  const attributes = kept(before?.attributes, (a: UmlAttribute) => printAttribute(a))
  const operations = kept(before?.operations, (o: UmlOperation) => printOperation(o))
  const rows = (lines: string[]) => lines.map((line) => line.trim()).filter((line) => line !== '')
  // A pseudostate keeps its kind (J105): the form's, else the one it had, else an initial one.
  const kind = form.metaclass === 'Pseudostate' ? form.kind || before?.kind || 'initial' : undefined
  const stereotypes = form.stereotypes.split(',').map((stereotype) => stereotype.trim()).filter(Boolean)
  // The values of the tags of the stereotypes it has (UML 15/15), as the model keeps them; a profile whether it is applied.
  const taggedValues = tidyTaggedValues(form.taggedValues, stereotypes)
  const profile = { ...(taggedValues && { taggedValues }), ...(form.metaclass === 'Profile' && form.applied && { applied: true as const }) }
  // A port's and a part's type and multiplicity, the interfaces provided and required (J109): the
  // model keeps each on the metaclasses that have it (`ELEMENT_PARTS`).
  const names = (said: string | undefined) => (said ?? '').split(',').map((name) => name.trim()).filter(Boolean)
  const structure = {
    ...(form.type?.trim() && { type: form.type.trim() }),
    ...(form.multiplicity?.trim() && { multiplicity: form.multiplicity.trim() }),
    ...(names(form.provided).length > 0 && { provided: names(form.provided) }),
    ...(names(form.required).length > 0 && { required: names(form.required) }),
    // The interaction an interaction overview's node names (J116), on such a node only.
    ...(elementHas(form.metaclass, 'interaction') && form.interaction?.trim() && { interaction: form.interaction.trim() }),
  }
  // What only a classifier's form has fields for, where something else says it.
  const unshown = before?.metaclass === form.metaclass ? {
    ...(before.visibility && { visibility: before.visibility }),
    ...(before.isAbstract && { isAbstract: true as const }),
    ...(before.attributes && { attributes: before.attributes }),
    ...(before.operations && { operations: before.operations }),
    ...(before.literals && { literals: before.literals }),
  } : {}
  // A constraint (UML 10/15) keeps its OCL as typed, its lines too, and the connection it constrains (#42).
  if (form.metaclass === 'Constraint') {
    const specification = form.specification?.trim()
    return { metaclass: form.metaclass, ...unshown, stereotypes, ...(specification && { specification }), ...(before?.connection !== undefined && { connection: before.connection }), ...profile }
  }
  // An object (J110) keeps the class it is an instance of and its slots, each as typed.
  if (isInstance(form.metaclass)) {
    const was = kept(before?.slots, printSlot)
    const slots = rows(form.slots).flatMap((line) => was.get(line) ?? parseSlot(line) ?? [])
    return { metaclass: form.metaclass, ...unshown, stereotypes, ...(form.classifier.trim() && { classifier: form.classifier.trim() }), ...(slots.length > 0 && { slots }), ...profile }
  }
  // What is no classifier (a vertex of a state machine, J105; a node of an activity, J106) has no
  // compartments, and is not abstract.
  if (!isClassifier(form.metaclass)) return { metaclass: form.metaclass, ...unshown, ...(kind && { kind }), stereotypes, ...structure, ...profile }
  return {
    metaclass: form.metaclass,
    ...(form.isAbstract && { isAbstract: true as const }),
    stereotypes,
    attributes: rows(form.attributes).map((line) => attributes.get(line) ?? (isOperationText(line) ? undefined : parseAttribute(line)) ?? { name: line }),
    operations: rows(form.operations).map((line) => operations.get(line) ?? parseOperation(line) ?? parseOperation(`${line}()`) ?? { name: line }),
    literals: rows(form.literals),
    ...structure,
    ...(before?.visibility && { visibility: before.visibility }),
    ...profile,
  }
}

/** The keywords over a classifier's name: «interface», then its stereotypes. */
export function umlKeywords(uml: UmlElement): string[] {
  const keyword = CLASSIFIER_KEYWORD[uml.metaclass]
  return [...(keyword ? [keyword] : []), ...(uml.stereotypes ?? [])]
}

/**
 * The kinds of UML relationship the form of a connection offers: aggregation and composition are
 * associations with a diamond. Then the kinds of the later diagrams: include and extend (UML
 * 3/15), the transition (J105), the flows of an activity (J106), the connectors of a composite
 * structure (J109): a connector, an assembly and a delegation are each a connector of its kind.
 */
export const RELATIONSHIP_KINDS = [
  'Association',
  'Aggregation',
  'Composition',
  'Generalization',
  'Realization',
  'Dependency',
  'Include',
  'Extend',
  'Transition',
  'ControlFlow',
  'ObjectFlow',
  // The component diagram's (J109): a connector, an assembly and a delegation are each a connector of its kind.
  'Connector',
  'AssemblyConnector',
  'DelegationConnector',
  // The deployment, package and object diagrams' (J110): an import, an access (a private import)
  // and a merge between packages, a link between objects.
  'Manifestation',
  'Deployment',
  'CommunicationPath',
  'Import',
  'Access',
  'Merge',
  'Link',
  // A profile diagram's (UML 15/15): a stereotype's extension of a metaclass, a profile's «apply».
  'Extension',
  'ProfileApplication',
] as const
export type RelationshipKind = (typeof RELATIONSHIP_KINDS)[number]

/** The words the form and the key give each kind. */
export const RELATIONSHIP_LABEL: Record<RelationshipKind, string> = {
  Association: 'Association',
  Aggregation: 'Aggregation',
  Composition: 'Composition',
  Generalization: 'Generalization',
  Realization: 'Realization',
  Dependency: 'Dependency',
  Include: 'Include',
  Extend: 'Extend',
  Transition: 'Transition',
  ControlFlow: 'Control flow',
  ObjectFlow: 'Object flow',
  Connector: 'Connector',
  AssemblyConnector: 'Assembly connector',
  DelegationConnector: 'Delegation connector',
  Manifestation: 'Manifestation',
  Deployment: 'Deployment',
  CommunicationPath: 'Communication path',
  Import: 'Package import',
  Access: 'Package access',
  Merge: 'Package merge',
  Link: 'Link',
  Extension: 'Extension',
  ProfileApplication: 'Profile application',
}

/** The kind of connector each of the form's connectors is (J109); `''` a plain one. */
export const CONNECTOR_KIND_OF: Partial<Record<RelationshipKind, ConnectorKind | ''>> = {
  Connector: '',
  AssemblyConnector: 'assembly',
  DelegationConnector: 'delegation',
}

/** The kinds that are a package import or merge (J110), as their metaclass and visibility keep them. */
const PACKAGE_KIND: Readonly<Partial<Record<RelationshipKind, UmlConnection>>> = {
  Import: { metaclass: 'PackageImport' },
  Access: { metaclass: 'PackageImport', visibility: 'private' },
  Merge: { metaclass: 'PackageMerge' },
}

/** Whether a kind has ends with a multiplicity, a role and navigability: an association, a communication path, a link (J110). */
export const hasEnds = (kind: RelationshipKind | ''): boolean =>
  kind === 'Association' || kind === 'Aggregation' || kind === 'Composition' || kind === 'CommunicationPath' || kind === 'Link'

/** Whether a kind is a flow of an activity: it has a guard, and no multiplicities or roles. */
export const isFlowKind = (kind: RelationshipKind | ''): kind is 'ControlFlow' | 'ObjectFlow' => kind === 'ControlFlow' || kind === 'ObjectFlow'

/** What kind of UML relationship a connection is, as its form offers it; `''` none. */
export function relationshipKindOf(uml: UmlConnection | undefined): RelationshipKind | '' {
  if (!uml) return ''
  if (uml.metaclass === 'PackageImport') return uml.visibility === 'private' ? 'Access' : 'Import'
  if (uml.metaclass === 'PackageMerge') return 'Merge'
  if (uml.metaclass === 'Connector') return uml.kind === 'assembly' ? 'AssemblyConnector' : uml.kind === 'delegation' ? 'DelegationConnector' : 'Connector'
  if (uml.metaclass !== 'Association') return uml.metaclass
  const diamond = uml.source?.aggregation ?? uml.target?.aggregation
  return diamond === 'composite' ? 'Composition' : diamond === 'shared' ? 'Aggregation' : 'Association'
}

/** Whether an end is navigable, as the form holds it: `yes` an open arrow, `no` a cross, `''` unsaid. */
export type Navigability = 'yes' | 'no' | ''

/** The multiplicities, roles and navigability (issue #41) at the ends, as the form of a connection holds them. */
export interface EndsForm {
  sourceMultiplicity: string
  sourceRole: string
  targetMultiplicity: string
  targetRole: string
  /** Not given: the end keeps what it said. */
  sourceNavigable?: Navigability
  targetNavigable?: Navigability
  /** An extend's extension point (UML 3/15); not given: an extend keeps the one it had. */
  extensionPoint?: string
  /** The parts of a transition (J105), each in a field of its own; a flow's guard (J106). Brackets are taken off. */
  trigger?: string
  guard?: string
  effect?: string
  /** Whether a flow interrupts the region it leaves (J106). */
  interrupting?: boolean
  /** The name of the association a link is an instance of (J110). */
  association?: string
}

const navigabilityOf = (end: UmlEnd | undefined): Navigability => (end?.navigable === true ? 'yes' : end?.navigable === false ? 'no' : '')

export function endsFormOf(uml: UmlConnection | undefined): EndsForm {
  return {
    sourceMultiplicity: uml?.source?.multiplicity ?? '',
    sourceRole: uml?.source?.role ?? '',
    targetMultiplicity: uml?.target?.multiplicity ?? '',
    targetRole: uml?.target?.role ?? '',
    sourceNavigable: navigabilityOf(uml?.source),
    targetNavigable: navigabilityOf(uml?.target),
    extensionPoint: uml?.extensionPoint ?? '',
    trigger: uml?.trigger ?? '',
    guard: uml?.guard ?? '',
    effect: uml?.effect ?? '',
    interrupting: uml?.interrupting === true,
    association: uml?.association ?? '',
  }
}

/**
 * A connection as a kind of UML relationship, with the ends of the form: drawn from the whole to
 * its part, a new aggregation or composition has its diamond at the source. Each end is navigable
 * as the form says; a diamond is kept while the kind stays. `undefined` for none.
 */
export function umlOfKind(kind: RelationshipKind | '', ends: EndsForm, before?: UmlConnection): UmlConnection | undefined {
  if (kind === '') return undefined
  const typed = PACKAGE_KIND[kind]
  if (typed) return { ...typed }
  // What has no ends (a transition, J105: its trigger, guard and effect; a flow of an activity,
  // J106: its guard and whether it interrupts) is its parts as the form has them, each kept as
  // its metaclass keeps it (`CONNECTION_PARTS`).
  const parts: readonly string[] | undefined = CONNECTION_PARTS[kind as UmlConnectionMetaclass]
  if (parts && !parts.includes('source')) {
    return tidyUmlConnection({ metaclass: kind, trigger: ends.trigger, guard: ends.guard, effect: ends.effect, interrupting: ends.interrupting })
  }
  const same = relationshipKindOf(before) === kind
  const end = (multiplicity: string, role: string, navigable: Navigability | undefined, was: UmlEnd | undefined): UmlEnd => {
    const { aggregation, multiplicity: _m, role: _r, navigable: _n, ...rest } = was ?? {}
    const said = navigable === undefined ? navigabilityOf(was) : navigable
    return {
      ...rest,
      ...(same && aggregation && { aggregation }),
      ...(multiplicity.trim() && { multiplicity: multiplicity.trim() }),
      ...(role.trim() && { role: role.trim() }),
      ...(said !== '' && { navigable: said === 'yes' }),
    }
  }
  const source = end(ends.sourceMultiplicity, ends.sourceRole, ends.sourceNavigable, before?.source)
  const target = end(ends.targetMultiplicity, ends.targetRole, ends.targetNavigable, before?.target)
  if ((kind === 'Aggregation' || kind === 'Composition') && !same) {
    return { metaclass: 'Association', source: { ...source, aggregation: kind === 'Composition' ? 'composite' : 'shared' }, target }
  }
  // A connector (J109): its ends, and its kind.
  if (kind === 'Connector' || kind === 'AssemblyConnector' || kind === 'DelegationConnector') {
    const connector = CONNECTOR_KIND_OF[kind]
    return { metaclass: 'Connector', source, target, ...(connector && { kind: connector }) }
  }
  const point = kind === 'Extend' ? (ends.extensionPoint ?? before?.extensionPoint ?? '').trim() : ''
  // A link (J110) names the association it is an instance of.
  const association = kind === 'Link' ? (ends.association ?? before?.association ?? '').trim() : ''
  const metaclass = kind === 'Aggregation' || kind === 'Composition' ? 'Association' : (kind as Exclude<RelationshipKind, 'Aggregation' | 'Composition' | 'Import' | 'Access' | 'Merge' | 'AssemblyConnector' | 'DelegationConnector'>)
  return { metaclass, source, target, ...(point && { extensionPoint: point }), ...(association && { association }) }
}

/** What the form of a connection offers for each end's navigability (issue #41). */
export const NAVIGABILITY: readonly { value: Navigability; label: string }[] = [
  { value: '', label: 'Unsaid' },
  { value: 'yes', label: 'Navigable' },
  { value: 'no', label: 'Not navigable' },
]

/**
 * The rows of a box's compartment of tagged values (UML 15/15): `table = orders`, each said with
 * its stereotype («Entity» table = orders) when the box has values of more than one.
 */
export function taggedValueRows(uml: UmlElement): string[] {
  const of = Object.entries(uml.taggedValues ?? {})
  return of.flatMap(([stereotype, values]) => Object.entries(values).map(([tag, value]) => `${of.length > 1 ? `«${stereotype}» ` : ''}${tag} = ${value}`))
}
