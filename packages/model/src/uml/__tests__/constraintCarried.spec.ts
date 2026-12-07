import { describe, expect, it } from 'vitest'
import fc from 'fast-check'
import { ROOT_VIEW_ID, addConstraint, addInteraction, addInteractionMessage, addObject, applyEvent, checkWorkspace, connect, d2Format, diagramOfView, emptyWorkspace, mermaidCommunicationFormat } from '../../index'
import type { MessageInput, UmlElement, Workspace } from '../../index'
// OCL's parser and evaluator are an entry of their own (J72): importing it puts them in place for the hints.
import { checkConstraints } from '../../oclEntry'

// What #44 adds to the calls of a sequence diagram in order (#43):
// - the invariants are checked again after each call, on the state it left, where they read an
//   object the call changed, and say which call that was;
// - a postcondition that sets an association end of the receiver (`owner = to`, `accounts =
//   accounts@pre->including(a)`) is carried to the next call as an attribute's value is; the objects
//   at the other end of the links it changes do not know their end after it;
// - an interaction use (`ref`) is walked into in place, on the same state, its calls saying through
//   which ref they ran; one that refers back to an interaction it is in is not walked into again.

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

/** A class Account (balance; withdraw, getBalance a query), its object acc, a class Clerk, and the constraints. */
function bank(specifications: string[], balance = '100'): Workspace {
  let ws = box(emptyWorkspace(), 'Account', {
    metaclass: 'Class',
    attributes: [{ name: 'balance', type: 'Integer' }],
    operations: [
      { name: 'withdraw', parameters: [{ name: 'amount', type: 'Integer' }], returnType: 'Integer' },
      { name: 'getBalance', returnType: 'Integer', isQuery: true },
    ],
  })
  ws = object(ws, 'acc', 'Account', { balance })
  ws = box(ws, 'Clerk', { metaclass: 'Class' })
  for (const specification of specifications) ws = constrain(ws, 'Account', specification)
  return ws
}

type Step = Omit<MessageInput, 'from' | 'to'> & { to?: string }
/** A sequence diagram with Clerk and the receivers, and its messages from Clerk (replies back): to acc unless said. */
function calls(ws: Workspace, messages: Step[], name = 'Withdraw', receivers = ['acc']): Workspace {
  let next = addInteraction(ws, L, name, [idOf(ws, 'Clerk'), ...receivers.map((receiver) => idOf(ws, receiver))])
  const view = next.views.at(-1)!.id
  for (const { to = receivers[0]!, ...message } of messages) {
    const [from, at] = message.kind !== 'reply' ? ['Clerk', to] : [to, 'Clerk']
    next = addInteractionMessage(next, view, { ...message, from: idOf(next, from), to: idOf(next, at) })
  }
  return next
}
const sync = (text: string, to?: string): Step => ({ kind: 'sync', text, ...(to !== undefined && { to }) })

/** The id of the interaction of the last sequence diagram. */
const lastInteraction = (ws: Workspace) => ws.views.at(-1)!.interaction!

/** A ref to another interaction put into the last sequence diagram, before its message number `before` (1 the first), or last. */
function ref(ws: Workspace, interaction: string, text: string, before?: number): Workspace {
  const view = ws.views.at(-1)!.id
  let next = applyEvent(ws, { type: 'fragmentAdded', view, operator: 'ref', operands: [], text, interaction })
  if (before === undefined) return next
  const id = lastInteraction(next)
  const fragments = [...next.interactions![id]!.fragments]
  const use = fragments.pop()!
  fragments.splice(before - 1, 0, use)
  next = { ...next, interactions: { ...next.interactions, [id]: { ...next.interactions![id]!, fragments } } }
  return next
}

