import { describe, expect, it } from 'vitest'
import { xmiFormat } from '../../index'
import type { Diagram, UmlProfile } from '../../index'
import { CHECKOUT, MACHINE, ORDERS, OVERVIEW, OVERVIEW_CALLED, PAYING, PLATFORM, SALES, SHIPPING, TIMED } from '../../uml/testing/xmiDiagrams'
import { readXmi, xmiProblems } from '../../uml/testing/xmiSchema'
import type { XmiFile, XmlElement } from '../../uml/testing/xmiSchema'

// The mappings of the slices after the class diagram (issue #37, part A, finishing #36): each
// diagram's boxes and lines as what they are in UML 2.5.1, no longer as classes and dependencies
// with their metaclass kept aside. Valid by the structural check (uml/testing/xmiSchema.ts).

const write = (diagram: Diagram) => xmiFormat.serialize(diagram)
const read = (diagram: Diagram): XmiFile => readXmi(write(diagram))
const node = (file: XmiFile, id: string): XmlElement => {
  const found = file.byId.get(id)
  if (!found) throw new Error(`no element ${id}`)
  return found
}
const parts = (element: XmlElement, property: string) => element.children.filter((child) => child.local === property)
const kept = (element: XmlElement) =>
  element.children.find((child) => child.local === 'Extension')?.children.find((child) => child.local === 'drillgram')?.attributes
/** Where an element stands: its property and the id of the element that holds it. */
const where = (element: XmlElement) => [element.local, element.parent?.attributes['xmi:id']]
const body = (element: XmlElement) => parts(element, 'body')[0]?.text

describe('XMI of a use case diagram', () => {
  it('writes actors and use cases as themselves, the subject, an include in its base, an extend at its extension point', () => {
    const text = write(CHECKOUT)
    expect(xmiProblems(text)).toEqual([])
    const file = readXmi(text)
    expect(node(file, 'Clerk').attributes).toMatchObject({ 'xmi:type': 'uml:Actor', name: 'Clerk' })
    expect(node(file, 'Pay').attributes).toMatchObject({ 'xmi:type': 'uml:UseCase', name: 'Pay', subject: 'Shop' })
    expect(node(file, 'Shop').attributes['xmi:type']).toBe('uml:Component')
    expect(node(file, 'Clerk').attributes.subject).toBeUndefined()

    const include = node(file, 'Pay.to.Login')
    expect(where(include)).toEqual(['include', 'Pay'])
    expect(include.attributes).toMatchObject({ 'xmi:type': 'uml:Include', addition: 'Login' })

    const extend = node(file, 'Voucher.to.Pay')
    expect(where(extend)).toEqual(['extend', 'Voucher'])
    expect(extend.attributes).toMatchObject({ 'xmi:type': 'uml:Extend', name: 'with a voucher', extendedCase: 'Pay', extensionLocation: 'Pay.extensionPoint.1' })
    expect(where(node(file, 'Pay.extensionPoint.1'))).toEqual(['extensionPoint', 'Pay'])
    expect(node(file, 'Pay.extensionPoint.1').attributes).toMatchObject({ 'xmi:type': 'uml:ExtensionPoint', name: 'Discount' })
    // Nothing kept aside: the metaclasses and the extension point are UML's own.
    expect(kept(node(file, 'Voucher.to.Pay'))).toBeUndefined()
    expect(kept(node(file, 'Clerk'))).toBeUndefined()
  })
})

describe('XMI of a state machine', () => {
  it('writes a state machine with its region, its vertices, a composite state with its region, and transitions with their parts', () => {
    const text = write(MACHINE)
    expect(xmiProblems(text)).toEqual([])
    const file = readXmi(text)
    const idle = node(file, 'Idle')
    expect(idle.attributes).toMatchObject({ 'xmi:type': 'uml:State', name: 'Idle' })
    const region = idle.parent!
    expect(idle.local).toBe('subvertex')
    expect(region.attributes['xmi:type']).toBe('uml:Region')
    expect(region.parent?.attributes).toMatchObject({ 'xmi:type': 'uml:StateMachine', name: 'Order' })
    expect(node(file, 'Start').attributes).toMatchObject({ 'xmi:type': 'uml:Pseudostate', kind: 'initial' })
    expect(node(file, 'Done').attributes['xmi:type']).toBe('uml:FinalState')

    // The state inside a composite state stands in that state's region, named as on its view.
    const inner = node(file, 'Working').parent!
    expect(where(inner)).toEqual(['region', 'Busy'])
    expect(inner.attributes).toMatchObject({ 'xmi:type': 'uml:Region', name: 'Main' })

    const tick = node(file, 'Idle.to.Busy')
    expect(where(tick)).toEqual(['transition', region.attributes['xmi:id']])
    expect(tick.attributes).toMatchObject({ 'xmi:type': 'uml:Transition', source: 'Idle', target: 'Busy', name: 'tick [ready] / count()' })
    const trigger = parts(tick, 'trigger')[0]!
    expect(trigger.attributes).toMatchObject({ 'xmi:type': 'uml:Trigger', name: 'tick' })
    expect(node(file, trigger.attributes.event!).attributes).toMatchObject({ 'xmi:type': 'uml:AnyReceiveEvent', name: 'tick' })
    const guard = node(file, tick.attributes.guard!)
    expect(where(guard)).toEqual(['ownedRule', 'Idle.to.Busy'])
    expect(guard.attributes['xmi:type']).toBe('uml:Constraint')
    expect(body(parts(guard, 'specification')[0]!)).toBe('ready')
    const effect = parts(tick, 'effect')[0]!
    expect(effect.attributes['xmi:type']).toBe('uml:OpaqueBehavior')
    expect(body(effect)).toBe('count()')
    expect(kept(tick)).toBeUndefined()
  })
})

