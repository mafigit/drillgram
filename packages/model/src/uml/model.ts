// UML 2.5.1 as a typed layer on the box model (owner's decisions, 2026-12-01): a UML element stays
// a box or a connection, with optional `uml` data. Nothing here says where a box may stand or what
// it may be connected to: `validateWorkspace` checks only that the data is well formed, and the
// rules of UML become hints. `kind` and `uml.metaclass` are independent: a C4 container can be a
// UML component, a piece of code (J46) a UML class.

import { PSEUDOSTATE_KINDS, UML_STATE_VERTICES, UML_TRANSITIONS, isPseudostateKind } from './state'
import type { PseudostateKind, TransitionParts, UmlStateVertex, UmlTransition } from './state'
import { UML_ACTIVITY_EDGES, UML_ACTIVITY_NODES } from './activity'
import type { UmlActivityEdge, UmlActivityNode } from './activity'
import { UML_PROFILE_CLASSIFIERS, UML_PROFILE_PACKAGES, UML_PROFILE_RELATIONSHIPS } from './profile'
import type { TaggedValues, UmlProfileClassifier, UmlProfilePackage, UmlProfileRelationship } from './profile'

/** Who may see a feature or a classifier: `+`, `-`, `#`, `~`. */
export const UML_VISIBILITIES = ['public', 'private', 'protected', 'package'] as const
export type UmlVisibility = (typeof UML_VISIBILITIES)[number]

/** The sign UML writes for each visibility. */
export const VISIBILITY_SIGN: Record<UmlVisibility, string> = { public: '+', private: '-', protected: '#', package: '~' }

/**
 * What a box can be in UML: the classifiers of a class diagram, then those of a use case diagram
 * (UML 3/15: an actor, a use case). The later diagrams add theirs (components, nodes, states).
 */
export const UML_CLASSIFIERS = ['Class', 'Interface', 'Enumeration', 'DataType', 'Actor', 'UseCase', ...UML_PROFILE_CLASSIFIERS] as const
export type UmlClassifier = 'Class' | 'Interface' | 'Enumeration' | 'DataType' | 'Actor' | 'UseCase' | UmlProfileClassifier

/**
 * Every metaclass a box can have: the classifiers, then the vertices of a state machine (J105,
 * `state.ts`) and the nodes of an activity (J106, `activity.ts`). Each later diagram adds its list
 * here, from a file of its own.
 */
export const UML_METACLASSES = [...UML_CLASSIFIERS, ...UML_STATE_VERTICES, ...UML_ACTIVITY_NODES, ...UML_PROFILE_PACKAGES] as const
export type UmlMetaclass = UmlClassifier | UmlStateVertex | UmlActivityNode | UmlProfilePackage

/** Whether a metaclass is a classifier: drawn with its compartments, written in a class diagram. */
export function isClassifier(metaclass: unknown): metaclass is UmlClassifier {
  return typeof metaclass === 'string' && (UML_CLASSIFIERS as readonly string[]).includes(metaclass)
}

/**
 * The keyword UML writes over the name of a classifier that is no plain class: «interface». None
 * for a plain class, nor for what is said by its outline (a state, a pseudostate).
 */
export const CLASSIFIER_KEYWORD: Readonly<Partial<Record<UmlMetaclass, string>>> = {
  Interface: 'interface',
  Enumeration: 'enumeration',
  DataType: 'dataType',
  // Drawn as a classifier's rectangle, as UML allows besides the stick figure and the oval.
  Actor: 'actor',
  UseCase: 'useCase',
  // A profile's (UML 15/15): its stereotypes, the metaclasses they extend, the profile itself.
  Stereotype: 'stereotype',
  Metaclass: 'metaclass',
  Profile: 'profile',
}

/** An attribute of a classifier: `+ name: Type [0..1] = default {readOnly}`. */
export interface UmlAttribute {
  name: string
  /** The name of its type, as written: `String`, `Money`, `List<Item>`. */
  type?: string
  visibility?: UmlVisibility
  /** As written, `0..1`, `*`; one that does not parse is kept, and is a hint's to point out. */
  multiplicity?: string
  defaultValue?: string
  /** Of the classifier, not of each instance: drawn underlined. `true` only when set. */
  isStatic?: true
  isReadOnly?: true
  /** Worked out from others: written with a `/` before its name. */
  isDerived?: true
}

export const PARAMETER_DIRECTIONS = ['in', 'out', 'inout'] as const
export type UmlParameterDirection = (typeof PARAMETER_DIRECTIONS)[number]

