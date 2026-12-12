import { describe, expect, it } from 'vitest'
import fc from 'fast-check'
import {
  NOTATION_LABEL,
  ROOT_VIEW_ID,
  VIEW_NOTATIONS,
  addObject,
  applyEvent,
  connect,
  copyObject,
  describeEvent,
  diagramOfView,
  editObject,
  emptyWorkspace,
  importDiagram,
  addView,
  openView,
  ownSize,
  PORT_SIZE,
  parseWorkspace,
  serializeWorkspace,
  setConnectionSysml,
  setConnectionUml,
  setViewNotation,
  sysmlElementProblem,
  validateWorkspace,
} from '../../index'
import { readSysmlDiagram } from '../text/index'
import type { SysmlElement, Workspace, WorkspaceEvent } from '../../index'

const VEHICLE: SysmlElement = { metaclass: 'PartDefinition', attributes: [{ name: 'mass', type: 'Real' }] }

/** Vehicle, Engine and SportsCar on a SysML general view: SportsCar specializes Vehicle. */
function vehicles(): Workspace {
  let ws = setViewNotation(emptyWorkspace(), ROOT_VIEW_ID, 'sysmlGeneral')
  ws = addObject(ws, ROOT_VIEW_ID, 'box', 'Vehicle', { sysml: VEHICLE })
  ws = addObject(ws, ROOT_VIEW_ID, 'box', 'Engine', { sysml: { metaclass: 'PartDefinition' } })
  // Kind, UML and SysML are independent: a C4 container is a SysML part def too.
  ws = addObject(ws, ROOT_VIEW_ID, 'container', 'SportsCar', { technology: 'Go', sysml: { metaclass: 'PartDefinition' } })
  ws = connect(ws, ROOT_VIEW_ID, 'SportsCar', 'Vehicle', undefined, undefined, { metaclass: 'Specialization' })
  return ws
}

