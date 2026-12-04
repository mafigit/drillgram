import { describe, expect, it } from 'vitest'
import fc from 'fast-check'
import {
  CARD,
  CONNECTOR_KINDS,
  FRAME,
  PORT_SIZE,
  ROOT_VIEW_ID,
  addFlow,
  addObject,
  addPort,
  applyEvent,
  cardSize,
  connect,
  d2Format,
  diagramOfView,
  drillDown,
  frameBoxes,
  emptyWorkspace,
  frameOfView,
  framePorts,
  isClassifier,
  keptPorts,
  moveObject,
  nextPortPlace,
  notationInside,
  openView,
  parseWorkspace,
  placeObject,
  portPlace,
  portSide,
  removeObjects,
  resizeCard,
  serializeWorkspace,
  setViewNotation,
  tidyUmlConnection,
  tidyUmlElement,
  typedName,
  umlConnectionProblem,
  umlElementProblem,
  umlLineKeyword,
  validateWorkspace,
  addView,
} from '../../index'
import type { Diagram, Point, Size, UmlElement, View, Workspace } from '../../index'
import { readXmiDiagram } from '../../xmiReadEntry'
import { CAMEO_PARTS_XMI } from '../testing/xmiFlavours'

// UML 8/15 (J109): components, ports, interfaces and connectors, as boxes and connections with
// `uml` data; a port is a part of its box, stuck on its border on a view.

const view = (ws: Workspace, id = ROOT_VIEW_ID): View => ws.views.find((v) => v.id === id)!
const box = (ws: Workspace, id: string, on = ROOT_VIEW_ID) => ({ ...view(ws, on).positions[id]!, ...cardSize(view(ws, on), id) })

/** The middle of a card is on a border of another: on one of its sides, between its corners. */
function onBorder(card: Point & Size, of: Point & Size): boolean {
  const middle = { x: card.x + card.width / 2, y: card.y + card.height / 2 }
  const [right, bottom] = [of.x + of.width, of.y + of.height]
  const near = (a: number, b: number) => Math.abs(a - b) <= 0.5
  const between = (at: number, from: number, to: number) => at >= from - 0.5 && at <= to + 0.5
  return (
    ((near(middle.x, of.x) || near(middle.x, right)) && between(middle.y, of.y, bottom)) ||
    ((near(middle.y, of.y) || near(middle.y, bottom)) && between(middle.x, of.x, right))
  )
}

/** Checkout requires IOrders at its port, the Order Service provides it at its own. */
function shop(): Workspace {
  let ws = setViewNotation(emptyWorkspace(), ROOT_VIEW_ID, 'umlComponent')
  ws = addObject(ws, ROOT_VIEW_ID, 'box', 'Checkout', { uml: { metaclass: 'Component' } }, { x: 0, y: 0 })
  ws = addObject(ws, ROOT_VIEW_ID, 'container', 'Order Service', { uml: { metaclass: 'Component', provided: ['IHealth'] } }, { x: 400, y: 0 })
  ws = addPort(ws, ROOT_VIEW_ID, 'Checkout', 'orders', { required: ['IOrders'] })
  ws = addPort(ws, ROOT_VIEW_ID, 'OrderService', 'api', { type: 'OrdersApi', provided: ['IOrders'] }, { x: 380, y: 50 })
  return connect(ws, ROOT_VIEW_ID, 'orders', 'api', 'IOrders', { metaclass: 'Connector', kind: 'assembly' })
}

