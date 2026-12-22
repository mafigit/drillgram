import { describe, expect, it } from 'vitest'
import fc from 'fast-check'
import { ROOT_VIEW_ID, addConstraint, addInteraction, addInteractionMessage, addObject, applyEvent, callableOperations, checkWorkspace, connect, emptyWorkspace } from '../../index'
import type { InteractionOperator, MessageInput, UmlElement, Workspace } from '../../index'
// OCL's parser and evaluator are an entry of their own (J72): importing it puts them in place for the hints.
import { checkConstraints } from '../../oclEntry'

// What #43 adds to the pre- and postconditions at calls (#42):
// - an initial value (`init:`) is checked where a create message of a sequence diagram creates an
//   object of its class: against the slot the object diagram gives the created object;
// - the calls of a sequence diagram run in order, each on the state the earlier ones left: after a
//   call, the receiver's attributes are what its postconditions determine (`attr = expr` over the
//   state before, the parameters and result), every other of its properties is not known, and says
//   why. A query changes nothing; a call whose preconditions do not all hold determines nothing.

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

const WITHDRAW = 'context Account::withdraw(amount : Integer) : Integer\npre enough: amount <= balance\npost: balance = balance@pre - amount'

/** A class Account (balance, count; withdraw, deposit, getBalance a query), its object acc, a person Clerk. */
function bank(specification = WITHDRAW, slots: Record<string, string> = { balance: '100' }): Workspace {
  let ws = box(emptyWorkspace(), 'Account', {
    metaclass: 'Class',
    attributes: [{ name: 'balance', type: 'Integer' }, { name: 'count', type: 'Integer' }],
    operations: [
      { name: 'withdraw', parameters: [{ name: 'amount', type: 'Integer' }], returnType: 'Integer' },
      { name: 'deposit', parameters: [{ name: 'amount', type: 'Integer' }] },
      { name: 'getBalance', returnType: 'Integer', isQuery: true },
    ],
  })
  ws = object(ws, 'acc', 'Account', slots)
  ws = addObject(ws, L, 'person', 'Clerk')
  return constrain(ws, 'Account', specification)
}

type Step = Omit<MessageInput, 'from' | 'to'>
/** A sequence diagram with Clerk and acc (or another receiver), and its messages: replies go back. */
function calls(ws: Workspace, messages: Step[], name = 'Withdraw', receiver = 'acc'): Workspace {
  let next = addInteraction(ws, L, name, [idOf(ws, 'Clerk'), idOf(ws, receiver)])
  const view = next.views.at(-1)!.id
  for (const message of messages) {
    const [from, to] = message.kind !== 'reply' ? ['Clerk', receiver] : [receiver, 'Clerk']
    next = addInteractionMessage(next, view, { ...message, from: idOf(next, from), to: idOf(next, to) })
  }
  return next
}

/** A combined fragment around messages of the last sequence diagram, by their numbers (1 the first), one list for each operand. */
function fragment(ws: Workspace, operator: InteractionOperator, operands: number[][], details: { text?: string; interaction?: string } = {}): Workspace {
  const view = ws.views.at(-1)!.id
  return applyEvent(ws, { type: 'fragmentAdded', view, operator, operands: operands.map((numbers) => ({ messages: numbers.map((n) => `m${n}`) })), ...details })
}

const preBroken = (call: string, clause = 'enough', expression = 'amount <= balance') =>
  `ocl.precondition acc: Object 'acc' breaks the precondition ${clause} of Account::withdraw at the call ${call}: ${expression}`
const preUndecided = (call: string, reason: string) =>
  `ocl.undecided acc: Object 'acc' cannot be checked against the precondition enough of Account::withdraw at the call ${call}, amount <= balance: ${reason}`

