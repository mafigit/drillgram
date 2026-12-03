import { describe, expect, it } from 'vitest'
import {
  ROOT_VIEW_ID,
  addObject,
  addPort,
  connect,
  diagramOfView,
  drillDown,
  emptyWorkspace,
  placeObject,
  plantumlComponentDiagram,
  plantumlFormat,
  plantumlWrites,
  setViewNotation,
  xmiFormat,
} from '../../index'
import type { Workspace } from '../../index'
import { readXmi, xmiProblems } from '../testing/xmiSchema'

// UML 8/15 (J109): a component diagram and a composite structure diagram in PlantUML, written
// only; checked once with PlantUML 1.2025.4 (plantuml/plantuml), which draws them as said here.

/** Checkout requires IOrders at its port, the Order Service provides it at its own: an assembly joins them. */
function shop(): Workspace {
  let ws = setViewNotation(emptyWorkspace(), ROOT_VIEW_ID, 'umlComponent')
  ws = addObject(ws, ROOT_VIEW_ID, 'box', 'Checkout', { uml: { metaclass: 'Component' } }, { x: 0, y: 0 })
  ws = addObject(ws, ROOT_VIEW_ID, 'container', 'Order Service', { uml: { metaclass: 'Component', provided: ['IHealth'] } }, { x: 400, y: 0 })
  ws = addPort(ws, ROOT_VIEW_ID, 'Checkout', 'orders', { required: ['IOrders'] })
  ws = addPort(ws, ROOT_VIEW_ID, 'OrderService', 'api', { type: 'OrdersApi', provided: ['IOrders'] }, { x: 380, y: 50 })
  return connect(ws, ROOT_VIEW_ID, 'orders', 'api', 'IOrders', { metaclass: 'Connector', kind: 'assembly' })
}

/** A car's inside: its port drive delegates to the engine's shaft; the engine drives the wheels. */
function car(): { ws: Workspace; inside: string } {
  let ws = addObject(emptyWorkspace(), ROOT_VIEW_ID, 'box', 'Car', { uml: { metaclass: 'Component' } })
  ws = addPort(ws, ROOT_VIEW_ID, 'Car', 'drive')
  const opened = drillDown(ws, ROOT_VIEW_ID, 'Car')!
  const inside = opened.viewId
  ws = placeObject(opened.workspace, inside, 'drive')
  ws = addObject(ws, inside, 'box', 'engine', { uml: { metaclass: 'Property', type: 'Engine', multiplicity: '1' } })
  ws = addObject(ws, inside, 'box', 'wheels', { uml: { metaclass: 'Property', type: 'Wheel', multiplicity: '4' } })
  ws = addPort(ws, inside, 'engine', 'shaft')
  ws = connect(ws, inside, 'drive', 'shaft', undefined, { metaclass: 'Connector', kind: 'delegation' })
  ws = connect(ws, inside, 'engine', 'wheels', 'axle', { metaclass: 'Connector' })
  return { ws, inside }
}

describe('PlantUML of a UML component diagram', () => {
  it('writes components with their ports, lollipops and sockets, and an assembly as a ball and socket', () => {
    expect(plantumlComponentDiagram(diagramOfView(shop(), ROOT_VIEW_ID))).toEqual([
      'component Checkout {',
      '  port orders',
      '}',
      'component "Order Service" as OrderService {',
      '  port "api : OrdersApi" as api',
      '}',
      '() IHealth',
      '() IOrders',
      'OrderService -- IHealth',
      'orders --( IOrders',
      'api -- IOrders',
      'api -0)- orders : IOrders',
    ])
  })

  it('joins an interface a box provides or requires to the interface of that name the diagram has', () => {
    const ws = addObject(shop(), ROOT_VIEW_ID, 'box', 'IOrders', { uml: { metaclass: 'Interface' } }, { x: 0, y: 400 })
    const lines = plantumlComponentDiagram(diagramOfView(ws, ROOT_VIEW_ID))
    expect(lines).toContain('interface IOrders')
    expect(lines).toContain('orders --( IOrders')
    expect(lines).not.toContain('() IOrders')
  })

  it('writes a composite structure inside its component: the parts, the ports on the borders, a delegation', () => {
    const { ws, inside } = car()
    expect(plantumlComponentDiagram(diagramOfView(ws, inside))).toEqual([
      'component Car {',
      '  port drive',
      '  rectangle "engine : Engine [1]" as engine {',
      '    port shaft',
      '  }',
      '  rectangle "wheels : Wheel [4]" as wheels',
      '}',
      'drive --> shaft : <<delegate>>',
      'engine -- wheels : axle',
    ])
  })

  it('is what the export writes for a view in either notation, between @startuml and @enduml', () => {
    expect(plantumlWrites('umlComponent')).toBe(true)
    expect(plantumlWrites('umlCompositeStructure')).toBe(true)
    const { ws, inside } = car()
    expect(diagramOfView(ws, inside).notation).toBe('umlCompositeStructure')
    const text = plantumlFormat.serialize(diagramOfView(ws, inside))
    expect(text.startsWith('@startuml\n')).toBe(true)
    expect(text).toContain('\ncomponent Car {\n')
    expect(text.endsWith('@enduml\n')).toBe(true)
  })
})

describe('XMI of a component diagram', () => {
  // A port is a uml:Port since #37 (part A), typed as UML types it; the interfaces and the kind stay Drillgram's.
  it('is valid: a port of its type, the interfaces and a connector\'s kind in Drillgram\'s extension', () => {
    const written = xmiFormat.serialize(diagramOfView(shop(), ROOT_VIEW_ID))
    expect(xmiProblems(written)).toEqual([])
    const file = readXmi(written)
    const api = file.byId.get('api')!
    const kept = (element: typeof api) => element.children.find((child) => child.local === 'Extension')?.children[0]
    expect(api.attributes['xmi:type']).toBe('uml:Port')
    expect(file.byId.get(api.attributes.type!)?.attributes.name).toBe('OrdersApi')
    expect(kept(api)?.children.map((child) => child.attributes)).toEqual([{ way: 'provided', name: 'IOrders' }])
    expect(written).toContain('kind="assembly"')
  })
})
