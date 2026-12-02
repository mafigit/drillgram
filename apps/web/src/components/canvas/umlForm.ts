import { CLASSIFIER_KEYWORD, isClassifier, isOperationText, parseAttribute, parseOperation, printAttribute, printOperation, tidyUmlConnection } from '@drillgram/model'
import type { BoxShape, ElementKind, PseudostateKind, UmlAttribute, UmlClassifier, UmlConnection, UmlElement, UmlEnd, UmlMetaclass, UmlOperation } from '@drillgram/model'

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
}

/** The names the form and the library give each metaclass. */
export const CLASSIFIER_LABEL: Record<UmlClassifier, string> = {
  Class: 'Class',
  Interface: 'Interface',
  Enumeration: 'Enumeration',
  DataType: 'Data Type',
  Actor: 'Actor',
  UseCase: 'Use Case',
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

/** The names the form gives the vertices of a state machine (J105). */
export const VERTEX_LABEL: Record<Exclude<UmlMetaclass, UmlClassifier>, string> = {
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
  return { metaclass, kind, isAbstract: false, stereotypes: '', attributes: [], operations: [], literals: [] }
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
  }
}

/**
 * What a form says a box is in UML: `null` for nothing. A row that is as it was keeps the feature
 * it was made from (`before`), so saving the form changes only what was changed in it; one that
 * reads as no feature is kept as its name, what was typed.
 */
export function umlOfForm(form: UmlForm, before?: UmlElement): UmlElement | null {
  if (form.metaclass === '') return null
  const kept = <T>(features: readonly T[] | undefined, print: (feature: T) => string) => new Map((features ?? []).map((feature) => [print(feature), feature]))
  const attributes = kept(before?.attributes, (a: UmlAttribute) => printAttribute(a))
  const operations = kept(before?.operations, (o: UmlOperation) => printOperation(o))
  const rows = (lines: string[]) => lines.map((line) => line.trim()).filter((line) => line !== '')
  // A pseudostate keeps its kind (J105): the form's, else the one it had, else an initial one.
  const kind = form.metaclass === 'Pseudostate' ? form.kind || before?.kind || 'initial' : undefined
  return {
    metaclass: form.metaclass,
    ...(kind && { kind }),
    ...(form.isAbstract && { isAbstract: true as const }),
    stereotypes: form.stereotypes.split(',').map((stereotype) => stereotype.trim()).filter(Boolean),
    attributes: rows(form.attributes).map((line) => attributes.get(line) ?? (isOperationText(line) ? undefined : parseAttribute(line)) ?? { name: line }),
    operations: rows(form.operations).map((line) => operations.get(line) ?? parseOperation(line) ?? parseOperation(`${line}()`) ?? { name: line }),
    literals: rows(form.literals),
    ...(before?.visibility && { visibility: before.visibility }),
  }
}

/** The keywords over a classifier's name: «interface», then its stereotypes. */
export function umlKeywords(uml: UmlElement): string[] {
  const keyword = CLASSIFIER_KEYWORD[uml.metaclass]
  return [...(keyword ? [keyword] : []), ...(uml.stereotypes ?? [])]
}

/** The kinds of UML relationship the form of a connection offers: aggregation and composition are associations with a diamond. */
export const RELATIONSHIP_KINDS = ['Association', 'Aggregation', 'Composition', 'Generalization', 'Realization', 'Dependency', 'Include', 'Extend', 'Transition'] as const
export type RelationshipKind = (typeof RELATIONSHIP_KINDS)[number]

/** What kind of UML relationship a connection is, as its form offers it; `''` none. */
export function relationshipKindOf(uml: UmlConnection | undefined): RelationshipKind | '' {
  if (!uml) return ''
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
  /** The parts of a transition (J105), each in a field of its own. */
  trigger?: string
  guard?: string
  effect?: string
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
  }
}

/**
 * A connection as a kind of UML relationship, with the ends of the form: drawn from the whole to
 * its part, a new aggregation or composition has its diamond at the source. Each end is navigable
 * as the form says; a diamond is kept while the kind stays. `undefined` for none.
 */
export function umlOfKind(kind: RelationshipKind | '', ends: EndsForm, before?: UmlConnection): UmlConnection | undefined {
  if (kind === '') return undefined
  // A transition (J105): its trigger, guard and effect as the form has them, and no ends.
  if (kind === 'Transition') return tidyUmlConnection({ metaclass: 'Transition', trigger: ends.trigger, guard: ends.guard, effect: ends.effect })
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
  const point = kind === 'Extend' ? (ends.extensionPoint ?? before?.extensionPoint ?? '').trim() : ''
  return { metaclass: kind === 'Aggregation' || kind === 'Composition' ? 'Association' : kind, source, target, ...(point && { extensionPoint: point }) }
}

/** What the form of a connection offers for each end's navigability (issue #41). */
export const NAVIGABILITY: readonly { value: Navigability; label: string }[] = [
  { value: '', label: 'Unsaid' },
  { value: 'yes', label: 'Navigable' },
  { value: 'no', label: 'Not navigable' },
]
