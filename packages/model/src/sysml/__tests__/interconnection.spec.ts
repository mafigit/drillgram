import { describe, expect, it } from 'vitest'
import fc from 'fast-check'
import {
  INTERCONNECTION_LINES,
  ROOT_VIEW_ID,
  SYSML_CONNECTION_PARTS,
  SYSML_ELEMENT_PARTS,
  addObject,
  applyEvent,
  checkWorkspace,
  connect,
  effectiveNotation,
  emptyWorkspace,
  ensureViewInside,
  findViewInside,
  importDiagram,
  keptPorts,
  interconnectionLabel,
  isSysmlDefinition,
  isSysmlUsage,
  junctionEndFlows,
  junctionTitle,
  ownSize,
  removeConnections,
  sysmlSign,
  setViewNotation,
  sysmlConnectionProblem,
  sysmlDiagramOfView,
  sysmlElementProblem,
  sysmlFormat,
  tidySysmlConnection,
  tidySysmlElement,
  validateWorkspace,
} from '../../index'
import { readSysmlDiagram } from '../text/index'
import { SYSML_INTERCONNECTION } from '../testing/sysmlSamples'
import type { SysmlConnection, SysmlElement, Workspace } from '../../index'

// The interconnection view (SysML 4/10, #96): its metaclasses on the typed layer, its lines' parts,
// the hint about an end that is no feature of its context, and a text imported onto the view and
// written back from the workspace.

