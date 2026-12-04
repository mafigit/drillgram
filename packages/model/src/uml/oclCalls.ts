import type { Model, ModelObject, Workspace } from '../diagram/workspace'
import { isClassifier } from './model'
import type { UmlOperation } from './model'
import { coveredLifelines, interactionMessages, isMessage } from './interaction'
import type { CombinedFragment, Interaction, InteractionFragment, InteractionOperator, Message } from './interaction'
import type { OclClause, OclContext, OclExpression, OclVariable } from './ocl'
import { OclCollection, OclInvalid, OclTuple, evaluateOcl, isOclObject, oclTruth, printOcl } from './oclEvaluate'
import type { OclObject, OclValue, OclWorld } from './oclEvaluate'
import { layered } from './oclLayers'
import type { ObjectState, OclDefinition, OclLayered, OclState } from './oclLayers'
import { generalNames, literalValue } from './oclModel'
import { generalizationChain } from './instanceSpecifications'
import type { ConstraintContext, ConstraintResult } from './oclCheck'
import type { DeclaredContext } from './oclDefinitions'

// The constraints that run where a sequence diagram's messages reach an object of an object
// diagram (#42, #43): the pre- and postconditions and bodies of an operation at its calls, an
// initial value at a create message.
//
// The calls of each sequence diagram run in order, from the objects as the object diagram has them,
// each on the state the earlier ones left (#43):
//
// - A precondition is evaluated on the state before the call, with the message's arguments as the
//   parameters; a postcondition on the state after it, the reply's value as `result`, `@pre` the
//   state before; a body on the state before, against the reply.
// - The state after a call: only its receiver changes. Its attributes are what the postconditions of
//   the operation called determine; every other of its properties (an attribute none determines, a
//   link) is not known, and says why. A postcondition determines the attribute `a` where it, or a
//   part of it joined by a top-level `and`, is `a = e` or `self.a = e`, with `a` an attribute of the
//   receiver's class (or a class it specializes) or a slot of it, written without `@pre`, and `e`
//   gives a value that is no object (Integer, Real, String, Boolean, null, an enumeration's literal,
//   a collection or tuple of those) from the state before the call (`@pre`), the parameters and
//   `result` alone: one that reads the state after the call determines nothing. The first part that
//   determines an attribute does, in the order of the constraints and their clauses; a later one is
//   checked against it. Nothing else counts: an equation the other way round (`e = a`), one under
//   `or`, `implies`, `not`, `if` or `let`, an inequality.
// - A postcondition holds only where the preconditions held (UML 2.5.1, 9.6.3): after a call whose
//   precondition does not hold, or cannot be decided, nothing of the receiver is known.
// - A query (an operation that says isQuery, or one with a body) changes nothing.
// - Every message a receiver gets is a call, an operation with no postconditions too (nothing of the
//   receiver is known after it); a create message starts its object as the object diagram has it.
// - A combined fragment: each operand starts from the state before it (a loop its first run); after
//   it, nothing is known of an object a call in it changes (which operand runs, whether, how often:
//   the model does not say). An operand of `par` knows nothing of an object a call in another
//   operand changes; `critical` runs as written. After an interaction use, nothing is known of an
//   object the interaction it refers to changes (of the objects of its lifelines, where it names
//   none of the workspace).
//
// An initial value (`context Account::balance : Integer init: 0`) is checked where a create message
// creates an object of its class (or one that specializes it): what it gives against the slot the
// object diagram gives the created object.

type CallClause = OclClause & { kind: 'pre' | 'post' | 'body' }
const CLAUSE_WORDS: Record<CallClause['kind'], string> = { pre: 'a precondition', post: 'a postcondition', body: 'a body' }