describe('an initial value at a create message', () => {
  const INIT = 'context Account::balance : Integer\ninit: 0'
  const create = (ws: Workspace, receiver = 'acc') => calls(ws, [{ kind: 'create', text: 'new' }], 'Open', receiver)

  it('is not checked while nothing creates an object of its class, and the note says so', () => {
    expect(said(bank(INIT))).toEqual(["ocl.unchecked context Account::balance : Integer init: 0: Constraint 'context Account::balance : Integer init: 0' is not checked: no sequence diagram creates an object of Account"])
  })

  it('holds where the created object starts with the slot the initial value gives', () => {
    const ws = create(bank(INIT, { balance: '0' }))
    expect(said(ws)).toEqual([])
    expect(checkConstraints(ws)[0]!.results).toEqual([
      expect.objectContaining({ element: idOf(ws, 'acc'), kind: 'init', clause: '0', outcome: 'holds', initial: { property: 'balance' }, call: expect.objectContaining({ text: 'new' }) }),
    ])
  })

  it('breaks where the object diagram gives the created object another value: a hint on the object', () => {
    const ws = create(bank(INIT))
    expect(said(ws)).toEqual(["ocl.init acc: Object 'acc' has balance = 100 where new creates it, but Class 'Account' gives balance the initial value 0: 0"])
    expect(checkConstraints(ws)[0]!.results[0]).toMatchObject({ outcome: 'breaks', initial: { property: 'balance', said: '100', value: '0' } })
  })

  it('checks an object of a class that specializes its context too', () => {
    let ws = bank(INIT, { balance: '0' })
    ws = box(ws, 'Savings', { metaclass: 'Class' })
    ws = connect(ws, L, idOf(ws, 'Savings'), idOf(ws, 'Account'), undefined, { metaclass: 'Generalization' })
    ws = object(ws, 'rainy', 'Savings', { balance: '7' })
    expect(said(create(ws, 'rainy'))).toEqual(["ocl.init rainy: Object 'rainy' has balance = 7 where new creates it, but Class 'Account' gives balance the initial value 0: 0"])
  })

  it('cannot be decided without a slot, for a lifeline of the class itself, or where it reads the object being made', () => {
    expect(said(create(bank(INIT, {})))).toEqual([
      "ocl.undecided acc: Object 'acc' cannot be checked against the initial value of balance of Class 'Account' at the call new, 0: the object diagram gives acc no value of balance",
    ])
    expect(said(create(bank(INIT), 'Account'))).toEqual([
      "ocl.undecided Account: Class 'Account' cannot be checked against the initial value of balance of Class 'Account' at the call new, 0: Account is a class, not an object of an object diagram",
    ])
    expect(said(create(bank('context Account::balance : Integer\ninit: count + 1', { balance: '1', count: '0' })))).toEqual([
      "ocl.undecided acc: Object 'acc' cannot be checked against the initial value of balance of Class 'Account' at the call new, count + 1: count of an object being created has no value yet",
    ])
  })

  it('needs its attribute: without one it is not checked, and the note says so', () => {
    expect(said(create(bank('init: 0')))).toEqual(["ocl.unchecked init: 0: Constraint 'init: 0' is not checked: an initial value needs its attribute, context Account::attribute : Type"])
  })
})