describe('XMI of an activity', () => {
  it('writes an activity with its nodes, its flows with a guard, its partitions and an interruptible region', () => {
    const text = write(SHIPPING)
    expect(xmiProblems(text)).toEqual([])
    const file = readXmi(text)
    const activity = node(file, 'Take').parent!
    expect(activity.attributes).toMatchObject({ 'xmi:type': 'uml:Activity', name: 'Shipping' })
    expect(parts(activity, 'node').map((one) => [one.attributes['xmi:id'], one.attributes['xmi:type']])).toEqual([
      ['Begin', 'uml:InitialNode'],
      ['Take', 'uml:OpaqueAction'],
      ['Paid', 'uml:DecisionNode'],
      ['Ship', 'uml:CallBehaviorAction'],
      ['Parcel', 'uml:CentralBufferNode'],
      ['End', 'uml:ActivityFinalNode'],
    ])
    const guarded = node(file, 'Paid.to.Ship')
    expect(where(guarded)).toEqual(['edge', activity.attributes['xmi:id']])
    expect(guarded.attributes).toMatchObject({ 'xmi:type': 'uml:ControlFlow', source: 'Paid', target: 'Ship' })
    expect(parts(guarded, 'guard')[0]?.attributes['xmi:type']).toBe('uml:OpaqueExpression')
    expect(body(parts(guarded, 'guard')[0]!)).toBe('paid')
    expect(node(file, 'Ship.to.Parcel').attributes).toMatchObject({ 'xmi:type': 'uml:ObjectFlow', name: 'parcel' })

    const groups = parts(activity, 'group')
    expect(groups.map((group) => [group.attributes['xmi:type'], group.attributes.name, group.attributes.node])).toEqual([
      ['uml:ActivityPartition', 'Sales', 'Paid'],
      ['uml:ActivityPartition', 'Store', 'Ship Parcel'],
      ['uml:InterruptibleActivityRegion', 'Cancel', 'Take'],
    ])
    // The flow that leaves the region interrupts it.
    expect(groups[2]!.attributes.interruptingEdge).toBe('Take.to.End')
    expect(kept(node(file, 'Take.to.End'))).toBeUndefined()
  })

  it('writes a call behavior action that names no behaviour as one of an activity of its name, as UML asks of it a behavior (16.3.4) (#43)', () => {
    const file = read(SHIPPING)
    const ship = node(file, 'Ship')
    const behavior = node(file, ship.attributes.behavior!)
    expect(behavior.attributes).toMatchObject({ 'xmi:type': 'uml:Activity', 'xmi:id': 'Ship-behavior', name: 'Ship' })
    expect(where(behavior)).toEqual(['packagedElement', 'drillgram-model'])
    expect(parts(behavior, 'node')).toEqual([])
  })
})

describe('XMI of an interaction overview (J116)', () => {
  it('writes its nodes as actions of the activity that call the interactions they name, and its flows as its edges', () => {
    const text = write(OVERVIEW)
    expect(xmiProblems(text)).toEqual([])
    const file = readXmi(text)
    const activity = node(file, 'Checkout').parent!
    expect(activity.attributes).toMatchObject({ 'xmi:type': 'uml:Activity', name: 'Order process' })
    expect(parts(activity, 'node').map((one) => [one.attributes['xmi:id'], one.attributes['xmi:type'], one.attributes.behavior])).toEqual([
      ['Start', 'uml:InitialNode', undefined],
      ['Checkout', 'uml:CallBehaviorAction', 'drillgram-referred-i1'],
      ['Refund', 'uml:CallBehaviorAction', 'drillgram-referred-i2'],
      ['Done', 'uml:ActivityFinalNode', undefined],
    ])
    // What UML draws as an interaction use or an inline interaction is said in Drillgram's extension.
    expect(kept(node(file, 'Checkout'))).toMatchObject({ metaclass: 'InteractionUse', interaction: 'i1' })
    expect(kept(node(file, 'Refund'))).toMatchObject({ metaclass: 'Interaction', interaction: 'i2' })
    expect(node(file, 'drillgram-referred-i1').attributes).toMatchObject({ 'xmi:type': 'uml:Interaction', name: 'Checkout' })
    expect(where(node(file, 'Checkout.to.Refund'))).toEqual(['edge', activity.attributes['xmi:id']])
  })

  it('writes an interaction once when a ref and a node both name it', () => {
    const both: Diagram = { ...OVERVIEW, interaction: { ...TIMED.interaction!, lifelines: [{ object: 'Start' }], fragments: [{ id: 'f1', operator: 'ref', operands: [], text: 'Refund', interaction: 'i2' }] } }
    const text = write({ ...both, interaction: { ...both.interaction!, stateChanges: undefined, timeConstraints: undefined } })
    expect(xmiProblems(text)).toEqual([])
    expect(text.match(/xmi:id="drillgram-referred-i2"/g)).toHaveLength(1)
  })
})

