import type { Model, ModelObject, Workspace } from '../diagram/workspace'
import { isClassifier } from './model'
import type { UmlOperation } from './model'
import { combinedFragments, coveredLifelines, interactionMessages, isMessage } from './interaction'
import type { CombinedFragment, Interaction, InteractionFragment, InteractionOperator, Message } from './interaction'
import type { OclClause, OclContext, OclExpression, OclVariable } from './ocl'
import { OclCollection, OclInvalid, OclTuple, evaluateOcl, isOclObject, oclTruth, printOcl } from './oclEvaluate'
import type { OclObject, OclValue, OclWorld } from './oclEvaluate'
import { layered } from './oclLayers'
import type { ObjectState, OclDefinition, OclLayered, OclReads, OclState } from './oclLayers'
import { generalNames, literalValue } from './oclModel'
import type { InstanceEnd } from './oclModel'
import { generalizationChain } from './instanceSpecifications'
import { interactionOfRef } from './interactionOverview'
import type { ConstraintCall, ConstraintContext, ConstraintResult } from './oclCheck'
import type { DeclaredContext } from './oclDefinitions'
import { ownOf } from '../own'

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
// - The state after a call: the receiver changes. Its attributes and the ends of its links are what
//   the postconditions of the operation called determine; every other of its properties (an
//   attribute none determines, an end none determines) is not known, and says why. A postcondition
//   determines the property `a` where it, or a part of it joined by a top-level `and`, is `a = e` or
//   `self.a = e`, written without `@pre`, from the state before the call (`@pre`), the parameters
//   and `result` alone (one that reads the state after the call determines nothing), with
//   - `a` an attribute of the receiver's class (or a class it specializes) or a slot of it, and `e`
//     a value that is no object (Integer, Real, String, Boolean, null, an enumeration's literal, a
//     collection or tuple of those); or
//   - `a` an end of an association of that class (#44), and `e` an object of the object diagrams or
//     null for an end of one (`owner = to`), a collection of such objects for an end of many
//     (`accounts = accounts@pre->including(a)`).
//   The first part that determines a property does, in the order of the constraints and their
//   clauses; a later one is checked against it. Nothing else counts: an equation the other way round
//   (`e = a`), one under `or`, `implies`, `not`, `if` or `let`, an inequality, `accounts->includes(a)`
//   (it says a is among them, not what else is). The objects whose links to the receiver an end it
//   determines adds or takes away do not know their end of that association after the call (which
//   of their links remain is not said); the rest of them is as it was. An argument or a reply of a
//   class's type names an object of the object diagrams (`transfer(bob)`).
// - A postcondition holds only where the preconditions held (UML 2.5.1, 9.6.3): after a call whose
//   precondition does not hold, or cannot be decided, nothing of the receiver is known.
// - A query (an operation that says isQuery, or one with a body) changes nothing.
// - Every message a receiver gets is a call, an operation with no postconditions too (nothing of the
//   receiver is known after it); a create message starts its object as the object diagram has it.
// - A combined fragment: each operand starts from the state before it (a loop its first run); after
//   it, nothing is known of an object a call in it changes (which operand runs, whether, how often:
//   the model does not say). An operand of `par` knows nothing of an object a call in another
//   operand changes; `critical` runs as written. An interaction use (`ref`) is walked into in place
//   (#44): the calls of the interaction it refers to run on the state the calls before it left, and
//   say through which ref they ran (`via`). One that refers back to an interaction it is in is not
//   walked into again, and one that names no interaction of the workspace cannot be: after it,
//   nothing is known of an object the interaction changes (of the objects of its lifelines), and it
//   says why it names none when the workspace says (no interaction or several of its name, #45).
//   A message into the ref on an actual gate that binds to a message of its interaction from the
//   formal gate of the same name (#45) is no call of its own: the call is that message inside,
//   with the arguments of the message outside (`gate` of the call says which).
// - After a call that changed an object, every invariant of the objects' classes is checked again on
//   the state it left (#44), where it reads an object the call changed (another's invariant may read
//   it by a link or allInstances): an invariant must hold whenever no operation runs (OCL 2.4,
//   7.3.3). What reads none of them says what it said before.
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

/** A value as a message writes it, read as its type: a literal, or (#44) the object of a class's type of that name. */
type ReadValue = (text: string, type: string | undefined) => OclValue

