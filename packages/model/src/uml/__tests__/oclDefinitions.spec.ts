import { describe, expect, it } from 'vitest'
import { ROOT_VIEW_ID, addConstraint, addInteraction, addInteractionMessage, addObject, checkWorkspace, connect, emptyWorkspace } from '../../index'
import type { MessageInput, UmlElement, Workspace } from '../../index'
// OCL's parser and evaluator are an entry of their own (J72): importing it puts them in place for the hints.
import { checkConstraints, oclProblemText, parseOcl } from '../../oclEntry'

// OCL 2.4, 7.4.4 (#43): a `def:` defines an attribute or an operation of its context, usable in
// the other expressions of that context. A definition of a class is read by the invariants, the
// pre- and postconditions and the bodies of that class and of those that specialize it, of any
// object of it (also one reached by navigation or allInstances), whichever constraint it stands in.
// It may not take the name of a feature its classifier has (7.4.4): such a one is a hint on its
// note, and the feature is what is read.

const L = ROOT_VIEW_ID
const idOf = (ws: Workspace, name: string) => ws.model.objects.find((o) => o.name === name)!.id
const box = (ws: Workspace, name: string, uml: UmlElement) => addObject(ws, L, 'box', name, { uml })
const object = (ws: Workspace, name: string, classifier: string, slots: Record<string, string>) =>
  box(ws, name, { metaclass: 'InstanceSpecification', classifier, slots: Object.entries(slots).map(([feature, value]) => ({ feature, value })) })
const constrain = (ws: Workspace, on: string, specification: string) => addConstraint(ws, L, idOf(ws, on), specification)
/** What the rule set OCL said, about which box. */
const said = (ws: Workspace) =>
  checkWorkspace(ws)
    .filter((hint) => hint.ruleSet === 'ocl')
    .map((hint) => `${hint.rule} ${ws.model.objects.find((o) => o.id === hint.element.id)?.name}: ${hint.message}`)

/** A class Account with a balance and withdraw, its object acc with a balance. */
function account(balance = '100'): Workspace {
  let ws = box(emptyWorkspace(), 'Account', {
    metaclass: 'Class',
    attributes: [{ name: 'balance', type: 'Integer' }],
    operations: [{ name: 'withdraw', parameters: [{ name: 'amount', type: 'Integer' }], returnType: 'Integer' }],
  })
  return object(ws, 'acc', 'Account', { balance })
}

/** The sequence diagram "Withdraw": Clerk calls acc. */
function calls(ws: Workspace, messages: Omit<MessageInput, 'from' | 'to'>[]): Workspace {
  let next = addObject(ws, L, 'person', 'Clerk')
  next = addInteraction(next, L, 'Withdraw', [idOf(next, 'Clerk'), idOf(next, 'acc')])
  const view = next.views.at(-1)!.id
  for (const message of messages) {
    const [from, to] = message.kind !== 'reply' ? ['Clerk', 'acc'] : ['acc', 'Clerk']
    next = addInteractionMessage(next, view, { ...message, from: idOf(next, from), to: idOf(next, to) })
  }
  return next
}

describe('a definition, as the parser reads it', () => {
  it('keeps what it defines, its parameters and its type', () => {
    const parsed = parseOcl('context Account\ndef: overdrawn : Boolean = balance < 0\ndef fees: fee(amount : Integer) : Integer = amount div 10')
    if (!parsed.ok) throw new Error(oclProblemText(parsed.error))
    expect(parsed.value.contexts[0]!.clauses.map(({ kind, name, parameters, type, source }) => ({ kind, name, parameters, type, source }))).toEqual([
      { kind: 'def', name: 'overdrawn', parameters: undefined, type: 'Boolean', source: 'balance < 0' },
      { kind: 'def', name: 'fee', parameters: [{ name: 'amount', type: 'Integer' }], type: 'Integer', source: 'amount div 10' },
    ])
  })

  it('lets an operation be called without self, as OCL calls one on the implicit object', () => {
    const parsed = parseOcl('inv: fee(30) <= 3')
    if (!parsed.ok) throw new Error(oclProblemText(parsed.error))
    expect(parsed.value.contexts[0]!.clauses[0]!.expression).toMatchObject({ node: 'binary', left: { node: 'call', name: 'fee', implicit: true, args: [{ node: 'literal', value: 30 }] } })
  })

  it('that does not parse says where, on its note', () => {
    const ws = constrain(account(), 'Account', 'def: overdrawn : Boolean =')
    expect(said(ws)).toEqual(["ocl.syntax overdrawn: Constraint 'overdrawn' does not parse at line 1, column 27: expected an expression but found the end"])
  })
})

