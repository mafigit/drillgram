import { describe, expect, it } from 'vitest'
import fc from 'fast-check'
import {
  ROOT_VIEW_ID,
  addConnectionConstraint,
  addConstraint,
  addInteraction,
  addInteractionMessage,
  addObject,
  applyEvent,
  checkWorkspace,
  connect,
  constraintClauses,
  diagramOfView,
  emptyWorkspace,
  importDiagram,
  parseWorkspace,
  serializeWorkspace,
  tidyUmlElement,
  umlElementProblem,
  validateWorkspace,
} from '../../index'
import type { MessageInput, UmlElement, Workspace, WorkspaceEvent } from '../../index'
// OCL's parser and evaluator are an entry of their own (J72): importing it puts them in place for the hints.
import { checkConstraints, parseOcl } from '../../oclEntry'

// What #42 adds to the OCL constraints of #35 (UML 10/15):
// - pre- and postconditions (and a body) run at each call of their operation in a sequence
//   diagram, on an object of an object diagram: the precondition against the object as the
//   object diagram has it and the call's arguments, the postcondition against that state as
//   `@pre`, the reply's value as `result`; the state after the call is not in the model, so what
//   reads it cannot be decided. Where nothing calls the operation, the note says it is not checked.
// - a constraint on a connection: a note whose `uml.connection` names it, checked against that
//   connection as an element of the model (an association's member ends), gone with it.

const L = ROOT_VIEW_ID
const idOf = (ws: Workspace, name: string) => ws.model.objects.find((o) => o.name === name)!.id
const box = (ws: Workspace, name: string, uml: UmlElement) => addObject(ws, L, 'box', name, { uml })
const object = (ws: Workspace, name: string, classifier: string, slots: Record<string, string>) =>
  box(ws, name, { metaclass: 'InstanceSpecification', classifier, slots: Object.entries(slots).map(([feature, value]) => ({ feature, value })) })
const constrain = (ws: Workspace, on: string, specification: string) => addConstraint(ws, L, idOf(ws, on), specification)
/** What the rule set OCL said, about which box or connection. */
const said = (ws: Workspace) =>
  checkWorkspace(ws)
    .filter((hint) => hint.ruleSet === 'ocl')
    .map((hint) => `${hint.rule} ${hint.element.kind === 'connection' ? ws.model.connections.find((c) => c.id === hint.element.id)?.label : ws.model.objects.find((o) => o.id === hint.element.id)?.name}: ${hint.message}`)

const WITHDRAW = 'context Account::withdraw(amount : Integer) : Integer\npre enough: amount <= balance\npost: result = balance@pre - amount'

/** A class Account with a balance and withdraw, its object acc with 100, a person Clerk. */
function bank(specification = WITHDRAW): Workspace {
  let ws = box(emptyWorkspace(), 'Account', {
    metaclass: 'Class',
    attributes: [{ name: 'balance', type: 'Integer' }],
    operations: [{ name: 'withdraw', parameters: [{ name: 'amount', type: 'Integer' }], returnType: 'Integer' }, { name: 'getBalance', returnType: 'Integer', isQuery: true }],
  })
  ws = object(ws, 'acc', 'Account', { balance: '100' })
  ws = addObject(ws, L, 'person', 'Clerk')
  return constrain(ws, 'Account', specification)
}

/** The sequence diagram "Withdraw" with Clerk and acc, and its messages. */
function calls(ws: Workspace, messages: Omit<MessageInput, 'from' | 'to'>[], receiver = 'acc'): Workspace {
  let next = addInteraction(ws, L, 'Withdraw', [idOf(ws, 'Clerk'), idOf(ws, receiver)])
  const view = next.views.at(-1)!.id
  for (const message of messages) {
    const towards = message.kind !== 'reply'
    const [from, to] = towards ? ['Clerk', receiver] : [receiver, 'Clerk']
    next = addInteractionMessage(next, view, { ...message, from: idOf(next, from), to: idOf(next, to) })
  }
  return next
}