export interface UmlParameter {
  name: string
  type?: string
  direction?: UmlParameterDirection
  multiplicity?: string
  defaultValue?: string
}

/** An operation of a classifier: `+ place(items: Item [*]): Order {query}`. */
export interface UmlOperation {
  name: string
  parameters?: UmlParameter[]
  returnType?: string
  visibility?: UmlVisibility
  isStatic?: true
  /** Without a body here: drawn slanted. */
  isAbstract?: true
  /** Changes nothing: `{query}`. */
  isQuery?: true
}

/** What a box is in UML: its metaclass, and what a class diagram shows of it. */
export interface UmlElement {
  metaclass: UmlMetaclass
  /** The kind of a pseudostate (J105): on a pseudostate only, and there always. */
  kind?: PseudostateKind
  visibility?: UmlVisibility
  /** No instance of its own: its name is drawn slanted. `true` only when set. */
  isAbstract?: true
  /** The stereotypes applied to it, by name, without guillemets: `entity`. */
  stereotypes?: string[]
  attributes?: UmlAttribute[]
  operations?: UmlOperation[]
  /** The literals of an enumeration, in their order. */
  literals?: string[]
  /**
   * The values of the tags of its stereotypes (UML 15/15), by the stereotype's name, then the
   * tag's: `{ Entity: { table: 'orders' } }`. As written; whether a value fits its tag is for the hints.
   */
  taggedValues?: TaggedValues
  /** Of a profile (UML 15/15): applied to the workspace, its stereotypes offered on every box. `true` only when set. */
  applied?: true
}

/** The relationships of UML: of a class diagram, then a use case diagram's include and extend (UML 3/15). */
export const UML_RELATIONSHIPS = ['Association', 'Generalization', 'Realization', 'Dependency', 'Include', 'Extend'] as const
export type UmlRelationship = (typeof UML_RELATIONSHIPS)[number]

/**
 * Every metaclass a connection can have: the relationships, then the transition of a state
 * machine (J105, `state.ts`) and the edges of an activity (J106, `activity.ts`). Each later
 * diagram adds its list here, from a file of its own.
 */
export const UML_CONNECTION_METACLASSES = [...UML_RELATIONSHIPS, ...UML_TRANSITIONS, ...UML_ACTIVITY_EDGES, ...UML_PROFILE_RELATIONSHIPS] as const
export type UmlConnectionMetaclass = UmlRelationship | UmlTransition | UmlActivityEdge | UmlProfileRelationship

/** A diamond at an end of an association: hollow (shared) or filled (composite). */
export const UML_AGGREGATIONS = ['shared', 'composite'] as const
export type UmlAggregation = (typeof UML_AGGREGATIONS)[number]

/** One end of a connection as UML draws it: what stands at the box of that end. */
export interface UmlEnd {
  /** How many of that end's box take part: `1`, `0..1`, `1..*`. As written. */
  multiplicity?: string
  /** The name of that end: what the other box calls it. */
  role?: string
  /** `true`: an open arrow at this end, `false`: a cross. Unsaid without. */
  navigable?: boolean
  /**
   * A diamond at this end: the box here is the whole, the other its part. (The metamodel keeps it
   * on the other member end; the XMI export puts it there.)
   */
  aggregation?: UmlAggregation
}

/**
 * What a connection is in UML. Besides its metaclass it has the parts its metaclass has
 * (`CONNECTION_PARTS`): a relationship its ends, its source's (`source`) and its target's
 * (`target`); a transition (J105) no ends but its trigger, guard and effect, which its line says.
 */
export interface UmlConnection extends TransitionParts {
  /**
   * Association: a line; Generalization: a hollow triangle at the target, the general one;
   * Realization: the same, dashed; Dependency: dashed, an open arrow at the target. Include (from
   * the base use case to the one it includes) and Extend (from the extension to the use case it
   * extends): dashed, an open arrow at the target, «include» or «extend» as the label (UML 3/15).
   * Transition: an open arrow at the target, the state it leads to. An activity's ControlFlow: an
   * open arrow at the target; ObjectFlow: the same, dashed (activity.ts).
   */
  metaclass: UmlConnectionMetaclass
  source?: UmlEnd
  target?: UmlEnd
  /** Of an extend: where in the extended use case it extends it, by the extension point's name. */
  extensionPoint?: string
  /** A flow that leaves an interruptible region and stops what runs in it: drawn with a lightning. `true` only when set. */
  interrupting?: true
}