describe('the invariants, after each call', () => {
  it('are checked again on the state the call left, and say which call broke them', () => {
    const ws = calls(bank([WITHDRAW, 'inv covered: balance >= 50']), [sync('withdraw(30)'), sync('withdraw(30)')])
    expect(said(ws)).toEqual(["ocl.invariant acc: Object 'acc' breaks the invariant covered of Class 'Account' after the call withdraw(30): balance >= 50"])
    // The object diagram's first, then after each call, in order.
    const results = checkConstraints(ws)[1]!.results
    expect(results.map((result) => [result.call?.text, result.kind, result.outcome])).toEqual([
      [undefined, undefined, 'holds'],
      ['withdraw(30)', undefined, 'holds'],
      ['withdraw(30)', undefined, 'breaks'],
    ])
    expect(results[2]).toMatchObject({ element: idOf(ws, 'acc'), clause: 'balance >= 50', name: 'covered', call: { interaction: lastInteraction(ws), text: 'withdraw(30)' } })
  })

  it('cannot be decided where the call leaves unknown what they read, and say why', () => {
    const ws = calls(bank([WITHDRAW, 'inv: balance >= 0']), [sync('withdraw(500)')])
    expect(said(ws)).toContain(
      "ocl.undecided acc: Object 'acc' cannot be checked against an invariant of Class 'Account' after the call withdraw(500), balance >= 0: balance after withdraw(500) is not known: its precondition enough does not hold, and a postcondition holds only where the preconditions held (UML 2.5.1, 9.6.3)",
    )
  })

  it('read what the definitions of the class define, on the state after the call', () => {
    const ws = calls(bank([WITHDRAW, 'def: overdrawn : Boolean = balance < 20\ninv solvent: not overdrawn']), [sync('withdraw(90)')])
    expect(said(ws)).toEqual(["ocl.invariant acc: Object 'acc' breaks the invariant solvent of Class 'Account' after the call withdraw(90): not overdrawn"])
  })

  it('are checked on every object whose invariant reads the one the call changed, and on no other', () => {
    let ws = bank([WITHDRAW])
    ws = object(ws, 'other', 'Account', { balance: '5' })
    ws = constrain(ws, 'Account', 'inv rich: Account.allInstances()->forAll(a | a.balance >= 0)\ninv own: balance >= 0')
    ws = calls(ws, [sync('withdraw(10)')])
    const results = checkConstraints(ws).at(-1)!.results.filter((result) => result.call !== undefined)
    // rich reads acc on both objects; own reads acc on acc alone.
    expect(results.map((result) => [ws.model.objects.find((o) => o.id === result.element)!.name, result.name, result.outcome])).toEqual([
      ['acc', 'rich', 'holds'],
      ['other', 'rich', 'holds'],
      ['acc', 'own', 'holds'],
    ])
  })

  it('are not checked again after a query or a call on a class: neither changes an object', () => {
    let ws = constrain(bank([WITHDRAW, 'inv: balance >= 0']), 'Account', 'context Account::getBalance() : Integer\nbody: balance')
    ws = calls(ws, [sync('getBalance()'), sync('withdraw(10)', 'Account')], 'Query', ['acc', 'Account'])
    expect(checkConstraints(ws)[1]!.results.filter((result) => result.call !== undefined)).toEqual([])
  })

  it('break after call k exactly where the balance the calls left is below 0, and say nothing again after one that leaves it as it was (property)', () => {
    fc.assert(
      fc.property(fc.array(fc.integer({ min: 0, max: 60 }), { minLength: 1, maxLength: 4 }), (amounts) => {
        const ws = calls(bank(['context Account::withdraw(amount : Integer) : Integer\npost: balance = balance@pre - amount', 'inv: balance >= 0']), amounts.map((amount) => sync(`withdraw(${amount})`)))
        const after = checkConstraints(ws)[1]!.results.filter((result) => result.call !== undefined).map((result) => [result.call!.message, result.outcome])
        let balance = 100
        expect(after).toEqual(amounts.flatMap((amount, at) => (amount === 0 ? [] : [[`m${at + 1}`, (balance -= amount) >= 0 ? 'holds' : 'breaks']])))
      }),
      { numRuns: 25 },
    )
  })
})