describe('the calls of a sequence diagram, in order', () => {
  it('see the state the earlier calls left, as their postconditions determine it', () => {
    // Against the object diagram (100) the second call could pay; after the first (70) it cannot.
    const ws = calls(bank(), [{ kind: 'sync', text: 'withdraw(30)' }, { kind: 'sync', text: 'withdraw(80)' }])
    expect(said(ws)).toEqual([preBroken('withdraw(80)'), expect.stringMatching(/^ocl\.undecided acc: .* at the call withdraw\(80\), balance = balance@pre - amount: balance after withdraw\(80\) is not known: /)])
    const results = checkConstraints(ws)[0]!.results
    expect(results.map((result) => [result.call?.text, result.kind, result.outcome, result.determines])).toEqual([
      ['withdraw(30)', 'pre', 'holds', undefined],
      ['withdraw(30)', 'post', 'holds', { balance: '70' }],
      ['withdraw(80)', 'pre', 'breaks', undefined],
      ['withdraw(80)', 'post', 'undecided', undefined],
    ])
  })

  it('take the value of self.attr = expr and of each equation of a conjunction', () => {
    const spec = 'context Account::withdraw(amount : Integer) : Integer\npre enough: amount <= balance\npost: self.balance = balance@pre - amount and count = count@pre + 1\npre few: count < 2'
    const ws = calls(bank(spec, { balance: '100', count: '0' }), ['withdraw(10)', 'withdraw(10)', 'withdraw(10)'].map((text) => ({ kind: 'sync' as const, text })))
    expect(said(ws).filter((line) => line.startsWith('ocl.precondition'))).toEqual([preBroken('withdraw(10)', 'few', 'count < 2')])
    expect(checkConstraints(ws)[0]!.results.filter((result) => result.kind === 'post').map((result) => result.determines)).toEqual([{ balance: '90', count: '1' }, { balance: '80', count: '2' }, undefined])
  })

  it('check every postcondition on the state after the call: one that says otherwise than the determining one breaks', () => {
    const spec = 'context Account::withdraw(amount : Integer) : Integer\npost: balance = balance@pre - amount\npost covered: balance >= 0'
    expect(said(calls(bank(spec), [{ kind: 'sync', text: 'withdraw(30)' }]))).toEqual([])
    expect(said(calls(bank(spec), [{ kind: 'sync', text: 'withdraw(130)' }]))).toEqual([
      "ocl.postcondition acc: Object 'acc' breaks the postcondition covered of Account::withdraw at the call withdraw(130): balance >= 0",
    ])
  })

  it('take the value of result, where a reply says it', () => {
    const spec = 'context Account::withdraw(amount : Integer) : Integer\npre enough: amount <= balance\npost: balance = result'
    const ws = calls(bank(spec), [{ kind: 'sync', text: 'withdraw(30)' }, { kind: 'reply', text: 'withdraw: 70' }, { kind: 'sync', text: 'withdraw(80)' }])
    expect(said(ws)).toEqual([preBroken('withdraw(80)'), expect.stringMatching(/^ocl\.undecided acc: .*withdraw\(80\), balance = result: /)])
  })

  it('leave unknown what no postcondition determines, and say why: no determining one, one that reads the state after, one on the right, a result not said', () => {
    const second = [{ kind: 'sync' as const, text: 'withdraw(30)' }, { kind: 'sync' as const, text: 'withdraw(10)' }]
    for (const post of ['balance <= balance@pre', 'balance = balance + 0', 'balance@pre - amount = balance', 'amount > 0 implies balance = balance@pre - amount']) {
      const ws = calls(bank(`context Account::withdraw(amount : Integer) : Integer\npre enough: amount <= balance\npost: ${post}`), second)
      expect(said(ws), post).toContain(preUndecided('withdraw(10)', 'balance after withdraw(30) is not known: no postcondition of Account::withdraw determines it'))
    }
    // Where the preconditions hold, but what the equation reads has no value: the reason is its.
    const unsaid = calls(bank('context Account::withdraw(amount : Integer) : Integer\npre enough: amount <= balance\npost: balance = result'), second)
    expect(said(unsaid)).toContain(preUndecided('withdraw(10)', 'balance after withdraw(30) is not known: the call has no reply that says its result'))
  })

  it('leave unknown the attributes after a call of an operation without postconditions, the attributes it does not determine, and its links', () => {
    let ws = bank()
    ws = constrain(ws, 'Account', 'context Account::withdraw(amount : Integer) : Integer\npre counted: count >= 0')
    ws = calls(ws, [{ kind: 'sync', text: 'deposit(5)' }, { kind: 'sync', text: 'withdraw(10)' }, { kind: 'sync', text: 'withdraw(10)' }])
    // After deposit nothing of acc is known; the first withdraw's precondition cannot be decided, so
    // nothing is known after it either, and the second says why.
    const after = 'its precondition enough cannot be decided there, and a postcondition holds only where the preconditions held (UML 2.5.1, 9.6.3)'
    expect(said(ws)).toEqual([
      preUndecided('withdraw(10)', 'balance after deposit(5) is not known: no postcondition of Account::deposit determines it'),
      `ocl.undecided acc: Object 'acc' cannot be checked against a postcondition of Account::withdraw at the call withdraw(10), balance = balance@pre - amount: balance after withdraw(10) is not known: ${after}`,
      preUndecided('withdraw(10)', `balance after withdraw(10) is not known: ${after}`),
      `ocl.undecided acc: Object 'acc' cannot be checked against a postcondition of Account::withdraw at the call withdraw(10), balance = balance@pre - amount: balance after withdraw(10) is not known: ${after}`,
      "ocl.undecided acc: Object 'acc' cannot be checked against the precondition counted of Account::withdraw at the call withdraw(10), count >= 0: count after deposit(5) is not known: no postcondition of Account::deposit determines it",
      `ocl.undecided acc: Object 'acc' cannot be checked against the precondition counted of Account::withdraw at the call withdraw(10), count >= 0: count after withdraw(10) is not known: ${after}`,
    ])
  })

  it('keep the state over a query: its operation says isQuery, or it has a body', () => {
    let ws = constrain(bank(), 'Account', 'context Account::getBalance() : Integer\nbody: balance')
    ws = calls(ws, [
      { kind: 'sync', text: 'withdraw(30)' },
      { kind: 'sync', text: 'getBalance()' },
      { kind: 'reply', text: 'getBalance: 70' },
      { kind: 'sync', text: 'withdraw(60)' },
    ])
    expect(said(ws)).toEqual([])
  })

  it("call an operation an object's class inherits, named by the message's operation, as the editor and an agent offer it", () => {
    let ws = box(bank(), 'Savings', { metaclass: 'Class', operations: [{ name: 'addInterest' }] })
    ws = connect(ws, L, idOf(ws, 'Savings'), idOf(ws, 'Account'), undefined, { metaclass: 'Generalization' })
    ws = object(ws, 'rainy', 'Savings', { balance: '100' })
    ws = calls(ws, [
      { kind: 'sync', text: 'withdraw(30)', operation: 'withdraw' },
      { kind: 'sync', text: 'getBalance()', operation: 'getBalance' },
      { kind: 'sync', text: 'withdraw(80)', operation: 'withdraw' },
    ], 'Withdraw', 'rainy')
    const offered = callableOperations(ws.model, idOf(ws, 'rainy'))
    expect(offered).toEqual(['addInterest', 'withdraw', 'deposit', 'getBalance'])
    // Account's contract runs at the calls of the operation Savings inherits; the inherited query keeps the 70.
    const results = checkConstraints(ws)[0]!.results
    expect(results.map((result) => [result.call?.text, result.kind, result.outcome, result.determines])).toEqual([
      ['withdraw(30)', 'pre', 'holds', undefined],
      ['withdraw(30)', 'post', 'holds', { balance: '70' }],
      ['withdraw(80)', 'pre', 'breaks', undefined],
      ['withdraw(80)', 'post', 'undecided', undefined],
    ])
    for (const result of results) expect(offered).toContain(result.operation!.split('::')[1])
  })

  it('determine nothing where a precondition does not hold: what comes after is not known, and says why', () => {
    const ws = calls(bank(), [{ kind: 'sync', text: 'withdraw(500)' }, { kind: 'sync', text: 'withdraw(10)' }])
    expect(said(ws)).toEqual([
      preBroken('withdraw(500)'),
      "ocl.undecided acc: Object 'acc' cannot be checked against a postcondition of Account::withdraw at the call withdraw(500), balance = balance@pre - amount: balance after withdraw(500) is not known: its precondition enough does not hold, and a postcondition holds only where the preconditions held (UML 2.5.1, 9.6.3)",
      preUndecided('withdraw(10)', 'balance after withdraw(500) is not known: its precondition enough does not hold, and a postcondition holds only where the preconditions held (UML 2.5.1, 9.6.3)'),
      expect.stringMatching(/^ocl\.undecided acc: .*withdraw\(10\), balance = balance@pre - amount: /),
    ])
  })

  it('start each sequence diagram from the object diagram', () => {
    let ws = calls(bank(), [{ kind: 'sync', text: 'withdraw(70)' }])
    ws = calls(ws, [{ kind: 'sync', text: 'withdraw(70)' }], 'Again')
    expect(said(ws)).toEqual([])
  })

  it('change only the object called: another keeps its state', () => {
    let ws = bank()
    ws = object(ws, 'other', 'Account', { balance: '50' })
    ws = constrain(ws, 'Account', 'context Account::withdraw(amount : Integer) : Integer\npre rich: Account.allInstances()->forAll(a | a.balance <> null)')
    ws = calls(ws, [{ kind: 'sync', text: 'withdraw(10)' }], 'Other', 'other')
    expect(said(ws)).toEqual([])
  })

  it('follow combined fragments: an operand starts from the state before it, after it what its calls change is not known', () => {
    const steps = ['withdraw(30)', 'withdraw(80)', 'withdraw(80)', 'withdraw(10)'].map((text) => ({ kind: 'sync' as const, text }))
    // alt: each operand from 70, neither can pay 80; after it, balance is not known.
    const alt = fragment(calls(bank(), steps), 'alt', [[2], [3]])
    expect(said(alt).filter((line) => !line.includes('postcondition'))).toEqual([
      preBroken('withdraw(80)'),
      preBroken('withdraw(80)'),
      preUndecided('withdraw(10)', 'balance after the alt fragment is not known: the model does not say which of its operands runs'),
    ])
    // loop: its first run from 70; after it, how often it ran is not in the model.
    const loop = fragment(calls(bank(), [steps[0]!, { kind: 'sync', text: 'withdraw(20)' }, steps[3]!]), 'loop', [[2]])
    expect(said(loop).filter((line) => !line.includes('postcondition'))).toEqual([
      preUndecided('withdraw(10)', 'balance after the loop fragment is not known: the model does not say how often it runs'),
    ])
    // critical: its operand runs as written, once: 70, 50, 40.
    const critical = fragment(calls(bank(), [steps[0]!, { kind: 'sync', text: 'withdraw(20)' }, steps[3]!]), 'critical', [[2]])
    expect(said(critical)).toEqual([])
    // par: an operand may run after the other changed the object.
    const par = fragment(calls(bank(), [steps[0]!, { kind: 'sync', text: 'withdraw(20)' }, { kind: 'sync', text: 'withdraw(10)' }]), 'par', [[2], [3]])
    expect(said(par).filter((line) => !line.includes('postcondition'))).toEqual([
      preUndecided('withdraw(20)', 'balance in this operand of par is not known: another of its operands may change it first'),
      preUndecided('withdraw(10)', 'balance in this operand of par is not known: another of its operands may change it first'),
    ])
  })

  it('name an interaction as it is called now, after its diagram was renamed, and are worked out no second time for a card that moved', () => {
    let ws = calls(bank(), [{ kind: 'sync', text: 'withdraw(30)' }, { kind: 'sync', text: 'withdraw(10)' }])
    ws = fragment(ws, 'ref', [], { text: 'Fee' })
    const view = ws.views.at(-1)!
    const [first, second, use] = ws.interactions![view.interaction!]!.fragments
    ws = { ...ws, interactions: { ...ws.interactions, [view.interaction!]: { ...ws.interactions![view.interaction!]!, fragments: [first!, use!, second!] } } }
    const why = (now: Workspace) => said(now).filter((line) => line.includes('after ref Fee')).map((line) => line.split(', and ')[1])
    expect(why(ws)).toContain('no interaction is called "Fee"')
    // The diagram's name alone changes: the model and the interactions stay the very objects they were.
    const renamed = applyEvent(ws, { type: 'viewRenamed', view: view.id, name: 'Fee' })
    expect(renamed.model).toBe(ws.model)
    expect(renamed.interactions).toBe(ws.interactions)
    expect(why(renamed)).toContain('it is in the interaction called "Fee"')
    // So for a copy of it, as the worker of the hints gets it.
    expect(why(structuredClone(ws))).toContain('no interaction is called "Fee"')
    expect(why(structuredClone(renamed))).toContain('it is in the interaction called "Fee"')
    const kept = checkConstraints(renamed)
    const moved = { ...renamed, views: renamed.views.map((one) => ({ ...one })) }
    expect(checkConstraints(moved), 'views that changed, but no name').toBe(kept)
  })

  it('leave unknown after an interaction use that names no interaction of the workspace what its lifelines are (one that does is walked into: constraintCarried.spec.ts)', () => {
    let ws = calls(bank(), [{ kind: 'sync', text: 'withdraw(30)' }, { kind: 'sync', text: 'withdraw(10)' }])
    // A ref around no message comes last: put it between the two calls.
    ws = fragment(ws, 'ref', [], { text: 'Fee' })
    const id = ws.views.at(-1)!.interaction!
    const [first, second, use] = ws.interactions![id]!.fragments
    ws = { ...ws, interactions: { ...ws.interactions, [id]: { ...ws.interactions![id]!, fragments: [first!, use!, second!] } } }
    expect(said(ws).filter((line) => !line.includes('postcondition'))).toContain(preUndecided('withdraw(10)', 'balance after ref Fee is not known: it names no interaction of the workspace, and no interaction is called "Fee"'))
  })

  it('give each precondition at call k what a fold of the earlier amounts says (property)', () => {
    fc.assert(
      fc.property(fc.array(fc.integer({ min: 0, max: 60 }), { minLength: 1, maxLength: 4 }), (amounts) => {
        const ws = calls(bank(), amounts.map((amount) => ({ kind: 'sync' as const, text: `withdraw(${amount})` })))
        const pre = checkConstraints(ws)[0]!.results.filter((result) => result.kind === 'pre').map((result) => result.outcome)
        let balance: number | undefined = 100
        const expected = amounts.map((amount) => {
          if (balance === undefined) return 'undecided'
          const holds = amount <= balance
          balance = holds ? balance - amount : undefined
          return holds ? 'holds' : 'breaks'
        })
        expect(pre).toEqual(expected)
      }),
      { numRuns: 25 },
    )
  })
})
