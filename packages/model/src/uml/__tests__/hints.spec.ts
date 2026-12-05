import { describe, expect, it } from 'vitest'
import fc from 'fast-check'
import {
  ROOT_VIEW_ID,
  UML_RULES,
  addObject,
  applyEvent,
  bookshopExample,
  checkWorkspace,
  connect,
  emptyWorkspace,
  ensureViewInside,
  hintKey,
  addPort,
  ruleSetsOf,
  setConnectionUml,
  setViewNotation,
} from '../../index'
import type { ElementKind, UmlConnection, UmlElement, Workspace } from '../../index'

// UML's rule set (UML 2/15): UML's well-formedness rules as hints, on the rule engine of #24. It
// checks only the boxes that carry `uml` data and the lines between two of them, and refuses nothing.

const L = ROOT_VIEW_ID
const uml = (ws: Workspace, name: string, element: UmlElement, kind: ElementKind = 'box') => addObject(ws, L, kind, name, { uml: element })
const line = (ws: Workspace, from: string, to: string, element: UmlConnection, label?: string) => connect(ws, L, from, to, label, element)
const CLASS: UmlElement = { metaclass: 'Class' }
const GENERALIZATION: UmlConnection = { metaclass: 'Generalization' }
/** What UML's hints say, one line each. */
const said = (ws: Workspace) => checkWorkspace(ws).filter((hint) => hint.ruleSet === 'uml').map((hint) => hint.message)
/** Which of UML's rules spoke about what: `uml.generalization-cycle Party`. */
const spoken = (ws: Workspace) => checkWorkspace(ws).filter((hint) => hint.ruleSet === 'uml').map((hint) => `${hint.rule} ${hint.element.id}`)

/** Customer is a Party, a Party a Person. */
function people(): Workspace {
  let ws = uml(uml(uml(emptyWorkspace(), 'Person', CLASS), 'Party', { metaclass: 'Class', isAbstract: true }), 'Customer', CLASS)
  ws = line(ws, 'Customer', 'Party', GENERALIZATION)
  return line(ws, 'Party', 'Person', GENERALIZATION)
}