/** A part of a connection's `uml` data besides its metaclass. */
export type UmlConnectionPart = Exclude<keyof UmlConnection, 'metaclass'>

/**
 * The parts a connection of each metaclass has. Tidying keeps these and drops any other; the check
 * of the form looks at every part there is, whatever the metaclass (one where UML has none is for
 * the hints).
 */
export const CONNECTION_PARTS: Readonly<Record<UmlConnectionMetaclass, readonly UmlConnectionPart[]>> = {
  Association: ['source', 'target'],
  Generalization: ['source', 'target'],
  Realization: ['source', 'target'],
  Dependency: ['source', 'target'],
  Include: ['source', 'target'],
  Extend: ['source', 'target', 'extensionPoint'],
  Transition: ['trigger', 'guard', 'effect'],
  // A flow's guard is drawn where it leaves; it has no ends of its own (J106).
  ControlFlow: ['guard', 'interrupting'],
  ObjectFlow: ['guard', 'interrupting'],
  // A stereotype's extension of a metaclass, a profile's application («apply»): a line, nothing more (UML 15/15).
  Extension: [],
  ProfileApplication: [],
}

/** The view notations: a hint that picks the palette, the rules and the export dialect, and never limits what a view holds. */
export const VIEW_NOTATIONS = ['umlClass', 'umlUseCase', 'umlSequence', 'umlState', 'umlActivity', 'umlProfile'] as const
export type ViewNotation = (typeof VIEW_NOTATIONS)[number]

export const NOTATION_LABEL: Record<ViewNotation, string> = {
  umlClass: 'UML class diagram',
  umlUseCase: 'UML use case diagram',
  umlSequence: 'UML sequence diagram',
  umlState: 'UML state machine diagram',
  umlActivity: 'UML activity diagram',
  umlProfile: 'UML profile diagram',
}

/**
 * The notation the view inside a box starts with, by the box's metaclass: a state opens onto its
 * states and regions (J105), a call behavior action into the activity it calls (J106). A box is
 * opened as any other (drill-down); a node that stands for a behaviour drawn elsewhere (an
 * interaction use and its sequence diagram, UML 14/15) adds its metaclass here.
 */
export const OPENS_AS: Readonly<Partial<Record<UmlMetaclass, ViewNotation>>> = {
  State: 'umlState',
  CallBehaviorAction: 'umlActivity',
  // A profile opens onto its profile diagram: its stereotypes and the metaclasses they extend (UML 15/15).
  Profile: 'umlProfile',
}

/** The notation the view inside a box starts with, by what the box is in UML; none for most. */
export function notationInside(uml: { metaclass: string } | undefined): ViewNotation | undefined {
  return uml ? OPENS_AS[uml.metaclass as UmlMetaclass] : undefined
}

export function isViewNotation(value: unknown): value is ViewNotation {
  return typeof value === 'string' && (VIEW_NOTATIONS as readonly string[]).includes(value)
}

const isObject = (value: unknown): value is Record<string, unknown> => typeof value === 'object' && value !== null && !Array.isArray(value)
const among = <T extends string>(list: readonly T[], value: unknown): value is T => typeof value === 'string' && (list as readonly string[]).includes(value)

/** A text that is said: a string with more than spaces, on one line. */
const said = (value: unknown) => typeof value === 'string' && value.trim() !== '' && !/[\r\n]/.test(value)
/** An optional text: absent, or said. */
const optional = (value: unknown) => value === undefined || said(value)
/** A flag: absent, or `true`. */
const flag = (value: unknown) => value === undefined || value === true

function featureProblem(feature: unknown, what: string, typeKey: 'type' | 'returnType' = 'type'): string | undefined {
  const one = `${/^[aeiou]/.test(what) ? 'an' : 'a'} ${what}`
  if (!isObject(feature)) return `${one} is no ${what}`
  const { name, visibility, multiplicity, defaultValue } = feature
  if (!said(name)) return `${one} has no name`
  const called = `the ${what} ${String(name)}`
  if (!optional(feature[typeKey])) return `${called} has an empty type`
  if (visibility !== undefined && !among(UML_VISIBILITIES, visibility)) return `${called} has an unknown visibility: ${String(visibility)}`
  if (!optional(multiplicity)) return `${called} has an empty multiplicity`
  if (!optional(defaultValue)) return `${called} has an empty default`
  return undefined
}