/** The arguments of a call as UML writes a message (`withdraw(30)`, `withdraw(amount = 30)`), bound to the parameters; `-` or none says nothing. */
function argumentsOf(message: Message, parameters: readonly OclVariable[], read: ReadValue): Record<string, OclValue> {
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
      return [parameter.name, value === undefined || value === '-' || value === '' ? new OclInvalid(`the call does not say ${parameter.name}`) : read(value, parameter.type)]
    }),
  )
}

/** What a reply says its call returns: after its colon (`withdraw: 70`, UML's reply message), or the reply alone when it is a literal (`70`). */
function replyValue(reply: Message | undefined, returnType: string | undefined, read: ReadValue): OclValue {
  const missing = new OclInvalid('the call has no reply that says its result')
  if (!reply) return missing
  const parts = splitTopLevel(reply.text, ':')
  const said = parts.length > 1 ? parts.at(-1)!.trim() : reply.text.trim()
  if (parts.length === 1 && !/^([+-]?\d+(\.\d+)?|'.*'|".*"|true|false|null)$/s.test(said)) return missing
  return said === '' ? missing : read(said, returnType)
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

/** Whether a value holds an object anywhere: an attribute's value after a call is none. */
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
  /** Of each object, the ends of its class's associations (#44). */
  ends: ReadonlyMap<string, ReadonlyMap<string, InstanceEnd>>
}

/** An invariant of a class, checked again after each call (#44). */
interface InvariantSpec {
  constraint: string
  context: ConstraintContext
  clauses: OclClause[]
}

