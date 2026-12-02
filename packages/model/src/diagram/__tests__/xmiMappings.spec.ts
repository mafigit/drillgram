import { describe, expect, it } from 'vitest'
import { xmiFormat } from '../../index'
import type { Diagram, UmlProfile } from '../../index'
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

/** A use case diagram inside its subject, a component: an actor outside, an include and an extend. */
const CHECKOUT: Diagram = {
  level: 'container',
  title: 'Checkout',
  notation: 'umlUseCase',
  elements: [
    { id: 'Clerk', kind: 'person', name: 'Clerk', uml: { metaclass: 'Actor' } },
    { id: 'Pay', kind: 'box', name: 'Pay', shape: 'circle', uml: { metaclass: 'UseCase' } },
    { id: 'Voucher', kind: 'box', name: 'Apply voucher', shape: 'circle', uml: { metaclass: 'UseCase' } },
    { id: 'Login', kind: 'box', name: 'Log in', shape: 'circle', uml: { metaclass: 'UseCase' } },
  ],
  relationships: [
    { from: 'Clerk', to: 'Pay', uml: { metaclass: 'Association' } },
    { from: 'Pay', to: 'Login', uml: { metaclass: 'Include' } },
    { from: 'Voucher', to: 'Pay', label: 'with a voucher', uml: { metaclass: 'Extend', extensionPoint: 'Discount' } },
  ],
  boundary: { id: 'Shop', kind: 'container', name: 'Shop', members: ['Pay', 'Voucher', 'Login'], uml: { metaclass: 'Component' } },
}

/** A state machine: an initial pseudostate, states, a composite one with a region, a final state. */
const MACHINE: Diagram = {
  level: 'context',
  title: 'Order',
  notation: 'umlState',
  elements: [
    { id: 'Start', kind: 'box', name: 'Start', shape: 'filledCircle', uml: { metaclass: 'Pseudostate', kind: 'initial' } },
    { id: 'Idle', kind: 'box', name: 'Idle', uml: { metaclass: 'State' } },
    { id: 'Busy', kind: 'box', name: 'Busy', uml: { metaclass: 'State' } },
    { id: 'Working', kind: 'box', name: 'Working', inside: 'Busy', region: 'Main', uml: { metaclass: 'State' } },
    { id: 'Done', kind: 'box', name: 'Done', shape: 'finalState', uml: { metaclass: 'FinalState' } },
  ],
  relationships: [
    { from: 'Start', to: 'Idle', uml: { metaclass: 'Transition' } },
    { from: 'Idle', to: 'Busy', label: 'tick [ready] / count()', uml: { metaclass: 'Transition', trigger: 'tick', guard: 'ready', effect: 'count()' } },
    { from: 'Busy', to: 'Done', label: 'stop', uml: { metaclass: 'Transition', trigger: 'stop' } },
  ],
}

/** An activity: its nodes, flows with a guard and an object, lanes and an interruptible region. */
const SHIPPING: Diagram = {
  level: 'context',
  title: 'Shipping',
  notation: 'umlActivity',
  elements: [
    { id: 'Begin', kind: 'box', name: 'Begin', uml: { metaclass: 'InitialNode' } },
    { id: 'Take', kind: 'box', name: 'Take order', uml: { metaclass: 'Action' } },
    { id: 'Paid', kind: 'box', name: 'Paid?', uml: { metaclass: 'DecisionNode' } },
    { id: 'Ship', kind: 'box', name: 'Ship', uml: { metaclass: 'CallBehaviorAction' } },
    { id: 'Parcel', kind: 'box', name: 'Parcel', uml: { metaclass: 'ObjectNode' } },
    { id: 'End', kind: 'box', name: 'End', uml: { metaclass: 'ActivityFinalNode' } },
  ],
  relationships: [
    { from: 'Begin', to: 'Take', uml: { metaclass: 'ControlFlow' } },
    { from: 'Take', to: 'Paid', uml: { metaclass: 'ControlFlow' } },
    { from: 'Paid', to: 'Ship', uml: { metaclass: 'ControlFlow', guard: 'paid' } },
    { from: 'Ship', to: 'Parcel', label: 'parcel', uml: { metaclass: 'ObjectFlow' } },
    { from: 'Take', to: 'End', label: 'cancel', uml: { metaclass: 'ControlFlow', interrupting: true } },
  ],
  frames: [
    { id: 'sales', name: 'Sales', style: 'umlPartition', members: ['Paid'] },
    { id: 'store', name: 'Store', style: 'umlPartition', members: ['Ship', 'Parcel'] },
    { id: 'cancel', name: 'Cancel', style: 'umlInterruptibleRegion', parent: 'sales', members: ['Take'] },
  ],
}