describe('XMI of the interactions a diagram names (#42)', () => {
  it('writes each interaction a node of an overview names whole: its lifelines, its messages between occurrences, its fragments', () => {
    const text = write(OVERVIEW_CALLED)
    expect(xmiProblems(text)).toEqual([])
    const file = readXmi(text)
    const checkout = node(file, 'drillgram-referred-i1')
    expect(checkout.attributes).toMatchObject({ 'xmi:type': 'uml:Interaction', name: 'Checkout' })
    expect(where(checkout)).toEqual(['packagedElement', 'drillgram-model'])
    expect(parts(checkout, 'lifeline').map((one) => one.attributes.name)).toEqual(['Cart', 'Payments'])
    // Each lifeline represents a property of the interaction, named as its box.
    expect(parts(checkout, 'lifeline').map((one) => node(file, one.attributes.represents!).attributes.name)).toEqual(['Cart', 'Payments'])
    const [pay, paid] = parts(checkout, 'message')
    expect(pay!.attributes).toMatchObject({ name: 'pay()', messageSort: 'synchCall' })
    expect(paid!.attributes).toMatchObject({ name: 'paid', messageSort: 'reply' })
    const cart = parts(checkout, 'lifeline')[0]!.attributes['xmi:id']
    expect(node(file, pay!.attributes.sendEvent!).attributes).toMatchObject({ 'xmi:type': 'uml:MessageOccurrenceSpecification', covered: cart, message: pay!.attributes['xmi:id'] })
    // Its ref refers to the other interaction, written whole once.
    const use = parts(checkout, 'fragment').find((one) => one.attributes['xmi:type'] === 'uml:InteractionUse')!
    expect(use.attributes.refersTo).toBe('drillgram-referred-i2')
    expect(text.match(/xmi:id="drillgram-referred-i2"/g)).toHaveLength(1)
    const refund = node(file, 'drillgram-referred-i2')
    expect(parts(refund, 'fragment').find((one) => one.attributes['xmi:type'] === 'uml:CombinedFragment')?.attributes.interactionOperator).toBe('alt')
    expect(parts(refund, 'fragment').filter((one) => one.attributes['xmi:type'] === 'uml:StateInvariant')).toHaveLength(1)
    // The node still calls it.
    expect(node(file, 'Refund').attributes.behavior).toBe('drillgram-referred-i2')
  })

  it('writes an interaction a node names that the diagram does not carry by its name only', () => {
    const file = readXmi(write(OVERVIEW))
    expect(parts(node(file, 'drillgram-referred-i1'), 'lifeline')).toEqual([])
  })
})