describe('a component, its parts and ports as UML data', () => {
  it('has a component as a classifier, with compartments, that opens onto its composite structure', () => {
    expect(isClassifier('Component')).toBe(true)
    expect(isClassifier('Port')).toBe(false)
    expect(isClassifier('Property')).toBe(false)
    expect(notationInside({ metaclass: 'Component' })).toBe('umlCompositeStructure')
    const ws = shop()
    const opened = drillDown(ws, ROOT_VIEW_ID, 'Checkout')!
    expect(view(opened.workspace, opened.viewId).notation).toBe('umlCompositeStructure')
  })

  it('keeps a type and a multiplicity on a port and a part only, interfaces on a component, a class and a port only', () => {
    expect(tidyUmlElement({ metaclass: 'Property', type: ' Engine ', multiplicity: '[ 2 ]', provided: ['IDrive'] })).toEqual({ metaclass: 'Property', type: 'Engine', multiplicity: '2' })
    expect(tidyUmlElement({ metaclass: 'Port', type: 'Api', multiplicity: '1..*', provided: ['IOrders', ' IOrders ', ''], required: ['IPay'] })).toEqual({
      metaclass: 'Port',
      type: 'Api',
      multiplicity: '1..*',
      provided: ['IOrders'],
      required: ['IPay'],
    })
    expect(tidyUmlElement({ metaclass: 'Component', type: 'X', provided: ['IOrders'], required: [] })).toEqual({ metaclass: 'Component', provided: ['IOrders'] })
    expect(tidyUmlElement({ metaclass: 'Class', required: ['ILog'] })).toEqual({ metaclass: 'Class', required: ['ILog'] })
    expect(tidyUmlElement({ metaclass: 'Interface', provided: ['IOrders'], multiplicity: '2' })).toEqual({ metaclass: 'Interface' })
  })

  it('says what is wrong with the form of a port, a part or a connector, and nothing of what is right', () => {
    expect(umlElementProblem({ metaclass: 'Port', type: 'Api', multiplicity: '1', provided: ['IOrders'], required: ['IPay'] })).toBeUndefined()
    expect(umlElementProblem({ metaclass: 'Port', provided: [' '] })).toBe('a provided interface has no name')
    expect(umlElementProblem({ metaclass: 'Port', required: 'IPay' })).toBe('its required interfaces are no list')
    expect(umlElementProblem({ metaclass: 'Property', type: '' })).toBe('it has an empty type')
    expect(umlConnectionProblem({ metaclass: 'Connector', kind: 'assembly', source: { multiplicity: '1' } })).toBeUndefined()
    expect(umlConnectionProblem({ metaclass: 'Connector', kind: 'composition' })).toBe('it is a connector of an unknown kind: composition')
  })

  it('keeps a connector its ends and its kind, and no other relationship a kind', () => {
    for (const kind of CONNECTOR_KINDS) {
      expect(tidyUmlConnection({ metaclass: 'Connector', kind, guard: 'x', target: { multiplicity: '1' } })).toEqual({ metaclass: 'Connector', kind, target: { multiplicity: '1' } })
    }
    expect(tidyUmlConnection({ metaclass: 'Connector', kind: 'other' })).toEqual({ metaclass: 'Connector' })
    expect(tidyUmlConnection({ metaclass: 'Dependency', kind: 'assembly' })).toEqual({ metaclass: 'Dependency' })
    expect(umlLineKeyword({ metaclass: 'Connector', kind: 'delegation' })).toBe('«delegate»')
    expect(umlLineKeyword({ metaclass: 'Connector', kind: 'assembly' })).toBeUndefined()
  })

  it('writes a part and a port as UML writes a property', () => {
    expect(typedName('engine', { type: 'Engine', multiplicity: '2' })).toBe('engine : Engine [2]')
    expect(typedName('api', { type: 'OrdersApi' })).toBe('api : OrdersApi')
    expect(typedName('wheels', { multiplicity: '4' })).toBe('wheels [4]')
    expect(typedName('engine', undefined)).toBe('engine')
  })
})