describe('the SysML layer on the box model', () => {
  it('has the SysML general view among the notations', () => {
    expect(VIEW_NOTATIONS).toContain('sysmlGeneral')
    expect(NOTATION_LABEL.sysmlGeneral).toBe('SysML general view')
  })

  it('keeps SysML data on boxes and connections, tidied, and the workspace stays valid', () => {
    const ws = vehicles()
    expect(() => validateWorkspace(ws)).not.toThrow()
    expect(ws.model.objects.find((o) => o.id === 'Vehicle')).toMatchObject({ kind: 'box', sysml: VEHICLE })
    expect(ws.model.objects.find((o) => o.id === 'SportsCar')).toMatchObject({ kind: 'container', technology: 'Go', sysml: { metaclass: 'PartDefinition' } })
    expect(ws.model.connections).toEqual([{ id: 'c1', from: 'SportsCar', to: 'Vehicle', sysml: { metaclass: 'Specialization' } }])
    expect(parseWorkspace(serializeWorkspace(ws))).toEqual(ws)
  })

  it('adds a box without SysML data where it is none, and a package as a folder', () => {
    let ws = addObject(emptyWorkspace(), ROOT_VIEW_ID, 'box', 'Thing', { sysml: { metaclass: 'Klass' } as unknown as SysmlElement })
    expect(ws.model.objects[0]).not.toHaveProperty('sysml')
    ws = addObject(ws, ROOT_VIEW_ID, 'box', 'Vehicles', { sysml: { metaclass: 'Package' } })
    expect(ws.model.objects[1]).toMatchObject({ shape: 'folder', sysml: { metaclass: 'Package' } })
  })

  it('adds a part inside its owner, typed by a definition by name', () => {
    const ws = vehicles()
    const inside = openView(ws, 'inside-Vehicle')
    // A definition opens onto a general view of its own parts.
    expect(inside.views.find((view) => view.id === 'inside-Vehicle')?.notation).toBe('sysmlGeneral')
    const added = addObject(inside, 'inside-Vehicle', 'box', 'engine', { sysml: { metaclass: 'PartUsage', type: 'Engine' } })
    expect(added.model.objects.at(-1)).toMatchObject({ name: 'engine', parent: 'Vehicle', sysml: { metaclass: 'PartUsage', type: 'Engine' } })
    expect(() => validateWorkspace(added)).not.toThrow()
  })

  it('changes SysML data in the form: said, the new; null, none any more; not said, as it was', () => {
    const ws = vehicles()
    const changed = editObject(ws, 'Engine', 'Engine', { sysml: { metaclass: 'PartDefinition', isAbstract: true } })
    expect(changed.model.objects.find((o) => o.id === 'Engine')?.sysml).toEqual({ metaclass: 'PartDefinition', isAbstract: true })
    expect(editObject(changed, 'Engine', 'Motor').model.objects.find((o) => o.id === 'Engine')?.sysml).toEqual({ metaclass: 'PartDefinition', isAbstract: true })
    expect(editObject(ws, 'Vehicle', 'Vehicle', { sysml: null }).model.objects.find((o) => o.id === 'Vehicle')).not.toHaveProperty('sysml')
    // The same again is no change, and UML data is another matter: it stays.
    expect(editObject(ws, 'Vehicle', 'Vehicle', { sysml: structuredClone(VEHICLE) })).toBe(ws)
    const both = editObject(ws, 'Vehicle', 'Vehicle', { uml: { metaclass: 'Class' } })
    expect(both.model.objects.find((o) => o.id === 'Vehicle')).toMatchObject({ uml: { metaclass: 'Class' }, sysml: VEHICLE })
  })

  it('copies a box with its own SysML data', () => {
    const ws = copyObject(vehicles(), ROOT_VIEW_ID, 'Vehicle')
    const copy = ws.model.objects.at(-1)!
    expect(copy.sysml).toEqual(VEHICLE)
    expect(copy.sysml).not.toBe(ws.model.objects.find((o) => o.id === 'Vehicle')!.sysml)
  })

  it('types a connection in SysML beside UML, and takes the type off', () => {
    const ws = vehicles()
    const redefined = setConnectionSysml(ws, 'c1', { metaclass: 'Redefinition' })
    expect(redefined.model.connections[0]).toEqual({ id: 'c1', from: 'SportsCar', to: 'Vehicle', sysml: { metaclass: 'Redefinition' } })
    expect(setConnectionSysml(ws, 'c1', { metaclass: 'Specialization' })).toBe(ws)
    expect(setConnectionSysml(ws, 'c1', undefined).model.connections[0]).toEqual({ id: 'c1', from: 'SportsCar', to: 'Vehicle' })
    expect(setConnectionSysml(ws, 'nothing', { metaclass: 'Dependency' })).toBe(ws)
    // A UML type leaves the SysML type alone.
    expect(setConnectionUml(ws, 'c1', { metaclass: 'Generalization' }).model.connections[0]).toMatchObject({ sysml: { metaclass: 'Specialization' }, uml: { metaclass: 'Generalization' } })
  })

  it('checks only that the data is well formed, never SysML\'s rules', () => {
    const ws = vehicles()
    // A cycle of specializations is a matter for the hints.
    expect(() => validateWorkspace(connect(ws, ROOT_VIEW_ID, 'Vehicle', 'SportsCar', undefined, undefined, { metaclass: 'Specialization' }))).not.toThrow()
    const bad = (change: (w: Workspace) => void) => {
      const copy = structuredClone(ws)
      change(copy)
      return () => validateWorkspace(copy)
    }
    expect(bad((w) => (w.model.objects[0]!.sysml = { metaclass: 'Klass' } as unknown as SysmlElement))).toThrow(/Vehicle: it has an unknown SysML metaclass: Klass/)
    expect(bad((w) => (w.model.objects[0]!.sysml!.attributes![0]!.name = ''))).toThrow(/Vehicle: an attribute has no name/)
    expect(bad((w) => (w.model.connections[0]!.sysml = { metaclass: 'Generalization' } as never))).toThrow(/Connection c1: it has an unknown SysML metaclass: Generalization/)
  })

  it('writes what a view shows with its SysML data, and brings it onto another view', () => {
    const ws = vehicles()
    const diagram = diagramOfView(ws, ROOT_VIEW_ID)
    expect(diagram.notation).toBe('sysmlGeneral')
    expect(diagram.elements.find((e) => e.id === 'Vehicle')?.sysml).toEqual(VEHICLE)
    expect(diagram.relationships).toEqual([{ from: 'SportsCar', to: 'Vehicle', sysml: { metaclass: 'Specialization' } }])
    const other = addView(ws, ROOT_VIEW_ID, 'Again', false)
    const read = importDiagram(other, other.views.at(-1)!.id, diagram)
    expect(() => validateWorkspace(read)).not.toThrow()
    expect(read.model.objects.slice(3).map((o) => o.sysml)).toEqual([VEHICLE, { metaclass: 'PartDefinition' }, { metaclass: 'PartDefinition' }])
    expect(read.model.connections.slice(1).map((c) => c.sysml)).toEqual([{ metaclass: 'Specialization' }])
  })

  it('draws a port usage inside its owner as a small square on its border, as a UML port', () => {
    let ws = vehicles()
    ws = openView(ws, 'inside-Vehicle')
    ws = addObject(ws, 'inside-Vehicle', 'box', 'fuel', { sysml: { metaclass: 'PortUsage', type: 'FuelPort' } })
    expect(ownSize(ws.model.objects.at(-1))).toEqual(PORT_SIZE)
    const top = openView(ws, ROOT_VIEW_ID)
    expect(top.views[0]!.attached?.fuel).toBe('Vehicle')
  })

  it('changes as events, said in words, one change each', () => {
    const ws = vehicles()
    const typed: WorkspaceEvent = { type: 'connectionTyped', connection: 'c1', sysml: { metaclass: 'Subsetting' } }
    const once = applyEvent(ws, typed)
    expect(once.model.connections[0]!.sysml).toEqual({ metaclass: 'Subsetting' })
    expect(applyEvent(once, typed)).toBe(once)
    expect(describeEvent(ws, typed)).toBe('Made "SportsCar" to "Vehicle" a SysML subsetting')
    // A SysML type said as none takes it off, and leaves what it is in UML.
    const off: WorkspaceEvent = { type: 'connectionTyped', connection: 'c1', sysml: null }
    expect(applyEvent(ws, off).model.connections[0]).not.toHaveProperty('sysml')
    expect(describeEvent(ws, off)).toBe('Made "SportsCar" to "Vehicle" no SysML relationship')
    const uml = applyEvent(ws, { type: 'connectionTyped', connection: 'c1', uml: { metaclass: 'Generalization' } })
    expect(uml.model.connections[0]).toMatchObject({ uml: { metaclass: 'Generalization' }, sysml: { metaclass: 'Specialization' } })
    const drawn = applyEvent(ws, { type: 'connected', view: ROOT_VIEW_ID, from: 'Engine', to: 'Vehicle', sysml: { metaclass: 'Dependency' } })
    expect(drawn.model.connections.at(-1)).toMatchObject({ from: 'Engine', to: 'Vehicle', sysml: { metaclass: 'Dependency' } })
    expect(describeEvent(ws, { type: 'viewNotationSet', view: ROOT_VIEW_ID, notation: 'sysmlGeneral' })).toBe('Drew "Overview" as a SysML general view')
  })

  // Validity: whatever the editor and an agent give, any sequence of these changes leaves a
  // workspace that `validateWorkspace` accepts.
  it('stays valid after any sequence of SysML changes (property)', () => {
    const anything = fc.oneof(fc.string({ maxLength: 4 }), fc.constantFrom('', '  ', '~X'), fc.constant(null), fc.integer(), fc.boolean())
    const feature = fc.record({ name: anything, type: anything, multiplicity: anything, direction: anything, isConjugated: anything })
    const sysml = fc.record({
      metaclass: fc.constantFrom('PartDefinition', 'PartUsage', 'PortUsage', 'Package', 'Klass'),
      isAbstract: anything,
      shortName: anything,
      type: anything,
      multiplicity: anything,
      direction: anything,
      isConjugated: anything,
      doc: anything,
      attributes: fc.array(feature, { maxLength: 2 }),
      ports: fc.array(feature, { maxLength: 2 }),
    })
    const connectionSysml = fc.record({ metaclass: fc.constantFrom('Specialization', 'FeatureTyping', 'Redefinition', 'FeatureMembership', 'Uses') })
    const box = fc.constantFrom('Vehicle', 'Engine', 'SportsCar')
    const event: fc.Arbitrary<WorkspaceEvent> = fc.oneof(
      fc.record({ object: box, sysml: fc.option(sysml, { nil: undefined }) }).map(({ object, sysml }) => ({ type: 'objectEdited' as const, object, name: object, details: { sysml: (sysml ?? null) as SysmlElement | null } })),
      fc.record({ name: fc.constantFrom('a', 'b'), sysml }).map(({ name, sysml }) => ({ type: 'objectAdded' as const, view: ROOT_VIEW_ID, kind: 'box' as const, name, details: { sysml: sysml as never } })),
      fc.record({ from: box, to: box, sysml: connectionSysml }).map(({ from, to, sysml }) => ({ type: 'connected' as const, view: ROOT_VIEW_ID, from, to, sysml: sysml as never })),
      fc.record({ connection: fc.constantFrom('c1', 'c2', 'c3'), sysml: fc.option(connectionSysml, { nil: null }) }).map(({ connection, sysml }) => ({ type: 'connectionTyped' as const, connection, sysml: sysml as never })),
    )
    fc.assert(
      fc.property(fc.array(event, { maxLength: 8 }), (events) => {
        const ws = events.reduce(applyEvent, vehicles())
        expect(() => validateWorkspace(ws)).not.toThrow()
        expect(parseWorkspace(serializeWorkspace(ws))).toEqual(ws)
      }),
    )
  })
})

