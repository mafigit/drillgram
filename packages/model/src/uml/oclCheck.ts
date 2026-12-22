import type { Connection, Model, ModelObject, Workspace } from '../diagram/workspace'
import { isClassifier } from './model'
import { parseOcl } from './ocl'
import type { OclClause, OclClauseKind, OclContext, OclDocument, OclParsed, OclSyntaxError } from './ocl'
import { OclInvalid, evaluateOcl, oclTruth, printOcl } from './oclEvaluate'
import type { OclObject, OclValue, OclWorld } from './oclEvaluate'
import { elementWorld, instanceWorld, isMetaclass, stereotypeInstance } from './oclModel'
import { callChecks } from './oclCalls'
import { definitionsOf } from './oclDefinitions'
import type { DeclaredContext } from './oclDefinitions'
import { layered } from './oclLayers'
import { namedInteractions } from './interactionOverview'
import type { OclDefinition } from './oclLayers'
import { stereotypeFor } from './profile'
import type { UmlStereotype } from './profile'

// The constraints of a workspace checked (UML 10/15): each constraint's context, and what each
// element it is about says of each of its clauses: holds, breaks, or cannot be decided (and why).
// What the hints say (oclHints.ts) and what an agent reads (`check_constraints`).
//
// - An invariant and a derivation against the elements of its context (the objects of a class,
//   the boxes of a metaclass, one box, one connection: #42).
// - A pre- and a postcondition and a body (#42) at each call of their operation in a sequence
//   diagram whose receiver is an object of an object diagram, the calls in order, each on the state
//   the earlier ones left; an initial value where a create message makes an object (#43). How is
//   oclCalls.ts's. Where nothing calls the operation, or creates an object of the class, the
//   constraint says it is not checked (`unchecked`). An invariant of a class is checked again after
//   each call, where it reads an object the call changed (#44); a call inside an interaction use
//   says through which (`via`).
// - A definition (`def:`, #43) is read by every expression of its context, in any constraint
//   (oclDefinitions.ts, oclLayers.ts); one that takes the name of a feature is a `conflict`. One
//   of a stereotype (#44) by the stereotype's constraints, on its instance on each box.
//
// Worked out once per model, interactions and names of these (design.md: long work runs off the main
// thread, here in the worker of the hints, and not again): the answer is kept for what it was worked
// out for, the very objects and, through the worker, ones alike (`version`). An interaction is called
// what its view is, and a reason can say so; any other change of the views alone (a card moved) asks
// nothing new.

/** What a constraint is checked against: the objects of a class, the boxes of a metaclass, the boxes with a stereotype, one box or connection. */
export type ConstraintLevel = 'instances' | 'model' | 'stereotype' | 'element'

export interface ConstraintContext {
  /** The box of the context, when there is one: the class, the metaclass box, the stereotype, the box; or the connection (#42). */
  id?: string
  /** The classifier's or metaclass's name: `Person`, `Component`; a connection's label. */
  name: string
  level: ConstraintLevel
}

/** The call of an operation a pre- or postcondition was checked at: in which interaction, which message, what it says. */
export interface ConstraintCall {
  interaction: string
  message: string
  text: string
  /** The interaction uses (`ref`) the call was reached through, the outermost first (#44): where each stands, which fragment, what it says. */
  via?: { interaction: string; fragment: string; text: string }[]
  /**
   * A call that came into the interaction through a formal gate of it, reached through a ref that
   * binds the gate (#45): the gate's name, and the message outside, in the interaction of the last
   * ref, whose words it takes (`text`, its arguments).
   */
  gate?: { name: string; message: string }
}

/** What one element says of one clause. */
export interface ConstraintResult {
  /** The box it is about: an object, a box of the model; or a connection. */
  element: string
  /** The clause's expression, as written. */
  clause: string
  /** The clause's name, when it has one. */
  name?: string
  /** Of a pre- or postcondition or a body (#42): which, of which operation, at which call; of an initial value (#43): at which create message. Absent for an invariant, also one checked after a call (#44, `call`). */
  kind?: Extract<OclClauseKind, 'pre' | 'post' | 'body' | 'init'>
  operation?: string
  /** Where it was checked: at a call, or after it (an invariant, #44). */
  call?: ConstraintCall
  outcome: 'holds' | 'breaks' | 'undecided'
  /** Why it cannot be decided. */
  reason?: string
  /** Of a derivation (no invariant): the attribute, and where it breaks what the slot says and what is derived. */
  derivation?: { property: string; said?: string; value?: string }
  /** Of an initial value (#43): the attribute, and where it breaks what the slot says and what the initial value is. */
  initial?: { property: string; said?: string; value?: string }
  /** Of a postcondition at a call (#43): the attributes of the receiver it determined, and their values after the call. */
  determines?: Record<string, string>
}