describe('XMI of a timing diagram (#42)', () => {
  const file = () => readXmi(write(TIMED))
  const all = (f: XmiFile, type: string) => [...f.byId.values()].filter((one) => one.attributes['xmi:type'] === `uml:${type}`)
  const interaction = (f: XmiFile) => node(f, 'drillgram-interaction')
  /** The time an element is fixed at: a time constraint of the interaction on it whose interval is one time expression of a number. */
  const timeOf = (f: XmiFile, id: string) => {
    const fixing = parts(interaction(f), 'ownedRule').filter((rule) => rule.attributes['xmi:type'] === 'uml:TimeConstraint' && rule.attributes.constrainedElement === id)
    const at = fixing.flatMap((rule) => {
      const interval = parts(rule, 'specification')[0]!
      expect(interval.attributes['xmi:type']).toBe('uml:TimeInterval')
      if (interval.attributes.min !== interval.attributes.max) return []
      const expression = node(f, interval.attributes.min!)
      expect(expression.attributes['xmi:type']).toBe('uml:TimeExpression')
      const literal = parts(expression, 'expr')[0]!
      return /^uml:Literal(Integer|Real)$/.test(literal.attributes['xmi:type'] ?? '') ? [Number(literal.attributes.value ?? 0)] : []
    })
    return at.length === 1 ? at[0] : undefined
  }

  it('is valid', () => {
    expect(xmiProblems(write(TIMED))).toEqual([])
  })

  it('writes each state change as a state invariant of its lifeline, the state its invariant, at its time', () => {
    const f = file()
    const invariants = parts(interaction(f), 'fragment').filter((one) => one.attributes['xmi:type'] === 'uml:StateInvariant')
    const lifeline = (id: string | undefined) => node(f, id!).attributes.name
    const said = invariants.map((one) => {
      const invariant = parts(one, 'invariant')[0]!
      expect(invariant.attributes['xmi:type']).toBe('uml:Constraint')
      const specification = parts(invariant, 'specification')[0]!
      expect(specification.attributes['xmi:type']).toBe('uml:OpaqueExpression')
      return [lifeline(one.attributes.covered), body(specification), timeOf(f, one.attributes['xmi:id']!)]
    })
    expect(said).toEqual([
      ['Customer', 'Idle', 0],
      ['Shop', 'Closed', 0],
      ['Customer', 'Waiting', 3],
    ])
  })

  it('stands the state invariants among the messages in the order of time, so a tool that knows no times reads them in order', () => {
    const order = parts(interaction(file()), 'fragment').map((one) => one.attributes['xmi:type'])
    // Idle and Closed at 0 before the message at 3; Waiting at 3 after it is sent.
    expect(order.slice(0, 2)).toEqual(['uml:StateInvariant', 'uml:StateInvariant'])
    expect(order.indexOf('uml:MessageOccurrenceSpecification')).toBeLessThan(order.lastIndexOf('uml:StateInvariant'))
  })

  it("writes a message's time as a time constraint on its sending; one without a time has none", () => {
    const f = file()
    const sent = (name: string) => parts(interaction(f), 'message').find((one) => one.attributes.name === name)!.attributes.sendEvent!
    expect(timeOf(f, sent('order()'))).toBe(3)
    expect(timeOf(f, sent('ok'))).toBeUndefined()
  })

  it('writes a duration constraint between two occurrences on its lifeline at its times, a time constraint on one, each its text as its interval', () => {
    const f = file()
    const [duration] = all(f, 'DurationConstraint')
    expect(where(duration!)).toEqual(['ownedRule', 'drillgram-interaction'])
    const [from, to] = duration!.attributes.constrainedElement!.split(' ').map((id) => node(f, id))
    expect([from, to].map((one) => [one!.attributes['xmi:type'], node(f, one!.attributes.covered!).attributes.name, timeOf(f, one!.attributes['xmi:id']!)])).toEqual([
      ['uml:OccurrenceSpecification', 'Customer', 0],
      ['uml:OccurrenceSpecification', 'Customer', 3],
    ])
    const interval = parts(duration!, 'specification')[0]!
    expect(interval.attributes['xmi:type']).toBe('uml:DurationInterval')
    const bound = (id: string) => {
      const one = node(f, id)
      expect(one.attributes['xmi:type']).toBe('uml:Duration')
      return body(parts(one, 'expr')[0]!)
    }
    expect([bound(interval.attributes.min!), bound(interval.attributes.max!)]).toEqual(['t', 't+3'])

    // The time constraint {t = 4} of the shop at 4: its text the one bound of its interval.
    const constraint = all(f, 'TimeConstraint').find((rule) => {
      const interval = parts(rule, 'specification')[0]!
      const expr = parts(node(f, interval.attributes.min!), 'expr')[0]!
      return expr.attributes['xmi:type'] === 'uml:OpaqueExpression' && body(expr) === 't = 4'
    })
    expect(constraint).toBeDefined()
    const on = node(f, constraint!.attributes.constrainedElement!)
    expect([node(f, on.attributes.covered!).attributes.name, timeOf(f, on.attributes['xmi:id']!)]).toEqual(['Shop', 4])
  })

  it("keeps in Drillgram's extension only what UML has no place for: a value lifeline", () => {
    const text = write(TIMED)
    expect(text).not.toMatch(/<stateChange|<timeConstraint/)
    const f = readXmi(text)
    expect(parts(interaction(f), 'message').map((one) => kept(one)?.at)).toEqual([undefined, undefined])
    expect(parts(interaction(f), 'lifeline').map((one) => kept(one)?.timeline)).toEqual([undefined, 'value'])
  })
})

