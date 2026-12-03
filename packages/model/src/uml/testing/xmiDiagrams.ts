import type { Diagram } from '../../diagram/model'

// Diagrams of each UML slice after the class diagram, for the tests of XMI: written as UML has them
// (diagram/__tests__/xmiMappings.spec.ts, #37 part A) and read back the same (xmiImport.spec.ts).

/** A use case diagram inside its subject, a component: an actor outside, an include and an extend. */
export const CHECKOUT: Diagram = {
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
export const MACHINE: Diagram = {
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
export const SHIPPING: Diagram = {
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
export const PAYING: Diagram = {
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

/**
 * A composite structure inside a component: its port on its frame, its parts, a part's port, a
 * delegation to a part and to a part's port, an assembly, and a connector between the ports of two
 * boxes.
 */
export const ORDERS: Diagram = {
  level: 'container',
  title: 'Orders',
  notation: 'umlCompositeStructure',
  elements: [
    { id: 'web', kind: 'box', name: 'web', uml: { metaclass: 'Port', type: 'Http', provided: ['IOrders'] } },
    { id: 'engine', kind: 'box', name: 'engine', uml: { metaclass: 'Property', type: 'Engine', multiplicity: '2' } },
    { id: 'shaft', kind: 'box', name: 'shaft', attachedTo: 'engine', uml: { metaclass: 'Port' } },
    { id: 'store', kind: 'box', name: 'store', uml: { metaclass: 'Property', type: 'Store' } },
    { id: 'Billing', kind: 'box', name: 'Billing', uml: { metaclass: 'Component', required: ['IOrders'] } },
    { id: 'bill', kind: 'box', name: 'bill', attachedTo: 'Billing', uml: { metaclass: 'Port' } },
  ],
  relationships: [
    { from: 'web', to: 'engine', uml: { metaclass: 'Connector', kind: 'delegation' } },
    { from: 'web', to: 'shaft', uml: { metaclass: 'Connector', kind: 'delegation' } },
    { from: 'engine', to: 'store', label: 'stores', uml: { metaclass: 'Connector', kind: 'assembly' } },
    { from: 'bill', to: 'web', uml: { metaclass: 'Connector' } },
  ],
  boundary: { id: 'Orders', kind: 'container', name: 'Orders', members: ['web', 'engine', 'shaft', 'store'], uml: { metaclass: 'Component', provided: ['IOrders'] } },
}

/** A deployment diagram with objects: nodes, an artifact deployed and manifesting, a path, a link. */
export const PLATFORM: Diagram = {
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
export const SALES: Diagram = {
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

/** A class with an OCL invariant stuck on it, an object, and a constraint that names its context itself (J113). */
export const RULES: Diagram = {
  level: 'context',
  title: 'Rules',
  notation: 'umlClass',
  elements: [
    { id: 'Person', kind: 'box', name: 'Person', uml: { metaclass: 'Class', attributes: [{ name: 'age', type: 'Integer' }] } },
    { id: 'adult', kind: 'box', name: 'adult', shape: 'stickyNote', attachedTo: 'Person', uml: { metaclass: 'Constraint', specification: 'inv adult: self.age >= 0' } },
    { id: 'p1', kind: 'box', name: 'p1', uml: { metaclass: 'InstanceSpecification', classifier: 'Person', slots: [{ feature: 'age', value: '30' }] } },
    { id: 'free', kind: 'box', name: 'context Person inv: self.age < 200', shape: 'stickyNote', uml: { metaclass: 'Constraint', specification: 'context Person\n  inv: self.age < 200' } },
  ],
  relationships: [],
}

/**
 * A pre- and a postcondition of an operation, and a constraint on an association (#42): rules of
 * the operation and of the association, read back as they were.
 */
export const ACCOUNTS: Diagram = {
  level: 'context',
  title: 'Accounts',
  notation: 'umlClass',
  elements: [
    {
      id: 'Account',
      kind: 'box',
      name: 'Account',
      uml: { metaclass: 'Class', attributes: [{ name: 'balance', type: 'Integer' }], operations: [{ name: 'withdraw', parameters: [{ name: 'amount', type: 'Integer' }], returnType: 'Integer' }] },
    },
    { id: 'Person', kind: 'box', name: 'Person', uml: { metaclass: 'Class' } },
    {
      id: 'enough',
      kind: 'box',
      name: 'enough',
      shape: 'stickyNote',
      attachedTo: 'Account',
      uml: { metaclass: 'Constraint', specification: 'context Account::withdraw(amount : Integer) : Integer\npre enough: amount <= balance\npost: result = balance@pre - amount' },
    },
    { id: 'many', kind: 'box', name: 'many', shape: 'stickyNote', uml: { metaclass: 'Constraint', specification: 'inv many: self.memberEnd->exists(upper > 1)' } },
  ],
  relationships: [{ from: 'Person', to: 'Account', label: 'holds', uml: { metaclass: 'Association', target: { multiplicity: '*' } }, constraints: ['many'] }],
}

/** An interaction overview (J116): an interaction use and an inline interaction, each naming its interaction by its id. */
export const OVERVIEW: Diagram = {
  level: 'context',
  title: 'Order process',
  notation: 'umlInteractionOverview',
  elements: [
    { id: 'Start', kind: 'box', name: 'Start', uml: { metaclass: 'InitialNode' } },
    { id: 'Checkout', kind: 'box', name: 'Checkout', uml: { metaclass: 'InteractionUse', interaction: 'i1' } },
    { id: 'Refund', kind: 'box', name: 'Refund', uml: { metaclass: 'Interaction', interaction: 'i2' } },
    { id: 'Done', kind: 'box', name: 'Done', uml: { metaclass: 'ActivityFinalNode' } },
  ],
  relationships: [
    { from: 'Start', to: 'Checkout', uml: { metaclass: 'ControlFlow' } },
    { from: 'Checkout', to: 'Refund', uml: { metaclass: 'ControlFlow', guard: 'returned' } },
    { from: 'Refund', to: 'Done', uml: { metaclass: 'ControlFlow' } },
  ],
}

/** A sequence diagram drawn as a timing diagram too (J115), whose ref names its interaction by its id (J116). */
export const TIMED: Diagram = {
  level: 'context',
  title: 'sd Order',
  notation: 'umlTiming',
  elements: [
    { id: 'customer', kind: 'person', name: 'Customer' },
    { id: 'shop', kind: 'softwareSystem', name: 'Shop' },
  ],
  relationships: [],
  interaction: {
    lifelines: [{ object: 'customer' }, { object: 'shop', timeline: 'value' }],
    fragments: [
      { id: 'm1', kind: 'async', from: 'customer', to: 'shop', text: 'order()', at: 3 },
      { id: 'm2', kind: 'reply', from: 'shop', to: 'customer', text: 'ok' },
      { id: 'f1', operator: 'ref', operands: [], text: 'Refund', interaction: 'i2', covers: ['customer', 'shop'] },
    ],
    stateChanges: [
      { id: 's1', lifeline: 'customer', at: 0, state: 'Idle' },
      { id: 's2', lifeline: 'shop', at: 0, state: 'Closed' },
      { id: 's3', lifeline: 'customer', at: 3, state: 'Waiting' },
    ],
    timeConstraints: [
      { id: 'c1', lifeline: 'customer', from: 0, to: 3, text: '{t..t+3}' },
      { id: 'c2', lifeline: 'shop', from: 4, text: '{t = 4}' },
    ],
  },
}

/**
 * J116's overview with the interactions its nodes name, each whole (#42), as `diagramOfView` gives
 * them: "Checkout" with a call, its reply and a ref to "Refund"; "Refund" with an alt, a state
 * change and a constraint of a timing diagram, its lifelines boxes of the workspace.
 */
export const OVERVIEW_CALLED: Diagram = {
  ...OVERVIEW,
  referred: {
    i1: {
      name: 'Checkout',
      boxes: [
        { id: 'cart', kind: 'container', name: 'Cart' },
        { id: 'payments', kind: 'box', name: 'Payments' },
      ],
      interaction: {
        lifelines: [{ object: 'cart' }, { object: 'payments' }],
        fragments: [
          { id: 'm1', kind: 'sync', from: 'cart', to: 'payments', text: 'pay()' },
          { id: 'm2', kind: 'reply', from: 'payments', to: 'cart', text: 'paid' },
          { id: 'f1', operator: 'ref', operands: [], text: 'Refund', interaction: 'i2' },
        ],
      },
    },
    i2: {
      name: 'Refund',
      boxes: [
        { id: 'shop', kind: 'softwareSystem', name: 'Shop' },
        { id: 'customer', kind: 'person', name: 'Customer' },
      ],
      interaction: {
        lifelines: [{ object: 'shop' }, { object: 'customer', timeline: 'value' }],
        fragments: [
          { id: 'f1', operator: 'alt', operands: [{ guard: 'returned', fragments: [{ id: 'm1', kind: 'async', from: 'shop', to: 'customer', text: 'refund()', at: 2 }] }, { fragments: [] }] },
        ],
        stateChanges: [{ id: 's1', lifeline: 'customer', at: 0, state: 'Waiting' }],
        timeConstraints: [{ id: 'c1', lifeline: 'shop', from: 0, to: 2, text: '{0..2}' }],
      },
    },
  },
}