describe('the interconnection view on the typed layer', () => {
  it('has connection, interface and flow definitions as definitions, with a definition\'s parts', () => {
    for (const metaclass of ['ConnectionDefinition', 'InterfaceDefinition', 'FlowDefinition'] as const) {
      expect(isSysmlDefinition(metaclass)).toBe(true)
      expect(SYSML_ELEMENT_PARTS[metaclass]).toEqual(SYSML_ELEMENT_PARTS.PartDefinition)
    }
  })

  it('keeps on each line the parts its metaclass has: its ends as feature chains, its type, a flow\'s item', () => {
    expect(SYSML_CONNECTION_PARTS.FlowUsage).toEqual(['sourceChain', 'targetChain', 'type', 'item', 'inherited'])
    expect(SYSML_CONNECTION_PARTS.BindingConnectorAsUsage).toEqual(['sourceChain', 'targetChain', 'inherited'])
    expect(SYSML_CONNECTION_PARTS.Specialization).toEqual([])
    expect(tidySysmlConnection({ metaclass: 'FlowUsage', sourceChain: ' tank.fuelOut ', targetChain: 'engine.fuelIn', item: 'Fuel', type: '' })).toEqual({
      metaclass: 'FlowUsage',
      sourceChain: 'tank.fuelOut',
      targetChain: 'engine.fuelIn',
      item: 'Fuel',
    })
    // A binding carries nothing and is typed by nothing; a specialization has no ends of its own.
    expect(tidySysmlConnection({ metaclass: 'BindingConnectorAsUsage', item: 'Fuel', type: 'T', sourceChain: 'a' })).toEqual({ metaclass: 'BindingConnectorAsUsage', sourceChain: 'a' })
    expect(tidySysmlConnection({ metaclass: 'Specialization', sourceChain: 'a' })).toEqual({ metaclass: 'Specialization' })
    expect(sysmlConnectionProblem({ metaclass: 'ConnectionUsage', sourceChain: 'a.b', type: 'Link' })).toBeUndefined()
    expect(sysmlConnectionProblem({ metaclass: 'ConnectionUsage', item: 'Fuel' })).toBe('only a flow or a succession flow has an item')
    expect(sysmlConnectionProblem({ metaclass: 'Redefinition', targetChain: 'a' })).toContain('has a target chain')
    expect(sysmlConnectionProblem({ metaclass: 'FlowUsage', item: ' ' })).toBe('its item is empty')
  })

  it('has the junction of an n-ary connection as a usage drawn as a small diamond, and a line to each end that keeps its chain', () => {
    for (const metaclass of ['ConnectionUsage', 'InterfaceUsage'] as const) {
      expect(isSysmlUsage(metaclass)).toBe(true)
      expect(SYSML_ELEMENT_PARTS[metaclass]).toEqual(['type', 'multiplicity', 'flows', 'origin', 'unmapped', 'inherited'])
      expect(sysmlSign(metaclass)).toBe('DecisionNode')
    }
    expect(sysmlSign('PartUsage')).toBeUndefined()
    expect(sysmlSign('ForkNode')).toBe('ForkNode')
    expect(SYSML_CONNECTION_PARTS.EndFeatureMembership).toEqual(['targetChain', 'multiplicity', 'inherited'])
    expect(tidySysmlConnection({ metaclass: 'EndFeatureMembership', targetChain: ' a.x ', sourceChain: 'hub', type: 'T' })).toEqual({ metaclass: 'EndFeatureMembership', targetChain: 'a.x' })
    expect(sysmlConnectionProblem({ metaclass: 'EndFeatureMembership', sourceChain: 'hub' })).toContain('has a source chain')
    let ws = box(emptyWorkspace(), 'hub', { metaclass: 'ConnectionUsage', type: 'Hub' })
    const hub = ws.model.objects[0]!
    expect(ownSize(hub)).toEqual({ width: 32, height: 32 })
    ws = box(ws, 'a', { metaclass: 'PartUsage' })
    ws = connect(ws, L, hub.id, ws.model.objects[1]!.id, undefined, undefined, { metaclass: 'EndFeatureMembership', targetChain: 'a.x' })
    expect(() => validateWorkspace(ws)).not.toThrow()
  })

  it('keeps on a connection or an interface the flows and messages it carries, each the way it runs along the line', () => {
    expect(SYSML_CONNECTION_PARTS.ConnectionUsage).toEqual(['sourceChain', 'targetChain', 'type', 'flows', 'inherited'])
    expect(SYSML_CONNECTION_PARTS.InterfaceUsage).toEqual(['sourceChain', 'targetChain', 'type', 'flows', 'inherited'])
    expect(tidySysmlConnection({ metaclass: 'ConnectionUsage', flows: [{ kind: 'flow', item: ' Fuel ', isReversed: false, text: 'flow of Fuel from a to b;' }, { kind: 'pipe' }, { kind: 'message', isReversed: true, name: '' }] })).toEqual({
      metaclass: 'ConnectionUsage',
      flows: [{ kind: 'flow', item: 'Fuel', text: 'flow of Fuel from a to b;' }, { kind: 'message', isReversed: true }],
    })
    expect(tidySysmlConnection({ metaclass: 'ConnectionUsage', flows: [] })).toEqual({ metaclass: 'ConnectionUsage' })
    expect(tidySysmlConnection({ metaclass: 'FlowUsage', flows: [{ kind: 'flow' }] })).toEqual({ metaclass: 'FlowUsage' })
    expect(sysmlConnectionProblem({ metaclass: 'ConnectionUsage', flows: [{ kind: 'flow', item: 'Fuel' }] })).toBeUndefined()
    expect(sysmlConnectionProblem({ metaclass: 'FlowUsage', flows: [{ kind: 'flow' }] })).toBe('only a connection or an interface carries flows')
    expect(sysmlConnectionProblem({ metaclass: 'ConnectionUsage', flows: [{ kind: 'pipe' }] })).toBe('a flow it carries is no flow and no message')
    expect(sysmlConnectionProblem({ metaclass: 'ConnectionUsage', flows: [{ kind: 'flow', item: ' ' }] })).toBe('a flow it carries has an empty item')
    expect(sysmlConnectionProblem({ metaclass: 'ConnectionUsage', flows: 'x' })).toBe('its flows are no list')
    // Said on the line after its declaration.
    expect(interconnectionLabel('hose', { metaclass: 'ConnectionUsage', flows: [{ kind: 'flow', item: 'Fuel' }, { kind: 'message', item: 'Ping', isReversed: true }] })).toBe('hose; flow of Fuel; message of Ping')
    expect(interconnectionLabel(undefined, { metaclass: 'InterfaceUsage', flows: [{ kind: 'flow', name: 'heat', type: 'HeatFlow' }] })).toBe('«interface»; flow heat : HeatFlow')
  })

  it('keeps on a junction its multiplicity and the flows it carries between its ends, by their names; on an end its multiplicity', () => {
    const flows = [
      { kind: 'flow', item: ' Fuel ', from: 's', to: 'd', text: 'flow of Fuel from s.self to d.self;' },
      { kind: 'message', item: 'Ping', from: 'd', to: ' s ', isReversed: true },
      { kind: 'flow', from: 's' },
      { kind: 'pipe', from: 's', to: 'd' },
    ]
    // A message is none: a named end is no occurrence for it to run between. A flow of no kind said is a flow.
    expect(tidySysmlElement({ metaclass: 'ConnectionUsage', type: 'Hub', multiplicity: '[2]', flows: [...flows, { item: 'Oil', from: 'd', to: 's' }] })).toEqual({
      metaclass: 'ConnectionUsage', type: 'Hub', multiplicity: '2',
      flows: [{ kind: 'flow', item: 'Fuel', from: 's', to: 'd', text: 'flow of Fuel from s.self to d.self;' }, { kind: 'flow', item: 'Oil', from: 'd', to: 's' }],
    })
    expect(sysmlElementProblem({ metaclass: 'ConnectionUsage', flows: [{ kind: 'message', from: 's', to: 'd' }] })).toBe('a message is no flow a junction carries')
    expect(tidySysmlElement({ metaclass: 'PartUsage', flows })).toEqual({ metaclass: 'PartUsage' })
    expect(sysmlElementProblem({ metaclass: 'ConnectionUsage', flows: [{ kind: 'flow', from: 's', to: 'd' }] })).toBeUndefined()
    expect(sysmlElementProblem({ metaclass: 'ConnectionUsage', flows: [{ kind: 'flow', from: 's' }] })).toBe('a flow it carries names no end it runs to')
    expect(sysmlElementProblem({ metaclass: 'PartUsage', flows: [] })).toBe('only a connection usage or an interface usage carries flows')
    expect(tidySysmlConnection({ metaclass: 'EndFeatureMembership', targetChain: 'a.x', multiplicity: ' [1] ' })).toEqual({ metaclass: 'EndFeatureMembership', targetChain: 'a.x', multiplicity: '1' })
    expect(sysmlConnectionProblem({ metaclass: 'ConnectionUsage', multiplicity: '1' })).toBe('only a connection end, a require or an assume has a multiplicity')
    // Said beside the diamond after its declaration, and on the line to an end before its name.
    const hub: SysmlElement = { metaclass: 'ConnectionUsage', type: 'Hub', multiplicity: '2', flows: [{ kind: 'flow', item: 'Fuel', from: 's', to: 'd' }, { kind: 'flow', from: 'd', to: 's' }] }
    expect(junctionTitle('hub', hub)).toBe('hub : Hub[2]; flow of Fuel; flow')
    expect(interconnectionLabel('s', { metaclass: 'EndFeatureMembership', multiplicity: '1' })).toBe('[1] s')
    expect(interconnectionLabel(undefined, { metaclass: 'EndFeatureMembership', multiplicity: '0..1' })).toBe('[0..1]')
    expect(interconnectionLabel('d', { metaclass: 'EndFeatureMembership' })).toBe('d')
    // Each drawn on the lines to its two ends: leaving one, toward the diamond; coming to the other, away from it.
    expect(junctionEndFlows(hub, 's')).toEqual([{ kind: 'flow', item: 'Fuel', isReversed: true }, { kind: 'flow' }])
    expect(junctionEndFlows(hub, 'd')).toEqual([{ kind: 'flow', item: 'Fuel' }, { kind: 'flow', isReversed: true }])
    expect(junctionEndFlows(hub, undefined)).toEqual([])
    expect(junctionEndFlows({ metaclass: 'PartUsage' }, 's')).toEqual([])
  })

  it('tidies any parts into what is well formed', () => {
    const value = fc.record({ metaclass: fc.constantFrom(...INTERCONNECTION_LINES, 'Dependency' as const), sourceChain: fc.string(), targetChain: fc.string(), type: fc.string(), item: fc.string() }, { requiredKeys: ['metaclass'] })
    fc.assert(
      fc.property(value, (given) => {
        expect(sysmlConnectionProblem(tidySysmlConnection(given))).toBeUndefined()
      }),
    )
  })

  it('says on the line its keyword, its declaration and its item, as SysML labels it', () => {
    expect(interconnectionLabel(undefined, { metaclass: 'FlowUsage', item: 'Fuel' })).toBe('of Fuel')
    expect(interconnectionLabel('fuelFlow', { metaclass: 'FlowUsage', type: 'FuelFlow', item: 'Fuel' })).toBe('fuelFlow : FuelFlow of Fuel')
    expect(interconnectionLabel(undefined, { metaclass: 'InterfaceUsage', type: 'FuelLine' })).toBe('«interface» : FuelLine')
    expect(interconnectionLabel(undefined, { metaclass: 'BindingConnectorAsUsage' })).toBe('=')
    expect(interconnectionLabel(undefined, { metaclass: 'SuccessionFlowUsage' })).toBe('«succession flow»')
    expect(interconnectionLabel(undefined, { metaclass: 'ConnectionUsage' })).toBeUndefined()
    expect(interconnectionLabel('Needs', { metaclass: 'Dependency' })).toBeUndefined()
  })
})

