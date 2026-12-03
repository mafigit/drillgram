import type { Connection, Model, ModelObject, Workspace } from '../diagram/workspace'
import { isClassifier } from './model'
import type { UmlOperation } from './model'
import { interactionMessages } from './interaction'
import type { Message } from './interaction'
import { parseOcl } from './ocl'
import type { OclClause, OclClauseKind, OclContext, OclDocument, OclParsed, OclSyntaxError, OclVariable } from './ocl'
import { OclInvalid, afterCall, evaluateOcl, oclTruth, printOcl } from './oclEvaluate'
import type { OclObject, OclValue, OclWorld } from './oclEvaluate'
import { elementWorld, generalNames, instanceWorld, isMetaclass, literalValue, stereotypeInstance } from './oclModel'
import { stereotypeFor } from './profile'
import type { UmlStereotype } from './profile'

// The constraints of a workspace checked (UML 10/15): each constraint's context, and what each
// element it is about says of each of its clauses: holds, breaks, or cannot be decided (and why).
// What the hints say (oclHints.ts) and what an agent reads (`check_constraints`).
//
// - An invariant and a derivation against the elements of its context (the objects of a class,
//   the boxes of a metaclass, one box, one connection: #42).
// - A pre- and a postcondition and a body (#42) at each call of their operation in a sequence
//   diagram whose receiver is an object of an object diagram (OCL 2.4, 7.3.4: a precondition holds
//   when the operation starts, a postcondition when it ends). The object as the object diagram has
//   it is the state before the call, the arguments of the message the parameters, the value its
//   reply says `result`. The model has no state after the call: what a postcondition reads of it
//   cannot be decided, and says so; what it reads with `@pre` can. Where nothing calls the
//   operation, the constraint says it is not checked (`unchecked`).
//
// Worked out once per model and interactions (design.md: long work runs off the main thread, here
// in the worker of the hints, and not again): the answer is kept for what it was worked out for,
// the very objects and, through the worker, ones alike (`modelVersion`); a change of the views
// alone (a card moved) asks nothing new.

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
}