describe('the rule set of UML', () => {
  it('is on while a box carries UML data, beside C4, and off for a workspace without any', () => {
    expect(UML_RULES).toMatchObject({ id: 'uml', name: 'UML' })
    expect(ruleSetsOf(people())).toEqual([{ id: 'uml', name: 'UML', on: true }])
    // A C4-only workspace: no UML rules, no UML hints.
    expect(ruleSetsOf(bookshopExample()).map((set) => set.id)).toEqual(['c4'])
    // A C4 container that is a UML class too, on a view in C4 (J128): both rule sets speak, each of its own.
    const both = uml(setViewNotation(emptyWorkspace(), L, 'c4'), 'Order', { metaclass: 'Class', attributes: [{ name: 'id' }, { name: 'id' }] }, 'container')
    expect(ruleSetsOf(both).map((set) => set.id)).toEqual(['c4', 'uml'])
    expect(checkWorkspace(both).map((hint) => hint.rule)).toEqual(['c4.technology', 'c4.description', 'c4.outside', 'uml.duplicate-feature'])
  })

  it('has nothing to say about well-formed classes, whatever plain boxes and lines stand beside them', () => {
    const boxes = fc.array(fc.string({ minLength: 1, maxLength: 8 }), { minLength: 1, maxLength: 8 })
    const ends = fc.array(fc.tuple(fc.nat(), fc.nat(), fc.boolean()), { maxLength: 12 })
    fc.assert(
      fc.property(boxes, ends, (names, lines) => {
        let ws = people()
        for (const name of names) ws = addObject(ws, L, 'box', `Box ${name}`)
        const classes = ['Person', 'Party', 'Customer']
        const plain = ws.model.objects.map((o) => o.id).filter((id) => !classes.includes(id))
        const all = [...classes, ...plain]
        // Generalizations, any way round, between a plain box and anything: no UML relationship, no hint.
        for (const [a, b, back] of lines) {
          const [from, to] = [plain[a % plain.length]!, all[b % all.length]!]
          ws = back ? line(ws, to, from, GENERALIZATION) : line(ws, from, to, GENERALIZATION)
        }
        expect(said(ws)).toEqual([])
      }),
    )
    expect(said(people())).toEqual([])
  })

  it('finds a cycle of generalizations, on every class in it, and breaking the cycle clears it', () => {
    let ws = line(people(), 'Person', 'Customer', GENERALIZATION)
    expect(said(ws)).toEqual([
      "Class 'Person' is its own ancestor, through 'Customer' and 'Party': UML allows no cycle of generalizations",
      "Class 'Party' is its own ancestor, through 'Person' and 'Customer': UML allows no cycle of generalizations",
      "Class 'Customer' is its own ancestor, through 'Party' and 'Person': UML allows no cycle of generalizations",
    ])
    expect(checkWorkspace(ws)[0]).toMatchObject({ ruleSet: 'uml', rule: 'uml.generalization-cycle', severity: 'warning', element: { kind: 'object', id: 'Person' } })
    // Through one class only.
    expect(said(line(people(), 'Party', 'Customer', GENERALIZATION))).toEqual([
      "Class 'Party' is its own ancestor, through 'Customer': UML allows no cycle of generalizations",
      "Class 'Customer' is its own ancestor, through 'Party': UML allows no cycle of generalizations",
    ])
    // A class beside the cycle is in none, though it is a specialization of one in it.
    ws = line(uml(ws, 'Guest', CLASS), 'Guest', 'Customer', GENERALIZATION)
    expect(spoken(ws)).not.toContain('uml.generalization-cycle Guest')
    // An association or a realization is no generalization; nor is a generalization to a plain box.
    expect(said(line(people(), 'Person', 'Customer', { metaclass: 'Association' }))).toEqual([])
    expect(said(line(people(), 'Person', 'Customer', { metaclass: 'Realization' }))).toEqual([])
    // Broken: the line becomes an association, or goes.
    const cycle = line(people(), 'Person', 'Customer', GENERALIZATION)
    expect(said(setConnectionUml(cycle, 'c3', { metaclass: 'Association' }))).toEqual([])
    expect(said(applyEvent(cycle, { type: 'connectionsRemoved', connections: ['c3'] }))).toEqual([])
  })

  it('finds a generalization of a class to itself, as a saved workspace may have one', () => {
    const ws = people()
    const loop = { ...ws, model: { ...ws.model, connections: [...ws.model.connections, { id: 'c9', from: 'Party', to: 'Party', uml: GENERALIZATION }] } }
    expect(said(loop)).toEqual(["Class 'Party' is its own ancestor: UML allows no cycle of generalizations"])
  })

  it('names any box with UML data by its metaclass, as the palette does: an actor, a use case, a state, a node of an activity', () => {
    const named = (element: UmlElement) => {
      const ws = uml(emptyWorkspace(), 'Loop', element)
      const loop = { ...ws, model: { ...ws.model, connections: [{ id: 'c1', from: 'Loop', to: 'Loop', uml: GENERALIZATION }] } }
      return checkWorkspace(loop).filter((hint) => hint.rule === 'uml.generalization-cycle').map((hint) => hint.message)
    }
    expect(named({ metaclass: 'Actor' })).toEqual(["Actor 'Loop' is its own ancestor: UML allows no cycle of generalizations"])
    expect(named({ metaclass: 'UseCase' })).toEqual(["Use Case 'Loop' is its own ancestor: UML allows no cycle of generalizations"])
    expect(named({ metaclass: 'State' })).toEqual(["State 'Loop' is its own ancestor: UML allows no cycle of generalizations"])
    expect(named({ metaclass: 'CallBehaviorAction' })).toEqual(["Call Behavior Action 'Loop' is its own ancestor: UML allows no cycle of generalizations"])
  })

  it('finds a multiplicity that does not parse or makes no sense, on an attribute, a parameter or an end', () => {
    let ws = uml(emptyWorkspace(), 'Order', {
      metaclass: 'Class',
      attributes: [{ name: 'lines', multiplicity: '5..2' }, { name: 'notes', multiplicity: 'many' }, { name: 'total', multiplicity: '0..1' }],
      operations: [{ name: 'place', parameters: [{ name: 'items', multiplicity: '0' }, { name: 'when', multiplicity: '1' }] }],
    })
    ws = line(uml(ws, 'Line', CLASS), 'Order', 'Line', { metaclass: 'Association', source: { multiplicity: '1' }, target: { multiplicity: '3..*..4' } })
    expect(said(ws)).toEqual([
      "Attribute 'lines' of Class 'Order' has the multiplicity '5..2', which makes no sense: UML wants a lower bound no greater than the upper one",
      "Attribute 'notes' of Class 'Order' has the multiplicity 'many', which UML cannot read: it writes one as 1, *, 0..1 or 1..*",
      "Parameter 'items' of operation 'place' of Class 'Order' has the multiplicity '0', which makes no sense: UML wants an upper bound above 0",
      "The end at 'Line' of Association 'Order' to 'Line' has the multiplicity '3..*..4', which UML cannot read: it writes one as 1, *, 0..1 or 1..*",
    ])
    expect(spoken(ws)).toEqual(['uml.multiplicity Order', 'uml.multiplicity Order', 'uml.multiplicity Order', 'uml.multiplicity c1'])
    expect(said(setConnectionUml(ws, 'c1', { metaclass: 'Association', target: { multiplicity: '1..*' } }))).toHaveLength(3)
  })

  it('wants an abstract operation in an abstract class only', () => {
    const shape: UmlElement = { metaclass: 'Class', operations: [{ name: 'area', isAbstract: true }, { name: 'move' }] }
    expect(said(uml(emptyWorkspace(), 'Shape', shape))).toEqual([
      "Class 'Shape' is not abstract, yet has the abstract operation 'area': UML gives abstract operations to abstract classes only",
    ])
    expect(checkWorkspace(uml(emptyWorkspace(), 'Shape', shape))[0]).toMatchObject({ rule: 'uml.abstract-operation', severity: 'warning' })
    expect(said(uml(emptyWorkspace(), 'Shape', { ...shape, isAbstract: true }))).toEqual([])
    // An interface's operations are abstract by nature.
    expect(said(uml(emptyWorkspace(), 'Shape', { ...shape, metaclass: 'Interface' }))).toEqual([])
  })

  it('wants the attributes of an interface static or read-only', () => {
    const named: UmlElement = {
      metaclass: 'Interface',
      attributes: [{ name: 'name', type: 'String' }, { name: 'MAX', isStatic: true, isReadOnly: true }, { name: 'count', isStatic: true }, { name: 'id', isReadOnly: true }],
    }
    expect(said(uml(emptyWorkspace(), 'Named', named))).toEqual([
      "Interface 'Named' has the attribute 'name', neither static nor read-only: an interface keeps no state of its own, only constants",
    ])
    expect(checkWorkspace(uml(emptyWorkspace(), 'Named', named))[0]).toMatchObject({ rule: 'uml.interface-attribute', severity: 'warning' })
    // A class may.
    expect(said(uml(emptyWorkspace(), 'Named', { ...named, metaclass: 'Class' }))).toEqual([])
  })

  it('tells the features of a classifier apart by their names, an operation by its parameters too', () => {
    const order: UmlElement = {
      metaclass: 'Class',
      attributes: [{ name: 'id', type: 'UUID' }, { name: 'total' }, { name: 'id', type: 'String' }, { name: 'id' }],
      operations: [
        { name: 'place', parameters: [{ name: 'items', type: 'Item' }] },
        { name: 'place', parameters: [{ name: 'item', type: 'Item' }], returnType: 'Boolean' },
        // An overload: other parameters.
        { name: 'place', parameters: [{ name: 'items', type: 'Item' }, { name: 'when', type: 'Date' }] },
        { name: 'cancel' },
        // An attribute and an operation of one name are told apart by what they are.
        { name: 'total' },
      ],
    }
    expect(said(uml(emptyWorkspace(), 'Order', order))).toEqual([
      "Class 'Order' has 3 attributes named 'id': UML tells the attributes of a classifier apart by their names",
      "Class 'Order' has 2 operations 'place' with the same parameters: UML tells the operations of a classifier apart by their names and parameters",
    ])
    expect(spoken(uml(emptyWorkspace(), 'Order', order))).toEqual(['uml.duplicate-feature Order', 'uml.duplicate-feature Order'])
  })

  it('wants at most 1 at a composite end: a part belongs to one whole at a time', () => {
    let ws = uml(uml(emptyWorkspace(), 'Order', CLASS), 'Line', CLASS)
    ws = line(ws, 'Order', 'Line', { metaclass: 'Association', source: { aggregation: 'composite', multiplicity: '1..*' }, target: { multiplicity: '*' } })
    expect(said(ws)).toEqual([
      "The composite end at 'Order' of Association 'Order' to 'Line' has the multiplicity '1..*': a part belongs to one whole at a time, so UML wants at most 1 there",
    ])
    expect(checkWorkspace(ws)[0]).toMatchObject({ rule: 'uml.composite-multiplicity', severity: 'warning', element: { kind: 'connection', id: 'c1' } })
    const at = (source: UmlConnection['source']) => said(setConnectionUml(ws, 'c1', { metaclass: 'Association', source, target: { multiplicity: '*' } }))
    expect(at({ aggregation: 'composite', multiplicity: '0..1' })).toEqual([])
    expect(at({ aggregation: 'composite' })).toEqual([])
    expect(at({ aggregation: 'shared', multiplicity: '1..*' })).toEqual([])
    expect(at({ aggregation: 'composite', multiplicity: '2' })).toHaveLength(1)
  })

  // UML 3/15 (J104): a use case is a goal of its subject, the box it stands in; an actor takes part
  // in use cases through associations.
  it('wants a use case in its subject, and on a use case diagram inside the subject the view is of', () => {
    let ws = addObject(emptyWorkspace(), L, 'softwareSystem', 'Shop')
    ws = uml(ws, 'Pay', { metaclass: 'UseCase' })
    expect(said(ws)).toEqual(["Use Case 'Pay' stands in no box: UML draws a use case inside its subject, the system it is a goal of"])
    expect(checkWorkspace(ws).find((hint) => hint.ruleSet === 'uml')).toMatchObject({ rule: 'uml.use-case-subject', severity: 'info', element: { kind: 'object', id: 'Pay' } })
    // Inside "Shop", its subject: nothing to say, on the view inside "Shop" or on any other.
    ws = ensureViewInside(ws, 'Shop')
    ws = addObject(ws, 'inside-Shop', 'box', 'Order', { uml: { metaclass: 'UseCase' } })
    expect(ws.model.objects.find((o) => o.id === 'Order')?.parent).toBe('Shop')
    expect(spoken(ws)).toEqual(['uml.use-case-subject Pay'])
    // Drawn on a use case diagram of another subject, it stands outside its own: said on that view.
    ws = addObject(ws, L, 'softwareSystem', 'Warehouse')
    const other = { id: 'stock', name: 'Stock', scope: 'Warehouse', notation: 'umlUseCase' as const, positions: { Order: { x: 0, y: 0 } }, connections: [] }
    const outside = { ...ws, views: [...ws.views, other] }
    expect(checkWorkspace(outside).filter((hint) => hint.rule === 'uml.use-case-subject' && hint.element.id === 'Order')).toEqual([{
      ruleSet: 'uml',
      rule: 'uml.use-case-subject',
      severity: 'warning',
      element: { kind: 'object', id: 'Order' },
      view: 'stock',
      message: "Use Case 'Order' stands on 'Warehouse: Stock' outside its subject 'Shop': UML draws a use case inside the subject it is a goal of",
    }])
    // A view in no use case notation draws what it likes.
    expect(spoken({ ...ws, views: [...ws.views, { ...other, notation: undefined }] })).toEqual(['uml.use-case-subject Pay'])
  })

  it('wants an actor associated with a use case, itself or through the actor it specializes', () => {
    let ws = uml(uml(emptyWorkspace(), 'Clerk', { metaclass: 'Actor' }, 'person'), 'Pay', { metaclass: 'UseCase' })
    ws = uml(ws, 'Till', CLASS)
    // A person with no UML data is C4's: UML says nothing of it.
    ws = addObject(ws, L, 'person', 'Visitor')
    const actors = (w: Workspace) => checkWorkspace(w).filter((hint) => hint.rule === 'uml.actor-association')
    expect(actors(ws)).toEqual([{
      ruleSet: 'uml',
      rule: 'uml.actor-association',
      severity: 'info',
      element: { kind: 'object', id: 'Clerk' },
      message: "Actor 'Clerk' has no association with a use case: UML's actor takes part in the use cases of its subject through associations",
    }])
    // An association with what is no use case does not count; one with a use case, either way round, does.
    expect(actors(line(ws, 'Clerk', 'Till', { metaclass: 'Association' }))).toHaveLength(1)
    expect(actors(line(ws, 'Clerk', 'Pay', { metaclass: 'Dependency' }))).toHaveLength(1)
    expect(actors(line(ws, 'Pay', 'Clerk', { metaclass: 'Association' }))).toEqual([])
    // An actor that specializes one with an association takes part as it does.
    ws = line(uml(ws, 'Manager', { metaclass: 'Actor' }, 'person'), 'Clerk', 'Pay', { metaclass: 'Association' })
    expect(actors(line(ws, 'Manager', 'Clerk', GENERALIZATION))).toEqual([])
    expect(actors(ws).map((hint) => hint.element.id)).toEqual(['Manager'])
  })

  it('can be ignored per rule and element, and switched off, as any rule set', () => {
    const cycle = line(people(), 'Party', 'Customer', GENERALIZATION)
    const [party] = checkWorkspace(cycle)
    expect(hintKey(party!)).toBe('uml.generalization-cycle:object:Party')
    expect(spoken(applyEvent(cycle, { type: 'hintIgnored', hint: hintKey(party!) }))).toEqual(['uml.generalization-cycle Customer'])
    expect(checkWorkspace(applyEvent(cycle, { type: 'hintsSwitched', ruleSet: 'uml', on: false }))).toEqual([])
  })
})

