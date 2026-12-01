import { describe, expect, it } from 'vitest'
import fc from 'fast-check'
import {
  ROOT_VIEW_ID,
  addObject,
  addView,
  applyEvent,
  connect,
  copyObject,
  describeEvent,
  diagramOfView,
  editObject,
  emptyWorkspace,
  importDiagram,
  mermaidClassFormat,
  parseWorkspace,
  serializeWorkspace,
  setConnectionUml,
  setViewNotation,
  validateWorkspace,
} from '../../index'
import type { UmlElement, Workspace, WorkspaceEvent } from '../../index'

const ORDER: UmlElement = { metaclass: 'Class', attributes: [{ name: 'id', type: 'UUID', visibility: 'private' }], operations: [{ name: 'place', returnType: 'Boolean' }] }

/** Customer, Party and Order on the Overview: Customer is a Party and places Orders. */
function shop(): Workspace {
  let ws = addObject(emptyWorkspace(), ROOT_VIEW_ID, 'box', 'Party', { uml: { metaclass: 'Class', isAbstract: true } })
  ws = addObject(ws, ROOT_VIEW_ID, 'box', 'Customer', { uml: { metaclass: 'Class' } })
  // Kind and metaclass are independent: a C4 container is a UML class too.
  ws = addObject(ws, ROOT_VIEW_ID, 'container', 'Order', { technology: 'Go', uml: ORDER })
  ws = connect(ws, ROOT_VIEW_ID, 'Customer', 'Party', undefined, { metaclass: 'Generalization' })
  ws = connect(ws, ROOT_VIEW_ID, 'Customer', 'Order', 'places', { metaclass: 'Association', target: { multiplicity: '1..*' } })
  return ws
}