export interface ConstraintCheck {
  /** The constraint's box. */
  id: string
  name: string
  specification: string
  context?: ConstraintContext
  /** Why it is not checked: where it does not parse (with its line and column), or a context of nothing. */
  problem?: { message: string; line?: number; column?: number }
  results: ConstraintResult[]
  /** What of it is not checked, and why (#42): a precondition nothing calls, one with no operation. */
  unchecked?: string[]
  /** What of its definitions is not read, and why (#43): one that takes the name of a feature, or of an earlier definition. */
  conflicts?: string[]
}

const parsedCache = new Map<string, OclParsed<OclDocument>>()
/** A text parsed once: the same text, the same answer. */
export function parsedConstraint(specification: string): OclParsed<OclDocument> {
  let parsed = parsedCache.get(specification)
  if (!parsed) {
    if (parsedCache.size > 500) parsedCache.clear()
    parsed = parseOcl(specification)
    parsedCache.set(specification, parsed)
  }
  return parsed
}

/** The boxes with the metaclass Constraint, in the order of the model. */
export const constraintsOf = (model: Pick<Model, 'objects'>) => model.objects.filter((o) => o.uml?.metaclass === 'Constraint')

/** A connection's name in a context: its label, else its metaclass. */
const connectionName = (connection: Connection) => connection.label ?? connection.uml?.metaclass ?? connection.id

/**
 * The context of one declaration of a constraint: the classifier its text names, else the
 * connection it constrains (#42), else the box it stands in.
 */
function contextOf(model: Model, constraint: ModelObject, declared: OclContext): ConstraintContext | { problem: string } {
  const called = `Constraint '${constraint.name}'`
  if (declared.classifier !== undefined) {
    const name = declared.classifier
    const box = model.objects.find((o) => o.name === name && isClassifier(o.uml?.metaclass))
    if (box) return levelOf(box)
    if (isMetaclass(name)) return { name, level: 'model' }
    return { problem: `${called} says context ${name}, which is neither a classifier of the workspace nor a metaclass of UML` }
  }
  const on = constraint.uml?.connection
  if (on !== undefined) {
    const connection = model.connections.find((c) => c.id === on)
    return connection ? { id: connection.id, name: connectionName(connection), level: 'element' } : { problem: `${called} constrains a connection that is not there any more` }
  }
  const owner = constraint.parent === undefined ? undefined : model.objects.find((o) => o.id === constraint.parent)
  if (!owner) return { problem: `${called} has no context: stick it on its element with "Add constraint", or say context and the classifier` }
  return levelOf(owner)
}

/** What a constraint on this box is checked against, by what the box is. */
function levelOf(box: ModelObject): ConstraintContext {
  const metaclass = box.uml?.metaclass
  if (metaclass === 'Stereotype') return { id: box.id, name: box.name, level: 'stereotype' }
  if (metaclass === 'Metaclass') return { id: box.id, name: box.name.trim(), level: 'model' }
  if (isClassifier(metaclass)) return { id: box.id, name: box.name, level: 'instances' }
  return { id: box.id, name: box.name, level: 'element' }
}

/** What a clause says of `self`, as a result. */
function judge(clause: OclClause, self: OclValue, world: OclWorld, element: string): ConstraintResult {
  const truth = oclTruth(evaluateOcl(clause.expression, { self, world }))
  const base = { element, clause: clause.source, ...(clause.name !== undefined && { name: clause.name }) }
  if (truth.truth === 'undecided') return { ...base, outcome: 'undecided', reason: truth.reason }
  return { ...base, outcome: truth.truth ? 'holds' : 'breaks' }
}

/** A derivation checked against the objects that give the attribute a slot: the value derived and the slot's alike. */
function judgeDerivation(clause: OclClause, property: string, object: OclObject, world: OclWorld): ConstraintResult | undefined {
  const said = object.property(property)
  if (said === undefined || said === null) return undefined
  const value = evaluateOcl(clause.expression, { self: object, world })
  const base = { element: object.id, clause: clause.source, ...(clause.name !== undefined && { name: clause.name }), derivation: { property } }
  if (said instanceof OclInvalid) return { ...base, outcome: 'undecided', reason: said.reason }
  if (value instanceof OclInvalid) return { ...base, outcome: 'undecided', reason: value.reason }
  if (value === null) return { ...base, outcome: 'undecided', reason: `${clause.source} has no value` }
  const alike = printOcl(value) === printOcl(said)
  return alike ? { ...base, outcome: 'holds' } : { ...base, outcome: 'breaks', derivation: { property, said: printOcl(said), value: printOcl(value) } }
}