/** What one of UML's rules says, one line each. */
const ruled = (ws: Workspace, rule: string) => checkWorkspace(ws).filter((hint) => hint.rule === rule).map((hint) => hint.message)
/** The workspace with a box's UML data replaced, as its form would leave it. */
const setObjectUml = (ws: Workspace, id: string, element: UmlElement): Workspace => ({ ...ws, model: { ...ws.model, objects: ws.model.objects.map((o) => (o.id === id ? { ...o, uml: element } : o)) } })

// #42: the hints the slices UML 3/15, 8/15, 9/15 and 14/15 left for later.
describe('the hints of a use case diagram: who is associated with whom, what an include and an extend join', () => {
  /** The actors "Clerk" and "Manager" on the Overview; "Shop" with the use cases "Pay" and "Ship" in it. */
  function shop(): Workspace {
    let ws = uml(uml(emptyWorkspace(), 'Clerk', { metaclass: 'Actor' }, 'person'), 'Manager', { metaclass: 'Actor' }, 'person')
    ws = ensureViewInside(addObject(ws, L, 'softwareSystem', 'Shop'), 'Shop')
    for (const name of ['Pay', 'Ship']) ws = addObject(ws, 'inside-Shop', 'box', name, { uml: { metaclass: 'UseCase' } })
    return ws
  }
  const inShop = (ws: Workspace, from: string, to: string, element: UmlConnection) => connect(ws, 'inside-Shop', from, to, undefined, element)

  it('wants an actor associated with use cases, components and classes only: never with another actor', () => {
    let ws = line(shop(), 'Clerk', 'Manager', { metaclass: 'Association' })
    expect(checkWorkspace(ws).filter((hint) => hint.rule === 'uml.actor-association-end')).toEqual([{
      ruleSet: 'uml',
      rule: 'uml.actor-association-end',
      severity: 'warning',
      element: { kind: 'connection', id: 'c1' },
      message: "Association 'Clerk' to 'Manager' joins Actor 'Clerk' to Actor 'Manager': UML associates an actor with use cases, components and classes only",
    }])
    // An interface is none of them, either way round.
    ws = line(uml(ws, 'IPay', { metaclass: 'Interface' }), 'IPay', 'Clerk', { metaclass: 'Association' })
    expect(ruled(ws, 'uml.actor-association-end')).toEqual([
      "Association 'Clerk' to 'Manager' joins Actor 'Clerk' to Actor 'Manager': UML associates an actor with use cases, components and classes only",
      "Association 'IPay' to 'Clerk' joins Interface 'IPay' to Actor 'Clerk': UML associates an actor with use cases, components and classes only",
    ])
    // A use case, a class, a component, a node (a kind of class): nothing to say.
    let fine = uml(uml(uml(uml(shop(), 'Browse', { metaclass: 'UseCase' }), 'Till', CLASS), 'Ledger', { metaclass: 'Component' }), 'Kiosk', { metaclass: 'Node' }, 'deploymentNode')
    for (const to of ['Browse', 'Till', 'Ledger', 'Kiosk']) fine = connect(fine, L, 'Clerk', to, undefined, { metaclass: 'Association' })
    expect(fine.model.connections).toHaveLength(4)
    expect(ruled(fine, 'uml.actor-association-end')).toEqual([])
    // A generalization between actors is the class diagram's, no association.
    expect(ruled(line(shop(), 'Manager', 'Clerk', GENERALIZATION), 'uml.actor-association-end')).toEqual([])
    // Made an include, the line is no association: this rule is quiet, the include's speaks.
    expect(ruled(setConnectionUml(ws, 'c1', { metaclass: 'Dependency' }), 'uml.actor-association-end')).toHaveLength(1)
  })

  it('wants no association between two use cases of one subject', () => {
    const ws = inShop(shop(), 'Pay', 'Ship', { metaclass: 'Association' })
    expect(checkWorkspace(ws).filter((hint) => hint.rule === 'uml.use-case-association')).toEqual([{
      ruleSet: 'uml',
      rule: 'uml.use-case-association',
      severity: 'warning',
      element: { kind: 'connection', id: 'c1' },
      message: "Association 'Pay' to 'Ship' joins two use cases of the subject 'Shop': UML associates no use cases of one subject; an include or an extend joins them",
    }])
    // An include between them is what UML has for it.
    expect(ruled(inShop(shop(), 'Pay', 'Ship', { metaclass: 'Include' }), 'uml.use-case-association')).toEqual([])
    // Two use cases of two subjects, or of none, are not of one subject.
    let apart = addObject(shop(), L, 'softwareSystem', 'Warehouse')
    apart = addObject(ensureViewInside(apart, 'Warehouse'), 'inside-Warehouse', 'box', 'Stock', { uml: { metaclass: 'UseCase' } })
    apart = { ...apart, views: apart.views.map((v) => (v.id === L ? { ...v, positions: { ...v.positions, Pay: { x: 0, y: 400 }, Stock: { x: 300, y: 400 } } } : v)) }
    expect(ruled(line(apart, 'Pay', 'Stock', { metaclass: 'Association' }), 'uml.use-case-association')).toEqual([])
    const loose = uml(uml(emptyWorkspace(), 'Browse', { metaclass: 'UseCase' }), 'Search', { metaclass: 'UseCase' })
    expect(ruled(line(loose, 'Browse', 'Search', { metaclass: 'Association' }), 'uml.use-case-association')).toEqual([])
  })

  it('wants an include and an extend between two use cases', () => {
    let ws = shop()
    ws = { ...ws, views: ws.views.map((v) => (v.id === L ? { ...v, positions: { ...v.positions, Pay: { x: 0, y: 400 } } } : v)) }
    ws = line(ws, 'Clerk', 'Pay', { metaclass: 'Include' })
    expect(checkWorkspace(ws).filter((hint) => hint.rule === 'uml.include-extend')).toEqual([{
      ruleSet: 'uml',
      rule: 'uml.include-extend',
      severity: 'warning',
      element: { kind: 'connection', id: 'c1' },
      message: "Include 'Clerk' to 'Pay' joins Actor 'Clerk', which is no use case: UML's include joins two use cases",
    }])
    ws = line(uml(ws, 'Till', CLASS), 'Till', 'Clerk', { metaclass: 'Extend', extensionPoint: 'Later' })
    expect(ruled(ws, 'uml.include-extend')).toEqual([
      "Include 'Clerk' to 'Pay' joins Actor 'Clerk', which is no use case: UML's include joins two use cases",
      "Extend 'Till' to 'Clerk' joins Class 'Till' and Actor 'Clerk', which are no use cases: UML's extend joins two use cases",
    ])
    // Between two use cases: nothing to say.
    expect(ruled(inShop(inShop(shop(), 'Pay', 'Ship', { metaclass: 'Include' }), 'Ship', 'Pay', { metaclass: 'Extend' }), 'uml.include-extend')).toEqual([])
  })
})

