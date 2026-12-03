import { describe, expect, it } from 'vitest'
import fc from 'fast-check'
import {
  CONNECTOR_KINDS,
  PORT_SIZE,
  ROOT_VIEW_ID,
  addObject,
  addPort,
  applyEvent,
  cardSize,
  connect,
  diagramOfView,
  drillDown,
  emptyWorkspace,
  isClassifier,
  keptPorts,
  moveObject,
  nextPortPlace,
  notationInside,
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
import type { Point, Size, UmlElement, View, Workspace } from '../../index'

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

  it('is stuck on its box on any view that shows both, and a loose part on the view inside its box', () => {
    let ws = shop()
    ws = addView(ws, ROOT_VIEW_ID, 'Wiring', false)
    const wiring = ws.views.at(-1)!.id
    ws = placeObject(ws, wiring, 'Checkout', { x: 600, y: 600 })
    ws = keptPorts(placeObject(ws, wiring, 'orders', { x: 0, y: 0 }))
    expect(view(ws, wiring).attached).toEqual({ orders: 'Checkout' })
    expect(onBorder(box(ws, 'orders', wiring), box(ws, 'Checkout', wiring))).toBe(true)
    const inside = drillDown(ws, ROOT_VIEW_ID, 'Checkout')!
    ws = keptPorts(placeObject(inside.workspace, inside.viewId, 'orders'))
    expect(view(ws, inside.viewId).attached).toBeUndefined()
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