/** The worlds of a model, made when first asked for: the model's, then with the definitions of its constraints (#43). */
function worldsOf(model: Model) {
  let instances: ReturnType<typeof instanceWorld> | undefined
  let elements: ReturnType<typeof elementWorld> | undefined
  const definitions: { instances: OclDefinition[]; elements: OclDefinition[]; stereotypes: Map<string, OclDefinition[]> } = { instances: [], elements: [], stereotypes: new Map() }
  let definedInstances: { objects: ReadonlyMap<string, OclObject>; world: OclWorld } | undefined
  let definedElements: { elements: ReadonlyMap<string, OclObject>; world: OclWorld } | undefined
  const plainInstances = () => (instances ??= instanceWorld(model))
  const plainElements = () => (elements ??= elementWorld(model))
  return {
    definitions,
    plainInstances,
    plainElements,
    instances: () => (definedInstances ??= layered(plainInstances(), definitions.instances)),
    elements: () => {
      if (!definedElements) {
        const { objects, world } = layered({ objects: plainElements().elements, world: plainElements().world }, definitions.elements)
        definedElements = { elements: objects, world }
      }
      return definedElements
    },
  }
}

/** The checks of a workspace, and the definitions of its stereotypes, which a profile's hints read (#44). */
interface Checked {
  checks: ConstraintCheck[]
  stereotypes: ReadonlyMap<string, OclDefinition[]>
}

function check(ws: Workspace): Checked {
  const model = ws.model
  const worlds = worldsOf(model)
  // First each constraint's text and contexts; then the definitions all of them read; then what each says.
  const read = constraintsOf(model).map((constraint) => {
    const specification = constraint.uml?.specification ?? ''
    const base = { id: constraint.id, name: constraint.name, specification }
    const parsed = parsedConstraint(specification)
    if (!parsed.ok) return { base, problem: syntaxProblem(parsed.error) }
    const declarations: DeclaredContext[] = []
    for (const declared of parsed.value.contexts) {
      const found = contextOf(model, constraint, declared)
      if ('problem' in found) return { base, problem: { message: found.problem } }
      declarations.push({ constraint, context: found, declared })
    }
    return { base, declarations }
  })
  const declarations = read.flatMap((one) => one.declarations ?? [])
  const definitions = definitionsOf(model, declarations, () => worlds.plainElements().elements)
  worlds.definitions.instances.push(...definitions.instances)
  worlds.definitions.elements.push(...definitions.elements)
  for (const [id, defined] of definitions.stereotypes) worlds.definitions.stereotypes.set(id, defined)
  // The calls lay the definitions and their states over the objects as the object diagram has them.
  const calls = declarations.length === 0 ? undefined : callChecks(ws, declarations, worlds.plainInstances(), definitions.instances)
  const checks = read.map(({ base, problem, declarations: own }): ConstraintCheck => {
    if (problem) return { ...base, problem, results: [] }
    const results = own!.flatMap(({ context, declared }) => resultsOf(ws, context, declared, worlds))
    results.push(...(calls?.results.get(base.id) ?? []))
    const unchecked = calls?.unchecked.get(base.id) ?? []
    const conflicts = definitions.conflicts.get(base.id) ?? []
    const context = own![0]?.context
    return { ...base, ...(context && { context }), results, ...(unchecked.length > 0 && { unchecked }), ...(conflicts.length > 0 && { conflicts }) }
  })
  return { checks, stereotypes: definitions.stereotypes }
}

function syntaxProblem(error: OclSyntaxError): ConstraintCheck['problem'] {
  return { message: error.message, line: error.line, column: error.column }
}