describe('the hints of a composite structure: ports, the interfaces they name, connectors', () => {
  /** The components "Checkout" and "Orders", a port each: "out" requires IOrders, "api" provides it. */
  function wired(): Workspace {
    let ws = uml(uml(emptyWorkspace(), 'Checkout', { metaclass: 'Component' }), 'Orders', { metaclass: 'Component' })
    ws = { ...ws, views: ws.views.map((v) => (v.id === L ? { ...v, positions: { ...v.positions, Orders: { x: 600, y: 0 } } } : v)) }
    ws = addPort(ws, L, 'Checkout', 'out', { required: ['IOrders'] })
    return addPort(ws, L, 'Orders', 'api', { provided: ['IOrders'] })
  }
  const portOf = (ws: Workspace, name: string) => ws.model.objects.find((o) => o.name === name)!.id

  it('has nothing to say about ports of components that provide and require interfaces, joined by an assembly', () => {
    let ws = uml(wired(), 'IOrders', { metaclass: 'Interface' })
    ws = line(ws, portOf(ws, 'out'), portOf(ws, 'api'), { metaclass: 'Connector', kind: 'assembly' })
    expect(ws.model.connections).toHaveLength(1)
    expect(said(ws)).toEqual([])
  })

  it('wants a port on a class, a component or a node, or drawn on a part', () => {
    let ws = uml(uml(emptyWorkspace(), 'IOrders', { metaclass: 'Interface' }), 'Clerk', { metaclass: 'Actor' }, 'person')
    ws = addPort(addPort(ws, L, 'IOrders', 'p1'), L, 'Clerk', 'p2')
    expect(checkWorkspace(ws).filter((hint) => hint.rule === 'uml.port-owner')).toEqual([
      {
        ruleSet: 'uml',
        rule: 'uml.port-owner',
        severity: 'warning',
        element: { kind: 'object', id: portOf(ws, 'p1') },
        message: "Port 'p1' is on Interface 'IOrders': UML gives ports to classes, components and nodes, and shows them on parts",
      },
      {
        ruleSet: 'uml',
        rule: 'uml.port-owner',
        severity: 'warning',
        element: { kind: 'object', id: portOf(ws, 'p2') },
        message: "Port 'p2' is on Actor 'Clerk': UML gives ports to classes, components and nodes, and shows them on parts",
      },
    ])
    // A port standing in no box: something missing.
    const loose = uml(emptyWorkspace(), 'free', { metaclass: 'Port' })
    expect(checkWorkspace(loose).filter((hint) => hint.rule === 'uml.port-owner')).toEqual([{
      ruleSet: 'uml',
      rule: 'uml.port-owner',
      severity: 'info',
      element: { kind: 'object', id: 'free' },
      message: "Port 'free' stands in no box: UML gives a port to the class, component or node it belongs to",
    }])
    // On a class, a node, a part: fine. On a box with no UML data, C4's: UML says nothing.
    let fine = uml(uml(emptyWorkspace(), 'Engine', CLASS), 'Server', { metaclass: 'Node' }, 'deploymentNode')
    fine = uml(fine, 'wheel', { metaclass: 'Property', type: 'Wheel' })
    fine = addObject(fine, L, 'container', 'API')
    for (const owner of ['Engine', 'Server', 'wheel', 'API']) fine = addPort(fine, L, owner, `${owner}-port`)
    expect(fine.model.objects.filter((o) => o.uml?.metaclass === 'Port')).toHaveLength(4)
    expect(ruled(fine, 'uml.port-owner')).toEqual([])
  })

  it('wants the interfaces a box provides and requires to be interfaces, when a box of that name is something else', () => {
    let ws = uml(wired(), 'Billing', { metaclass: 'Component', provided: ['Orders'], required: ['IOrders'] })
    ws = setObjectUml(ws, portOf(ws, 'api'), { metaclass: 'Port', provided: ['IOrders', 'Billing'] })
    expect(checkWorkspace(ws).filter((hint) => hint.rule === 'uml.provided-interface')).toEqual([
      {
        ruleSet: 'uml',
        rule: 'uml.provided-interface',
        severity: 'warning',
        element: { kind: 'object', id: portOf(ws, 'api') },
        message: "Port 'api' provides 'Billing', which is Component 'Billing', no interface: UML provides and requires interfaces only",
      },
      {
        ruleSet: 'uml',
        rule: 'uml.provided-interface',
        severity: 'warning',
        element: { kind: 'object', id: 'Billing' },
        message: "Component 'Billing' provides 'Orders', which is Component 'Orders', no interface: UML provides and requires interfaces only",
      },
    ])
    // A name no box has is an interface by its name alone; an interface of that name beside the component settles it.
    expect(ruled(wired(), 'uml.provided-interface')).toEqual([])
    const required = uml(emptyWorkspace(), 'Till', { metaclass: 'Class', required: ['Ledger'] })
    expect(ruled(uml(required, 'Ledger', CLASS), 'uml.provided-interface')).toEqual([
      "Class 'Till' requires 'Ledger', which is Class 'Ledger', no interface: UML provides and requires interfaces only",
    ])
    expect(ruled(uml(uml(required, 'Ledger', CLASS), 'Ledger', { metaclass: 'Interface' }), 'uml.provided-interface')).toEqual([])
  })

  it('wants a connector between parts and ports, or the classes and components that stand for them', () => {
    let ws = uml(wired(), 'Clerk', { metaclass: 'Actor' }, 'person')
    ws = line(ws, portOf(ws, 'out'), 'Clerk', { metaclass: 'Connector' })
    ws = line(uml(ws, 'Pay', { metaclass: 'UseCase' }), 'Pay', 'Clerk', { metaclass: 'Connector' })
    expect(checkWorkspace(ws).filter((hint) => hint.rule === 'uml.connector-end')).toEqual([
      {
        ruleSet: 'uml',
        rule: 'uml.connector-end',
        severity: 'warning',
        element: { kind: 'connection', id: 'c1' },
        message: "Connector 'out' to 'Clerk' ends at Actor 'Clerk', which is no part or port: UML's connector joins parts and ports, or the components that stand for them",
      },
      {
        ruleSet: 'uml',
        rule: 'uml.connector-end',
        severity: 'warning',
        element: { kind: 'connection', id: 'c2' },
        message: "Connector 'Pay' to 'Clerk' ends at Use Case 'Pay' and Actor 'Clerk', which are no parts or ports: UML's connector joins parts and ports, or the components that stand for them",
      },
    ])
    // Two components wired directly, as UML's component diagram draws them: nothing to say.
    expect(ruled(line(wired(), 'Checkout', 'Orders', { metaclass: 'Connector', kind: 'assembly' }), 'uml.connector-end')).toEqual([])
  })

  it('wants an assembly to join an interface required to the same interface provided', () => {
    let ws = wired()
    ws = setObjectUml(ws, portOf(ws, 'api'), { metaclass: 'Port', provided: ['IPayments', 'IRefunds'] })
    ws = line(ws, portOf(ws, 'out'), portOf(ws, 'api'), { metaclass: 'Connector', kind: 'assembly' })
    expect(checkWorkspace(ws).filter((hint) => hint.rule === 'uml.assembly-interfaces')).toEqual([{
      ruleSet: 'uml',
      rule: 'uml.assembly-interfaces',
      severity: 'warning',
      element: { kind: 'connection', id: 'c1' },
      message: "Connector 'out' to 'api' is an assembly of 'out', which requires 'IOrders', and 'api', which provides 'IPayments' and 'IRefunds': UML's assembly joins an interface required to the same interface provided",
    }])
    // One in common is enough; with none said on either end, nothing is known.
    expect(ruled(setObjectUml(ws, portOf(ws, 'api'), { metaclass: 'Port', provided: ['IPayments', 'IOrders'] }), 'uml.assembly-interfaces')).toEqual([])
    expect(ruled(setObjectUml(ws, portOf(ws, 'api'), { metaclass: 'Port' }), 'uml.assembly-interfaces')).toEqual([])
    // A delegation or a plain connector is no assembly.
    expect(ruled(setConnectionUml(ws, 'c1', { metaclass: 'Connector' }), 'uml.assembly-interfaces')).toEqual([])
  })

  it('wants a delegation to cross a border: from a port of a box to a part or port inside it', () => {
    let ws = wired()
    ws = line(ws, portOf(ws, 'out'), portOf(ws, 'api'), { metaclass: 'Connector', kind: 'delegation' })
    expect(checkWorkspace(ws).filter((hint) => hint.rule === 'uml.delegation-border')).toEqual([{
      ruleSet: 'uml',
      rule: 'uml.delegation-border',
      severity: 'warning',
      element: { kind: 'connection', id: 'c1' },
      message: "Connector 'out' to 'api' is a delegation that crosses no border: UML's delegation joins a port of a box to a part or port inside that box",
    }])
    // Inside "Checkout": a part, and a port of that part. A delegation from Checkout's port to
    // either crosses its border, either way round.
    let inside = ensureViewInside(wired(), 'Checkout')
    inside = addObject(inside, 'inside-Checkout', 'box', 'cart', { uml: { metaclass: 'Property', type: 'Cart' } })
    inside = addPort(inside, 'inside-Checkout', 'cart', 'items')
    const [out, items] = [portOf(inside, 'out'), portOf(inside, 'items')]
    const delegation: UmlConnection = { metaclass: 'Connector', kind: 'delegation' }
    const both = { ...inside, model: { ...inside.model, connections: [
      { id: 'd1', from: out, to: 'cart', uml: delegation },
      { id: 'd2', from: items, to: out, uml: delegation },
    ] } }
    expect(ruled(both, 'uml.delegation-border')).toEqual([])
  })
})