describe('pre- and postconditions at the calls of a sequence diagram', () => {
  it('are not checked while nothing calls the operation, and the note says so', () => {
    expect(said(bank())).toEqual(["ocl.unchecked enough: Constraint 'enough' is not checked: no sequence diagram calls Account::withdraw"])
  })

  it('hold at a call whose argument and reply fit, and give no hint', () => {
    const ws = calls(bank(), [{ kind: 'sync', text: 'withdraw(30)' }, { kind: 'reply', text: 'withdraw: 70' }])
    expect(said(ws)).toEqual([])
    const check = checkConstraints(ws)[0]!
    expect(check.results.map((result) => [result.kind, result.outcome, result.call?.text])).toEqual([
      ['pre', 'holds', 'withdraw(30)'],
      ['post', 'holds', 'withdraw(30)'],
    ])
  })

  it('break at a call whose argument the object cannot pay and whose reply says otherwise: a hint on the object for each', () => {
    const ws = calls(bank(), [{ kind: 'sync', text: 'withdraw(500)' }, { kind: 'reply', text: 'withdraw: 0' }])
    expect(said(ws)).toEqual([
      "ocl.precondition acc: Object 'acc' breaks the precondition enough of Account::withdraw at the call withdraw(500): amount <= balance",
      "ocl.postcondition acc: Object 'acc' breaks a postcondition of Account::withdraw at the call withdraw(500): result = balance@pre - amount",
    ])
  })

  it('take an argument by its name, a call by its operation, and a reply that says its value alone', () => {
    const ws = calls(bank(), [{ kind: 'sync', text: 'take money', operation: 'withdraw' }, { kind: 'reply', text: '70' }])
    expect(said(ws)).toEqual([
      "ocl.undecided acc: Object 'acc' cannot be checked against the precondition enough of Account::withdraw at the call take money, amount <= balance: the call does not say amount",
      "ocl.undecided acc: Object 'acc' cannot be checked against a postcondition of Account::withdraw at the call take money, result = balance@pre - amount: the call does not say amount",
    ])
    expect(said(calls(bank(), [{ kind: 'sync', text: 'withdraw(amount = 30)' }, { kind: 'reply', text: '70' }]))).toEqual([])
  })

  it('take the state after the call from what its postconditions determine (#43); what none determines cannot be decided: said as information', () => {
    const determined = calls(bank('context Account::withdraw(amount : Integer) : Integer\npost: balance = balance@pre - amount'), [{ kind: 'sync', text: 'withdraw(30)' }])
    expect(said(determined)).toEqual([])
    expect(checkConstraints(determined)[0]!.results).toEqual([expect.objectContaining({ kind: 'post', outcome: 'holds', determines: { balance: '70' } })])
    const ws = calls(bank('context Account::withdraw(amount : Integer) : Integer\npost: balance >= 0'), [{ kind: 'sync', text: 'withdraw(30)' }])
    expect(said(ws)).toEqual([
      "ocl.undecided acc: Object 'acc' cannot be checked against a postcondition of Account::withdraw at the call withdraw(30), balance >= 0: balance after withdraw(30) is not known: no postcondition of Account::withdraw determines it",
    ])
  })

  it('say that a call without a reply has no result, and that a lifeline of the class itself has no state', () => {
    const noReply = calls(bank('context Account::withdraw(amount : Integer) : Integer\npost: result >= 0'), [{ kind: 'sync', text: 'withdraw(30)' }])
    expect(said(noReply)).toEqual([
      "ocl.undecided acc: Object 'acc' cannot be checked against a postcondition of Account::withdraw at the call withdraw(30), result >= 0: the call has no reply that says its result",
    ])
    const onClass = calls(bank(), [{ kind: 'sync', text: 'withdraw(30)' }], 'Account')
    expect(said(onClass)).toEqual([
      "ocl.undecided Account: Class 'Account' cannot be checked against the precondition enough of Account::withdraw at the call withdraw(30), amount <= balance: Account is a class, not an object of an object diagram",
      "ocl.undecided Account: Class 'Account' cannot be checked against a postcondition of Account::withdraw at the call withdraw(30), result = balance@pre - amount: Account is a class, not an object of an object diagram",
    ])
  })

  it('check a body against the reply of the query, as the object is', () => {
    const ws = calls(bank('context Account::getBalance() : Integer\nbody: balance'), [{ kind: 'sync', text: 'getBalance()' }, { kind: 'reply', text: 'getBalance: 90' }])
    expect(said(ws)).toEqual(["ocl.postcondition acc: Object 'acc' breaks the body of Account::getBalance at the call getBalance(): balance"])
  })

  it('say a precondition with no operation to run is not checked', () => {
    expect(said(bank('pre: amount > 0'))).toEqual(["ocl.unchecked pre: amount > 0: Constraint 'pre: amount > 0' is not checked: a precondition needs its operation, context Account::op(…)"])
  })

  it('read @pre only of a postcondition at a call: in an invariant it stays undecided', () => {
    const ws = bank('inv: balance@pre >= 0')
    expect(said(ws)).toEqual(["ocl.undecided acc: Object 'acc' cannot be checked against an invariant of Class 'Account', balance@pre >= 0: balance@pre: @pre needs the operation to run"])
  })
})