function listProblem(list: unknown, what: string, each: (item: unknown) => string | undefined): string | undefined {
  if (list === undefined) return undefined
  if (!Array.isArray(list)) return `its ${what} are no list`
  for (const item of list) {
    const problem = each(item)
    if (problem) return problem
  }
  return undefined
}

/** What is wrong with the form of a box's tagged values (UML 15/15): a value each, said, by stereotype and tag. */
function taggedValuesProblem(tagged: unknown): string | undefined {
  if (tagged === undefined) return undefined
  if (!isObject(tagged)) return 'its tagged values are no object'
  for (const [stereotype, values] of Object.entries(tagged)) {
    if (!said(stereotype) || !isObject(values)) return `its tagged values of ${stereotype} are no object of a stereotype`
    for (const [tag, value] of Object.entries(values)) {
      if (!said(tag)) return `a tagged value of ${stereotype} has no tag`
      if (!said(value)) return `its tagged value ${tag} of ${stereotype} is empty`
    }
  }
  return undefined
}

/**
 * What is wrong with the `uml` data of a box, in words; nothing when it is well formed. Only its
 * form: whether it follows UML's rules (a cycle of generalizations, an abstract operation in a
 * concrete class) is for the hints.
 */
export function umlElementProblem(uml: unknown): string | undefined {
  if (!isObject(uml)) return 'its UML data is no object'
  if (!among(UML_METACLASSES, uml.metaclass)) return `it has an unknown UML metaclass: ${String(uml.metaclass)}`
  if (uml.metaclass === 'Pseudostate' && uml.kind === undefined) return 'it is a pseudostate of no kind'
  if (uml.metaclass === 'Pseudostate' && !among(PSEUDOSTATE_KINDS, uml.kind)) return `it is a pseudostate of an unknown kind: ${String(uml.kind)}`
  if (uml.metaclass !== 'Pseudostate' && uml.kind !== undefined) return 'only a pseudostate has a kind'
  if (uml.visibility !== undefined && !among(UML_VISIBILITIES, uml.visibility)) return `it has an unknown visibility: ${String(uml.visibility)}`
  if (!flag(uml.isAbstract)) return 'its isAbstract is not true'
  if (uml.applied !== undefined && uml.metaclass !== 'Profile') return 'only a profile is applied'
  if (!flag(uml.applied)) return 'its applied is not true'
  const tagged = taggedValuesProblem(uml.taggedValues)
  if (tagged) return tagged
  return (
    listProblem(uml.stereotypes, 'stereotypes', (stereotype) => (said(stereotype) ? undefined : 'a stereotype has no name')) ??
    listProblem(uml.attributes, 'attributes', (attribute) => {
      const problem = featureProblem(attribute, 'attribute')
      if (problem) return problem
      const { isStatic, isReadOnly, isDerived } = attribute as Record<string, unknown>
      return flag(isStatic) && flag(isReadOnly) && flag(isDerived) ? undefined : 'an attribute has a flag that is not true'
    }) ??
    listProblem(uml.operations, 'operations', (operation) => {
      const problem = featureProblem(operation, 'operation', 'returnType')
      if (problem || !isObject(operation)) return problem
      if (!(flag(operation.isStatic) && flag(operation.isAbstract) && flag(operation.isQuery))) return 'an operation has a flag that is not true'
      return listProblem(operation.parameters, 'parameters', (parameter) => {
        const wrong = featureProblem(parameter, 'parameter')
        if (wrong) return wrong
        const { direction } = parameter as Record<string, unknown>
        return direction === undefined || among(PARAMETER_DIRECTIONS, direction) ? undefined : `a parameter has an unknown direction: ${String(direction)}`
      })
    }) ??
    listProblem(uml.literals, 'literals', (literal) => (said(literal) ? undefined : 'a literal has no name'))
  )
}

function endProblem(end: unknown, which: string): string | undefined {
  if (end === undefined) return undefined
  if (!isObject(end)) return `its ${which} end is no end`
  if (!optional(end.multiplicity)) return `its ${which} end has an empty multiplicity`
  if (!optional(end.role)) return `its ${which} end has an empty role`
  if (end.navigable !== undefined && typeof end.navigable !== 'boolean') return `its ${which} end is navigable neither yes nor no`
  if (end.aggregation !== undefined && !among(UML_AGGREGATIONS, end.aggregation)) return `its ${which} end has an unknown aggregation: ${String(end.aggregation)}`
  return undefined
}