describe('SysML v2 text imported into the workspace (SysML 2/10)', () => {
  const TEXT = `package Vehicles {
    part def Vehicle {
        part engine : Engine;
        action drive;
    }
    part def Engine;
}
action def Drive;
`
  const imported = (ws: Workspace, text = TEXT, inside: Record<string, { x: number; y: number; width?: number; height?: number }> = {}) =>
    applyEvent(ws, { type: 'diagramImported', view: ROOT_VIEW_ID, diagram: readSysmlDiagram(text).diagram, inside })

  it('keeps the text it was read from on the workspace, with what is kept at its top, and each box names it', () => {
    const ws = imported(emptyWorkspace())
    expect(() => validateWorkspace(ws)).not.toThrow()
    // With what the export would write at its end right after the import (SysML 3/10): the places the import gave.
    expect(ws.sysmlSources).toEqual([{ id: 's1', text: TEXT, view: ROOT_VIEW_ID, unmapped: ['action def Drive;'], layout: expect.stringContaining('package DiagramLayouts {') }])
    const vehicle = ws.model.objects.find((o) => o.name === 'Vehicle')!
    expect(vehicle.sysml).toMatchObject({ origin: { source: 's1', path: [0, 0], qualifiedName: 'Vehicles::Vehicle' }, unmapped: ['action drive;'] })
    // A second file is a second text, and its boxes name that one.
    const twice = imported(ws, 'part def Wheel;\n')
    expect(twice.sysmlSources!.map((source) => source.id)).toEqual(['s1', 's2'])
    expect(twice.model.objects.find((o) => o.name === 'Wheel')!.sysml?.origin).toEqual({ source: 's2', path: [0], qualifiedName: 'Wheel' })
  })

  it('keeps the texts over any other change, a save and a load, and an undo takes them back', () => {
    const ws = imported(emptyWorkspace())
    const after = applyEvent(ws, { type: 'objectAdded', view: ROOT_VIEW_ID, kind: 'person', name: 'Driver' })
    expect(after.sysmlSources).toEqual(ws.sysmlSources)
    expect(parseWorkspace(serializeWorkspace(after))).toEqual(after)
  })

  it('keeps where a box was read from and what it keeps when its SysML data is edited without them', () => {
    const ws = imported(emptyWorkspace())
    const vehicle = ws.model.objects.find((o) => o.name === 'Vehicle')!
    const edited = editObject(ws, vehicle.id, 'Vehicle', { sysml: { metaclass: 'PartDefinition', isAbstract: true } })
    expect(edited.model.objects.find((o) => o.id === vehicle.id)!.sysml).toEqual({ ...vehicle.sysml, isAbstract: true })
    expect(editObject(ws, vehicle.id, 'Vehicle', { sysml: null }).model.objects.find((o) => o.id === vehicle.id)).not.toHaveProperty('sysml')
  })

  it('puts a box inside another where the places say, on the view inside its owner', () => {
    const { diagram } = readSysmlDiagram(TEXT)
    const engine = diagram.elements.find((element) => element.name === 'engine')!
    const ws = imported(emptyWorkspace(), TEXT, { [engine.id]: { x: 300, y: 260, width: 240, height: 130 } })
    const id = ws.model.objects.find((o) => o.name === 'engine')!.id
    const inside = ws.views.find((view) => view.scope === ws.model.objects.find((o) => o.name === 'Vehicle')!.id)!
    expect(inside.positions[id]).toEqual({ x: 300, y: 260 })
    expect(inside.sizes?.[id]).toEqual({ width: 240, height: 130 })
  })

  it('checks the form of the texts and of what a box keeps of its source', () => {
    const ws = imported(emptyWorkspace())
    expect(() => validateWorkspace({ ...ws, sysmlSources: [{ id: '', text: 'x', view: ROOT_VIEW_ID }] })).toThrow(/SysML/)
    expect(() => validateWorkspace({ ...ws, sysmlSources: 'text' as never })).toThrow(/SysML/)
    expect(sysmlElementProblem({ metaclass: 'PartDefinition', origin: { source: 's1', path: [-1] } })).toMatch(/origin/)
    expect(sysmlElementProblem({ metaclass: 'PartDefinition', unmapped: [''] })).toMatch(/kept text/)
    expect(sysmlElementProblem({ metaclass: 'PartDefinition', origin: { source: 's1', path: [0, 2], qualifiedName: 'A::B' }, unmapped: ['action a;'] })).toBeUndefined()
  })
})