/** A sequence diagram: a call and its reply in an alt, an asynchronous message, create, destroy and a ref. */
const PAYING: Diagram = {
  level: 'context',
  title: 'sd Paying',
  notation: 'umlSequence',
  elements: [
    { id: 'bank', kind: 'softwareSystem', name: 'Bank' },
    { id: 'shop', kind: 'container', name: 'Shop', technology: 'Go', uml: { metaclass: 'Class', operations: [{ name: 'pay' }] } },
    { id: 'audit', kind: 'box', name: 'Audit' },
  ],
  relationships: [],
  interaction: {
    lifelines: [{ object: 'bank' }, { object: 'shop' }, { object: 'audit' }],
    fragments: [
      { id: 'm1', kind: 'sync', from: 'bank', to: 'shop', text: 'pay(5)', operation: 'pay' },
      {
        id: 'f1',
        operator: 'alt',
        operands: [
          { guard: 'enough', fragments: [{ id: 'm2', kind: 'reply', from: 'shop', to: 'bank', text: 'ok' }] },
          { guard: 'else', fragments: [{ id: 'm3', kind: 'async', from: 'shop', to: 'audit', text: 'log' }] },
        ],
      },
      { id: 'm4', kind: 'create', from: 'shop', to: 'audit', text: 'new' },
      { id: 'm5', kind: 'destroy', from: 'shop', to: 'audit', text: 'end' },
      { id: 'f2', operator: 'ref', operands: [], text: 'Refund', covers: ['bank', 'shop'] },
    ],
  },
}

/** A composite structure inside a component: its port, its parts, a delegation and an assembly. */
const ORDERS: Diagram = {
  level: 'container',
  title: 'Orders',
  notation: 'umlCompositeStructure',
  elements: [
    { id: 'web', kind: 'box', name: 'web', uml: { metaclass: 'Port', type: 'Http', provided: ['IOrders'] } },
    { id: 'engine', kind: 'box', name: 'engine', uml: { metaclass: 'Property', type: 'Engine', multiplicity: '2' } },
    { id: 'store', kind: 'box', name: 'store', uml: { metaclass: 'Property', type: 'Store' } },
    { id: 'Billing', kind: 'box', name: 'Billing', uml: { metaclass: 'Component', required: ['IOrders'] } },
    { id: 'bill', kind: 'box', name: 'bill', attachedTo: 'Billing', uml: { metaclass: 'Port' } },
  ],
  relationships: [
    { from: 'web', to: 'engine', uml: { metaclass: 'Connector', kind: 'delegation' } },
    { from: 'engine', to: 'store', label: 'stores', uml: { metaclass: 'Connector', kind: 'assembly' } },
    { from: 'bill', to: 'web', uml: { metaclass: 'Connector' } },
  ],
  boundary: { id: 'Orders', kind: 'container', name: 'Orders', members: ['web', 'engine', 'store'], uml: { metaclass: 'Component', provided: ['IOrders'] } },
}