/** What is wrong with the `uml` data of a connection, in words; nothing when it is well formed. */
export function umlConnectionProblem(uml: unknown): string | undefined {
  if (!isObject(uml)) return 'its UML data is no object'
  if (!among(UML_CONNECTION_METACLASSES, uml.metaclass)) return `it has an unknown UML metaclass: ${String(uml.metaclass)}`
  if (!optional(uml.extensionPoint)) return 'it has an empty extension point'
  const empty = (['trigger', 'guard', 'effect'] as const).find((part) => !optional(uml[part]))
  if (empty) return `its ${empty} is empty`
  if (!flag(uml.interrupting)) return 'its interrupting is not true'
  return endProblem(uml.source, 'source') ?? endProblem(uml.target, 'target')
}

// Tidying: what a form or an agent gives, made into what the model keeps. Texts are trimmed, an
// empty one is nothing, a flag is `true` or absent, an empty list is absent, a row without a name
// is none. What is no UML data at all gives `undefined`.

const text = (value: unknown): string | undefined => {
  if (typeof value !== 'string') return undefined
  const trimmed = value.replace(/\s*[\r\n]+\s*/g, ' ').trim()
  return trimmed === '' ? undefined : trimmed
}
const yes = (value: unknown): true | undefined => (value === true ? true : undefined)
const list = <T>(value: unknown, each: (item: unknown) => T | undefined): T[] =>
  Array.isArray(value) ? value.flatMap((item) => {
    const kept = each(item)
    return kept === undefined ? [] : [kept]
  }) : []

/** Leaves out the keys whose value is `undefined`, and the empty lists. */
function compact<T extends object>(object: T): T {
  return Object.fromEntries(
    Object.entries(object).filter(([, value]) => value !== undefined && !(Array.isArray(value) && value.length === 0)),
  ) as T
}

/** A multiplicity as kept: trimmed, without brackets around it or spaces around the `..`. */
export function tidyMultiplicity(value: unknown): string | undefined {
  const trimmed = text(value)
  if (trimmed === undefined) return undefined
  const bare = /^\[(.*)\]$/.exec(trimmed)?.[1]?.trim() ?? trimmed
  return bare === '' ? undefined : bare.replace(/\s*\.\.\s*/g, '..')
}

export function tidyAttribute(value: unknown): UmlAttribute | undefined {
  if (!isObject(value)) return undefined
  const name = text(value.name)
  if (name === undefined) return undefined
  return compact({
    name,
    type: text(value.type),
    visibility: among(UML_VISIBILITIES, value.visibility) ? value.visibility : undefined,
    multiplicity: tidyMultiplicity(value.multiplicity),
    defaultValue: text(value.defaultValue),
    isStatic: yes(value.isStatic),
    isReadOnly: yes(value.isReadOnly),
    isDerived: yes(value.isDerived),
  })
}

export function tidyParameter(value: unknown): UmlParameter | undefined {
  if (!isObject(value)) return undefined
  const name = text(value.name)
  if (name === undefined) return undefined
  return compact({
    name,
    type: text(value.type),
    direction: among(PARAMETER_DIRECTIONS, value.direction) ? value.direction : undefined,
    multiplicity: tidyMultiplicity(value.multiplicity),
    defaultValue: text(value.defaultValue),
  })
}

export function tidyOperation(value: unknown): UmlOperation | undefined {
  if (!isObject(value)) return undefined
  const name = text(value.name)
  if (name === undefined) return undefined
  return compact({
    name,
    parameters: list(value.parameters, tidyParameter),
    returnType: text(value.returnType),
    visibility: among(UML_VISIBILITIES, value.visibility) ? value.visibility : undefined,
    isStatic: yes(value.isStatic),
    isAbstract: yes(value.isAbstract),
    isQuery: yes(value.isQuery),
  })
}

/** A stereotype's name as kept: trimmed, without the guillemets (or `<<`, `>>`) around it. */
function stereotypeName(value: unknown): string | undefined {
  return text(typeof value === 'string' ? value.trim().replace(/^(«|<<)\s*(.*?)\s*(»|>>)$/, '$2') : value)
}

/**
 * Tagged values as kept (UML 15/15): of the stereotypes a box has only, in their order, each value
 * trimmed, an empty one none; `undefined` when none is left.
 */