describe('a definition, read by the other expressions of its context', () => {
  it('gives an invariant of the same constraint an attribute of the object', () => {
    const spec = 'def: overdrawn : Boolean = balance < 0\ninv solvent: not overdrawn'
    expect(said(constrain(account('-5'), 'Account', spec))).toEqual(["ocl.invariant acc: Object 'acc' breaks the invariant solvent of Class 'Account': not overdrawn"])
    expect(said(constrain(account('5'), 'Account', spec))).toEqual([])
  })

  it('is read by a constraint of its class it does not stand in, and by self.name', () => {
    let ws = constrain(account('-5'), 'Account', 'context Account def: overdrawn : Boolean = balance < 0')
    ws = constrain(ws, 'Account', 'inv solvent: not self.overdrawn')
    expect(said(ws)).toEqual(["ocl.invariant acc: Object 'acc' breaks the invariant solvent of Class 'Account': not self.overdrawn"])
  })

  it('is an object of a class that specializes its context, and of any object reached by allInstances', () => {
    let ws = account('5')
    ws = box(ws, 'Savings', { metaclass: 'Class' })
    ws = connect(ws, L, idOf(ws, 'Savings'), idOf(ws, 'Account'), undefined, { metaclass: 'Generalization' })
    ws = object(ws, 'rainy', 'Savings', { balance: '-1' })
    ws = constrain(ws, 'Account', 'def: overdrawn : Boolean = balance < 0')
    ws = constrain(ws, 'Savings', 'inv: not overdrawn')
    expect(said(ws)).toEqual(["ocl.invariant rainy: Object 'rainy' breaks an invariant of Class 'Savings': not overdrawn"])
    const all = constrain(ws, 'Account', 'inv none: Account.allInstances()->select(a | a.overdrawn)->isEmpty()')
    expect(said(all).filter((line) => line.includes('none'))).toEqual([
      "ocl.invariant acc: Object 'acc' breaks the invariant none of Class 'Account': Account.allInstances()->select(a | a.overdrawn)->isEmpty()",
      "ocl.invariant rainy: Object 'rainy' breaks the invariant none of Class 'Account': Account.allInstances()->select(a | a.overdrawn)->isEmpty()",
    ])
  })

  it('defines an operation with parameters, called with or without self in a precondition at a call', () => {
    let ws = constrain(account(), 'Account', 'context Account def: fee(amount : Integer) : Integer = amount div 10')
    ws = constrain(ws, 'Account', 'context Account::withdraw(amount : Integer) : Integer\npre covered: amount + fee(amount) <= balance\npre same: self.fee(amount) = fee(amount)')
    expect(said(calls(ws, [{ kind: 'sync', text: 'withdraw(90)' }]))).toEqual([])
    expect(said(calls(ws, [{ kind: 'sync', text: 'withdraw(95)' }]))).toEqual([
      "ocl.precondition acc: Object 'acc' breaks the precondition covered of Account::withdraw at the call withdraw(95): amount + fee(amount) <= balance",
    ])
  })

  it('says what cannot be worked out: one that reads itself, an operation given the wrong number of arguments', () => {
    const loop = constrain(account(), 'Account', 'def: loop : Integer = loop + 1\ninv: loop > 0')
    expect(said(loop)).toEqual(["ocl.undecided acc: Object 'acc' cannot be checked against an invariant of Class 'Account', loop > 0: the definition of loop reads itself"])
    const wrong = constrain(account(), 'Account', 'def: fee(amount : Integer) : Integer = amount div 10\ninv: fee(1, 2) = 0')
    expect(said(wrong)).toEqual(["ocl.undecided acc: Object 'acc' cannot be checked against an invariant of Class 'Account', fee(1, 2) = 0: fee takes 1 argument, not 2"])
  })

  it('of a metaclass is read by the rules of the model', () => {
    let ws = box(emptyWorkspace(), 'Component', { metaclass: 'Metaclass' })
    ws = box(ws, 'Billing', { metaclass: 'Component' })
    ws = constrain(ws, 'Component', 'def: lonely : Boolean = self.provided->isEmpty()\ninv: not lonely')
    expect(said(ws)).toEqual(["ocl.invariant Billing: Component 'Billing' breaks an invariant of Metaclass 'Component': not lonely"])
  })
})

describe('a definition that takes the name of a feature', () => {
  it('is a hint on its note, and the feature is what is read', () => {
    const ws = constrain(account(), 'Account', 'def: balance : Integer = 0\ninv: balance = 100')
    expect(said(ws)).toEqual([
      "ocl.definition balance: Constraint 'balance' defines balance, which Class 'Account' has: a definition may not take the name of an attribute, an association end or an operation of its classifier (OCL 2.4, 7.4.4)",
    ])
    const check = checkConstraints(ws)[0]!
    expect(check.conflicts).toEqual(["defines balance, which Class 'Account' has: a definition may not take the name of an attribute, an association end or an operation of its classifier (OCL 2.4, 7.4.4)"])
    expect(check.results.map((result) => result.outcome)).toEqual(['holds'])
  })

  it('names an operation, an inherited attribute and an association end too, and a second definition of the same name', () => {
    let ws = account()
    ws = box(ws, 'Savings', { metaclass: 'Class' })
    ws = box(ws, 'Person', { metaclass: 'Class' })
    ws = connect(ws, L, idOf(ws, 'Savings'), idOf(ws, 'Account'), undefined, { metaclass: 'Generalization' })
    ws = connect(ws, L, idOf(ws, 'Savings'), idOf(ws, 'Person'), undefined, { metaclass: 'Association', target: { role: 'owner' } })
    ws = constrain(ws, 'Savings', 'def: withdraw : Integer = 1\ndef: balance : Integer = 2\ndef: owner : Integer = 3\ndef: rate : Integer = 4')
    ws = constrain(ws, 'Savings', 'def: rate : Integer = 5')
    expect(checkConstraints(ws).map((check) => check.conflicts)).toEqual([
      [
        "defines withdraw, which Class 'Savings' has: a definition may not take the name of an attribute, an association end or an operation of its classifier (OCL 2.4, 7.4.4)",
        "defines balance, which Class 'Savings' has: a definition may not take the name of an attribute, an association end or an operation of its classifier (OCL 2.4, 7.4.4)",
        "defines owner, which Class 'Savings' has: a definition may not take the name of an attribute, an association end or an operation of its classifier (OCL 2.4, 7.4.4)",
      ],
      ["defines rate, which Constraint 'withdraw' defines already: the first definition is what is read"],
    ])
  })
})