/** What each element a declaration is about says of its invariants and its derivation. */
function resultsOf(ws: Workspace, context: ConstraintContext, declared: OclContext, worlds: ReturnType<typeof worldsOf>): ConstraintResult[] {
  const invariants = declared.clauses.filter((clause) => clause.kind === 'inv')
  const derivations = declared.property ? declared.clauses.filter((clause) => clause.kind === 'derive') : []
  const results: ConstraintResult[] = []
  if (context.level === 'instances') {
    const { objects, world } = worlds.instances()
    for (const clause of invariants) for (const object of objects.values()) if (object.isKindOf(context.name)) results.push(judge(clause, object, world, object.id))
    for (const clause of derivations) {
      for (const object of objects.values()) {
        if (!object.isKindOf(context.name)) continue
        const result = judgeDerivation(clause, declared.property!.name, object, world)
        if (result) results.push(result)
      }
    }
    return results
  }
  const { elements, world } = worlds.elements()
  if (context.level === 'model') {
    for (const clause of invariants) for (const element of elements.values()) if (element.isKindOf(context.name)) results.push(judge(clause, element, world, element.id))
    return results
  }
  if (context.level === 'element') {
    const element = context.id === undefined ? undefined : elements.get(context.id)
    if (element) for (const clause of invariants) results.push(judge(clause, element, world, element.id))
    return results
  }
  // A stereotype's: on each box it is applied to, as the stereotype's instance.
  for (const object of ws.model.objects) {
    const stereotype = (object.uml?.stereotypes ?? []).map((name) => stereotypeFor(ws, object.id, name)).find((one) => one?.id === context.id)
    const element = elements.get(object.id)
    if (!stereotype || !element) continue
    const self = stereotypeInstance(element, object, stereotype, { definitions: worlds.definitions.stereotypes.get(context.id!) ?? [], world })
    for (const clause of invariants) results.push(judge(clause, self, world, object.id))
  }
  return results
}

/** What the checks read of a workspace: the model, the interactions (their calls, #42) and what these are called, never where cards stand. */
interface Read {
  interactions: Workspace['interactions']
  views: Workspace['views']
  /** What the interactions are called (`namedInteractions`), as text: a ref names one by its view's name. */
  names: string
}

const byModel = new WeakMap<Model, Read & { checked: Checked }>()
let last: { version: string; checked: Checked } | undefined
const NOTHING: Checked = { checks: [], stereotypes: new Map() }

/**
 * Every constraint of the workspace checked: its context, and what each element it is about says
 * of each invariant and derivation, each call of each pre- and postcondition; where one does not
 * parse or has no context, that; what is not checked. Kept for the model, the interactions and
 * their names: asked again for them, or for ones alike, the very same answer.
 */
export function checkConstraints(ws: Workspace): ConstraintCheck[] {
  return checked(ws).checks
}

function checked(ws: Workspace): Checked {
  const kept = byModel.get(ws.model)
  const same = kept && kept.interactions === ws.interactions ? kept : undefined
  if (same?.views === ws.views) return same.checked
  if (constraintsOf(ws.model).length === 0) return NOTHING
  const { interactions, views } = ws
  const names = JSON.stringify(namedInteractions(ws))
  const remember = (done: Checked) => {
    byModel.set(ws.model, { interactions, views, names, checked: done })
    return done
  }
  if (same?.names === names) return remember(same.checked)
  const version = JSON.stringify([ws.model, interactions, names])
  if (last?.version === version) return remember(last.checked)
  const done = check(ws)
  last = { version, checked: done }
  return remember(done)
}

/**
 * What a stereotype's constraint (`UmlStereotype.constraints`, UML 15/15's hook) says of a box the
 * stereotype is applied to: of each invariant, as the stereotype's instance on that box, with what
 * the stereotype's definitions define (#44). Nothing for a text that does not parse (its note has
 * that hint).
 */
export function checkStereotypeConstraint(ws: Workspace, objectId: string, stereotype: UmlStereotype, specification: string): ConstraintResult[] {
  const parsed = parsedConstraint(specification)
  const box = ws.model.objects.find((o) => o.id === objectId)
  if (!parsed.ok || !box) return []
  const { elements, world } = elementsOf(ws.model)
  const element = elements.get(objectId)
  if (!element) return []
  const self = stereotypeInstance(element, box, stereotype, { definitions: checked(ws).stereotypes.get(stereotype.id) ?? [], world })
  return parsed.value.contexts.flatMap((declared) => declared.clauses.filter((clause) => clause.kind === 'inv').map((clause) => judge(clause, self, world, objectId)))
}

const elementsByModel = new WeakMap<Model, ReturnType<typeof elementWorld>>()
const elementsOf = (model: Model) => {
  let found = elementsByModel.get(model)
  if (!found) elementsByModel.set(model, (found = elementWorld(model)))
  return found
}