/** What one element says of one clause. */
export interface ConstraintResult {
  /** The box it is about: an object, a box of the model; or a connection. */
  element: string
  /** The clause's expression, as written. */
  clause: string
  /** The clause's name, when it has one. */
  name?: string
  /** Of a pre- or postcondition or a body (#42): which, of which operation, at which call. */
  kind?: Extract<OclClauseKind, 'pre' | 'post' | 'body'>
  operation?: string
  call?: ConstraintCall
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
  /** What of it is not checked, and why (#42): a precondition nothing calls, one with no operation. */
  unchecked?: string[]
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
    const unchecked: string[] = []
    let context: ConstraintContext | undefined
    for (const declared of parsed.value.contexts) {
      const found = contextOf(model, constraint, declared)
      if ('problem' in found) return { ...base, problem: { message: found.problem }, results: [] }
      context ??= found
      results.push(...resultsOf(ws, found, declared, worlds))
      const calls = callResults(ws, found, declared, worlds)
      results.push(...calls.results)
      for (const reason of calls.unchecked) if (!unchecked.includes(reason)) unchecked.push(reason)
    }
    return { ...base, ...(context && { context }), results, ...(unchecked.length > 0 && { unchecked }) }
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

// Pre- and postconditions at calls (#42).

type CallClause = OclClause & { kind: 'pre' | 'post' | 'body' }
const CLAUSE_WORDS: Record<CallClause['kind'], string> = { pre: 'a precondition', post: 'a postcondition', body: 'a body' }

/** The name of the operation a message calls: its operation, else its text's (`r = withdraw(30)` calls withdraw). */
function calledOperation(message: Message): string | undefined {
  if (message.operation !== undefined) return message.operation
  return /^\s*(?:[A-Za-z_][A-Za-z0-9_]*\s*=\s*)?([A-Za-z_][A-Za-z0-9_]*)\s*(?:\(|$)/.exec(message.text)?.[1]
}

/** The parts of a list split at its commas that stand outside brackets and quotes. */
function splitTopLevel(text: string, separator: string): string[] {
  const parts: string[] = []
  let depth = 0
  let quote: string | undefined
  let from = 0
  for (let at = 0; at < text.length; at++) {
    const char = text[at]!
    if (quote) {
      if (char === quote) quote = undefined
      continue
    }
    if (char === "'" || char === '"') quote = char
    else if ('([{'.includes(char)) depth++
    else if (')]}'.includes(char)) depth--
    else if (char === separator && depth === 0) {
      parts.push(text.slice(from, at))
      from = at + 1
    }
  }
  parts.push(text.slice(from))
  return parts
}

/** The arguments of a call as UML writes a message (`withdraw(30)`, `withdraw(amount = 30)`), bound to the parameters; `-` or none says nothing. */
function argumentsOf(message: Message, parameters: readonly OclVariable[]): Record<string, OclValue> {
  const inside = /\((.*)\)\s*$/s.exec(message.text)?.[1]
  const said = inside === undefined || inside.trim() === '' ? [] : splitTopLevel(inside, ',').map((part) => part.trim())
  const named = new Map<string, string>()
  const positional: string[] = []
  for (const part of said) {
    const pair = /^([A-Za-z_][A-Za-z0-9_]*)\s*=(?!=)\s*(.*)$/s.exec(part)
    if (pair) named.set(pair[1]!, pair[2]!.trim())
    else positional.push(part)
  }
  return Object.fromEntries(
    parameters.map((parameter, at) => {
      const value = named.get(parameter.name) ?? positional[at]
      return [parameter.name, value === undefined || value === '-' || value === '' ? new OclInvalid(`the call does not say ${parameter.name}`) : literalValue(value, parameter.type)]
    }),
  )
}

/** What a reply says its call returns: after its colon (`withdraw: 70`, UML's reply message), or the reply alone when it is a literal (`70`). */
function replyValue(reply: Message | undefined, returnType: string | undefined): OclValue {
  const missing = new OclInvalid('the call has no reply that says its result')
  if (!reply) return missing
  const parts = splitTopLevel(reply.text, ':')
  const said = parts.length > 1 ? parts.at(-1)!.trim() : reply.text.trim()
  if (parts.length === 1 && !/^([+-]?\d+(\.\d+)?|'.*'|".*"|true|false|null)$/s.test(said)) return missing
  return said === '' ? missing : literalValue(said, returnType)
}

/** One call of an operation: its message, its reply, and the box it is sent to. */
interface Call {
  interaction: string
  message: Message
  reply?: Message
}

/** Every call of an operation in the interactions of the workspace, each with its reply. */
function callsOf(ws: Workspace, operation: string): Call[] {
  const calls: Call[] = []
  for (const [interaction, drawn] of Object.entries(ws.interactions ?? {})) {
    const messages = interactionMessages(drawn)
    messages.forEach((message, at) => {
      if ((message.kind !== 'sync' && message.kind !== 'async') || calledOperation(message) !== operation) return
      const reply = message.kind === 'sync' ? messages.slice(at + 1).find((later) => later.kind === 'reply' && later.from === message.to && later.to === message.from) : undefined
      calls.push({ interaction, message, ...(reply && { reply }) })
    })
  }
  return calls
}

/** The parameters of an operation: as its context declares them, else as the class has them. */
function parametersOf(declared: NonNullable<OclContext['operation']>, own: UmlOperation | undefined): readonly OclVariable[] {
  if (declared.parameters.length > 0 || !own) return declared.parameters
  return (own.parameters ?? []).filter((parameter) => parameter.direction !== 'out').map((parameter) => ({ name: parameter.name, ...(parameter.type !== undefined && { type: parameter.type }) }))
}

/**
 * What the pre- and postconditions and the body of an operation say at each call of it on an
 * object of the context; what of them is not checked, and why.
 */
function callResults(ws: Workspace, context: ConstraintContext, declared: OclContext, worlds: ReturnType<typeof worldsOf>): { results: ConstraintResult[]; unchecked: string[] } {
  const clauses = declared.clauses.filter((clause): clause is CallClause => clause.kind === 'pre' || clause.kind === 'post' || clause.kind === 'body')
  if (clauses.length === 0) return { results: [], unchecked: [] }
  const operation = declared.operation
  if (!operation || context.level !== 'instances') {
    const first = clauses[0]!.kind
    return { results: [], unchecked: [`${CLAUSE_WORDS[first]} needs its operation, context ${context.level === 'instances' ? context.name : 'Class'}::op(…)`] }
  }
  const qualified = `${context.name}::${operation.name}`
  const model = ws.model
  const box = model.objects.find((o) => o.id === context.id)
  const own = box?.uml?.operations?.find((one) => one.name === operation.name)
  const parameters = parametersOf(operation, own)
  const returnType = operation.returnType ?? own?.returnType
  const { objects, world } = worlds.instances()
  /** Whether a box is a class of the context: it or one that specializes it. */
  const ofContext = (receiver: ModelObject) => isClassifier(receiver.uml?.metaclass) && generalNames(model, receiver.id).has(context.name)
  const results: ConstraintResult[] = []
  let called = false
  for (const call of callsOf(ws, operation.name)) {
    const object = objects.get(call.message.to)
    const receiver = model.objects.find((o) => o.id === call.message.to)
    if (!(object?.isKindOf(context.name) ?? false) && !(receiver && ofContext(receiver))) continue
    called = true
    const where = { operation: qualified, call: { interaction: call.interaction, message: call.message.id, text: call.message.text } }
    for (const clause of clauses) {
      const base = { element: call.message.to, clause: clause.source, ...(clause.name !== undefined && { name: clause.name }), ...where, kind: clause.kind }
      if (!object) {
        results.push({ ...base, outcome: 'undecided', reason: `${receiver?.name ?? call.message.to} is a class, not an object of an object diagram` })
        continue
      }
      const variables = argumentsOf(call.message, parameters)
      if (clause.kind === 'pre') {
        results.push({ ...base, ...outcomeOf(judge(clause, object, world, object.id, variables)) })
        continue
      }
      const result = replyValue(call.reply, returnType)
      if (clause.kind === 'post') {
        results.push({ ...base, ...outcomeOf(judge(clause, afterCall(object), world, object.id, { ...variables, result })) })
        continue
      }
      // A body: the query's value, worked out on the object as it is, is what the reply says.
      const value = evaluateOcl(clause.expression, { self: object, world, variables })
      if (value instanceof OclInvalid || result instanceof OclInvalid) results.push({ ...base, outcome: 'undecided', reason: (value instanceof OclInvalid ? value : (result as OclInvalid)).reason })
      else results.push({ ...base, outcome: printOcl(value) === printOcl(result) ? 'holds' : 'breaks' })
    }
  }
  return { results, unchecked: called ? [] : [`no sequence diagram calls ${qualified}`] }
}

/** The outcome of a result alone, and its reason. */
const outcomeOf = (result: ConstraintResult) => ({ outcome: result.outcome, ...(result.reason !== undefined && { reason: result.reason }) })

/**
 * A version of a model: the same text for a model alike. What the checks read is the model and
 * the interactions (their calls, #42), never where cards stand.
 */
export function modelVersion(model: Model, interactions?: Workspace['interactions']): string {
  return JSON.stringify(interactions === undefined ? model : [model, interactions])
}

const byModel = new WeakMap<Model, { interactions: Workspace['interactions']; checks: ConstraintCheck[] }>()
let last: { version: string; checks: ConstraintCheck[] } | undefined

/**
 * Every constraint of the workspace checked: its context, and what each element it is about says
 * of each invariant and derivation, each call of each pre- and postcondition; where one does not
 * parse or has no context, that; what is not checked. Kept for the model and the interactions:
 * asked again for them, or for ones alike, the very same answer.
 */
export function checkConstraints(ws: Workspace): ConstraintCheck[] {
  const kept = byModel.get(ws.model)
  if (kept && kept.interactions === ws.interactions) return kept.checks
  if (constraintsOf(ws.model).length === 0) return remember(ws, [])
  const version = modelVersion(ws.model, ws.interactions)
  if (last?.version === version) return remember(ws, last.checks)
  const checks = check(ws)
  last = { version, checks }
  return remember(ws, checks)
}

function remember(ws: Workspace, checks: ConstraintCheck[]): ConstraintCheck[] {
  byModel.set(ws.model, { interactions: ws.interactions, checks })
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