/** Customers ann (no VIP) and bob (a VIP); acc and acc2 of Account; acc owned by ann (owns: an account's owner, a customer's accounts). */
function owners(specifications: string[]): Workspace {
  let ws = box(emptyWorkspace(), 'Customer', {
    metaclass: 'Class',
    attributes: [{ name: 'vip', type: 'Boolean' }],
    operations: [{ name: 'open', parameters: [{ name: 'a', type: 'Account' }] }, { name: 'audit' }],
  })
  ws = box(ws, 'Account', {
    metaclass: 'Class',
    attributes: [{ name: 'balance', type: 'Integer' }],
    operations: [{ name: 'transfer', parameters: [{ name: 'to', type: 'Customer' }] }, { name: 'upgrade' }],
  })
  ws = connect(ws, L, idOf(ws, 'Account'), idOf(ws, 'Customer'), 'owns', { metaclass: 'Association', source: { role: 'accounts', multiplicity: '*' }, target: { role: 'owner', multiplicity: '1' } })
  ws = object(ws, 'ann', 'Customer', { vip: 'false' })
  ws = object(ws, 'bob', 'Customer', { vip: 'true' })
  ws = object(ws, 'acc', 'Account', { balance: '100' })
  ws = object(ws, 'acc2', 'Account', { balance: '5' })
  ws = connect(ws, L, idOf(ws, 'acc'), idOf(ws, 'ann'), undefined, { metaclass: 'Link', association: 'owns', source: { role: 'accounts' }, target: { role: 'owner' } })
  ws = box(ws, 'Clerk', { metaclass: 'Class' })
  for (const specification of specifications) ws = constrain(ws, 'Account', specification)
  return ws
}
const TRANSFER = 'context Account::transfer(to : Customer)\npost: owner = to'
const UPGRADE = 'context Account::upgrade()\npre premium: owner.vip'