describe('XMI of a sequence diagram', () => {
  it('writes the interaction: lifelines for the boxes, messages of their sort between occurrences, a combined fragment, an interaction use', () => {
    const text = write(PAYING)
    expect(xmiProblems(text)).toEqual([])
    const file = readXmi(text)
    const interaction = [...file.byId.values()].find((element) => element.attributes['xmi:type'] === 'uml:Interaction')!
    expect(interaction.attributes.name).toBe('sd Paying')
    const lifelines = parts(interaction, 'lifeline')
    expect(lifelines.map((one) => one.attributes.name)).toEqual(['Bank', 'Shop', 'Audit'])
    // A lifeline represents a property of the interaction typed by its box.
    const represented = node(file, lifelines[1]!.attributes.represents!)
    expect(where(represented)).toEqual(['ownedAttribute', interaction.attributes['xmi:id']])
    expect(represented.attributes.type).toBe('shop')

    const messages = parts(interaction, 'message')
    expect(messages.map((one) => [one.attributes.name, one.attributes.messageSort])).toEqual([
      ['pay(5)', 'synchCall'],
      ['ok', 'reply'],
      ['log', 'asynchCall'],
      ['new', 'createMessage'],
      ['end', 'deleteMessage'],
    ])
    // A call names the operation of its receiver's class.
    expect(messages[0]!.attributes.signature).toBe('shop.operation.1')
    const send = node(file, messages[0]!.attributes.sendEvent!)
    expect(send.attributes).toMatchObject({ 'xmi:type': 'uml:MessageOccurrenceSpecification', covered: lifelines[0]!.attributes['xmi:id'], message: messages[0]!.attributes['xmi:id'] })
    expect(node(file, messages[4]!.attributes.receiveEvent!).attributes['xmi:type']).toBe('uml:DestructionOccurrenceSpecification')

    const alt = parts(interaction, 'fragment').find((one) => one.attributes['xmi:type'] === 'uml:CombinedFragment')!
    expect(alt.attributes.interactionOperator).toBe('alt')
    const operands = parts(alt, 'operand')
    expect(operands.map((operand) => body(parts(parts(operand, 'guard')[0]!, 'specification')[0]!))).toEqual(['enough', 'else'])
    // The reply happens in the first operand.
    expect(node(file, messages[1]!.attributes.sendEvent!).parent).toBe(operands[0])
    const use = parts(interaction, 'fragment').find((one) => one.attributes['xmi:type'] === 'uml:InteractionUse')!
    expect(use.attributes).toMatchObject({ name: 'Refund', covered: `${lifelines[0]!.attributes['xmi:id']} ${lifelines[1]!.attributes['xmi:id']}` })
  })

  it('writes a ref that names no interaction as one that refers to an interaction of its name, as UML asks of it refersTo (17.7.6) (#43)', () => {
    const file = read(PAYING)
    const use = [...file.byId.values()].find((one) => one.attributes['xmi:type'] === 'uml:InteractionUse')!
    const refers = node(file, use.attributes.refersTo!)
    expect(refers.attributes).toMatchObject({ 'xmi:type': 'uml:Interaction', 'xmi:id': `${use.attributes['xmi:id']}-refers`, name: 'Refund' })
    expect(where(refers)).toEqual(['packagedElement', 'drillgram-model'])
    expect(parts(refers, 'lifeline')).toEqual([])
  })
})