describe('a port on the border of its box', () => {
  it('is a small box inside its box, stuck on its border on the view', () => {
    const ws = shop()
    const orders = ws.model.objects.find((o) => o.id === 'orders')!
    expect(orders).toMatchObject({ kind: 'box', parent: 'Checkout', uml: { metaclass: 'Port', required: ['IOrders'] } })
    expect(cardSize(view(ws), 'orders')).toEqual(PORT_SIZE)
    expect(view(ws).attached).toEqual({ orders: 'Checkout', api: 'OrderService' })
    expect(onBorder(box(ws, 'orders'), box(ws, 'Checkout'))).toBe(true)
    // Asked for near the left side of its box: there, on the border.
    expect(portSide(box(ws, 'OrderService'), box(ws, 'api'))).toBe('left')
    expect(onBorder(box(ws, 'api'), box(ws, 'OrderService'))).toBe(true)
    expect(() => validateWorkspace(ws)).not.toThrow()
  })

  it('is given the next step of the border, clockwise from the middle of the right side', () => {
    let ws = shop()
    ws = addPort(ws, ROOT_VIEW_ID, 'Checkout', 'pay')
    ws = addPort(ws, ROOT_VIEW_ID, 'Checkout', 'log')
    const checkout = box(ws, 'Checkout')
    const [orders, pay, log] = ['orders', 'pay', 'log'].map((id) => box(ws, id))
    // The first in the middle of the right side, clear of the name at the top.
    expect(orders!.y + PORT_SIZE.height / 2).toBe(checkout.y + checkout.height / 2)
    for (const port of [orders, pay]) expect(portSide(checkout, port!)).toBe('right')
    expect(orders!.y).toBeLessThan(pay!.y)
    // The right side is full: round the corner onto the bottom.
    expect(portSide(checkout, log!)).toBe('bottom')
    // The second step on a box 40 high: 20 + 36 px round from the top right corner, 16 px along the bottom.
    expect(nextPortPlace({ x: 0, y: 0, width: 100, height: 40 }, PORT_SIZE, 1)).toEqual({ x: 72, y: 28 })
  })

  it('is refused on a sticky note, on a port, on a box not on the view, and without a name', () => {
    let ws = shop()
    ws = addObject(ws, ROOT_VIEW_ID, 'box', 'Remember', { shape: 'stickyNote' })
    for (const [owner, name] of [['Remember', 'p'], ['orders', 'p'], ['Nowhere', 'p'], ['Checkout', ' ']] as const) {
      expect(addPort(ws, ROOT_VIEW_ID, owner, name)).toBe(ws)
    }
  })

  it('goes along with its box, and back onto its border when it is dragged away or its box is resized', () => {
    let ws = shop()
    const was = box(ws, 'orders')
    ws = applyEvent(ws, { type: 'objectsMoved', view: ROOT_VIEW_ID, moves: [{ object: 'Checkout', to: { x: 0, y: 300 } }] })
    expect(box(ws, 'orders')).toMatchObject({ x: was.x, y: was.y + 300 })
    // Dragged into the middle of its box, and far below it: back on the nearest side.
    ws = applyEvent(ws, { type: 'objectsMoved', view: ROOT_VIEW_ID, moves: [{ object: 'orders', to: { x: 90, y: 400 } }] })
    expect(onBorder(box(ws, 'orders'), box(ws, 'Checkout'))).toBe(true)
    ws = applyEvent(ws, { type: 'objectsMoved', view: ROOT_VIEW_ID, moves: [{ object: 'orders', to: { x: 90, y: 900 } }] })
    expect(portSide(box(ws, 'Checkout'), box(ws, 'orders'))).toBe('bottom')
    expect(onBorder(box(ws, 'orders'), box(ws, 'Checkout'))).toBe(true)
    ws = applyEvent(ws, { type: 'cardResized', view: ROOT_VIEW_ID, object: 'Checkout', size: { width: 300, height: 200 } })
    expect(onBorder(box(ws, 'orders'), box(ws, 'Checkout'))).toBe(true)
    expect(() => validateWorkspace(ws)).not.toThrow()
  })

  it('is stuck on its box on any view that shows both, and on no card on the view inside its box', () => {
    let ws = shop()
    ws = addView(ws, ROOT_VIEW_ID, 'Wiring', false)
    const wiring = ws.views.at(-1)!.id
    ws = keptPorts(placeObject(ws, wiring, 'Checkout', { x: 600, y: 600 }))
    expect(view(ws, wiring).attached).toEqual({ orders: 'Checkout' })
    expect(onBorder(box(ws, 'orders', wiring), box(ws, 'Checkout', wiring))).toBe(true)
    const inside = drillDown(ws, ROOT_VIEW_ID, 'Checkout')!
    ws = keptPorts(inside.workspace)
    expect(view(ws, inside.viewId).positions.orders).toBeDefined()
    // Stuck on no card: the Order Service around the frame has its own port stuck on it.
    expect(view(ws, inside.viewId).attached).toEqual({ api: 'OrderService' })
    expect(() => validateWorkspace(ws)).not.toThrow()
  })

  it('goes with its box, and its connectors with it', () => {
    const ws = removeObjects(shop(), ['Checkout'])
    expect(ws.model.objects.map((o) => o.id)).toEqual(['OrderService', 'api'])
    expect(ws.model.connections).toEqual([])
    expect(view(ws).attached).toEqual({ api: 'OrderService' })
  })

  it('is kept over a reload, and its adding is one change that undoes as one', () => {
    let ws = setViewNotation(emptyWorkspace(), ROOT_VIEW_ID, 'umlComponent')
    ws = addObject(ws, ROOT_VIEW_ID, 'box', 'Checkout', { uml: { metaclass: 'Component' } })
    const added = applyEvent(ws, { type: 'portAdded', view: ROOT_VIEW_ID, object: 'Checkout', name: 'orders', uml: { metaclass: 'Class', required: ['IOrders'] } as Partial<UmlElement> })
    expect(added.model.objects.at(-1)).toMatchObject({ id: 'orders', parent: 'Checkout', uml: { metaclass: 'Port', required: ['IOrders'] } })
    expect(parseWorkspace(serializeWorkspace(added))).toEqual(added)
  })

  it('stays on the border of its box whatever is done to the two (property)', () => {
    const step = fc.oneof(
      fc.record({ what: fc.constant('move' as const), card: fc.constantFrom('Checkout', 'orders', 'pay'), x: fc.integer({ min: -400, max: 1200 }), y: fc.integer({ min: -400, max: 1200 }) }),
      fc.record({ what: fc.constant('resize' as const), width: fc.integer({ min: 100, max: 500 }), height: fc.integer({ min: 60, max: 400 }) }),
    )
    fc.assert(
      fc.property(fc.array(step, { maxLength: 8 }), (steps) => {
        let ws = addPort(shop(), ROOT_VIEW_ID, 'Checkout', 'pay')
        for (const s of steps) {
          ws =
            s.what === 'move'
              ? applyEvent(ws, { type: 'objectsMoved', view: ROOT_VIEW_ID, moves: [{ object: s.card, to: { x: s.x, y: s.y } }] })
              : applyEvent(ws, { type: 'cardResized', view: ROOT_VIEW_ID, object: 'Checkout', size: { width: s.width, height: s.height } })
        }
        for (const port of ['orders', 'pay']) expect(onBorder(box(ws, port), box(ws, 'Checkout'))).toBe(true)
        expect(() => validateWorkspace(ws)).not.toThrow()
      }),
    )
  })

  it('puts a port wanted anywhere on the nearest point of the border, off the corners', () => {
    const of = { x: 100, y: 100, width: 200, height: 100 }
    fc.assert(
      fc.property(fc.integer({ min: -200, max: 600 }), fc.integer({ min: -200, max: 600 }), (x, y) => {
        const at = portPlace(of, PORT_SIZE, { x, y })
        expect(onBorder({ ...at, ...PORT_SIZE }, of)).toBe(true)
        expect(portPlace(of, PORT_SIZE, at)).toEqual(at)
      }),
    )
  })

  it('moves along with its box in the model, as a sticky note does', () => {
    const ws = moveObject(shop(), ROOT_VIEW_ID, 'OrderService', { x: 400, y: 200 })
    expect(onBorder(box(ws, 'api'), box(ws, 'OrderService'))).toBe(true)
  })

  it('says in the diagram which box it is on', () => {
    const diagram = diagramOfView(shop(), ROOT_VIEW_ID)
    expect(diagram.elements.find((e) => e.id === 'orders')).toMatchObject({ attachedTo: 'Checkout', uml: { metaclass: 'Port' } })
    expect(diagram.relationships).toEqual([{ from: 'orders', to: 'api', label: 'IOrders', uml: { metaclass: 'Connector', kind: 'assembly' } }])
  })

  it('keeps a resized box\'s ports where they are on the model\'s own resize too', () => {
    const ws = keptPorts(resizeCard(shop(), ROOT_VIEW_ID, 'Checkout', { width: 320, height: 240 }))
    expect(onBorder(box(ws, 'orders'), box(ws, 'Checkout'))).toBe(true)
  })
})

