import { describe, expect, it } from 'vitest'
import fc from 'fast-check'
import {
  CONNECTION_PARTS,
  ROOT_VIEW_ID,
  addObject,
  applyEvent,
  callableOperations,
  classifierAttributes,
  connect,
  emptyWorkspace,
  instanceSpecifications,
  instanceTitle,
  isClassifier,
  parseSlot,
  parseWorkspace,
  printSlot,
  serializeWorkspace,
  setViewNotation,
  slotValue,
  tidyUmlConnection,
  tidyUmlElement,
  umlConnectionProblem,
  umlElementProblem,
  umlLineKeyword,
  validateWorkspace,
} from '../../index'
import type { Workspace, WorkspaceEvent } from '../../index'

// UML 9/15 (J110): the object diagram on the box model. An object is a box with the metaclass
// InstanceSpecification: the name of its class (`classifier`) and its slots, each the name of an
// attribute of that class and its value as written. A link is a connection with the metaclass
// Link, typed by the association it is an instance of, by that association's name. These are
// what OCL's invariants are checked against (UML 10/15): `instanceSpecifications` gives each
// object with its class and the values of its slots, read as their attributes' types.

/** A customer who places orders, a special customer; an order of a customer, and a link between them. */
function orders(): Workspace {
  let ws = setViewNotation(emptyWorkspace(), ROOT_VIEW_ID, 'umlObject')
  ws = addObject(ws, ROOT_VIEW_ID, 'box', 'Party', { uml: { metaclass: 'Class', attributes: [{ name: 'name', type: 'String' }] } })
  ws = addObject(ws, ROOT_VIEW_ID, 'box', 'Customer', { uml: { metaclass: 'Class', attributes: [{ name: 'age', type: 'Integer' }, { name: 'vip', type: 'Boolean' }] } })
  ws = addObject(ws, ROOT_VIEW_ID, 'box', 'Order', { uml: { metaclass: 'Class', attributes: [{ name: 'total', type: 'Real' }, { name: 'lines', type: 'Integer', multiplicity: '*' }] } })
  ws = connect(ws, ROOT_VIEW_ID, 'Customer', 'Party', undefined, { metaclass: 'Generalization' })
  ws = connect(ws, ROOT_VIEW_ID, 'Customer', 'Order', 'places', { metaclass: 'Association', target: { role: 'orders', multiplicity: '*' } })
  ws = addObject(ws, ROOT_VIEW_ID, 'box', 'ann', {
    uml: { metaclass: 'InstanceSpecification', classifier: 'Customer', slots: [{ feature: 'name', value: '"Ann"' }, { feature: 'age', value: '-1' }, { feature: 'vip', value: 'true' }] },
  })
  ws = addObject(ws, ROOT_VIEW_ID, 'box', 'order1', { uml: { metaclass: 'InstanceSpecification', classifier: 'Order', slots: [{ feature: 'total', value: '42.5' }, { feature: 'lines' }] } })
  ws = connect(ws, ROOT_VIEW_ID, 'ann', 'order1', undefined, { metaclass: 'Link', association: 'places', target: { role: 'orders' } })
  return ws
}