describe('XMI of a component diagram and a composite structure', () => {
  it('writes the component, its ports and parts in it, its connectors with their ends, the kind kept', () => {
    const text = write(ORDERS)
    expect(xmiProblems(text)).toEqual([])
    const file = readXmi(text)
    expect(node(file, 'Orders').attributes['xmi:type']).toBe('uml:Component')
    expect(where(node(file, 'web'))).toEqual(['ownedAttribute', 'Orders'])
    expect(node(file, 'web').attributes['xmi:type']).toBe('uml:Port')
    const engine = node(file, 'engine')
    expect(where(engine)).toEqual(['ownedAttribute', 'Orders'])
    expect(engine.attributes).toMatchObject({ 'xmi:type': 'uml:Property', aggregation: 'composite' })
    expect([parts(engine, 'lowerValue')[0]?.attributes.value, parts(engine, 'upperValue')[0]?.attributes.value]).toEqual(['2', '2'])
    expect(node(file, engine.attributes.type!).attributes.name).toBe('Engine')
    // A port stuck on a component on this view is that component's.
    expect(where(node(file, 'bill'))).toEqual(['ownedAttribute', 'Billing'])

    const delegation = node(file, 'web.to.engine')
    expect(where(delegation)).toEqual(['ownedConnector', 'Orders'])
    expect(delegation.attributes['xmi:type']).toBe('uml:Connector')
    expect(parts(delegation, 'end').map((end) => [end.attributes['xmi:type'], end.attributes.role])).toEqual([
      ['uml:ConnectorEnd', 'web'],
      ['uml:ConnectorEnd', 'engine'],
    ])
    // UML 2.5.1 derives a connector's kind; Drillgram keeps it as drawn.
    expect(kept(delegation)).toEqual({ kind: 'delegation' })
    expect(node(file, 'engine.to.store').attributes.name).toBe('stores')
  })

  it('writes a part\'s port as a port of the part\'s type, and a connector to it with the part as its partWithPort', () => {
    const text = write(ORDERS)
    const file = readXmi(text)
    // The part's type is a class of the file's own, as it owns a port; a type that owns none stays a primitive type.
    const engine = node(file, node(file, 'engine').attributes.type!)
    expect(engine.attributes).toMatchObject({ 'xmi:type': 'uml:Class', name: 'Engine' })
    expect(node(file, node(file, 'store').attributes.type!).attributes['xmi:type']).toBe('uml:PrimitiveType')
    expect(node(file, 'shaft').attributes['xmi:type']).toBe('uml:Port')
    expect(where(node(file, 'shaft'))).toEqual(['ownedAttribute', engine.attributes['xmi:id']])
    const delegation = node(file, 'web.to.shaft')
    expect(where(delegation)).toEqual(['ownedConnector', 'Orders'])
    expect(delegation.attributes['xmi:type']).toBe('uml:Connector')
    expect(parts(delegation, 'end').map((end) => [end.attributes.role, end.attributes.partWithPort])).toEqual([
      ['web', undefined],
      ['shaft', 'engine'],
    ])
    expect(kept(delegation)).toEqual({ kind: 'delegation' })
  })

  it('writes a connector between the ports of two boxes in a class of the file\'s own whose parts the two boxes are, each port reached through its part (#43)', () => {
    const file = read(ORDERS)
    const between = node(file, 'bill.to.web')
    expect(between.attributes['xmi:type']).toBe('uml:Connector')
    // UML asks the owner of a connector to own its roles or the parts with their ports (11.8.10,
    // `roles`): no box owns both ports, so a class of the file's own, named as the diagram, does,
    // with a part for each box.
    expect(where(between)).toEqual(['ownedConnector', 'drillgram-context'])
    const context = node(file, 'drillgram-context')
    expect(context.attributes).toMatchObject({ 'xmi:type': 'uml:Class', name: 'Orders' })
    expect(kept(context)).toEqual({ role: 'context' })
    expect(parts(context, 'ownedAttribute').map((one) => [one.attributes['xmi:type'], one.attributes['xmi:id'], one.attributes.name, one.attributes.type, one.attributes.aggregation])).toEqual([
      ['uml:Property', 'drillgram-context-Billing', 'Billing', 'Billing', 'composite'],
      ['uml:Property', 'drillgram-context-Orders', 'Orders', 'Orders', 'composite'],
    ])
    expect(parts(between, 'end').map((end) => [end.attributes['xmi:type'], end.attributes.role, end.attributes.partWithPort])).toEqual([
      ['uml:ConnectorEnd', 'bill', 'drillgram-context-Billing'],
      ['uml:ConnectorEnd', 'web', 'drillgram-context-Orders'],
    ])
  })

  it('writes a port of a part of no type as a port of a class of its own, named as the part, and its connector with the part as its partWithPort (#43)', () => {
    const untyped: Diagram = {
      ...ORDERS,
      elements: ORDERS.elements.map((one) => (one.id === 'engine' ? { ...one, uml: { metaclass: 'Property' as const } } : one)),
    }
    const text = write(untyped)
    expect(xmiProblems(text)).toEqual([])
    const file = readXmi(text)
    // In UML a port is a feature of a classifier (11.8.14): the part is typed by a class of the file's
    // own that owns it, in "Types", named as the part; Drillgram's extension says it is no type of the part's.
    const engine = node(file, 'engine')
    const type = node(file, engine.attributes.type!)
    expect(type.attributes).toMatchObject({ 'xmi:type': 'uml:Class', name: 'engine' })
    expect(type.parent!.attributes.name).toBe('Types')
    expect(kept(type)).toEqual({ role: 'partType' })
    expect(node(file, 'shaft').attributes['xmi:type']).toBe('uml:Port')
    expect(where(node(file, 'shaft'))).toEqual(['ownedAttribute', type.attributes['xmi:id']])
    const delegation = node(file, 'web.to.shaft')
    expect(delegation.attributes['xmi:type']).toBe('uml:Connector')
    expect(parts(delegation, 'end').map((end) => [end.attributes.role, end.attributes.partWithPort])).toEqual([
      ['web', undefined],
      ['shaft', 'engine'],
    ])
  })

  it('writes every port composite, as UML asks of a port (port_aggregation, 11.8.14)', () => {
    const file = read(ORDERS)
    for (const port of ['web', 'shaft', 'bill']) expect(node(file, port).attributes.aggregation, port).toBe('composite')
  })
})

describe('XMI of a deployment and an object diagram', () => {
  it('writes nodes nested, an artifact with its manifestation, a deployment in its node, a communication path', () => {
    const text = write(PLATFORM)
    expect(xmiProblems(text)).toEqual([])
    const file = readXmi(text)
    expect(node(file, 'Server').attributes['xmi:type']).toBe('uml:Node')
    expect(where(node(file, 'Jvm'))).toEqual(['nestedNode', 'Server'])
    expect(node(file, 'Jvm').attributes['xmi:type']).toBe('uml:ExecutionEnvironment')
    expect(node(file, 'jar').attributes).toMatchObject({ 'xmi:type': 'uml:Artifact', name: 'shop.jar' })
    const manifestation = node(file, 'jar.to.Order')
    expect(where(manifestation)).toEqual(['manifestation', 'jar'])
    expect(manifestation.attributes).toMatchObject({ 'xmi:type': 'uml:Manifestation', client: 'jar', supplier: 'Order', utilizedElement: 'Order' })
    const deployment = node(file, 'jar.to.Jvm')
    expect(where(deployment)).toEqual(['deployment', 'Jvm'])
    expect(deployment.attributes).toMatchObject({ 'xmi:type': 'uml:Deployment', client: 'Jvm', supplier: 'jar', deployedArtifact: 'jar' })
    const path = node(file, 'Server.to.Db')
    expect(path.attributes).toMatchObject({ 'xmi:type': 'uml:CommunicationPath', name: 'JDBC', memberEnd: 'Server.to.Db.source Server.to.Db.target' })
  })

  it('writes an object with its classifier and slots, and a link as an instance of its association', () => {
    const file = read(PLATFORM)
    const order = node(file, 'order1')
    expect(order.attributes).toMatchObject({ 'xmi:type': 'uml:InstanceSpecification', name: 'order1', classifier: 'Order' })
    const [slot] = parts(order, 'slot')
    expect(slot?.attributes).toMatchObject({ 'xmi:type': 'uml:Slot', definingFeature: 'Order.attribute.1' })
    expect(body(parts(slot!, 'value')[0]!)).toBe('42')
    expect(kept(order)).toBeUndefined()

    const link = node(file, 'ann.to.order1')
    expect(link.attributes).toMatchObject({ 'xmi:type': 'uml:InstanceSpecification', classifier: 'Customer.to.Order' })
    expect(parts(link, 'slot').map((one) => [one.attributes.definingFeature, parts(one, 'value')[0]?.attributes.instance])).toEqual([
      ['Customer.to.Order.source', 'ann'],
      ['Customer.to.Order.target', 'order1'],
    ])
  })
})