describe('a port on the frame of the view inside its box', () => {
  /** Checkout opened: its port comes along onto the frame. */
  function opened(): { ws: Workspace; inside: string } {
    const { workspace, viewId } = drillDown(shop(), ROOT_VIEW_ID, 'Checkout')!
    return { ws: keptPorts(workspace), inside: viewId }
  }
  const frame = (ws: Workspace, inside: string) => frameOfView(ws, inside)!

  it('comes along when its box is opened, on the border of the frame, stuck on no card', () => {
    const { ws, inside } = opened()
    expect(framePorts(ws, inside)).toEqual(['orders'])
    expect(view(ws, inside).attached?.orders).toBeUndefined()
    expect(onBorder(box(ws, 'orders', inside), frame(ws, inside))).toBe(true)
    // The frame is around the box's cards but the ports on it; with none, where the first card goes.
    expect(frame(ws, inside)).toEqual({ x: 40 - FRAME.side, y: 40 - FRAME.top, width: CARD.width + 2 * FRAME.side, height: CARD.height + FRAME.top + FRAME.bottom })
    expect(() => validateWorkspace(ws)).not.toThrow()
  })

  it('stays on the frame when it grows around a moved part, and goes back onto it when dragged anywhere (property)', () => {
    let { ws, inside } = opened()
    ws = applyEvent(ws, { type: 'objectAdded', view: inside, kind: 'box', name: 'engine', details: { uml: { metaclass: 'Property', type: 'Engine' } }, at: { x: 40, y: 40 } })
    fc.assert(
      fc.property(fc.array(fc.record({ card: fc.constantFrom('engine', 'orders'), x: fc.integer({ min: -600, max: 1200 }), y: fc.integer({ min: -600, max: 1200 }) }), { maxLength: 6 }), (moves) => {
        let now = ws
        for (const { card, x, y } of moves) now = applyEvent(now, { type: 'objectsMoved', view: inside, moves: [{ object: card, to: { x, y } }] })
        expect(onBorder(box(now, 'orders', inside), frame(now, inside))).toBe(true)
        expect(() => validateWorkspace(now)).not.toThrow()
      }),
    )
  })

  it('is added there with the opened box as its box, and comes onto the views of that box', () => {
    const { ws, inside } = opened()
    const added = applyEvent(ws, { type: 'portAdded', view: inside, object: 'Checkout', name: 'admin', uml: { provided: ['IAdmin'] } })
    expect(added.model.objects.at(-1)).toMatchObject({ id: 'admin', parent: 'Checkout', uml: { metaclass: 'Port', provided: ['IAdmin'] } })
    expect(framePorts(added, inside)).toEqual(['orders', 'admin'])
    expect(onBorder(box(added, 'admin', inside), frame(added, inside))).toBe(true)
    expect(view(added).attached).toMatchObject({ admin: 'Checkout' })
    expect(onBorder(box(added, 'admin'), box(added, 'Checkout'))).toBe(true)
  })

  it('is a member of the frame in the diagram, stuck on no card', () => {
    const { ws, inside } = opened()
    const diagram = diagramOfView(ws, inside)
    expect(diagram.boundary?.members).toContain('orders')
    expect(diagram.elements.find((one) => one.id === 'orders')?.attachedTo).toBeUndefined()
  })
})