describe('a constraint on a connection', () => {
  /** Person places Order: an association, the order end many. */
  function shop(target = '*'): Workspace {
    let ws = box(emptyWorkspace(), 'Person', { metaclass: 'Class' })
    ws = box(ws, 'Order', { metaclass: 'Class' })
    return connect(ws, L, idOf(ws, 'Person'), idOf(ws, 'Order'), 'places', { metaclass: 'Association', source: { multiplicity: '1' }, target: { multiplicity: target, role: 'orders' } })
  }
  const MANY = 'inv: self.memberEnd->exists(upper > 1)'

  it('is a note that names the connection it constrains, beside the line, kept and valid', () => {
    const before = shop()
    const ws = addConnectionConstraint(before, L, 'c1', MANY)
    const note = ws.model.objects.at(-1)!
    expect(note).toMatchObject({ kind: 'box', shape: 'stickyNote', name: MANY, uml: { metaclass: 'Constraint', specification: MANY, connection: 'c1' } })
    expect(note.parent).toBeUndefined()
    expect(ws.views[0]!.positions[note.id]).toBeDefined()
    expect(ws.views[0]!.attached).toBeUndefined()
    expect(() => validateWorkspace(ws)).not.toThrow()
    expect(parseWorkspace(serializeWorkspace(ws))).toEqual(ws)
    expect(addConnectionConstraint(before, L, 'nothing', MANY)).toBe(before)
    expect(addConnectionConstraint(before, L, 'c1', '  ')).toBe(before)
  })

  it('is added by constraintAdded naming the connection', () => {
    const event: WorkspaceEvent = { type: 'constraintAdded', view: L, connection: 'c1', specification: MANY }
    expect(applyEvent(shop(), event)).toEqual(addConnectionConstraint(shop(), L, 'c1', MANY))
  })

  it('names a connection only on a constraint', () => {
    expect(tidyUmlElement({ metaclass: 'Class', connection: 'c1' })).toEqual({ metaclass: 'Class' })
    expect(umlElementProblem({ metaclass: 'Class', connection: 'c1' })).toBe('only a constraint constrains a connection')
    expect(umlElementProblem({ metaclass: 'Constraint', specification: 'inv: true', connection: 7 } as never)).toBe('its connection is no id')
  })

  it('is checked against the connection as an element of the model: a hint on the line that breaks it', () => {
    expect(said(addConnectionConstraint(shop(), L, 'c1', MANY))).toEqual([])
    expect(said(addConnectionConstraint(shop('1'), L, 'c1', MANY))).toEqual([
      "ocl.invariant places: Association 'places' breaks an invariant of Association 'places': self.memberEnd->exists(upper > 1)",
    ])
    const hint = checkWorkspace(addConnectionConstraint(shop('1'), L, 'c1', MANY)).find((one) => one.ruleSet === 'ocl')!
    expect(hint.element).toEqual({ kind: 'connection', id: 'c1' })
  })

  it("reads an association's ends, their types and roles, and a relationship's two sides", () => {
    const ws = addConnectionConstraint(shop(), L, 'c1', "inv: self.memberEnd->collect(name)->includes('orders') and self.endType->collect(name)->asSet() = Set{'Person', 'Order'} and self.source->forAll(s | s.name = 'Person')")
    expect(said(ws)).toEqual([])
  })

  it('goes with the connection, and with a box at its end', () => {
    const ws = addConnectionConstraint(shop(), L, 'c1', MANY)
    expect(applyEvent(ws, { type: 'connectionsRemoved', connections: ['c1'] }).model.objects.some((o) => o.uml?.metaclass === 'Constraint')).toBe(false)
    expect(applyEvent(ws, { type: 'objectsRemoved', objects: [idOf(ws, 'Order')] }).model.objects.some((o) => o.uml?.metaclass === 'Constraint')).toBe(false)
  })

  it('travels in a diagram with its relationship, and lands on the connection made of it', () => {
    const ws = addConnectionConstraint(shop(), L, 'c1', MANY)
    const note = ws.model.objects.at(-1)!
    const diagram = diagramOfView(ws, L)
    expect(diagram.relationships[0]!.constraints).toEqual([note.id])
    expect(diagram.elements.find((one) => one.id === note.id)!.uml).toEqual({ metaclass: 'Constraint', specification: MANY })
    const back = importDiagram(emptyWorkspace(), L, diagram)
    const landed = back.model.objects.find((o) => o.uml?.metaclass === 'Constraint')!
    expect(landed.uml?.connection).toBe(back.model.connections[0]!.id)
    expect(() => validateWorkspace(back)).not.toThrow()
  })
})