describe('XMI of a package diagram', () => {
  it('nests what a package holds in it, and writes an import and a merge in the package that has them', () => {
    const text = write(SALES)
    expect(xmiProblems(text)).toEqual([])
    const file = readXmi(text)
    expect(node(file, 'Sales').attributes['xmi:type']).toBe('uml:Package')
    expect(where(node(file, 'Order'))).toEqual(['packagedElement', 'Sales'])
    expect(where(node(file, 'Billing'))).toEqual(['packagedElement', 'Sales'])
    expect(where(node(file, 'Invoice'))).toEqual(['packagedElement', 'Billing'])
    expect(where(node(file, 'Util'))).toEqual(['packagedElement', 'drillgram-model'])
    const access = node(file, 'Billing.to.Util')
    expect(where(access)).toEqual(['packageImport', 'Billing'])
    expect(access.attributes).toMatchObject({ 'xmi:type': 'uml:PackageImport', importedPackage: 'Util', visibility: 'private' })
    const merge = node(file, 'Billing.to.Util.2')
    expect(where(merge)).toEqual(['packageMerge', 'Billing'])
    expect(merge.attributes).toMatchObject({ 'xmi:type': 'uml:PackageMerge', mergedPackage: 'Util' })
    // A merge has no name: its label is Drillgram's.
    expect(kept(merge)).toEqual({ label: 'merges' })
  })
})