const L = ROOT_VIEW_ID
const box = (ws: Workspace, name: string, sysml: SysmlElement, view = L) => addObject(ws, view, 'box', name, { sysml })
const inside = (ws: Workspace, owner: string) => findViewInside(ensureViewInside(ws, owner), owner)!.id
const said = (ws: Workspace) => checkWorkspace(ws).filter((hint) => hint.rule === 'sysml.connection-end').map((hint) => hint.message)

/** Part def Car with the parts tank (port fuelOut) and engine (port fuelIn); part def Engine with the port starter. */
function car(): Workspace {
  let ws = box(box(emptyWorkspace(), 'Car', { metaclass: 'PartDefinition' }), 'Engine', { metaclass: 'PartDefinition' })
  ws = ensureViewInside(ensureViewInside(ws, 'Car'), 'Engine')
  ws = box(box(ws, 'tank', { metaclass: 'PartUsage' }, inside(ws, 'Car')), 'engine', { metaclass: 'PartUsage', type: 'Engine' }, inside(ws, 'Car'))
  ws = box(ws, 'starter', { metaclass: 'PortUsage' }, inside(ws, 'Engine'))
  ws = ensureViewInside(ensureViewInside(ws, 'tank'), 'engine')
  ws = box(ws, 'fuelOut', { metaclass: 'PortUsage', direction: 'out' }, inside(ws, 'tank'))
  // The ports come onto every view their box is on, as after every change in the app.
  return keptPorts(box(ws, 'fuelIn', { metaclass: 'PortUsage', direction: 'in' }, inside(ws, 'engine')))
}