/** A deployment diagram with objects: nodes, an artifact deployed and manifesting, a path, a link. */
const PLATFORM: Diagram = {
  level: 'deployment',
  title: 'Platform',
  notation: 'umlDeployment',
  elements: [
    { id: 'Server', kind: 'deploymentNode', name: 'Server', uml: { metaclass: 'Node' } },
    { id: 'Jvm', kind: 'deploymentNode', name: 'JVM', inside: 'Server', uml: { metaclass: 'ExecutionEnvironment' } },
    { id: 'Db', kind: 'deploymentNode', name: 'Database', uml: { metaclass: 'Node' } },
    { id: 'jar', kind: 'box', name: 'shop.jar', uml: { metaclass: 'Artifact' } },
    { id: 'Customer', kind: 'box', name: 'Customer', uml: { metaclass: 'Class' } },
    { id: 'Order', kind: 'box', name: 'Order', uml: { metaclass: 'Class', attributes: [{ name: 'total', type: 'Integer' }] } },
    { id: 'ann', kind: 'box', name: 'ann', uml: { metaclass: 'InstanceSpecification', classifier: 'Customer' } },
    { id: 'order1', kind: 'box', name: 'order1', uml: { metaclass: 'InstanceSpecification', classifier: 'Order', slots: [{ feature: 'total', value: '42' }] } },
  ],
  relationships: [
    { from: 'jar', to: 'Order', uml: { metaclass: 'Manifestation' } },
    { from: 'jar', to: 'Jvm', uml: { metaclass: 'Deployment' } },
    { from: 'Server', to: 'Db', label: 'JDBC', uml: { metaclass: 'CommunicationPath', source: { multiplicity: '1' }, target: { multiplicity: '*' } } },
    { from: 'Customer', to: 'Order', label: 'places', uml: { metaclass: 'Association' } },
    { from: 'ann', to: 'order1', uml: { metaclass: 'Link', association: 'places' } },
  ],
}

/** A package diagram inside a package: what stands in a package is nested in it; an import and a merge. */
const SALES: Diagram = {
  level: 'container',
  title: 'Sales',
  notation: 'umlPackage',
  elements: [
    { id: 'Order', kind: 'box', name: 'Order', uml: { metaclass: 'Class' } },
    { id: 'Billing', kind: 'box', name: 'Billing', shape: 'folder', uml: { metaclass: 'Package' } },
    { id: 'Invoice', kind: 'box', name: 'Invoice', inside: 'Billing', uml: { metaclass: 'Class' } },
    { id: 'Util', kind: 'box', name: 'Util', shape: 'folder', uml: { metaclass: 'Package' } },
  ],
  relationships: [
    { from: 'Billing', to: 'Util', uml: { metaclass: 'PackageImport', visibility: 'private' } },
    { from: 'Billing', to: 'Util', label: 'merges', uml: { metaclass: 'PackageMerge' } },
  ],
  boundary: { id: 'Sales', kind: 'container', name: 'Sales', members: ['Order', 'Billing', 'Invoice'], uml: { metaclass: 'Package' } },
}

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
    // Between ports of two boxes no box owns both: kept, as what no mapping takes.
    expect(node(file, 'bill.to.web').attributes['xmi:type']).toBe('uml:Dependency')
    expect(kept(node(file, 'bill.to.web'))).toEqual({ metaclass: 'Connector' })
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
    expect(broken(PLATFORM, 'definingFeature="Order.attribute.1"', 'definingFeature="Order"')).toEqual(expect.arrayContaining([expect.stringMatching(/definingFeature must be a StructuralFeature, not a Class \(Order\)/)]))
  })

  it('finds a deployment of what is no artifact, and an import of what is no package', () => {
    expect(broken(PLATFORM, 'deployedArtifact="jar"', 'deployedArtifact="Server"')).toEqual(expect.arrayContaining([expect.stringMatching(/deployedArtifact must be a DeployedArtifact, not a Node \(Server\)/)]))
    expect(broken(SALES, 'importedPackage="Util"', 'importedPackage="Order"')).toContain('packageImport Billing.to.Util: importedPackage must be a Package, not a Class (Order)')
  })
})
