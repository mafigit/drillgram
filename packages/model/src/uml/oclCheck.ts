import type { Model, ModelObject, Workspace } from '../diagram/workspace'
import { isClassifier } from './model'
import { parseOcl } from './ocl'
import type { OclClause, OclContext, OclDocument, OclParsed, OclSyntaxError } from './ocl'
import { OclInvalid, evaluateOcl, oclTruth, printOcl } from './oclEvaluate'
import type { OclObject, OclValue, OclWorld } from './oclEvaluate'
import { elementWorld, instanceWorld, isMetaclass, stereotypeInstance } from './oclModel'
import { stereotypeFor } from './profile'
import type { UmlStereotype } from './profile'

// The constraints of a workspace checked (UML 10/15): each constraint's context, and what each
// element it is about says of each of its clauses: holds, breaks, or cannot be decided (and why).
// What the hints say (oclHints.ts) and what an agent reads (`check_constraints`).
//
// Worked out once per model (design.md: long work runs off the main thread, here in the worker of
// the hints, and not again): the answer is kept for the model it was worked out for, the very
// object and, through the worker, one alike (`modelVersion`); a change of the views alone (a card
// moved) asks nothing new.

/** What a constraint is checked against: the objects of a class, the boxes of a metaclass, the boxes with a stereotype, one box. */
export type ConstraintLevel = 'instances' | 'model' | 'stereotype' | 'element'

export interface ConstraintContext {
  /** The box of the context, when there is one: the class, the metaclass box, the stereotype, the box. */
  id?: string
  /** The classifier's or metaclass's name: `Person`, `Component`. */
  name: string
  level: ConstraintLevel
}

/** What one element says of one clause. */
export interface ConstraintResult {
  /** The box it is about: an object, a box of the model. */
  element: string
  /** The clause's expression, as written. */
  clause: string
  /** The clause's name, when it has one. */
  name?: string
  outcome: 'holds' | 'breaks' | 'undecided'
  /** Why it cannot be decided. */
  reason?: string
  /** Of a derivation (no invariant): the attribute, and where it breaks what the slot says and what is derived. */
  derivation?: { property: string; said?: string; value?: string }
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

/** The context of one declaration of a constraint: the classifier its text names, else the box the constraint stands in. */
function contextOf(model: Model, constraint: ModelObject, declared: OclContext): ConstraintContext | { problem: string } {
  const called = `Constraint '${constraint.name}'`
  if (declared.classifier !== undefined) {
    const name = declared.classifier
    const box = model.objects.find((o) => o.name === name && isClassifier(o.uml?.metaclass))
    if (box) return levelOf(box)
    if (isMetaclass(name)) return { name, level: 'model' }
    return { problem: `${called} says context ${name}, which is neither a classifier of the workspace nor a metaclass of UML` }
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
function judge(clause: OclClause, self: OclValue, world: OclWorld, element: string, variables?: Record<string, OclValue>): ConstraintResult {
  const truth = oclTruth(evaluateOcl(clause.expression, { self, world, ...(variables && { variables }) }))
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

/** The worlds of a model, made when first asked for. */
function worldsOf(model: Model) {
  let instances: ReturnType<typeof instanceWorld> | undefined
  let elements: ReturnType<typeof elementWorld> | undefined
  return {
    instances: () => (instances ??= instanceWorld(model)),
    elements: () => (elements ??= elementWorld(model)),
  }
}

function check(ws: Workspace): ConstraintCheck[] {
  const model = ws.model
  const worlds = worldsOf(model)
  return constraintsOf(model).map((constraint): ConstraintCheck => {
    const specification = constraint.uml?.specification ?? ''
    const base = { id: constraint.id, name: constraint.name, specification }
    const parsed = parsedConstraint(specification)
    if (!parsed.ok) return { ...base, problem: syntaxProblem(parsed.error), results: [] }
    const results: ConstraintResult[] = []
    let context: ConstraintContext | undefined
    for (const declared of parsed.value.contexts) {
      const found = contextOf(model, constraint, declared)
      if ('problem' in found) return { ...base, problem: { message: found.problem }, results: [] }
      context ??= found
      results.push(...resultsOf(ws, found, declared, worlds))
    }
    return { ...base, ...(context && { context }), results }
  })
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
    const self = stereotypeInstance(element, object, stereotype)
    for (const clause of invariants) results.push(judge(clause, self, world, object.id))
  }
  return results
}

/**
 * A version of a model: the same text for a model alike. What the checks read is the model alone
 * (its boxes and connections), never where cards stand.
 */
export function modelVersion(model: Model): string {
  return JSON.stringify(model)
}

const byModel = new WeakMap<Model, ConstraintCheck[]>()
let last: { version: string; checks: ConstraintCheck[] } | undefined

/**
 * Every constraint of the workspace checked: its context, and what each element it is about says
 * of each invariant and derivation; where one does not parse or has no context, that. Kept for the
 * model: asked again for it, or for one alike, the very same answer.
 */
export function checkConstraints(ws: Workspace): ConstraintCheck[] {
  const kept = byModel.get(ws.model)
  if (kept) return kept
  if (constraintsOf(ws.model).length === 0) return remember(ws.model, [])
  const version = modelVersion(ws.model)
  if (last?.version === version) return remember(ws.model, last.checks)
  const checks = check(ws)
  last = { version, checks }
  return remember(ws.model, checks)
}

function remember(model: Model, checks: ConstraintCheck[]): ConstraintCheck[] {
  byModel.set(model, checks)
  return checks
}

/**
 * What a stereotype's constraint (`UmlStereotype.constraints`, UML 15/15's hook) says of a box the
 * stereotype is applied to: of each invariant, as the stereotype's instance on that box. Nothing for
 * a text that does not parse (its note has that hint).
 */
export function checkStereotypeConstraint(ws: Workspace, objectId: string, stereotype: UmlStereotype, specification: string): ConstraintResult[] {
  const parsed = parsedConstraint(specification)
  const box = ws.model.objects.find((o) => o.id === objectId)
  if (!parsed.ok || !box) return []
  const { elements, world } = elementsOf(ws.model)
  const element = elements.get(objectId)
  if (!element) return []
  const self = stereotypeInstance(element, box, stereotype)
  return parsed.value.contexts.flatMap((declared) => declared.clauses.filter((clause) => clause.kind === 'inv').map((clause) => judge(clause, self, world, objectId)))
}

const elementsByModel = new WeakMap<Model, ReturnType<typeof elementWorld>>()
const elementsOf = (model: Model) => {
  let found = elementsByModel.get(model)
  if (!found) elementsByModel.set(model, (found = elementWorld(model)))
  return found
}