describe('the UML layer on the box model', () => {
  it('keeps UML data on boxes and connections, tidied, and the workspace stays valid', () => {
    const ws = shop()
    expect(() => validateWorkspace(ws)).not.toThrow()
    expect(ws.model.objects.find((o) => o.id === 'Order')).toMatchObject({ kind: 'container', technology: 'Go', uml: ORDER })
    expect(ws.model.connections.map((c) => c.uml)).toEqual([{ metaclass: 'Generalization' }, { metaclass: 'Association', target: { multiplicity: '1..*' } }])
    expect(parseWorkspace(serializeWorkspace(ws))).toEqual(ws)
  })

  it('adds a box without UML data where it is none', () => {
    const ws = addObject(emptyWorkspace(), ROOT_VIEW_ID, 'box', 'Thing', { uml: { metaclass: 'Klass' } as unknown as UmlElement })
    expect(ws.model.objects[0]).not.toHaveProperty('uml')
  })

  it('changes UML data in the form: said, the new; null, none any more; not said, as it was', () => {
    const ws = shop()
    const changed = editObject(ws, 'Customer', 'Customer', { uml: { metaclass: 'Class', attributes: [{ name: 'email', type: 'String' }] } })
    expect(changed.model.objects.find((o) => o.id === 'Customer')?.uml).toEqual({ metaclass: 'Class', attributes: [{ name: 'email', type: 'String' }] })
    expect(editObject(changed, 'Customer', 'Client').model.objects.find((o) => o.id === 'Customer')?.uml).toEqual({ metaclass: 'Class', attributes: [{ name: 'email', type: 'String' }] })
    expect(editObject(ws, 'Order', 'Order', { uml: null }).model.objects.find((o) => o.id === 'Order')).not.toHaveProperty('uml')
    // The same again is no change.
    expect(editObject(ws, 'Order', 'Order', { uml: structuredClone(ORDER) })).toBe(ws)
  })

  it('upgrades a piece of code to a UML class, which stays code (J46)', () => {
    let ws = addObject(emptyWorkspace(), ROOT_VIEW_ID, 'code', 'Invoice', { technology: 'Go struct' })
    ws = editObject(ws, 'Invoice', 'Invoice', { uml: { metaclass: 'Class', attributes: [{ name: 'number', type: 'String' }] } })
    expect(ws.model.objects[0]).toMatchObject({ kind: 'code', technology: 'Go struct', uml: { metaclass: 'Class' } })
    expect(() => validateWorkspace(ws)).not.toThrow()
  })

  it('copies a box with its own UML data', () => {
    const ws = copyObject(shop(), ROOT_VIEW_ID, 'Order')
    const copy = ws.model.objects.at(-1)!
    expect(copy.uml).toEqual(ORDER)
    expect(copy.uml).not.toBe(ws.model.objects.find((o) => o.id === 'Order')!.uml)
  })

  it('types a connection, changes its ends, and takes the type off', () => {
    const ws = shop()
    const aggregated = setConnectionUml(ws, 'c2', { metaclass: 'Association', source: { multiplicity: '1', aggregation: 'shared' }, target: { multiplicity: '1..*', role: 'orders' } })
    expect(aggregated.model.connections[1]).toEqual({
      id: 'c2', from: 'Customer', to: 'Order', label: 'places',
      uml: { metaclass: 'Association', source: { multiplicity: '1', aggregation: 'shared' }, target: { multiplicity: '1..*', role: 'orders' } },
    })
    expect(setConnectionUml(ws, 'c2', { metaclass: 'Association', target: { multiplicity: '1..*' } })).toBe(ws)
    expect(setConnectionUml(ws, 'c1', undefined).model.connections[0]).toEqual({ id: 'c1', from: 'Customer', to: 'Party' })
    expect(setConnectionUml(ws, 'nothing', { metaclass: 'Dependency' })).toBe(ws)
  })

  it('gives a view a notation, which a copy of the view keeps, and takes it off', () => {
    const ws = setViewNotation(shop(), ROOT_VIEW_ID, 'umlClass')
    expect(ws.views[0]!.notation).toBe('umlClass')
    expect(setViewNotation(ws, ROOT_VIEW_ID, 'umlClass')).toBe(ws)
    expect(addView(ws, ROOT_VIEW_ID, 'Copy', true).views.at(-1)!.notation).toBe('umlClass')
    expect(addView(ws, ROOT_VIEW_ID, 'Empty', false).views.at(-1)).not.toHaveProperty('notation')
    expect(setViewNotation(ws, ROOT_VIEW_ID, undefined).views[0]).not.toHaveProperty('notation')
  })

  it('checks only that the data is well formed, never UML\'s rules', () => {
    const ws = shop()
    // A cycle of generalizations is a matter for the hints.
    const cycle = connect(ws, ROOT_VIEW_ID, 'Party', 'Customer', undefined, { metaclass: 'Generalization' })
    expect(() => validateWorkspace(cycle)).not.toThrow()
    const bad = (change: (w: Workspace) => void) => {
      const copy = structuredClone(ws)
      change(copy)
      return () => validateWorkspace(copy)
    }
    expect(bad((w) => (w.model.objects[0]!.uml = { metaclass: 'Klass' } as unknown as UmlElement))).toThrow(/Party: it has an unknown UML metaclass: Klass \(UML\)/)
    expect(bad((w) => (w.model.objects[2]!.uml!.attributes![0]!.name = ''))).toThrow(/Order: an attribute has no name/)
    expect(bad((w) => (w.model.connections[1]!.uml!.target = { aggregation: 'full' as 'shared' }))).toThrow(/Connection c2: its target end has an unknown aggregation/)
    expect(bad((w) => (w.views[0]!.notation = 'umlKlass' as 'umlClass'))).toThrow(/unknown notation/)
  })

  it('writes what a view shows with its UML data and notation, as Mermaid writes a class diagram', () => {
    const ws = setViewNotation(shop(), ROOT_VIEW_ID, 'umlClass')
    const diagram = diagramOfView(ws, ROOT_VIEW_ID)
    expect(diagram.notation).toBe('umlClass')
    expect(diagram.elements.find((e) => e.id === 'Order')?.uml).toEqual(ORDER)
    expect(diagram.relationships).toEqual([
      { from: 'Customer', to: 'Party', uml: { metaclass: 'Generalization' } },
      { from: 'Customer', to: 'Order', label: 'places', uml: { metaclass: 'Association', target: { multiplicity: '1..*' } } },
    ])
    expect(mermaidClassFormat.serialize(diagram)).toContain('Customer -- "1..*" Order : places')
  })

  it('brings a class diagram onto a view: its boxes and connections with their UML data, and the view takes its notation', () => {
    const text = mermaidClassFormat.serialize(diagramOfView(setViewNotation(shop(), ROOT_VIEW_ID, 'umlClass'), ROOT_VIEW_ID))
    const ws = addView(shop(), ROOT_VIEW_ID, 'Read back', false)
    const viewId = ws.views.at(-1)!.id
    const read = importDiagram(ws, viewId, mermaidClassFormat.parse(text))
    expect(() => validateWorkspace(read)).not.toThrow()
    const added = read.model.objects.slice(ws.model.objects.length)
    expect(added.map((o) => [o.name, o.uml?.metaclass, o.uml?.isAbstract])).toEqual([['Party', 'Class', true], ['Customer', 'Class', undefined], ['Order', 'Class', undefined]])
    expect(added[2]!.uml).toEqual(ORDER)
    expect(read.model.connections.slice(2).map((c) => c.uml)).toEqual([{ metaclass: 'Generalization' }, { metaclass: 'Association', target: { multiplicity: '1..*' } }])
    expect(read.views.at(-1)!.notation).toBe('umlClass')
  })

  it('changes as events, said in words, one change each', () => {
    const ws = shop()
    const typed: WorkspaceEvent = { type: 'connectionTyped', connection: 'c2', uml: { metaclass: 'Association', source: { aggregation: 'composite' } } }
    const once = applyEvent(ws, typed)
    expect(applyEvent(once, typed)).toBe(once)
    expect(describeEvent(ws, typed)).toBe('Changed the ends of "Customer" to "Order"')
    expect(describeEvent(ws, { type: 'connectionTyped', connection: 'c1', uml: { metaclass: 'Realization' } })).toBe('Made "Customer" to "Party" a UML realization')
    expect(describeEvent(ws, { type: 'connectionTyped', connection: 'c1' })).toBe('Made "Customer" to "Party" no UML relationship')
    const notation: WorkspaceEvent = { type: 'viewNotationSet', view: ROOT_VIEW_ID, notation: 'umlClass' }
    expect(applyEvent(ws, notation).views[0]!.notation).toBe('umlClass')
    expect(describeEvent(ws, notation)).toBe('Drew "Overview" as a UML class diagram')
    const drawn = applyEvent(ws, { type: 'connected', view: ROOT_VIEW_ID, from: 'Order', to: 'Party', uml: { metaclass: 'Dependency' } })
    expect(drawn.model.connections.at(-1)).toMatchObject({ from: 'Order', to: 'Party', uml: { metaclass: 'Dependency' } })
  })

  // Validity: whatever the editor and an agent give, any sequence of these changes leaves a
  // workspace that `validateWorkspace` accepts.
  it('stays valid after any sequence of UML changes (property)', () => {
    const anything = fc.oneof(fc.string({ maxLength: 4 }), fc.constant(''), fc.constant('  '), fc.constant(null), fc.integer(), fc.boolean())
    const feature = fc.record({ name: anything, type: anything, visibility: anything, multiplicity: anything, isStatic: anything, parameters: fc.array(fc.record({ name: anything, direction: anything })), returnType: anything })
    const uml = fc.record({
      metaclass: fc.constantFrom('Class', 'Interface', 'Enumeration', 'DataType', 'Klass'),
      isAbstract: anything,
      visibility: anything,
      stereotypes: fc.array(anything, { maxLength: 2 }),
      attributes: fc.array(feature, { maxLength: 2 }),
      operations: fc.array(feature, { maxLength: 2 }),
      literals: fc.array(anything, { maxLength: 2 }),
    })
    const end = fc.record({ multiplicity: anything, role: anything, navigable: anything, aggregation: fc.constantFrom('shared', 'composite', 'none', undefined) })
    const connectionUml = fc.record({ metaclass: fc.constantFrom('Association', 'Generalization', 'Realization', 'Dependency', 'Uses'), source: end, target: end })
    const box = fc.constantFrom('Party', 'Customer', 'Order')
    const event: fc.Arbitrary<WorkspaceEvent> = fc.oneof(
      fc.record({ object: box, uml: fc.option(uml, { nil: undefined }) }).map(({ object, uml }) => ({ type: 'objectEdited' as const, object, name: object, details: { uml: (uml ?? null) as UmlElement | null } })),
      fc.record({ from: box, to: box, uml: connectionUml }).map(({ from, to, uml }) => ({ type: 'connected' as const, view: ROOT_VIEW_ID, from, to, uml: uml as never })),
      fc.record({ connection: fc.constantFrom('c1', 'c2', 'c3'), uml: fc.option(connectionUml, { nil: undefined }) }).map(({ connection, uml }) => ({ type: 'connectionTyped' as const, connection, uml: uml as never })),
      fc.option(fc.constant('umlClass' as const), { nil: undefined }).map((notation) => ({ type: 'viewNotationSet' as const, view: ROOT_VIEW_ID, notation })),
    )
    fc.assert(
      fc.property(fc.array(event, { maxLength: 8 }), (events) => {
        const ws = events.reduce(applyEvent, shop())
        expect(() => validateWorkspace(ws)).not.toThrow()
        expect(parseWorkspace(serializeWorkspace(ws))).toEqual(ws)
      }),
    )
  })
})
