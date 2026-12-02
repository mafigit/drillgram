// UML 2.5.1 as a typed layer on the box model (owner's decisions, 2026-12-01): a UML element stays
// a box or a connection, with optional `uml` data. Nothing here says where a box may stand or what
// it may be connected to: `validateWorkspace` checks only that the data is well formed, and the
// rules of UML become hints. `kind` and `uml.metaclass` are independent: a C4 container can be a
// UML component, a piece of code (J46) a UML class.

import { UML_ACTIVITY_EDGES, UML_ACTIVITY_NODES } from './activity'
import type { UmlActivityEdge, UmlActivityNode } from './activity'

/** Who may see a feature or a classifier: `+`, `-`, `#`, `~`. */
export const UML_VISIBILITIES = ['public', 'private', 'protected', 'package'] as const
export type UmlVisibility = (typeof UML_VISIBILITIES)[number]

/** The sign UML writes for each visibility. */
export const VISIBILITY_SIGN: Record<UmlVisibility, string> = { public: '+', private: '-', protected: '#', package: '~' }

/**
 * What a box can be in UML: the classifiers of a class diagram. The later diagrams add theirs
 * (use cases, components, nodes, states).
 */
export const UML_CLASSIFIERS = ['Class', 'Interface', 'Enumeration', 'DataType'] as const
export type UmlClassifier = (typeof UML_CLASSIFIERS)[number]

/**
 * Every metaclass a box can have: the classifiers of a class diagram, then the nodes of an
 * activity (activity.ts). The later diagrams add theirs.
 */
export const UML_METACLASSES = [...UML_CLASSIFIERS, ...UML_ACTIVITY_NODES] as const
export type UmlMetaclass = UmlClassifier | UmlActivityNode

/** Whether a metaclass is a classifier: drawn with its compartments, written in a class diagram. */
export function isClassifier(metaclass: unknown): metaclass is UmlClassifier {
  return typeof metaclass === 'string' && (UML_CLASSIFIERS as readonly string[]).includes(metaclass)
}

/** The keyword UML writes over the name of a classifier that is no plain class: «interface». */
export const CLASSIFIER_KEYWORD: Readonly<Partial<Record<UmlMetaclass, string>>> = {
  Class: undefined,
  Interface: 'interface',
  Enumeration: 'enumeration',
  DataType: 'dataType',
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
  visibility?: UmlVisibility
  /** No instance of its own: its name is drawn slanted. `true` only when set. */
  isAbstract?: true
  /** The stereotypes applied to it, by name, without guillemets: `entity`. */
  stereotypes?: string[]
  attributes?: UmlAttribute[]
  operations?: UmlOperation[]
  /** The literals of an enumeration, in their order. */
  literals?: string[]
}

/** What a connection can be in UML. */
export const UML_RELATIONSHIPS = ['Association', 'Generalization', 'Realization', 'Dependency'] as const
export type UmlRelationship = (typeof UML_RELATIONSHIPS)[number]

/** Every metaclass a connection can have: the relationships, then the edges of an activity (activity.ts). */
export const UML_CONNECTION_METACLASSES = [...UML_RELATIONSHIPS, ...UML_ACTIVITY_EDGES] as const
export type UmlConnectionMetaclass = UmlRelationship | UmlActivityEdge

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

/** What a connection is in UML. Its ends are its source's (`source`) and its target's (`target`). */
export interface UmlConnection {
  /**
   * Association: a line; Generalization: a hollow triangle at the target, the general one;
   * Realization: the same, dashed; Dependency: dashed, an open arrow at the target. An activity's
   * ControlFlow: an open arrow at the target; ObjectFlow: the same, dashed (activity.ts).
   */
  metaclass: UmlConnectionMetaclass
  source?: UmlEnd
  target?: UmlEnd
  /** The guard of a flow, as written without its brackets: `paid`, `else`. Drawn `[paid]`. */
  guard?: string
  /** A flow that leaves an interruptible region and stops what runs in it: drawn with a lightning. `true` only when set. */
  interrupting?: true
}

/** The view notations: a hint that picks the palette, the rules and the export dialect, and never limits what a view holds. */
export const VIEW_NOTATIONS = ['umlClass', 'umlActivity'] as const
export type ViewNotation = (typeof VIEW_NOTATIONS)[number]

export const NOTATION_LABEL: Record<ViewNotation, string> = { umlClass: 'UML class diagram', umlActivity: 'UML activity diagram' }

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

/**
 * What is wrong with the `uml` data of a box, in words; nothing when it is well formed. Only its
 * form: whether it follows UML's rules (a cycle of generalizations, an abstract operation in a
 * concrete class) is for the hints.
 */
export function umlElementProblem(uml: unknown): string | undefined {
  if (!isObject(uml)) return 'its UML data is no object'
  if (!among(UML_METACLASSES, uml.metaclass)) return `it has an unknown UML metaclass: ${String(uml.metaclass)}`
  if (uml.visibility !== undefined && !among(UML_VISIBILITIES, uml.visibility)) return `it has an unknown visibility: ${String(uml.visibility)}`
  if (!flag(uml.isAbstract)) return 'its isAbstract is not true'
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
  if (!optional(uml.guard)) return 'its guard is empty'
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

/** The `uml` data of a box as the model keeps it; `undefined` for what has no metaclass of ours. */
export function tidyUmlElement(value: unknown): UmlElement | undefined {
  if (!isObject(value) || !among(UML_METACLASSES, value.metaclass)) return undefined
  const stereotypes = [...new Set(list(value.stereotypes, (s) => text(typeof s === 'string' ? s.trim().replace(/^(«|<<)\s*(.*?)\s*(»|>>)$/, '$2') : s)))]
  return compact({
    metaclass: value.metaclass,
    visibility: among(UML_VISIBILITIES, value.visibility) ? value.visibility : undefined,
    isAbstract: yes(value.isAbstract),
    stereotypes,
    attributes: list(value.attributes, tidyAttribute),
    operations: list(value.operations, tidyOperation),
    literals: list(value.literals, text),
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
  return compact({
    metaclass: value.metaclass,
    source: tidyEnd(value.source),
    target: tidyEnd(value.target),
    guard: tidyGuard(value.guard),
    interrupting: yes(value.interrupting),
  })
}

/** A guard as kept: trimmed, without the brackets UML draws around it (`[paid]` is `paid`). */
export function tidyGuard(value: unknown): string | undefined {
  const trimmed = text(value)
  if (trimmed === undefined) return undefined
  return text(/^\[(.*)\]$/.exec(trimmed)?.[1] ?? trimmed)
}

/** Whether two pieces of UML data say the same. Both are tidy (or absent). */
export function sameUml(a: object | undefined, b: object | undefined): boolean {
  return JSON.stringify(a ?? null) === JSON.stringify(b ?? null)
}

/** A copy that shares nothing with the original. */
export function copyUml<T extends UmlElement | UmlConnection>(uml: T): T {
  return structuredClone(uml)
}