describe('a port that comes along with its box', () => {
  it('onto any view its box is put on, where it is on its box\'s border on the view it came from', () => {
    let ws = addView(shop(), ROOT_VIEW_ID, 'Wiring', false)
    const wiring = ws.views.at(-1)!.id
    ws = applyEvent(ws, { type: 'objectPlaced', view: wiring, object: 'Checkout', at: { x: 600, y: 600 } })
    ws = applyEvent(ws, { type: 'objectPlaced', view: wiring, object: 'OrderService', at: { x: 1000, y: 600 } })
    expect(view(ws, wiring).attached).toEqual({ orders: 'Checkout', api: 'OrderService' })
    const relative = (on: string, port: string, owner: string) => ({ x: box(ws, port, on).x - box(ws, owner, on).x, y: box(ws, port, on).y - box(ws, owner, on).y })
    expect(relative(wiring, 'orders', 'Checkout')).toEqual(relative(ROOT_VIEW_ID, 'orders', 'Checkout'))
    expect(relative(wiring, 'api', 'OrderService')).toEqual(relative(ROOT_VIEW_ID, 'api', 'OrderService'))
    // Its connections come too, as any card's.
    expect(view(openView(ws, wiring), wiring).connections).toEqual(shop().model.connections.map((c) => c.id))
    expect(() => validateWorkspace(ws)).not.toThrow()
  })

  it('onto the view inside another box, around the frame with its box, and not again where it is left off', () => {
    let { workspace: ws, viewId: inside } = drillDown(shop(), ROOT_VIEW_ID, 'Checkout')!
    ws = keptPorts(ws)
    // The Order Service is brought by the assembly, and its port with it.
    expect(view(ws, inside).attached).toEqual({ api: 'OrderService' })
    ws = applyEvent(ws, { type: 'cardsLeftOff', view: inside, objects: ['api'] })
    expect(view(ws, inside).positions.api).toBeUndefined()
    ws = applyEvent(ws, { type: 'objectsMoved', view: inside, moves: [{ object: 'OrderService', to: { x: 900, y: 900 } }] })
    expect(view(ws, inside).positions.api).toBeUndefined()
  })

  it('onto no flow and no sequence diagram', () => {
    let ws = addFlow(shop(), ROOT_VIEW_ID, 'Pay')
    const flow = ws.views.at(-1)!.id
    ws = applyEvent(ws, { type: 'objectPlaced', view: flow, object: 'Checkout' })
    expect(view(ws, flow).positions.Checkout).toBeDefined()
    expect(view(ws, flow).positions.orders).toBeUndefined()
  })

  it('is deleted from its box on every view when it is deleted on one, as it is a point of that box', () => {
    for (const on of ['wiring', ROOT_VIEW_ID]) {
      let ws = addView(shop(), ROOT_VIEW_ID, 'Wiring', false)
      const wiring = ws.views.at(-1)!.id
      ws = applyEvent(ws, { type: 'objectPlaced', view: wiring, object: 'Checkout' })
      ws = applyEvent(ws, { type: 'cardsRemoved', view: on === 'wiring' ? wiring : on, objects: ['orders'] })
      expect(ws.model.objects.map((o) => o.id)).toEqual(['Checkout', 'OrderService', 'api'])
      expect(ws.model.connections).toEqual([])
      for (const v of ws.views) expect(v.positions.orders).toBeUndefined()
    }
  })

  it('stands on its box when a diagram is imported: stuck on its border, where the file has it, and on the frame inside its box', () => {
    const diagram = diagramOfView(shop(), ROOT_VIEW_ID)
    let ws = setViewNotation(emptyWorkspace(), ROOT_VIEW_ID, 'umlComponent')
    // The file has the port at the left of its box.
    ws = applyEvent(ws, { type: 'diagramImported', view: ROOT_VIEW_ID, diagram, places: { Checkout: { x: 0, y: 0 }, OrderService: { x: 400, y: 0 }, orders: { x: -30, y: 40 } } })
    expect(ws.model.objects.find((o) => o.id === 'orders')).toMatchObject({ parent: 'Checkout', uml: { metaclass: 'Port' } })
    expect(view(ws).attached).toEqual({ orders: 'Checkout', api: 'OrderService' })
    expect(portSide(box(ws, 'Checkout'), box(ws, 'orders'))).toBe('left')
    expect(onBorder(box(ws, 'orders'), box(ws, 'Checkout'))).toBe(true)
    expect(onBorder(box(ws, 'api'), box(ws, 'OrderService'))).toBe(true)
    expect(view(ws).connections).toHaveLength(1)
    const { workspace, viewId } = drillDown(ws, ROOT_VIEW_ID, 'Checkout')!
    expect(framePorts(keptPorts(workspace), viewId)).toEqual(['orders'])
    expect(() => validateWorkspace(ws)).not.toThrow()
  })

  it('stands, when the file places it nowhere, on the side of its box its connectors go to, the others spread around the border (#44)', () => {
    // A box with two ports wired to a box on its right, two wired to nothing; the file places the boxes only.
    const port = (id: string) => ({ id, kind: 'box' as const, name: id, attachedTo: 'A', uml: { metaclass: 'Port' as const } })
    const diagram: Diagram = {
      level: 'context',
      notation: 'umlComponent',
      elements: [{ id: 'A', kind: 'box', name: 'A', uml: { metaclass: 'Component' } }, { id: 'B', kind: 'box', name: 'B', uml: { metaclass: 'Component' } }, port('q1'), port('q2'), port('p1'), port('p2')],
      relationships: [
        { from: 'q1', to: 'B', uml: { metaclass: 'Connector' } },
        { from: 'q2', to: 'B', uml: { metaclass: 'Connector' } },
      ],
    }
    const ws = applyEvent(emptyWorkspace(), { type: 'diagramImported', view: ROOT_VIEW_ID, diagram, places: { A: { x: 0, y: 0, width: 300, height: 300 }, B: { x: 600, y: 0 } } })
    const a = box(ws, 'A')
    for (const id of ['q1', 'q2', 'p1', 'p2']) expect(onBorder(box(ws, id), a), id).toBe(true)
    // Both wired ones on the right, evenly along it; the other two each on a side of its own.
    expect(['q1', 'q2'].map((id) => portSide(a, box(ws, id)))).toEqual(['right', 'right'])
    const middles = ['q1', 'q2'].map((id) => box(ws, id).y + box(ws, id).height / 2 - a.y).sort((x, y) => x - y)
    expect(middles[0]).toBeCloseTo(a.height / 3, 0)
    expect(middles[1]).toBeCloseTo((2 * a.height) / 3, 0)
    const sides = ['p1', 'p2'].map((id) => portSide(a, box(ws, id)))
    expect(sides).not.toContain('right')
    expect(new Set(sides).size).toBe(2)
    expect(() => validateWorkspace(ws)).not.toThrow()
  })

  it("stands so on every view its box is on: another tool's ports of parts on the side of their connectors, its types' ports apart (#44)", () => {
    // MagicDraw's car (made up): its pedal placed by the file; the ports of its parts and of their types placed nowhere.
    const read = readXmiDiagram(CAMEO_PARTS_XMI)
    const ws = applyEvent(emptyWorkspace(), { type: 'diagramImported', view: ROOT_VIEW_ID, diagram: read.diagram, places: read.places })
    const named = (name: string, parent: string) => ws.model.objects.find((o) => o.name === name && o.parent === parent)!.id
    // On the Overview the types' ports, wired to nothing, each on a side of their own.
    const engine = box(ws, 'Engine')
    const ports = ['intake', 'axle'].map((name) => box(ws, named(name, 'Engine')))
    for (const one of ports) expect(onBorder(one, engine)).toBe(true)
    expect(portSide(engine, ports[0]!)).not.toBe(portSide(engine, ports[1]!))
    expect(onBorder(box(ws, named('hub', 'Wheel')), box(ws, 'Wheel'))).toBe(true)
    // Inside the car: the engine's intake towards the pedal on the frame's left, its axle towards the wheels on its right, each hub towards the axle.
    const inside = ws.views.find((v) => v.scope === 'Car')!.id
    const on = (port: string, part: string) => {
      const [p, of] = [box(ws, named(port, part), inside), box(ws, part, inside)]
      expect(onBorder(p, of), `${port} on ${part}`).toBe(true)
      return portSide(of, p)
    }
    expect(box(ws, 'pedal', inside).x).toBeLessThan(box(ws, 'engine', inside).x)
    expect([on('intake', 'engine'), on('axle', 'engine'), on('hub', 'front'), on('hub', 'rear')]).toEqual(['left', 'right', 'left', 'left'])
    expect(() => validateWorkspace(ws)).not.toThrow()
  })

  it("stands so in a frame D2 gives back, on its box's border inside the frame around the box (#44)", () => {
    // A view's D2: A in a frame "Zone", its port q wired to B outside, its port p to nothing; D2 places nothing.
    const port = (id: string) => ({ id, kind: 'box' as const, name: id, attachedTo: 'A', uml: { metaclass: 'Port' as const } })
    const drawn: Diagram = {
      level: 'context',
      notation: 'umlComponent',
      elements: [{ id: 'A', kind: 'box', name: 'A', uml: { metaclass: 'Component' } }, { id: 'B', kind: 'box', name: 'B', uml: { metaclass: 'Component' } }, port('q'), port('p')],
      relationships: [{ from: 'q', to: 'B', uml: { metaclass: 'Connector' } }],
      frames: [{ id: 'g1', name: 'Zone', members: ['A'] }],
    }
    const diagram = d2Format.parse(d2Format.serialize(drawn))
    const ws = applyEvent(emptyWorkspace(), { type: 'diagramImported', view: ROOT_VIEW_ID, diagram, places: { A: { x: 0, y: 0, width: 300, height: 200 }, B: { x: 600, y: 0 } } })
    const a = box(ws, 'A')
    expect(view(ws).groups?.map((g) => [g.name, g.members])).toEqual([['Zone', ['A']]])
    expect(portSide(a, box(ws, 'q'))).toBe('right')
    expect(onBorder(box(ws, 'p'), a)).toBe(true)
    expect(portSide(a, box(ws, 'p'))).not.toBe('right')
    // The frame is around its card, the ports on its border within it too.
    const zone = frameBoxes(view(ws)).get(view(ws).groups![0]!.id)!
    for (const id of ['q', 'p']) {
      const p = box(ws, id)
      expect(p.x >= zone.x && p.y >= zone.y && p.x + p.width <= zone.x + zone.width && p.y + p.height <= zone.y + zone.height, id).toBe(true)
    }
    expect(() => validateWorkspace(ws)).not.toThrow()
  })
})