describe('the links a postcondition sets', () => {
  it('are carried to the next call: owner = to, with the object the call names', () => {
    const ws = calls(owners([TRANSFER, UPGRADE]), [sync('transfer(bob)'), sync('upgrade()')])
    expect(said(ws)).toEqual([])
    const [transfer, upgrade] = checkConstraints(ws)
    expect(transfer!.results).toEqual([expect.objectContaining({ kind: 'post', outcome: 'holds', determines: { owner: 'bob' } })])
    expect(upgrade!.results).toEqual([expect.objectContaining({ kind: 'pre', outcome: 'holds' })])
    // To ann, who is no VIP, the next precondition breaks.
    expect(said(calls(owners([TRANSFER, UPGRADE]), [sync('transfer(ann)'), sync('upgrade()')]))).toEqual([
      "ocl.precondition acc: Object 'acc' breaks the precondition premium of Account::upgrade at the call upgrade(): owner.vip",
    ])
  })

  it('carry a collection of objects for an end of many: accounts = accounts@pre->including(a)', () => {
    let ws = owners([])
    ws = constrain(ws, 'Customer', 'context Customer::open(a : Account)\npost: accounts = accounts@pre->including(a)')
    ws = constrain(ws, 'Customer', 'context Customer::audit()\npre two: accounts->size() = 2')
    ws = calls(ws, [sync('open(acc2)', 'ann'), sync('audit()', 'ann')], 'Open', ['ann'])
    expect(said(ws)).toEqual([])
    expect(checkConstraints(ws).at(-2)!.results).toEqual([expect.objectContaining({ determines: { accounts: 'Set{acc, acc2}' } })])
  })

  it('determine nothing where the postcondition only says an object is among them, or names no object', () => {
    let ws = owners([])
    ws = constrain(ws, 'Customer', 'context Customer::open(a : Account)\npost: accounts->includes(a)')
    ws = constrain(ws, 'Customer', 'context Customer::audit()\npre two: accounts->size() = 2')
    ws = calls(ws, [sync('open(acc2)', 'ann'), sync('audit()', 'ann')], 'Open', ['ann'])
    expect(said(ws)).toContain(
      "ocl.undecided ann: Object 'ann' cannot be checked against the precondition two of Customer::audit at the call audit(), accounts->size() = 2: accounts after open(acc2) is not known: no postcondition of Customer::open determines it",
    )
    const nobody = calls(owners([TRANSFER, UPGRADE]), [sync('transfer(zed)'), sync('upgrade()')])
    expect(said(nobody)).toContain(
      "ocl.undecided acc: Object 'acc' cannot be checked against the precondition premium of Account::upgrade at the call upgrade(), owner.vip: owner after transfer(zed) is not known: zed is no object of Customer in the object diagrams",
    )
  })

  it('leave the other end not known on the objects whose links the call changes, and on no other', () => {
    let ws = owners([TRANSFER])
    ws = object(ws, 'cid', 'Customer', { vip: 'false' })
    ws = constrain(ws, 'Customer', 'inv few: accounts->size() <= 1')
    ws = calls(ws, [sync('transfer(bob)')])
    const why = (name: string) => `accounts after transfer(bob) is not known: the call changes the owner of acc, at whose other end ${name} is`
    expect(said(ws)).toEqual([
      `ocl.undecided ann: Object 'ann' cannot be checked against the invariant few of Class 'Customer' after the call transfer(bob), accounts->size() <= 1: ${why('ann')}`,
      `ocl.undecided bob: Object 'bob' cannot be checked against the invariant few of Class 'Customer' after the call transfer(bob), accounts->size() <= 1: ${why('bob')}`,
    ])
  })

  it('give an object with no link of an end of its class that end empty: null for one, an empty set for many', () => {
    let ws = owners(['inv owned: owner <> null'])
    ws = constrain(ws, 'Customer', 'inv some: accounts->notEmpty()')
    expect(said(ws)).toEqual([
      "ocl.invariant acc2: Object 'acc2' breaks the invariant owned of Class 'Account': owner <> null",
      "ocl.invariant bob: Object 'bob' breaks the invariant some of Class 'Customer': accounts->notEmpty()",
    ])
  })
})