describe('an object: an instance specification of a class, with its slots (J110)', () => {
  it('takes an object and a link as well-formed UML, the slots of an object only on an object', () => {
    expect(isClassifier('InstanceSpecification')).toBe(false)
    expect(umlElementProblem({ metaclass: 'InstanceSpecification', classifier: 'Order', slots: [{ feature: 'total', value: '42' }, { feature: 'lines' }] })).toBeUndefined()
    expect(umlElementProblem({ metaclass: 'InstanceSpecification', classifier: '' })).toBe('it is an instance of an empty classifier')
    expect(umlElementProblem({ metaclass: 'InstanceSpecification', slots: [{ value: '42' }] })).toBe('a slot has no feature')
    expect(umlElementProblem({ metaclass: 'InstanceSpecification', slots: [{ feature: 'total', value: 42 }] })).toBe('the slot total has a value that is no text')
    expect(umlElementProblem({ metaclass: 'InstanceSpecification', slots: 'total = 42' })).toBe('its slots are no list')
    expect(umlElementProblem({ metaclass: 'Class', classifier: 'Order' })).toBe('only an instance specification has a classifier or slots')
    expect(umlElementProblem({ metaclass: 'Class', slots: [] })).toBe('only an instance specification has a classifier or slots')
    expect(umlConnectionProblem({ metaclass: 'Link', association: 'places', source: { role: 'customer' } })).toBeUndefined()
    expect(umlConnectionProblem({ metaclass: 'Link', association: ' ' })).toBe('its association is empty')
    expect(CONNECTION_PARTS.Link).toEqual(['source', 'target', 'association'])
  })

  it('keeps the class and the slots of an object as written, trimmed, and drops them from what is no object', () => {
    expect(tidyUmlElement({ metaclass: 'InstanceSpecification', classifier: ' Order ', slots: [{ feature: ' total ', value: ' 42 ' }, { feature: '', value: '1' }, { feature: 'note', value: '' }, 'x'] })).toEqual({
      metaclass: 'InstanceSpecification',
      classifier: 'Order',
      slots: [{ feature: 'total', value: '42' }, { feature: 'note' }],
    })
    expect(tidyUmlElement({ metaclass: 'Class', classifier: 'Order', slots: [{ feature: 'total', value: '1' }] })).toEqual({ metaclass: 'Class' })
    expect(tidyUmlConnection({ metaclass: 'Link', association: ' places ', guard: 'x' })).toEqual({ metaclass: 'Link', association: 'places' })
    expect(tidyUmlConnection({ metaclass: 'Association', association: 'places' })).toEqual({ metaclass: 'Association' })
  })

  it('reads and writes a slot as UML writes it: total = 42', () => {
    expect(parseSlot('total = 42')).toEqual({ feature: 'total', value: '42' })
    expect(parseSlot(' name="Ann = Bob" ')).toEqual({ feature: 'name', value: '"Ann = Bob"' })
    expect(parseSlot('lines')).toEqual({ feature: 'lines' })
    expect(parseSlot('lines = ')).toEqual({ feature: 'lines' })
    expect(parseSlot(' = 42')).toBeUndefined()
    expect(printSlot({ feature: 'total', value: '42' })).toBe('total = 42')
    expect(printSlot({ feature: 'lines' })).toBe('lines')
    fc.assert(
      fc.property(fc.stringMatching(/^[A-Za-z_][A-Za-z0-9_]{0,8}$/), fc.option(fc.stringMatching(/^[^\s=][^\r\n]{0,10}[^\s]$|^[^\s=]$/), { nil: undefined }), (feature, value) => {
        const slot = value === undefined ? { feature } : { feature, value }
        expect(parseSlot(printSlot(slot))).toEqual(slot)
      }),
    )
  })

  it('titles an object `name : Class`, as UML underlines it', () => {
    expect(instanceTitle({ name: 'order1', uml: { metaclass: 'InstanceSpecification', classifier: 'Order' } })).toBe('order1 : Order')
    expect(instanceTitle({ name: 'order1', uml: { metaclass: 'InstanceSpecification' } })).toBe('order1')
    expect(instanceTitle({ name: 'Order', uml: { metaclass: 'Class' } })).toBe('Order')
  })

  it('reads a value as the type of its attribute: numbers, truth, text, null; else as written', () => {
    expect(slotValue('42', 'Integer')).toBe(42)
    expect(slotValue('-1', 'Integer')).toBe(-1)
    expect(slotValue('4.5', 'Integer')).toBeUndefined()
    expect(slotValue('4.5', 'Real')).toBe(4.5)
    expect(slotValue('-2e3', 'Real')).toBe(-2000)
    expect(slotValue('*', 'UnlimitedNatural')).toBe(Infinity)
    expect(slotValue('-1', 'UnlimitedNatural')).toBeUndefined()
    expect(slotValue('true', 'Boolean')).toBe(true)
    expect(slotValue('yes', 'Boolean')).toBeUndefined()
    expect(slotValue('"Ann"', 'String')).toBe('Ann')
    expect(slotValue("'Ann'", 'String')).toBe('Ann')
    expect(slotValue('Ann', 'String')).toBe('Ann')
    expect(slotValue('null', 'Integer')).toBeNull()
    // A type that is no primitive one (a class, an enumeration): its value as written.
    expect(slotValue('RED', 'Colour')).toBe('RED')
    expect(slotValue('42', undefined)).toBe('42')
    expect(slotValue(undefined, 'Integer')).toBeUndefined()
  })

  it('gives each attribute of a class, its own first, then those it inherits', () => {
    const ws = orders()
    expect(classifierAttributes(ws.model, 'Customer').map((attribute) => attribute.name)).toEqual(['age', 'vip', 'name'])
    // A cycle of generalizations is a hint, not a loop.
    const cycle = connect(ws, ROOT_VIEW_ID, 'Party', 'Customer', undefined, { metaclass: 'Generalization' })
    expect(classifierAttributes(cycle.model, 'Party').map((attribute) => attribute.name)).toEqual(['name', 'age', 'vip'])
  })

  it("says which operations a message to a lifeline calls: an object's are its class's, a class's its own, each with those inherited", () => {
    let ws = orders()
    const withOperations = (ws: Workspace, id: string, operations: string[]) => {
      const box = ws.model.objects.find((o) => o.id === id)!
      return applyEvent(ws, { type: 'objectEdited', object: id, name: box.name, details: { uml: { ...box.uml!, operations: operations.map((name) => ({ name })) } } })
    }
    ws = withOperations(ws, 'Party', ['rename', 'greet'])
    ws = withOperations(ws, 'Customer', ['upgrade', 'greet'])
    // Its class's own first, then what it inherits, nearest first, each name once.
    expect(callableOperations(ws.model, 'ann')).toEqual(['upgrade', 'greet', 'rename'])
    expect(callableOperations(ws.model, 'Customer')).toEqual(['upgrade', 'greet', 'rename'])
    expect(callableOperations(ws.model, 'Party')).toEqual(['rename', 'greet'])
    // None for an object of a class with none, of a class that is not there or of no class, a box of no UML, no box.
    expect(callableOperations(ws.model, 'order1')).toEqual([])
    ws = addObject(ws, ROOT_VIEW_ID, 'box', 'ghost', { uml: { metaclass: 'InstanceSpecification', classifier: 'Nothing' } })
    ws = addObject(ws, ROOT_VIEW_ID, 'box', 'anon', { uml: { metaclass: 'InstanceSpecification' } })
    ws = addObject(ws, ROOT_VIEW_ID, 'person', 'Clerk')
    for (const id of ['ghost', 'anon', 'Clerk', 'missing']) expect(callableOperations(ws.model, id)).toEqual([])
    // A cycle of generalizations is a hint, not a loop.
    const cycle = connect(ws, ROOT_VIEW_ID, 'Party', 'Customer', undefined, { metaclass: 'Generalization' })
    expect(callableOperations(cycle.model, 'Party')).toEqual(['rename', 'greet', 'upgrade'])
  })

  it('gives each object its class and the values of its slots, typed as their attributes are: what OCL is checked against', () => {
    expect(instanceSpecifications(orders().model)).toEqual([
      {
        id: 'ann',
        name: 'ann',
        classifier: 'Customer',
        classifierId: 'Customer',
        slots: [
          { feature: 'name', type: 'String', text: '"Ann"', value: 'Ann' },
          { feature: 'age', type: 'Integer', text: '-1', value: -1 },
          { feature: 'vip', type: 'Boolean', text: 'true', value: true },
        ],
        links: [{ id: 'c3', association: 'places', associationId: 'c2', to: 'order1', role: 'orders' }],
      },
      {
        id: 'order1',
        name: 'order1',
        classifier: 'Order',
        classifierId: 'Order',
        slots: [
          { feature: 'total', type: 'Real', text: '42.5', value: 42.5 },
          { feature: 'lines', type: 'Integer', multiplicity: '*' },
        ],
        links: [{ id: 'c3', association: 'places', associationId: 'c2', to: 'ann' }],
      },
    ])
    // A class that is not there, a slot of no attribute: kept, without a type.
    let ws = addObject(orders(), ROOT_VIEW_ID, 'box', 'ghost', { uml: { metaclass: 'InstanceSpecification', classifier: 'Nothing', slots: [{ feature: 'x', value: '1' }] } })
    ws = addObject(ws, ROOT_VIEW_ID, 'box', 'bob', { uml: { metaclass: 'InstanceSpecification', classifier: 'Customer', slots: [{ feature: 'height', value: '2' }] } })
    const [ghost, bob] = instanceSpecifications(ws.model).slice(2)
    expect(ghost).toEqual({ id: 'ghost', name: 'ghost', classifier: 'Nothing', slots: [{ feature: 'x', text: '1', value: '1' }], links: [] })
    expect(bob!.slots).toEqual([{ feature: 'height', text: '2', value: '2' }])
  })

  it('says the association of a link on its line', () => {
    expect(umlLineKeyword({ metaclass: 'Link', association: 'places' })).toBe('places')
    expect(umlLineKeyword({ metaclass: 'Link' })).toBeUndefined()
  })

  it('keeps an object diagram over a save and a load, and valid after any edit of an object', () => {
    const ws = orders()
    expect(parseWorkspace(serializeWorkspace(ws))).toEqual(ws)
    const slot = fc.record({ feature: fc.string({ maxLength: 6 }), value: fc.option(fc.string({ maxLength: 6 }), { nil: undefined }) })
    const edit = fc.tuple(fc.constantFrom('ann', 'order1', 'Order'), fc.option(fc.string({ maxLength: 6 })), fc.array(slot, { maxLength: 3 })).map(
      ([object, classifier, slots]) =>
        (ws: Workspace) => {
          const box = ws.model.objects.find((o) => o.id === object)!
          return { type: 'objectEdited', object, name: box.name, details: { uml: tidyUmlElement({ metaclass: 'InstanceSpecification', classifier, slots }) } } as WorkspaceEvent
        },
    )
    fc.assert(
      fc.property(fc.array(edit, { maxLength: 8 }), (edits) => {
        let edited = orders()
        for (const make of edits) edited = applyEvent(edited, make(edited))
        expect(() => validateWorkspace(edited)).not.toThrow()
      }),
    )
  })
})