describe('the hint about a connection\'s ends (sysml.connection-end)', () => {
  it('says nothing of features of one context reached through usages', () => {
    let ws = car()
    ws = connect(ws, inside(ws, 'Car'), 'fuelOut', 'fuelIn', undefined, undefined, { metaclass: 'FlowUsage', item: 'Fuel' })
    ws = connect(ws, inside(ws, 'Car'), 'tank', 'engine', undefined, undefined, { metaclass: 'ConnectionUsage' })
    expect(ws.model.connections).toHaveLength(2)
    expect(said(ws)).toEqual([])
  })

  it('says an end that is a definition, or that stands in one below the context', () => {
    let ws = car()
    ws = connect(ws, L, 'Car', 'Engine', undefined, undefined, { metaclass: 'ConnectionUsage' })
    // From outside the part def Engine, to a port of it: no view shows both, an import draws it.
    ws = { ...ws, model: { ...ws.model, connections: [...ws.model.connections, { id: 'bound', from: 'starter', to: 'fuelIn', sysml: { metaclass: 'BindingConnectorAsUsage' } }] } }
    const messages = said(ws)
    expect(messages).toEqual([
      "Connection 'Car' to 'Engine' starts at Part def 'Car', which is no feature of its context: Part def 'Car' is no usage; SysML connects the features of one context, reached through usages",
      "Connection 'Car' to 'Engine' ends at Part def 'Engine', which is no feature of its context: Part def 'Engine' is no usage; SysML connects the features of one context, reached through usages",
      "Binding 'starter' to 'fuelIn' starts at Port 'starter', which is no feature of its context: it stands in Part def 'Engine', which is no usage; SysML connects the features of one context, reached through usages",
      "Binding 'starter' to 'fuelIn' ends at Port 'fuelIn', which is no feature of its context: it stands in Part def 'Car', which is no usage; SysML connects the features of one context, reached through usages",
    ])
    // Never refused: the workspace is valid, the lines are there.
    expect(() => validateWorkspace(ws)).not.toThrow()
    expect(ws.model.connections).toHaveLength(2)
    // Gone with the lines.
    ws = removeConnections(ws, ws.model.connections.map((connection) => connection.id))
    expect(said(ws)).toEqual([])
  })

  it('takes a port of the context itself as a feature of it', () => {
    let ws = car()
    ws = keptPorts(box(ws, 'fuel', { metaclass: 'PortUsage' }, inside(ws, 'Car')))
    ws = connect(ws, inside(ws, 'Car'), 'fuel', 'fuelOut', undefined, undefined, { metaclass: 'BindingConnectorAsUsage' })
    expect(ws.model.connections).toHaveLength(1)
    expect(said(ws)).toEqual([])
  })
})