describe('an interaction use', () => {
  it('is walked into in place, on the same state, its calls saying through which ref', () => {
    let ws = calls(bank([WITHDRAW]), [sync('withdraw(30)')], 'Fee')
    const fee = lastInteraction(ws)
    ws = calls(ws, [sync('withdraw(30)'), sync('withdraw(30)')], 'Month')
    ws = ref(ws, fee, 'Fee', 2)
    // 100; 70 after the first call, 40 after Fee's, 10 after the last.
    expect(said(ws)).toEqual([])
    const month = lastInteraction(ws)
    const results = checkConstraints(ws)[0]!.results.filter((result) => result.call?.interaction !== fee || result.call.via !== undefined)
    expect(results.filter((result) => result.kind === 'post').map((result) => [result.call?.text, result.call?.via?.map((use) => use.text), result.determines])).toEqual([
      ['withdraw(30)', undefined, { balance: '70' }],
      ['withdraw(30)', ['Fee'], { balance: '40' }],
      ['withdraw(30)', undefined, { balance: '10' }],
    ])
    const inside = results.find((result) => result.call?.via !== undefined)!
    expect(inside.call).toEqual({ interaction: fee, message: expect.any(String), text: 'withdraw(30)', via: [{ interaction: month, fragment: expect.any(String), text: 'Fee' }] })
  })

  it("binds a call into it through a gate to the call inside from its formal gate of that name, which takes the arguments of the one outside (#45)", () => {
    // Fee: withdraw(amount) comes in through its gate "charge". Month: withdraw(60) goes into ref Fee's gate "charge".
    let ws = calls(bank([WITHDRAW]), [sync('withdraw(amount)')], 'Fee')
    const fee = lastInteraction(ws)
    ws = calls(ws, [sync('withdraw(60)')], 'Month')
    ws = ref(ws, fee, 'Fee')
    const month = lastInteraction(ws)
    const gated = (gates: { fee?: string; month?: string }) => {
      const [inside] = ws.interactions![fee]!.fragments
      const [outside, use] = ws.interactions![month]!.fragments
      return {
        ...ws,
        interactions: {
          ...ws.interactions,
          [fee]: { ...ws.interactions![fee]!, fragments: [{ ...inside!, ...(gates.fee && { gate: { end: 'from' as const, name: gates.fee } }) }] },
          [month]: { ...ws.interactions![month]!, fragments: [{ ...outside!, ...(gates.month && { gate: { end: 'to' as const, name: gates.month, ref: use!.id } }) }, use!] },
        },
      } as Workspace
    }
    const preconditions = (one: Workspace) =>
      checkConstraints(one)[0]!.results.filter((result) => result.kind === 'pre').map((result) => [result.call?.text, result.call?.via?.map((use) => use.text) ?? [], result.outcome])
    // Bound: the call is the one inside, with 60, once; on its own, Fee does not know its amount.
    const bound = gated({ fee: 'charge', month: 'charge' })
    expect(preconditions(bound)).toEqual([
      ['withdraw(amount)', [], 'undecided'],
      ['withdraw(60)', ['Fee'], 'holds'],
    ])
    const inside = checkConstraints(bound)[0]!.results.find((result) => result.kind === 'post' && result.call?.via !== undefined)!
    expect(inside.call).toEqual({ interaction: fee, message: expect.any(String), text: 'withdraw(60)', via: [{ interaction: month, fragment: expect.any(String), text: 'Fee' }], gate: { name: 'charge', message: ws.interactions![month]!.fragments[0]!.id } })
    expect(inside.determines).toEqual({ balance: '40' })
    // Gates of other names bind nothing: the call outside is a call of its own, as without gates.
    expect(preconditions(gated({ fee: 'charge', month: 'pay' }))).toEqual(preconditions(ws))
    expect(preconditions(ws)).toEqual([
      ['withdraw(amount)', [], 'undecided'],
      ['withdraw(60)', [], 'holds'],
      ['withdraw(amount)', ['Fee'], 'undecided'],
    ])
  })

  it('says in its hints through which ref a call ran', () => {
    let ws = calls(bank([WITHDRAW]), [sync('withdraw(60)')], 'Fee')
    const fee = lastInteraction(ws)
    ws = calls(ws, [sync('withdraw(50)')], 'Month')
    ws = ref(ws, fee, 'Fee')
    expect(said(ws)).toContain("ocl.precondition acc: Object 'acc' breaks the precondition enough of Account::withdraw at the call withdraw(60) in ref Fee: amount <= balance")
  })

  it('is not walked into again where it refers back to an interaction it is in: what it changes is not known after it', () => {
    let ws = calls(bank([WITHDRAW]), [sync('withdraw(10)'), sync('withdraw(10)')], 'Loop')
    const loop = lastInteraction(ws)
    ws = ref(ws, loop, 'Loop', 2)
    expect(said(ws)).toContain(
      "ocl.undecided acc: Object 'acc' cannot be checked against the precondition enough of Account::withdraw at the call withdraw(10), amount <= balance: balance after ref Loop is not known: it refers back to an interaction it is in, which is not walked into again",
    )
  })

  it("is walked into where a communication diagram's D2 or Mermaid brought it back: the import links its text to the interaction of that name (#45)", () => {
    // Month: withdraw(30), ref Fee (withdraw(30)), withdraw(30); a communication diagram of it, exported and imported.
    let ws = calls(bank([WITHDRAW]), [sync('withdraw(30)')], 'Fee')
    const fee = lastInteraction(ws)
    ws = calls(ws, [sync('withdraw(30)'), sync('withdraw(30)')], 'Month')
    ws = ref(ws, fee, 'Fee', 2)
    ws = applyEvent(ws, { type: 'viewAdded', view: ws.views.at(-1)!.id, name: 'Month links', copy: false, interaction: lastInteraction(ws), notation: 'umlCommunication' })
    const links = ws.views.at(-1)!.id
    expect(said(ws)).toEqual([])
    for (const format of [d2Format, mermaidCommunicationFormat]) {
      const read = format.parse(format.serialize(diagramOfView(ws, links)))
      // The file says the ref's text only.
      const use = read.interaction!.fragments.find((fragment) => 'operator' in fragment && fragment.operator === 'ref')
      expect(use, format.id).toMatchObject({ operator: 'ref', text: 'Fee' })
      expect(use, format.id).not.toHaveProperty('interaction')
      const imported = applyEvent(ws, { type: 'diagramImported', view: L, diagram: read })
      expect(Object.keys(imported.interactions ?? {}), format.id).toHaveLength(3)
      const into = lastInteraction(imported)
      expect(imported.interactions![into]!.fragments.find((fragment) => 'operator' in fragment), format.id).toMatchObject({ operator: 'ref', text: 'Fee', interaction: fee })
      // 100 less 30, 30 in Fee and 30 again: every call is checked, as in Month.
      expect(said(imported), format.id).toEqual([])
    }
  })

  it('says why a ref is not walked into when it names no interaction and several have its name (#45)', () => {
    let ws = calls(bank([WITHDRAW]), [sync('withdraw(30)')], 'Fee')
    ws = calls(ws, [sync('withdraw(30)')], 'Fee')
    ws = calls(ws, [sync('withdraw(30)'), sync('withdraw(30)')], 'Month')
    ws = applyEvent(ws, { type: 'fragmentAdded', view: ws.views.at(-1)!.id, operator: 'ref', operands: [], text: 'Fee' })
    const month = lastInteraction(ws)
    const [first, second, use] = ws.interactions![month]!.fragments
    ws = { ...ws, interactions: { ...ws.interactions, [month]: { ...ws.interactions![month]!, fragments: [first!, use!, second!] } } }
    expect(said(ws)).toContain(
      "ocl.undecided acc: Object 'acc' cannot be checked against the precondition enough of Account::withdraw at the call withdraw(30), amount <= balance: balance after ref Fee is not known: it names no interaction of the workspace, and 2 interactions are called \"Fee\"",
    )
  })

  it('gives the same results as its messages written in its place (property)', () => {
    fc.assert(
      fc.property(fc.array(fc.integer({ min: 0, max: 60 }), { minLength: 1, maxLength: 3 }), fc.array(fc.integer({ min: 0, max: 60 }), { minLength: 1, maxLength: 3 }), fc.nat(3), (inner, outer, at) => {
        const where = Math.min(at, outer.length)
        let used = calls(bank([WITHDRAW, 'inv: balance >= 20']), inner.map((amount) => sync(`withdraw(${amount})`)), 'Inner')
        const id = lastInteraction(used)
        used = calls(used, outer.map((amount) => sync(`withdraw(${amount})`)), 'Outer')
        used = where === outer.length ? ref(used, id, 'Inner') : ref(used, id, 'Inner', where + 1)
        const written = calls(bank([WITHDRAW, 'inv: balance >= 20']), [...outer.slice(0, where), ...inner, ...outer.slice(where)].map((amount) => sync(`withdraw(${amount})`)), 'Outer')
        const outcomes = (ws: Workspace, interaction: string) =>
          checkConstraints(ws).flatMap((check) => check.results.filter((result) => result.call !== undefined && (result.call.interaction === interaction || result.call.via?.[0]?.interaction === interaction)).map((result) => [result.kind ?? 'inv', result.outcome, result.determines]))
        expect(outcomes(used, lastInteraction(used))).toEqual(outcomes(written, lastInteraction(written)))
      }),
      { numRuns: 20 },
    )
  })
})