/** The name of the operation a message calls: its operation, else its text's (`r = withdraw(30)` calls withdraw). */
function calledOperation(message: Message): string | undefined {
  if (message.operation !== undefined) return message.operation
  return /^\s*(?:[A-Za-z_][A-Za-z0-9_]*\s*=\s*)?([A-Za-z_][A-Za-z0-9_]*)\s*(?:\(|$)/.exec(message.text)?.[1]
}

/** The parts of a list split at its separators that stand outside brackets and quotes. */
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

/** The parameters of an operation: as its context declares them, else as the class has them. */
function parametersOf(declared: NonNullable<OclContext['operation']>, own: UmlOperation | undefined): readonly OclVariable[] {
  if (declared.parameters.length > 0 || !own) return declared.parameters
  return (own.parameters ?? []).filter((parameter) => parameter.direction !== 'out').map((parameter) => ({ name: parameter.name, ...(parameter.type !== undefined && { type: parameter.type }) }))
}

/** What a clause says of `self` there: holds, breaks, or undecided and why. */
function judged(clause: OclClause, self: OclValue, world: OclWorld, variables: Record<string, OclValue>): Pick<ConstraintResult, 'outcome' | 'reason'> {
  const truth = oclTruth(evaluateOcl(clause.expression, { self, world, variables }))
  return truth.truth === 'undecided' ? { outcome: 'undecided', reason: truth.reason } : { outcome: truth.truth ? 'holds' : 'breaks' }
}

/** The parts of an expression joined by its top-level `and`s. */
function conjuncts(expression: OclExpression): OclExpression[] {
  return expression.node === 'binary' && expression.op === 'and' ? [...conjuncts(expression.left), ...conjuncts(expression.right)] : [expression]
}

/** The attribute `attr = e` or `self.attr = e` sets, and `e`; nothing for any other form. */
function equation(part: OclExpression): { name: string; value: OclExpression } | undefined {
  if (part.node !== 'binary' || part.op !== '=') return undefined
  const { left } = part
  if (left.node === 'variable' && !left.pre && left.name !== 'self') return { name: left.name, value: part.right }
  if (left.node === 'property' && !left.pre && left.source.node === 'variable' && left.source.name === 'self' && !left.source.pre) return { name: left.name, value: part.right }
  return undefined
}

/** Whether a value holds an object anywhere: links after a call are not carried. */
const holdsObject = (value: OclValue): boolean =>
  isOclObject(value) || (value instanceof OclCollection && value.items.some(holdsObject)) || (value instanceof OclTuple && Object.values(value.parts).some(holdsObject))

/** What a determining equation may not read: the state after the call. */
const READS_AFTER = 'it reads the state after the call'

/** An operation of a constraint's context, with what runs at its calls. */
interface OperationSpec {
  constraint: string
  context: ConstraintContext
  qualified: string
  parameters: readonly OclVariable[]
  returnType?: string
  clauses: CallClause[]
  called: boolean
}

/** An attribute of a constraint's context with its initial values. */
interface InitSpec {
  constraint: string
  context: ConstraintContext
  property: string
  clauses: OclClause[]
  created: boolean
}

export interface CallChecks {
  /** By constraint id, in the order of the calls. */
  results: Map<string, ConstraintResult[]>
  /** By constraint id: what of it is not checked, and why. */
  unchecked: Map<string, string[]>
}

/** The objects of the object diagrams, their world and their attributes (oclModel.ts `instanceWorld`). */
export interface Instances extends OclLayered {
  attributes: ReadonlyMap<string, ReadonlySet<string>>
}

const FRAGMENT_REASONS: Record<Exclude<InteractionOperator, 'ref' | 'critical'>, string> = {
  alt: 'the model does not say which of its operands runs',
  opt: 'the model does not say whether it runs',
  break: 'the model does not say whether it runs',
  loop: 'the model does not say how often it runs',
  par: 'the model does not say in which order its operands run',
}

/** What runs at the messages of every sequence diagram of the workspace, and what of it is not checked. */
export function callChecks(ws: Workspace, declarations: readonly DeclaredContext[], instances: Instances, definitions: readonly OclDefinition[]): CallChecks {
  const model = ws.model
  const checks: CallChecks = { results: new Map(), unchecked: new Map() }
  const push = (constraint: string, result: ConstraintResult) => checks.results.set(constraint, [...(checks.results.get(constraint) ?? []), result])
  const notChecked = (constraint: string, reason: string) => {
    const said = checks.unchecked.get(constraint) ?? []
    if (!said.includes(reason)) checks.unchecked.set(constraint, [...said, reason])
  }

  const operations = new Map<string, OperationSpec[]>()
  const inits: InitSpec[] = []
  for (const { constraint, context, declared } of declarations) {
    const clauses = declared.clauses.filter((clause): clause is CallClause => clause.kind === 'pre' || clause.kind === 'post' || clause.kind === 'body')
    if (clauses.length > 0) {
      const operation = declared.operation
      if (!operation || context.level !== 'instances') {
        notChecked(constraint.id, `${CLAUSE_WORDS[clauses[0]!.kind]} needs its operation, context ${context.level === 'instances' ? context.name : 'Class'}::op(…)`)
      } else {
        const own = model.objects.find((o) => o.id === context.id)?.uml?.operations?.find((one) => one.name === operation.name)
        const returnType = operation.returnType ?? own?.returnType
        const spec: OperationSpec = { constraint: constraint.id, context, qualified: `${context.name}::${operation.name}`, parameters: parametersOf(operation, own), ...(returnType !== undefined && { returnType }), clauses, called: false }
        operations.set(operation.name, [...(operations.get(operation.name) ?? []), spec])
      }
    }
    const initial = declared.clauses.filter((clause) => clause.kind === 'init')
    if (initial.length > 0) {
      if (!declared.property || context.level !== 'instances') notChecked(constraint.id, `an initial value needs its attribute, context ${context.level === 'instances' ? context.name : 'Class'}::attribute : Type`)
      else inits.push({ constraint: constraint.id, context, property: declared.property.name, clauses: initial, created: false })
    }
  }
  if (operations.size === 0 && inits.length === 0) return checks

  /** Whether a lifeline of a box (a class, not an object) is of a context: it or one that specializes it. */
  const classOf = (box: ModelObject | undefined, context: ConstraintContext) => box !== undefined && isClassifier(box.uml?.metaclass) && generalNames(model, box.id).has(context.name)
  const applies = (to: string, context: ConstraintContext) => {
    const object = instances.objects.get(to)
    return object ? object.isKindOf(context.name) : classOf(model.objects.find((o) => o.id === to), context)
  }
  /** Whether a message calls a query of its receiver: one that says isQuery, or one with a body. */
  const isQuery = (message: Message): boolean => {
    const name = calledOperation(message)
    const object = instances.objects.get(message.to)
    if (name === undefined || !object) return false
    if ((operations.get(name) ?? []).some((spec) => applies(message.to, spec.context) && spec.clauses.some((clause) => clause.kind === 'body'))) return true
    return operationOf(model, object, name)?.isQuery === true
  }
  /** The objects a call among these fragments changes, however deep, through interaction uses too. */
  const changedIn = (fragments: readonly InteractionFragment[], interaction: Interaction, seen: Set<string>): Set<string> => {
    const changed = new Set<string>()
    for (const fragment of fragments) {
      if (isMessage(fragment)) {
        if ((fragment.kind === 'sync' || fragment.kind === 'async') && instances.objects.has(fragment.to) && !isQuery(fragment)) changed.add(fragment.to)
        continue
      }
      const inner = fragment.operator === 'ref' ? referredChanges(fragment, interaction, seen) : fragment.operands.flatMap((operand) => [...changedIn(operand.fragments, interaction, seen)])
      for (const id of inner) changed.add(id)
    }
    return changed
  }
  const referredChanges = (fragment: CombinedFragment, interaction: Interaction, seen: Set<string>): Set<string> => {
    const referred = fragment.interaction === undefined ? undefined : ws.interactions?.[fragment.interaction]
    if (referred && !seen.has(fragment.interaction!)) return changedIn(referred.fragments, referred, new Set([...seen, fragment.interaction!]))
    return new Set(coveredLifelines(interaction, fragment).filter((id) => instances.objects.has(id)))
  }
  const forget = (state: OclState, ids: Iterable<string>, unknown: (name: string) => string): OclState => {
    const next = new Map(state)
    for (const id of ids) next.set(id, { known: new Map(), unknown })
    return next
  }

  for (const [interactionId, interaction] of Object.entries(ws.interactions ?? {})) {
    const messages = interactionMessages(interaction)
    const replyOf = (message: Message) => {
      if (message.kind !== 'sync') return undefined
      const at = messages.indexOf(message)
      return messages.slice(at + 1).find((later) => later.kind === 'reply' && later.from === message.to && later.to === message.from)
    }
    const where = (message: Message) => ({ call: { interaction: interactionId, message: message.id, text: message.text } })

    const call = (message: Message, state: OclState): OclState => {
      const object = instances.objects.get(message.to)
      const name = calledOperation(message)
      const specs = (name === undefined ? [] : (operations.get(name) ?? [])).filter((spec) => applies(message.to, spec.context))
      for (const spec of specs) spec.called = true
      if (!object) {
        const receiver = model.objects.find((o) => o.id === message.to)
        for (const spec of specs) {
          for (const clause of spec.clauses) {
            push(spec.constraint, { ...resultBase(message.to, clause, spec), ...where(message), outcome: 'undecided', reason: `${receiver?.name ?? message.to} is a class, not an object of an object diagram` })
          }
        }
        return state
      }
      const before = layered(instances, definitions, state)
      const self = before.objects.get(message.to)!
      const reply = replyOf(message)
      const bound = specs.map((spec) => ({ spec, variables: argumentsOf(message, spec.parameters), result: replyValue(reply, spec.returnType) }))
      let failed: string | undefined
      for (const { spec, variables } of bound) {
        for (const clause of spec.clauses.filter((one) => one.kind === 'pre')) {
          const outcome = judged(clause, self, before.world, variables)
          push(spec.constraint, { ...resultBase(message.to, clause, spec), ...where(message), ...outcome })
          const called = `its precondition ${clause.name ?? clause.source}`
          if (outcome.outcome === 'breaks') failed ??= `${called} does not hold`
          if (outcome.outcome === 'undecided') failed ??= `${called} cannot be decided there`
        }
      }

      // The state after the call: what the postconditions determine of the receiver.
      const determined = new Map<OclClause, Record<string, string>>()
      let after = state
      if (!isQuery(message)) {
        const known = new Map<string, OclValue>()
        const tried = new Map<string, string>()
        const attributes = instances.attributes.get(message.to) ?? new Set<string>()
        if (failed === undefined) {
          const blank: OclObject = { type: self.type, id: self.id, before: self, isKindOf: (type) => self.isKindOf(type), property: (property) => (self.property(property) === undefined ? undefined : new OclInvalid(READS_AFTER)) }
          for (const { spec, variables, result: said } of bound) {
            for (const clause of spec.clauses.filter((one) => one.kind === 'post')) {
              for (const part of conjuncts(clause.expression)) {
                const set = equation(part)
                if (!set || !attributes.has(set.name) || known.has(set.name)) continue
                const value = evaluateOcl(set.value, { self: blank, world: before.world, variables: { ...variables, result: said } })
                if (value instanceof OclInvalid) {
                  if (value.reason !== READS_AFTER && !tried.has(set.name)) tried.set(set.name, value.reason)
                  continue
                }
                if (holdsObject(value)) continue
                known.set(set.name, value)
                determined.set(clause, { ...determined.get(clause), [set.name]: printOcl(value) })
              }
            }
          }
        }
        const operation = specs[0]?.qualified ?? `${object.type}::${name ?? message.text}`
        const unknown = (property: string) => {
          const why =
            failed !== undefined
              ? `${failed}, and a postcondition holds only where the preconditions held (UML 2.5.1, 9.6.3)`
              : (tried.get(property) ?? `no postcondition of ${operation} determines it`)
          return `${property} after ${message.text} is not known: ${why}`
        }
        const state: ObjectState = { known, unknown }
        after = new Map(after).set(message.to, state)
      }

      const later = layered(instances, definitions, after, before)
      const changed = later.objects.get(message.to)!
      for (const { spec, variables, result: said } of bound) {
        for (const clause of spec.clauses.filter((one) => one.kind !== 'pre')) {
          const base = { ...resultBase(message.to, clause, spec), ...where(message) }
          if (clause.kind === 'post') {
            const sets = determined.get(clause)
            push(spec.constraint, { ...base, ...judged(clause, changed, later.world, { ...variables, result: said }), ...(sets && { determines: sets }) })
            continue
          }
          // A body: the query's value, worked out on the object as it is, is what the reply says.
          const value = evaluateOcl(clause.expression, { self, world: before.world, variables })
          if (value instanceof OclInvalid || said instanceof OclInvalid) push(spec.constraint, { ...base, outcome: 'undecided', reason: (value instanceof OclInvalid ? value : (said as OclInvalid)).reason })
          else push(spec.constraint, { ...base, outcome: printOcl(value) === printOcl(said) ? 'holds' : 'breaks' })
        }
      }
      return after
    }

    const create = (message: Message, state: OclState): OclState => {
      const object = instances.objects.get(message.to)
      const receiver = model.objects.find((o) => o.id === message.to)
      const world = layered(instances, definitions, state).world
      for (const spec of inits.filter((one) => applies(message.to, one.context))) {
        spec.created = true
        for (const clause of spec.clauses) {
          const base: ConstraintResult = { element: message.to, clause: clause.source, ...(clause.name !== undefined && { name: clause.name }), kind: 'init', ...where(message), initial: { property: spec.property }, outcome: 'undecided' }
          if (!object) {
            push(spec.constraint, { ...base, reason: `${receiver?.name ?? message.to} is a class, not an object of an object diagram` })
            continue
          }
          const said = object.property(spec.property)
          if (said === undefined || said === null) {
            push(spec.constraint, { ...base, reason: `the object diagram gives ${receiver?.name ?? message.to} no value of ${spec.property}` })
            continue
          }
          // The object being made: its own properties have no value before their initial values.
          const fresh: OclObject = { type: object.type, id: object.id, isKindOf: (type) => object.isKindOf(type), property: (name) => (object.property(name) === undefined ? undefined : new OclInvalid(`${name} of an object being created has no value yet`)) }
          const value = evaluateOcl(clause.expression, { self: fresh, world })
          if (said instanceof OclInvalid || value instanceof OclInvalid) {
            push(spec.constraint, { ...base, reason: (said instanceof OclInvalid ? said : (value as OclInvalid)).reason })
            continue
          }
          if (value === null) {
            push(spec.constraint, { ...base, reason: `${clause.source} has no value` })
            continue
          }
          const alike = printOcl(value) === printOcl(said)
          push(spec.constraint, { ...base, outcome: alike ? 'holds' : 'breaks', ...(!alike && { initial: { property: spec.property, said: printOcl(said), value: printOcl(value) } }) })
        }
      }
      // A created object starts as the object diagram has it.
      if (!state.has(message.to)) return state
      const next = new Map(state)
      next.delete(message.to)
      return next
    }

    const walk = (fragments: readonly InteractionFragment[], start: OclState): OclState => {
      let state = start
      for (const fragment of fragments) {
        if (isMessage(fragment)) {
          if (fragment.kind === 'sync' || fragment.kind === 'async') state = call(fragment, state)
          else if (fragment.kind === 'create') state = create(fragment, state)
          continue
        }
        if (fragment.operator === 'ref') {
          state = forget(state, referredChanges(fragment, interaction, new Set([interactionId])), (name) => `${name} after ref ${fragment.text ?? ''} is not known: what an interaction use does is not followed into`)
          continue
        }
        if (fragment.operator === 'critical') {
          for (const operand of fragment.operands) state = walk(operand.fragments, state)
          continue
        }
        const operator = fragment.operator
        const changed = fragment.operands.map((operand) => changedIn(operand.fragments, interaction, new Set([interactionId])))
        fragment.operands.forEach((operand, at) => {
          const others = operator === 'par' ? changed.flatMap((ids, which) => (which === at ? [] : [...ids])) : []
          const from = others.length > 0 ? forget(state, others, (name) => `${name} in this operand of par is not known: another of its operands may change it first`) : state
          walk(operand.fragments, from)
        })
        state = forget(
          state,
          changed.flatMap((ids) => [...ids]),
          (name) => `${name} after the ${operator} fragment is not known: ${FRAGMENT_REASONS[operator]}`,
        )
      }
      return state
    }
    walk(interaction.fragments, new Map())
  }

  for (const specs of operations.values()) for (const spec of specs) if (!spec.called) notChecked(spec.constraint, `no sequence diagram calls ${spec.qualified}`)
  for (const spec of inits) if (!spec.created) notChecked(spec.constraint, `no sequence diagram creates an object of ${spec.context.name}`)
  return checks
}

/** What a result at a call says of where it is: the element, the clause, which operation. */
function resultBase(element: string, clause: CallClause, spec: OperationSpec): ConstraintResult {
  return { element, clause: clause.source, ...(clause.name !== undefined && { name: clause.name }), operation: spec.qualified, kind: clause.kind, outcome: 'undecided' }
}

/** The operation of that name an object's class has, or the nearest class it specializes: one `callableOperations` offers for a message to it. */
function operationOf(model: Model, object: OclObject, name: string): UmlOperation | undefined {
  const box = model.objects.find((o) => o.name === object.type && isClassifier(o.uml?.metaclass))
  if (!box) return undefined
  for (const one of generalizationChain(model, box.id)) {
    const found = one.uml?.operations?.find((operation) => operation.name === name)
    if (found) return found
  }
  return undefined
}
