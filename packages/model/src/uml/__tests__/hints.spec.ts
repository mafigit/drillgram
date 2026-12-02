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
  ruleSetsOf,
  setConnectionUml,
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
    // A C4 container that is a UML class too: both rule sets speak, each of its own.
    const both = uml(emptyWorkspace(), 'Order', { metaclass: 'Class', attributes: [{ name: 'id' }, { name: 'id' }] }, 'container')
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