describe('the hints of an object diagram: objects of a classifier, their slots, their links; a device', () => {
  /** The class "Order" (total: Integer, paid: Boolean), "Customer" (name: String) and "Vip", a Customer; "places" from Customer to Order. */
  function shop(): Workspace {
    let ws = uml(emptyWorkspace(), 'Order', { metaclass: 'Class', attributes: [{ name: 'total', type: 'Integer' }, { name: 'paid', type: 'Boolean' }] })
    ws = uml(uml(ws, 'Customer', { metaclass: 'Class', attributes: [{ name: 'name', type: 'String' }] }), 'Vip', CLASS)
    ws = line(ws, 'Vip', 'Customer', GENERALIZATION)
    return line(ws, 'Customer', 'Order', { metaclass: 'Association' }, 'places')
  }
  const object = (ws: Workspace, name: string, classifier?: string, slots?: { feature: string; value?: string }[]) =>
    uml(ws, name, { metaclass: 'InstanceSpecification', ...(classifier !== undefined && { classifier }), ...(slots && { slots }) })

  it('has nothing to say about objects of the classes there are, their slots filled, joined by a link of an association between their classes', () => {
    let ws = object(shop(), 'order1', 'Order', [{ feature: 'total', value: '42' }, { feature: 'paid', value: 'true' }])
    // Of a class that specializes the association's end: a Vip is a Customer.
    ws = object(ws, 'ann', 'Vip', [{ feature: 'name', value: '"Ann"' }])
    ws = line(ws, 'ann', 'order1', { metaclass: 'Link', association: 'places' })
    // An object of no classifier is UML's too (its classifier is 0..*), and a node's instance.
    ws = uml(object(ws, 'thing'), 'Server', { metaclass: 'Node' }, 'deploymentNode')
    ws = object(ws, 'server1', 'Server')
    expect(said(ws)).toEqual([])
  })

  it('wants an object of a classifier of the workspace', () => {
    let ws = object(shop(), 'bob', 'Person')
    expect(checkWorkspace(ws).filter((hint) => hint.rule === 'uml.instance-classifier')).toEqual([{
      ruleSet: 'uml',
      rule: 'uml.instance-classifier',
      severity: 'info',
      element: { kind: 'object', id: 'bob' },
      message: "Object 'bob' is of 'Person', which the workspace has no classifier of: UML's object is an instance of a classifier",
    }])
    ws = object(uml(ws, 'Sales', { metaclass: 'Package' }), 'sales1', 'Sales')
    expect(checkWorkspace(ws).filter((hint) => hint.rule === 'uml.instance-classifier').map((hint) => [hint.severity, hint.message])).toEqual([
      ['info', "Object 'bob' is of 'Person', which the workspace has no classifier of: UML's object is an instance of a classifier"],
      ['warning', "Object 'sales1' is of 'Sales', which is Package 'Sales', no classifier: UML's object is an instance of a classifier"],
    ])
  })

  it('wants a slot for an attribute of the classifier or one it specializes, once each, with a value of its type', () => {
    const ws = object(shop(), 'order1', 'Order', [
      { feature: 'total', value: '4.5' },
      { feature: 'colour', value: '"red"' },
      { feature: 'paid', value: 'yes' },
      { feature: 'paid', value: 'true' },
      { feature: 'total' },
    ])
    expect(checkWorkspace(ws).filter((hint) => hint.rule === 'uml.slot-feature')).toEqual([
      {
        ruleSet: 'uml',
        rule: 'uml.slot-feature',
        severity: 'warning',
        element: { kind: 'object', id: 'order1' },
        message: "Object 'order1' has a slot 'colour', which Class 'Order' has no attribute of: UML fills a slot for an attribute of the object's classifier",
      },
      {
        ruleSet: 'uml',
        rule: 'uml.slot-feature',
        severity: 'warning',
        element: { kind: 'object', id: 'order1' },
        message: "Object 'order1' has 2 slots 'total': UML fills an attribute in one slot",
      },
      {
        ruleSet: 'uml',
        rule: 'uml.slot-feature',
        severity: 'warning',
        element: { kind: 'object', id: 'order1' },
        message: "Object 'order1' has 2 slots 'paid': UML fills an attribute in one slot",
      },
    ])
    expect(checkWorkspace(ws).filter((hint) => hint.rule === 'uml.slot-value').map((hint) => [hint.severity, hint.message])).toEqual([
      ['warning', "Object 'order1' has 'total = 4.5', which is no Integer, the type of 'total': UML wants a value of the attribute's type"],
      ['warning', "Object 'order1' has 'paid = yes', which is no Boolean, the type of 'paid': UML wants a value of the attribute's type"],
    ])
    // An attribute of a class it specializes is its own; a class it does not know says nothing of slots.
    expect(ruled(object(shop(), 'ann', 'Vip', [{ feature: 'name', value: 'Ann' }]), 'uml.slot-feature')).toEqual([])
    expect(ruled(object(shop(), 'bob', 'Person', [{ feature: 'age', value: 'x' }]), 'uml.slot-feature')).toEqual([])
    expect(ruled(object(shop(), 'bob', 'Person', [{ feature: 'age', value: 'x' }]), 'uml.slot-value')).toEqual([])
    // `null` is a value of any type.
    expect(ruled(object(shop(), 'order2', 'Order', [{ feature: 'total', value: 'null' }]), 'uml.slot-value')).toEqual([])
  })

  it('wants a link between objects, of an association that joins their classes', () => {
    let ws = object(object(object(shop(), 'order1', 'Order'), 'ann', 'Customer'), 'order2', 'Order')
    ws = line(ws, 'ann', 'order1', { metaclass: 'Link' })
    ws = line(ws, 'ann', 'order2', { metaclass: 'Link', association: 'owns' })
    ws = line(ws, 'order1', 'order2', { metaclass: 'Link', association: 'places' })
    ws = line(ws, 'order1', 'Customer', { metaclass: 'Link', association: 'places' })
    expect(checkWorkspace(ws).filter((hint) => hint.rule === 'uml.link-association').map((hint) => [hint.severity, hint.element.id, hint.message])).toEqual([
      ['info', 'c3', "Link 'ann' to 'order1' names no association: UML's link is an instance of an association"],
      ['warning', 'c4', "Link 'ann' to 'order2' is of 'owns', which the workspace has no association of: UML's link is an instance of an association"],
      ['warning', 'c5', "Link 'order1' to 'order2' is of 'places', which does not join 'Order' and 'Order', the classes of its objects: UML's link joins objects of the classes its association joins"],
    ])
    expect(checkWorkspace(ws).filter((hint) => hint.rule === 'uml.link-end')).toEqual([{
      ruleSet: 'uml',
      rule: 'uml.link-end',
      severity: 'warning',
      element: { kind: 'connection', id: 'c6' },
      message: "Link 'order1' to 'Customer' ends at Class 'Customer', which is no object: UML's link joins objects",
    }])
  })

  it('wants «device» on a node only: a device is a node of hardware', () => {
    let ws = uml(emptyWorkspace(), 'Phone', { metaclass: 'Node', stereotypes: ['device'] }, 'deploymentNode')
    expect(said(ws)).toEqual([])
    ws = uml(ws, 'JVM', { metaclass: 'ExecutionEnvironment', stereotypes: ['device'] }, 'deploymentNode')
    ws = uml(ws, 'Sensor', { metaclass: 'Class', stereotypes: ['device'] })
    expect(checkWorkspace(ws).filter((hint) => hint.rule === 'uml.device')).toEqual([
      {
        ruleSet: 'uml',
        rule: 'uml.device',
        severity: 'warning',
        element: { kind: 'object', id: 'JVM' },
        message: "Execution Environment 'JVM' has «device»: UML's device is a node of hardware, so «device» goes on a node only",
      },
      {
        ruleSet: 'uml',
        rule: 'uml.device',
        severity: 'warning',
        element: { kind: 'object', id: 'Sensor' },
        message: "Class 'Sensor' has «device»: UML's device is a node of hardware, so «device» goes on a node only",
      },
    ])
    // A stereotype «device» of the workspace's own profile is that profile's to judge.
    const own = uml(uml(emptyWorkspace(), 'device', { metaclass: 'Stereotype' }), 'Sensor', { metaclass: 'Class', stereotypes: ['device'] })
    expect(ruled(own, 'uml.device')).toEqual([])
  })
})