export function tidyTaggedValues(value: unknown, stereotypes: readonly string[]): TaggedValues | undefined {
  if (!isObject(value)) return undefined
  const given = new Map<string, Record<string, unknown>>()
  for (const [stereotype, values] of Object.entries(value)) {
    const name = stereotypeName(stereotype)
    if (name !== undefined && isObject(values)) given.set(name, { ...given.get(name), ...values })
  }
  const kept: TaggedValues = {}
  for (const stereotype of stereotypes) {
    const values = Object.entries(given.get(stereotype) ?? {}).flatMap(([tag, said]) => {
      const [name, written] = [text(tag), text(said)]
      return name !== undefined && written !== undefined ? [[name, written] as const] : []
    })
    if (values.length > 0) kept[stereotype] = Object.fromEntries(values)
  }
  return Object.keys(kept).length > 0 ? kept : undefined
}

/** The `uml` data of a box as the model keeps it; `undefined` for what has no metaclass of ours. */
export function tidyUmlElement(value: unknown): UmlElement | undefined {
  if (!isObject(value) || !among(UML_METACLASSES, value.metaclass)) return undefined
  // A pseudostate is nothing without its kind; nothing else has one.
  if (value.metaclass === 'Pseudostate' && !isPseudostateKind(value.kind)) return undefined
  const stereotypes = [...new Set(list(value.stereotypes, stereotypeName))]
  return compact({
    metaclass: value.metaclass,
    kind: value.metaclass === 'Pseudostate' && isPseudostateKind(value.kind) ? value.kind : undefined,
    visibility: among(UML_VISIBILITIES, value.visibility) ? value.visibility : undefined,
    isAbstract: yes(value.isAbstract),
    stereotypes,
    attributes: list(value.attributes, tidyAttribute),
    operations: list(value.operations, tidyOperation),
    literals: list(value.literals, text),
    // The values of the tags of the stereotypes it has (UML 15/15); those of one it no longer has go.
    taggedValues: tidyTaggedValues(value.taggedValues, stereotypes),
    applied: value.metaclass === 'Profile' ? yes(value.applied) : undefined,
  })
}

function tidyEnd(value: unknown): UmlEnd | undefined {
  if (!isObject(value)) return undefined
  const end = compact({
    multiplicity: tidyMultiplicity(value.multiplicity),
    role: text(value.role),
    navigable: typeof value.navigable === 'boolean' ? value.navigable : undefined,
    aggregation: among(UML_AGGREGATIONS, value.aggregation) ? value.aggregation : undefined,
  })
  return Object.keys(end).length > 0 ? end : undefined
}

/** The `uml` data of a connection as the model keeps it; `undefined` for what has no metaclass of ours. */
export function tidyUmlConnection(value: unknown): UmlConnection | undefined {
  if (!isObject(value) || !among(UML_CONNECTION_METACLASSES, value.metaclass)) return undefined
  // Each metaclass keeps its own parts: an extension point only on an extend, a transition its
  // trigger, guard and effect and no ends (J105), a flow its guard and interrupting (J106).
  const has = (part: UmlConnectionPart) => CONNECTION_PARTS[value.metaclass as UmlConnectionMetaclass].includes(part)
  return compact({
    metaclass: value.metaclass,
    source: has('source') ? tidyEnd(value.source) : undefined,
    target: has('target') ? tidyEnd(value.target) : undefined,
    extensionPoint: has('extensionPoint') ? text(value.extensionPoint) : undefined,
    trigger: has('trigger') ? text(value.trigger) : undefined,
    guard: has('guard') ? tidyGuard(value.guard) : undefined,
    effect: has('effect') ? tidyEffect(value.effect) : undefined,
    interrupting: has('interrupting') ? yes(value.interrupting) : undefined,
  })
}

/** A guard as kept: trimmed, without the brackets UML draws around it (`[paid]` is `paid`). */
export function tidyGuard(value: unknown): string | undefined {
  const trimmed = text(value)
  if (trimmed === undefined) return undefined
  return text(/^\[(.*)\]$/.exec(trimmed)?.[1] ?? trimmed)
}

/** An effect as kept: trimmed, without the slash UML writes before it (`/ count()` is `count()`). */
export function tidyEffect(value: unknown): string | undefined {
  const trimmed = text(value)
  if (trimmed === undefined) return undefined
  return text(/^\/(.*)$/.exec(trimmed)?.[1] ?? trimmed)
}

/** Whether two pieces of UML data say the same. Both are tidy (or absent). */
export function sameUml(a: object | undefined, b: object | undefined): boolean {
  return JSON.stringify(a ?? null) === JSON.stringify(b ?? null)
}

/** A copy that shares nothing with the original. */
export function copyUml<T extends UmlElement | UmlConnection>(uml: T): T {
  return structuredClone(uml)
}