/** The text imported onto a view as the app does it. */
function imported(text: string, notation?: 'sysmlInterconnection'): Workspace {
  const read = readSysmlDiagram(text)
  const top = new Set(read.diagram.elements.filter((element) => element.inside === undefined).map((element) => element.id))
  const pick = (onTop: boolean) => Object.fromEntries(Object.entries(read.places).filter(([id]) => top.has(id) === onTop))
  const start = notation === undefined ? emptyWorkspace() : setViewNotation(emptyWorkspace(), L, notation)
  return importDiagram(start, L, read.diagram, pick(true), pick(false))
}

const idOf = (ws: Workspace, name: string, parent?: string): string => ws.model.objects.find((object) => object.name === name && (parent === undefined || object.parent === idOf(ws, parent)))!.id

describe('a text of the interconnection view in a workspace', () => {
  it('comes onto an interconnection view, whose boxes open onto interconnection views, and goes back byte for byte', () => {
    const ws = imported(SYSML_INTERCONNECTION, 'sysmlInterconnection')
    expect(() => validateWorkspace(ws)).not.toThrow()
    expect(ws.model.connections).toHaveLength(5)
    for (const name of ['VehicleModel', 'Vehicle', 'powertrain']) expect(effectiveNotation(ws, findViewInside(ws, idOf(ws, name))!.id)).toBe('sysmlInterconnection')
    expect(sysmlFormat.serialize(sysmlDiagramOfView(ws, L))).toBe(SYSML_INTERCONNECTION)
    // On a view of no notation, the general view, as before; the inside of its boxes too, but of
    // one whose parts are connected (J152): that opens onto an interconnection view.
    const general = imported(SYSML_INTERCONNECTION)
    expect(effectiveNotation(general, findViewInside(general, idOf(general, 'VehicleModel'))!.id)).toBe('sysmlGeneral')
    expect(effectiveNotation(general, findViewInside(general, idOf(general, 'Vehicle'))!.id)).toBe('sysmlInterconnection')
  })

  it('takes an n-ary connection in as its junction and its ends, and gives it back byte for byte', () => {
    const text = `part def P {
    part a;
    part b;
    part c;
    connection hub connect (a, b, c);
}
`
    const ws = imported(text, 'sysmlInterconnection')
    expect(() => validateWorkspace(ws)).not.toThrow()
    expect(ws.model.objects.find((object) => object.name === 'hub')?.sysml?.metaclass).toBe('ConnectionUsage')
    expect(ws.model.connections.map((connection) => connection.sysml?.metaclass)).toEqual(['EndFeatureMembership', 'EndFeatureMembership', 'EndFeatureMembership'])
    expect(sysmlFormat.serialize(sysmlDiagramOfView(ws, L))).toBe(text)
  })

  it('writes a line drawn there, an agent\'s chain as given, in its context', () => {
    let ws = imported(SYSML_INTERCONNECTION, 'sysmlInterconnection')
    const view = findViewInside(ws, idOf(ws, 'Vehicle'))!.id
    const sysml: SysmlConnection = { metaclass: 'ConnectionUsage', targetChain: 'powertrain.fuelIn' }
    // As an agent's add_relationship does it: an event, which keeps the workspace's text.
    ws = applyEvent(ws, { type: 'connected', view, from: idOf(ws, 'tank'), to: idOf(ws, 'fuelIn', 'powertrain'), label: 'spare', sysml })
    expect(ws.model.connections.at(-1)!.sysml).toEqual(sysml)
    expect(sysmlFormat.serialize(sysmlDiagramOfView(ws, L))).toBe(
      SYSML_INTERCONNECTION.replace(
        '        flow of Fuel from tank.fuelOut to powertrain.engine.fuelIn;\n',
        '        flow of Fuel from tank.fuelOut to powertrain.engine.fuelIn;\n        connection spare connect tank to powertrain.fuelIn;\n',
      ),
    )
  })
})