describe('the hints of an interaction overview: what its nodes stand for, how flows go through control nodes', () => {
  /** An interaction "Refund" with its sequence diagram, and an overview beside it. */
  function process(): { ws: Workspace; refund: string; view: string } {
    let ws = applyEvent(emptyWorkspace(), { type: 'interactionAdded', view: L, name: 'Refund', lifelines: [] })
    const refund = ws.views.at(-1)!.interaction!
    ws = applyEvent(ws, { type: 'viewAdded', view: L, name: 'Order process', copy: false })
    const view = ws.views.at(-1)!.id
    return { ws: applyEvent(ws, { type: 'viewNotationSet', view, notation: 'umlInteractionOverview' }), refund, view }
  }
  const node = (ws: Workspace, view: string, name: string, element: UmlElement) => applyEvent(ws, { type: 'objectAdded', view, kind: 'box', name, details: { uml: element } })
  const flow = (ws: Workspace, view: string, from: string, to: string, guard?: string) =>
    applyEvent(ws, { type: 'connected', view, from, to, uml: { metaclass: 'ControlFlow', ...(guard !== undefined && { guard }) } })

  it('wants a node to stand for an interaction there is', () => {
    const { ws: start, refund, view } = process()
    let ws = node(start, view, 'Refunding', { metaclass: 'InteractionUse', interaction: refund })
    expect(said(ws)).toEqual([])
    ws = node(node(ws, view, 'Checkout', { metaclass: 'InteractionUse' }), view, 'Gone', { metaclass: 'Interaction', interaction: 'nowhere' })
    expect(checkWorkspace(ws).filter((hint) => hint.rule === 'uml.interaction-node')).toEqual([
      {
        ruleSet: 'uml',
        rule: 'uml.interaction-node',
        severity: 'info',
        element: { kind: 'object', id: 'Checkout' },
        message: "Interaction Use 'Checkout' names no interaction yet: UML's node of an interaction overview stands for an interaction; opening it makes one",
      },
      {
        ruleSet: 'uml',
        rule: 'uml.interaction-node',
        severity: 'warning',
        element: { kind: 'object', id: 'Gone' },
        message: "Inline Interaction 'Gone' names an interaction the workspace does not have: UML's node of an interaction overview stands for an interaction; opening it makes a new one",
      },
    ])
  })

  it('wants flows into an initial node and out of a final node never, one flow into a fork and one out of a join or a merge', () => {
    const { ws: start, refund, view } = process()
    let ws = start
    for (const [name, metaclass] of [['Start', 'InitialNode'], ['Split', 'ForkNode'], ['Both', 'JoinNode'], ['Settled', 'MergeNode'], ['Done', 'ActivityFinalNode'], ['Stop', 'FlowFinalNode']] as const) ws = node(ws, view, name, { metaclass })
    ws = node(node(ws, view, 'A', { metaclass: 'InteractionUse', interaction: refund }), view, 'B', { metaclass: 'InteractionUse', interaction: refund })
    // Well formed: Start → Split → A, B → Both → Settled → Done.
    for (const [from, to] of [['Start', 'Split'], ['Split', 'A'], ['Split', 'B'], ['A', 'Both'], ['B', 'Both'], ['Both', 'Settled'], ['Settled', 'Done']]) ws = flow(ws, view, from!, to!)
    expect(said(ws)).toEqual([])
    // Then: into the start, out of the end and the flow final, two into the fork, two out of the join and the merge.
    for (const [from, to] of [['A', 'Start'], ['Done', 'A'], ['Stop', 'B'], ['B', 'Split'], ['Both', 'B'], ['Settled', 'A']]) ws = flow(ws, view, from!, to!)
    expect(checkWorkspace(ws).filter((hint) => hint.rule === 'uml.control-node-flows').map((hint) => [hint.severity, hint.element.id, hint.message])).toEqual([
      ['warning', 'Start', "Initial Node 'Start' has a flow coming in: UML's initial node starts flows and takes none"],
      ['warning', 'Split', "Fork Node 'Split' has 2 flows coming in: UML's fork takes one flow in and splits it; a join or a merge takes several"],
      ['warning', 'Both', "Join Node 'Both' has 2 flows going out: UML's join gives one flow out; a fork splits it"],
      ['warning', 'Settled', "Merge Node 'Settled' has 2 flows going out: UML's merge gives one flow out; a decision chooses between several"],
      ['warning', 'Done', "Activity Final Node 'Done' has a flow going out: UML's final node ends flows and starts none"],
      ['warning', 'Stop', "Flow Final Node 'Stop' has a flow going out: UML's final node ends flows and starts none"],
    ])
  })

  it('wants the flows out of a decision guarded, at most one without a guard', () => {
    const { ws: start, refund, view } = process()
    let ws = node(start, view, 'Paid', { metaclass: 'DecisionNode' })
    for (const name of ['A', 'B', 'C']) ws = node(ws, view, name, { metaclass: 'InteractionUse', interaction: refund })
    ws = flow(flow(ws, view, 'Paid', 'A'), view, 'Paid', 'B')
    expect(checkWorkspace(ws).filter((hint) => hint.rule === 'uml.decision-guards')).toEqual([{
      ruleSet: 'uml',
      rule: 'uml.decision-guards',
      severity: 'info',
      element: { kind: 'object', id: 'Paid' },
      message: "Decision Node 'Paid' has 2 flows going out without a guard: UML then takes any of them; give each a guard, one of them else",
    }])
    // One guarded, one not: the one without is taken when the guard fails. Guarded all: nothing to say.
    const one = flow(flow(node(start, view, 'Paid', { metaclass: 'DecisionNode' }), view, 'Paid', 'Paid', 'paid'), view, 'Paid', 'Paid')
    expect(ruled(one, 'uml.decision-guards')).toEqual([])
    ws = applyEvent(ws, { type: 'connectionTyped', connection: 'c1', uml: { metaclass: 'ControlFlow', guard: 'paid' } })
    ws = flow(ws, view, 'Paid', 'C', 'else')
    expect(ruled(ws, 'uml.decision-guards')).toEqual([])
  })
})