describe('the clauses of a constraint, read off its words', () => {
  it('give each clause its kind, its name and its expression, and the context it is in', () => {
    expect(constraintClauses(WITHDRAW)).toEqual([
      { kind: 'pre', name: 'enough', expression: 'amount <= balance', context: { classifier: 'Account', operation: 'withdraw', declaration: 'context Account::withdraw(amount : Integer) : Integer' } },
      { kind: 'post', expression: 'result = balance@pre - amount', context: { classifier: 'Account', operation: 'withdraw', declaration: 'context Account::withdraw(amount : Integer) : Integer' } },
    ])
    expect(constraintClauses('inv adult: self.age >= 18')).toEqual([{ kind: 'inv', name: 'adult', expression: 'self.age >= 18' }])
    expect(constraintClauses("inv: self.name <> 'inv: x' -- post: no")).toEqual([{ kind: 'inv', expression: "self.name <> 'inv: x'" }])
  })

  it('are those the parser reads, for every text it reads (property)', () => {
    const name = fc.constantFrom('', ' adult', ' ok')
    const expression = fc.constantFrom('self.age >= 0', "self.name <> 'pre: x'", 'amount <= balance -- inv: no', 'result = balance@pre - amount', 'Set{1, 2}->includes(1)')
    const clause = fc.tuple(fc.constantFrom('inv', 'pre', 'post', 'body'), name, expression).map(([kind, called, said]) => `${kind}${called}: ${said}`)
    const context = fc.constantFrom('', 'context Person ', 'context Account::withdraw(amount : Integer) : Integer\n')
    fc.assert(
      fc.property(context, fc.array(clause, { minLength: 1, maxLength: 3 }), (head, clauses) => {
        const text = `${head}${clauses.join('\n')}`
        const parsed = parseOcl(text)
        expect(parsed.ok).toBe(true)
        if (!parsed.ok) return
        const read = parsed.value.contexts.flatMap((declared) => declared.clauses.map((c) => ({ kind: c.kind, ...(c.name !== undefined && { name: c.name }), expression: c.source })))
        expect(constraintClauses(text).map(({ context: _context, ...rest }) => rest)).toEqual(read)
      }),
      { numRuns: 80 },
    )
  })
})