/** Where a call stands: in which interaction, through which interaction uses. */
type Via = NonNullable<ConstraintCall['via']>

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
  const invariants: InvariantSpec[] = []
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
    const held = declared.clauses.filter((clause) => clause.kind === 'inv')
    if (held.length > 0 && context.level === 'instances') invariants.push({ constraint: constraint.id, context, clauses: held })
  }
  if (operations.size === 0 && inits.length === 0 && invariants.length === 0) return checks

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
    const referred = fragment.interaction === undefined ? undefined : ownOf(ws.interactions, fragment.interaction)
    if (referred && !seen.has(fragment.interaction!)) return changedIn(referred.fragments, referred, new Set([...seen, fragment.interaction!]))
    return new Set(coveredLifelines(interaction, fragment).filter((id) => instances.objects.has(id)))
  }
  /**
   * The objects that are, or may be, at the other end of an end of an object (#44): their end of
   * that association, not known from here on, and why; the rest of them as it was.
   */
  const loosen = (next: Map<string, ObjectState>, id: string, end: InstanceEnd, which: (other: string) => boolean, reason: (other: string) => string) => {
    for (const [other, theirs] of instances.ends) {
      if (other === id || theirs.get(end.opposite)?.association !== end.association || !which(other)) continue
      const prior = next.get(other)
      const known = new Map(prior?.known ?? [])
      known.delete(end.opposite)
      const why = reason(other)
      next.set(other, { known, unknown: (property) => (property === end.opposite ? why : prior?.unknown(property)) })
    }
  }
  /** Nothing known of these objects, and why; nor of the other end of their links. */
  const forget = (state: OclState, ids: Iterable<string>, unknown: (name: string) => string): OclState => {
    const next = new Map(state)
    const all = new Set(ids)
    for (const id of all) next.set(id, { known: new Map(), unknown })
    for (const id of all) for (const end of instances.ends.get(id)?.values() ?? []) loosen(next, id, end, (other) => !all.has(other), () => unknown(end.opposite))
    return next
  }

  /** The classes whose objects a message names (#44): the classifiers of the workspace but the types of values. */
  const valueTypes = new Set(['Enumeration', 'DataType', 'PrimitiveType'])
  const classes = new Set(model.objects.filter((o) => isClassifier(o.uml?.metaclass) && !valueTypes.has(o.uml!.metaclass)).map((o) => o.name))
  /** A value as a message writes it: of a class's type, the object of that name in this world. */
  const readIn = (world: OclLayered): ReadValue => (text, type) => {
    if (type === undefined || !classes.has(type)) return literalValue(text, type)
    const said = text.trim()
    if (said === 'null') return null
    const box = model.objects.find((o) => o.name === said && world.objects.get(o.id)?.isKindOf(type) === true)
    return box ? world.objects.get(box.id)! : new OclInvalid(`${said} is no object of ${type} in the object diagrams`)
  }
  const nameOf = (id: string) => model.objects.find((o) => o.id === id)?.name ?? id
  /** A value as a postcondition determined it: an object by its name. */
  const shown = (value: OclValue): string => {
    if (isOclObject(value)) return nameOf(value.id)
    if (value instanceof OclCollection) return `${value.kind}{${value.items.map(shown).join(', ')}}`
    return printOcl(value)
  }
  const anObject = (value: OclValue) => isOclObject(value) && instances.objects.has(value.id)
  /** Whether a value is one an end can have: an object of the object diagrams or null for an end of one, a collection of them for one of many. */
  const fits = (value: OclValue, end: InstanceEnd) => (end.many ? value instanceof OclCollection && value.items.every(anObject) : value === null || anObject(value))
  /** The objects an end's value reaches; nothing where that is not known. */
  const reached = (value: OclValue | undefined): Set<string> | undefined => {
    if (value === null || value === undefined) return new Set()
    if (isOclObject(value)) return new Set([value.id])
    if (value instanceof OclCollection && value.items.every(isOclObject)) return new Set(value.items.map((item) => (item as OclObject).id))
    return undefined
  }

  /**
   * The messages into a ref through its actual gates that bind to a message of the interaction it
   * refers to through its formal gate of the same name (#45), by the gate's name: the call they make
   * runs inside, at that message.
   */
  const gatesInto = (fragment: CombinedFragment, interaction: Interaction): Map<string, Message> => {
    const referred = fragment.interaction === undefined ? undefined : ownOf(ws.interactions, fragment.interaction)
    const formal = new Set(referred ? interactionMessages(referred).flatMap((one) => (one.gate && one.gate.ref === undefined && one.gate.end === 'from' ? [one.gate.name] : [])) : [])
    const bound = new Map<string, Message>()
    for (const one of interactionMessages(interaction)) {
      if (one.gate?.ref === fragment.id && one.gate.end === 'to' && formal.has(one.gate.name) && !bound.has(one.gate.name)) bound.set(one.gate.name, one)
    }
    return bound
  }

  const run = (interactionId: string, interaction: Interaction, start: OclState, stack: readonly string[], via: Via, gates: ReadonlyMap<string, Message> = new Map()): OclState => {
    const messages = interactionMessages(interaction)
    // The messages into a ref that bind to one inside it (#45): no calls of their own here.
    const passing = new Set(combinedFragments(interaction).flatMap((fragment) => (fragment.operator === 'ref' && !stack.includes(fragment.interaction ?? '') ? [...gatesInto(fragment, interaction).values()] : [])))
    const replyOf = (message: Message) => {
      if (message.kind !== 'sync') return undefined
      const at = messages.indexOf(message)
      return messages.slice(at + 1).find((later) => later.kind === 'reply' && later.from === message.to && later.to === message.from)
    }
    /** The message outside whose words a message in from a formal gate says (#45), when it was reached through a ref that binds it. */
    const outside = (message: Message) => (message.gate && message.gate.ref === undefined && message.gate.end === 'from' ? gates.get(message.gate.name) : undefined)
    const where = (message: Message) => {
      const from = outside(message)
      return {
        call: {
          interaction: interactionId,
          message: message.id,
          text: from?.text ?? message.text,
          ...(via.length > 0 && { via }),
          ...(from && { gate: { name: message.gate!.name, message: from.id } }),
        },
      }
    }

    /** Every invariant again on the state a call left, where it reads a property of an object the call changed (#44). */
    const recheck = (message: Message, state: OclState, after: OclState) => {
      const moved = [...after.keys()].filter((id) => after.get(id) !== state.get(id))
      if (moved.length === 0 || invariants.length === 0) return
      // What a state says of a property: its value, why it is not known, or else the object diagram's.
      const said = (id: string, one: ObjectState | undefined, property: string) => {
        if (one?.known.has(property)) return `= ${printOcl(one.known.get(property)!)}`
        const why = one?.unknown(property)
        if (why !== undefined) return why
        const own = instances.objects.get(id)?.property(property)
        return own === undefined ? undefined : `= ${printOcl(own)}`
      }
      const changed = (read: string) => {
        const [id, property] = read.split('\n') as [string, string]
        return moved.includes(id) && said(id, after.get(id), property) !== said(id, state.get(id), property)
      }
      const noted: OclReads = {}
      const { objects, world } = layered(instances, definitions, after, undefined, noted)
      for (const spec of invariants) {
        for (const clause of spec.clauses) {
          for (const object of objects.values()) {
            if (!object.isKindOf(spec.context.name)) continue
            const reads = new Set<string>()
            noted.reads = reads
            const outcome = judged(clause, object, world, {})
            noted.reads = undefined
            if ([...reads].some(changed)) push(spec.constraint, { element: object.id, clause: clause.source, ...(clause.name !== undefined && { name: clause.name }), ...where(message), ...outcome })
          }
        }
      }
    }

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
      const read = readIn(before)
      // A call in from a formal gate takes its arguments from the message outside it binds to (#45).
      const said = outside(message) ?? message
      const bound = specs.map((spec) => ({ spec, variables: argumentsOf(said, spec.parameters, read), result: replyValue(reply, spec.returnType, read) }))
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
        const ends = instances.ends.get(message.to) ?? new Map<string, InstanceEnd>()
        if (failed === undefined) {
          const blank: OclObject = { type: self.type, id: self.id, before: self, isKindOf: (type) => self.isKindOf(type), property: (property) => (self.property(property) === undefined ? undefined : new OclInvalid(READS_AFTER)) }
          for (const { spec, variables, result: said } of bound) {
            for (const clause of spec.clauses.filter((one) => one.kind === 'post')) {
              for (const part of conjuncts(clause.expression)) {
                const set = equation(part)
                if (!set || known.has(set.name)) continue
                const end = attributes.has(set.name) ? undefined : ends.get(set.name)
                if (!attributes.has(set.name) && !end) continue
                const value = evaluateOcl(set.value, { self: blank, world: before.world, variables: { ...variables, result: said } })
                if (value instanceof OclInvalid) {
                  if (value.reason !== READS_AFTER && !tried.has(set.name)) tried.set(set.name, value.reason)
                  continue
                }
                if (end ? !fits(value, end) : holdsObject(value)) continue
                known.set(set.name, value)
                determined.set(clause, { ...determined.get(clause), [set.name]: shown(value) })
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
        const next = new Map(after).set(message.to, { known, unknown } satisfies ObjectState)
        // The objects whose link to the receiver the call adds or takes away: their end of it is not
        // known (#44). Where the end before or after the call is not known, any that may be at it.
        for (const [role, end] of ends) {
          const now = known.has(role) ? reached(known.get(role)) : undefined
          const then = reached(self.property(role))
          const sure = now !== undefined && then !== undefined
          loosen(next, message.to, end, (other) => !sure || now.has(other) !== then.has(other), (other) =>
            sure
              ? `${end.opposite} after ${message.text} is not known: the call changes the ${role} of ${nameOf(message.to)}, at whose other end ${nameOf(other)} is`
              : `${end.opposite} after ${message.text} is not known: ${nameOf(other)} may be at the other end of the ${role} of ${nameOf(message.to)}, which is not known after it`)
        }
        after = next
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
      recheck(message, state, after)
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
          if (passing.has(fragment)) continue
          if (fragment.kind === 'sync' || fragment.kind === 'async') state = call(fragment, state)
          else if (fragment.kind === 'create') state = create(fragment, state)
          continue
        }
        if (fragment.operator === 'ref') {
          // Walked into in place, on this state (#44), unless it refers back to one it is in, or to
          // none; the messages into it through its gates bound to those inside (#45).
          const text = fragment.text ?? ''
          const referred = fragment.interaction === undefined ? undefined : ownOf(ws.interactions, fragment.interaction)
          if (referred && !stack.includes(fragment.interaction!)) {
            state = run(fragment.interaction!, referred, state, [...stack, fragment.interaction!], [...via, { interaction: interactionId, fragment: fragment.id, text }], gatesInto(fragment, interaction))
            continue
          }
          const named = referred ? undefined : interactionOfRef(ws, text, interactionId)
          const why = referred
            ? 'it refers back to an interaction it is in, which is not walked into again'
            : `it names no interaction of the workspace${named && 'why' in named ? `, and ${named.why}` : ''}`
          state = forget(state, referredChanges(fragment, interaction, new Set(stack)), (name) => `${name} after ref ${text} is not known: ${why}`)
          continue
        }
        if (fragment.operator === 'critical') {
          for (const operand of fragment.operands) state = walk(operand.fragments, state)
          continue
        }
        const operator = fragment.operator
        const changed = fragment.operands.map((operand) => changedIn(operand.fragments, interaction, new Set(stack)))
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
    return walk(interaction.fragments, start)
  }

  for (const [interactionId, interaction] of Object.entries(ws.interactions ?? {})) run(interactionId, interaction, new Map(), [interactionId], [])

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