describe('stereotypes on the metaclasses of the later diagrams', () => {
  it('applies a stereotype by the base_ of the metaclass the box is now written as', () => {
    const profile: UmlProfile = {
      id: 'Ops',
      name: 'Ops',
      applied: true,
      appliedTo: [],
      metaclasses: [{ id: 'Ops_UseCase', name: 'UseCase' }, { id: 'Ops_Component', name: 'Component' }, { id: 'Ops_Node', name: 'Node' }],
      stereotypes: [
        {
          id: 'Owned',
          name: 'Owned',
          profile: 'Ops',
          tags: [{ name: 'team', type: 'String' }],
          extends: [{ metaclass: 'UseCase', reference: 'Ops_UseCase' }, { metaclass: 'Component', reference: 'Ops_Component' }, { metaclass: 'Node', reference: 'Ops_Node' }],
          constraints: [],
        },
      ],
    }
    const owned = { stereotypes: ['Owned'], taggedValues: { Owned: { team: 'sales' } } }
    const diagram: Diagram = {
      level: 'context',
      elements: [
        { id: 'Pay', kind: 'box', name: 'Pay', uml: { metaclass: 'UseCase', ...owned } },
        { id: 'Orders', kind: 'box', name: 'Orders', uml: { metaclass: 'Component', ...owned } },
        { id: 'Server', kind: 'deploymentNode', name: 'Server', uml: { metaclass: 'Node', ...owned } },
      ],
      relationships: [],
      profiles: [profile],
    }
    const text = write(diagram)
    expect(xmiProblems(text)).toEqual([])
    const file = readXmi(text)
    const applied = (id: string) => file.root.children.find((child) => child.local === 'Owned' && Object.values(child.attributes).includes(id))?.attributes
    expect(applied('Pay')).toMatchObject({ base_UseCase: 'Pay', team: 'sales' })
    expect(applied('Orders')).toMatchObject({ base_Component: 'Orders', team: 'sales' })
    expect(applied('Server')).toMatchObject({ base_Node: 'Server', team: 'sales' })
  })

  it('refers to a metaclass of UML by an href that says it is a class, so a reader can make it before it reads UML.xmi (#43)', () => {
    const text = write(CHECKOUT)
    const hrefs = [...text.matchAll(/<(importedElement|type)([^>]*)href="[^"]*UML\.xmi#[^"]*"/g)]
    expect(hrefs.length).toBeGreaterThan(0)
    for (const [whole, , attributes] of hrefs) expect(attributes, whole).toContain('xmi:type="uml:Class"')
  })
})

describe('the structural check of the later diagrams', () => {
  const broken = (diagram: Diagram, from: string, to: string) => {
    const text = write(diagram)
    expect(text).toContain(from)
    return xmiProblems(text.replace(from, to))
  }

  it('finds an include of what is no use case, and an extension location that is no extension point', () => {
    expect(broken(CHECKOUT, 'addition="Login"', 'addition="Clerk"')).toContain('include Pay.to.Login: addition must be a UseCase, not a Actor (Clerk)')
    expect(broken(CHECKOUT, 'extensionLocation="Pay.extensionPoint.1"', 'extensionLocation="Pay"')).toContain('extend Voucher.to.Pay: extensionLocation must be a ExtensionPoint, not a UseCase (Pay)')
  })

  it('finds a pseudostate of no kind of UML, and a transition from what is no vertex', () => {
    expect(broken(MACHINE, 'kind="initial"', 'kind="start"')).toEqual(expect.arrayContaining([expect.stringMatching(/kind is none of initial, .*: start/)]))
    expect(broken(MACHINE, 'source="Idle"', 'source="drillgram-statemachine"')).toContain('transition Idle.to.Busy: source must be a Vertex, not a StateMachine (drillgram-statemachine)')
  })

  it('finds a flow to what is no node, and a partition that holds an edge', () => {
    expect(broken(SHIPPING, 'target="Ship"', 'target="Paid.to.Ship"')).toContain('edge Paid.to.Ship: target must be a ActivityNode, not a ControlFlow (Paid.to.Ship)')
    expect(broken(SHIPPING, 'node="Paid"', 'node="Take.to.End"')).toEqual(expect.arrayContaining([expect.stringMatching(/node must be a ActivityNode, not a ControlFlow/)]))
  })

  it('finds a message of no sort, and an occurrence on what is no lifeline', () => {
    expect(broken(PAYING, 'messageSort="synchCall"', 'messageSort="call"')).toEqual(expect.arrayContaining([expect.stringMatching(/messageSort is none of .*: call/)]))
    expect(broken(PAYING, 'covered="drillgram-interaction-lifeline-bank"', 'covered="bank"')).toEqual(expect.arrayContaining([expect.stringMatching(/covered must be a Lifeline, not a Class \(bank\)/)]))
  })

  it('finds a connector end whose role is no connectable element, and a slot of no feature', () => {
    expect(broken(ORDERS, 'role="engine"', 'role="Billing"')).toEqual(expect.arrayContaining([expect.stringMatching(/role must be a ConnectableElement, not a Component \(Billing\)/)]))
    expect(broken(ORDERS, 'partWithPort="engine"', 'partWithPort="Billing"')).toEqual(expect.arrayContaining([expect.stringMatching(/partWithPort must be a Property, not a Component \(Billing\)/)]))
    expect(broken(PLATFORM, 'definingFeature="Order.attribute.1"', 'definingFeature="Order"')).toEqual(expect.arrayContaining([expect.stringMatching(/definingFeature must be a StructuralFeature, not a Class \(Order\)/)]))
  })

  it('finds a deployment of what is no artifact, and an import of what is no package', () => {
    expect(broken(PLATFORM, 'deployedArtifact="jar"', 'deployedArtifact="Server"')).toEqual(expect.arrayContaining([expect.stringMatching(/deployedArtifact must be a DeployedArtifact, not a Node \(Server\)/)]))
    expect(broken(SALES, 'importedPackage="Util"', 'importedPackage="Order"')).toContain('packageImport Billing.to.Util: importedPackage must be a Package, not a Class (Order)')
  })

  it('finds what Eclipse UML2 found (#43): a port not composite, a ref and a call of nothing, a connector whose owner owns no role, an href to a metaclass of no type', () => {
    expect(broken(ORDERS, '"uml:Port" xmi:id="shaft" name="shaft" aggregation="composite"', '"uml:Port" xmi:id="shaft" name="shaft"')).toContain('ownedAttribute shaft: a Port is composite (port_aggregation), not none')
    expect(broken(PAYING, ' refersTo="drillgram-interaction-f2-refers"', '')).toEqual(expect.arrayContaining([expect.stringMatching(/InteractionUse .*: refersTo is required/)]))
    expect(broken(SHIPPING, ' behavior="Ship-behavior"', '')).toContain('node Ship: behavior is required')
    expect(broken(ORDERS, 'role="bill" partWithPort="drillgram-context-Billing"', 'role="bill"')).toContain('ownedConnector bill.to.web: its owner drillgram-context owns no role bill, nor a part it is a port of (roles)')
    expect(broken(CHECKOUT, 'xmi:type="uml:Class" href="http://www.omg.org/spec/UML/20161101/UML.xmi#Element"', 'href="http://www.omg.org/spec/UML/20161101/UML.xmi#Element"')).toEqual(
      expect.arrayContaining([expect.stringMatching(/refers to the metaclass Element by href without xmi:type="uml:Class"/)]),
    )
  })
})
