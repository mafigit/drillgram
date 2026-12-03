import { describe, it, expect } from 'vitest'
import type { ElementKind } from '../model'
import { validateDiagram } from '../model'
import { mermaidFormat } from '../mermaid'
import { d2Format } from '../d2'
import { applyEvent, describeEvent } from '../events'
import {
  CARD,
  ROOT_VIEW_ID,
  addContextView,
  addObject,
  contextViewOf,
  diagramOfView,
  emptyWorkspace,
  enclosingOf,
  enclosingStaysClear,
  ensureViewInside,
  openView,
  parseWorkspace,
  placeObject,
  removeConnections,
  removeObjects,
  renameView,
  serializeWorkspace,
  setViewEnclosing,
  syncView,
  validateWorkspace,
  viewTitle,
  viewsOf,
} from '../workspace'
import type { Connection, View, Workspace } from '../workspace'

// C4's System Context diagram (J95) and the boundary of the software system around a container
// on its Component diagram (J96, the book's Fig 5-4).

const viewOf = (ws: Workspace, id: string): View => ws.views.find((v) => v.id === id)!
const cards = (ws: Workspace, id: string) => Object.keys(viewOf(ws, id).positions).sort()

/**
 * A customer, an online shop with the containers "Web App" (with the component "Checkout") and
 * "Orders", payments with the container "Card API", and a warehouse nobody of the shop talks to.
 */
function shop(kinds: { system: ElementKind; container: ElementKind } = { system: 'softwareSystem', container: 'container' }): Workspace {
  let ws = emptyWorkspace()
  ws = addObject(ws, ROOT_VIEW_ID, 'person', 'Customer')
  ws = addObject(ws, ROOT_VIEW_ID, kinds.system, 'Online Shop')
  ws = addObject(ws, ROOT_VIEW_ID, kinds.system, 'Payments')
  ws = addObject(ws, ROOT_VIEW_ID, kinds.system, 'Warehouse')
  ws = ensureViewInside(ws, 'OnlineShop')
  ws = addObject(ws, 'inside-OnlineShop', kinds.container, 'Web App')
  ws = addObject(ws, 'inside-OnlineShop', kinds.container, 'Orders')
  ws = ensureViewInside(ws, 'WebApp')
  ws = addObject(ws, 'inside-WebApp', 'component', 'Checkout')
  ws = ensureViewInside(ws, 'Payments')
  ws = addObject(ws, 'inside-Payments', kinds.container, 'Card API')
  const connections: Connection[] = [
    { id: 'c1', from: 'Customer', to: 'OnlineShop', label: 'Shops in' },
    { id: 'c2', from: 'Checkout', to: 'Orders', label: 'Places orders in' },
    { id: 'c3', from: 'Checkout', to: 'CardAPI', label: 'Pays with' },
    { id: 'c4', from: 'Payments', to: 'Warehouse', label: 'Tells' },
  ]
  return { ...ws, model: { ...ws.model, connections } }
}

describe('a System Context view of one box (J95)', () => {
  it('shows the box and what it and its parts are connected to, each as the box on the Overview, and nothing else', () => {
    const ws = addContextView(shop(), 'OnlineShop')
    validateWorkspace(ws)
    const view = contextViewOf(ws, 'OnlineShop')!
    expect(view).toMatchObject({ context: 'OnlineShop', name: 'System Context' })
    expect(view.scope).toBeUndefined()
    // Payments stands for its Card API, which the shop's Checkout pays with; the warehouse is no neighbour.
    expect(cards(ws, view.id)).toEqual(['Customer', 'OnlineShop', 'Payments'])
    expect(viewTitle(ws, view.id)).toBe('Online Shop: System Context')
    expect(viewsOf(ws, ROOT_VIEW_ID)).toContainEqual({ id: view.id, name: 'Online Shop: System Context', context: true })
    // The diagram says what it is: a context diagram of that system, with the lines one level up.
    const diagram = diagramOfView(ws, view.id)
    expect(diagram).toMatchObject({ level: 'context', title: 'System Context View: Online Shop' })
    expect(diagram.boundary).toBeUndefined()
    expect(diagram.relationships).toEqual(
      expect.arrayContaining([
        { from: 'Customer', to: 'OnlineShop', label: 'Shops in' },
        { from: 'OnlineShop', to: 'Payments', label: 'Pays with' },
      ]),
    )
    expect(mermaidFormat.serialize(diagram)).toMatch(/^C4Context\n {2}title System Context View: Online Shop/)
  })

  it('is made once per box: a second time changes nothing', () => {
    const ws = addContextView(shop(), 'OnlineShop')
    expect(addContextView(ws, 'OnlineShop')).toBe(ws)
    expect(ws.views.filter((v) => v.context === 'OnlineShop')).toHaveLength(1)
  })

  it('is made only for a box that stands on the Overview', () => {
    const ws = shop()
    expect(addContextView(ws, 'WebApp')).toBe(ws)
    expect(addContextView(ws, 'Nowhere')).toBe(ws)
  })

  it('stays in sync: a new connection brings its neighbour, a removed one takes the card nothing brings any more', () => {
    let ws = addContextView(shop(), 'OnlineShop')
    const id = contextViewOf(ws, 'OnlineShop')!.id
    // A connection made inside the shop, to the warehouse.
    ws = { ...ws, model: { ...ws.model, connections: [...ws.model.connections, { id: 'c9', from: 'Orders', to: 'Warehouse', label: 'Ships with' }] } }
    ws = syncView(ws, id)
    validateWorkspace(ws)
    expect(cards(ws, id)).toEqual(['Customer', 'OnlineShop', 'Payments', 'Warehouse'])
    // A card put there by hand stays; one the view brought goes with its last connection.
    ws = removeConnections(ws, ['c9', 'c3'])
    ws = syncView(ws, id)
    validateWorkspace(ws)
    expect(cards(ws, id)).toEqual(['Customer', 'OnlineShop'])
    ws = placeObject(ws, id, 'Warehouse')
    ws = syncView(ws, id)
    expect(cards(ws, id)).toEqual(['Customer', 'OnlineShop', 'Warehouse'])
  })

  it('keeps its name, and goes with its box', () => {
    let ws = addContextView(shop(), 'OnlineShop')
    const id = contextViewOf(ws, 'OnlineShop')!.id
    expect(renameView(ws, id, 'Other')).toBe(ws)
    ws = removeObjects(ws, ['OnlineShop'])
    validateWorkspace(ws)
    expect(ws.views.some((v) => v.id === id)).toBe(false)
  })

  it('survives a round trip, and a saved one for a box that is gone is refused', () => {
    const made = addContextView(shop(), 'OnlineShop')
    const ws = openView(made, contextViewOf(made, 'OnlineShop')!.id)
    expect(parseWorkspace(serializeWorkspace(ws))).toEqual(ws)
    const broken = { ...ws, views: ws.views.map((v) => (v.context ? { ...v, context: 'Nowhere' } : v)) }
    expect(() => validateWorkspace(broken)).toThrow('System Context')
  })

  it('is an event: undo, the history and sharing know it', () => {
    const ws = shop()
    const event = { type: 'contextViewAdded', object: 'OnlineShop' } as const
    const after = applyEvent(ws, event)
    expect(contextViewOf(after, 'OnlineShop')).toBeDefined()
    expect(describeEvent(ws, event)).toBe('Added the System Context view of "Online Shop"')
  })
})

describe('the boundary of the box around the opened one (J96)', () => {
  const opened = (ws: Workspace = shop()) => openView(ws, 'inside-WebApp')

  it('inside a container is its software system, around the frame and the sibling containers, and nothing else', () => {
    const ws = opened()
    expect(cards(ws, 'inside-WebApp')).toEqual(['Checkout', 'Orders', 'Payments'])
    expect(enclosingOf(ws, 'inside-WebApp')).toEqual({ box: expect.objectContaining({ id: 'OnlineShop' }), members: ['Orders'] })
    // None on the Overview, inside a box on the Overview, nor on a flow.
    expect(enclosingOf(ws, ROOT_VIEW_ID)).toBeUndefined()
    expect(enclosingOf(openView(ws, 'inside-OnlineShop'), 'inside-OnlineShop')).toBeUndefined()
  })

  it('is there by default for C4 shapes, switched per view, and off by default around plain boxes', () => {
    let ws = opened()
    ws = setViewEnclosing(ws, 'inside-WebApp', false)
    validateWorkspace(ws)
    expect(enclosingOf(ws, 'inside-WebApp')).toBeUndefined()
    ws = setViewEnclosing(ws, 'inside-WebApp', true)
    expect(enclosingOf(ws, 'inside-WebApp')).toBeDefined()
    expect(setViewEnclosing(ws, 'inside-WebApp', true)).toBe(ws)
    expect(setViewEnclosing(ws, ROOT_VIEW_ID, true)).toBe(ws)

    const plain = opened(shop({ system: 'box', container: 'box' }))
    expect(enclosingOf(plain, 'inside-WebApp')).toBeUndefined()
    const shown = setViewEnclosing(plain, 'inside-WebApp', true)
    validateWorkspace(shown)
    expect(enclosingOf(shown, 'inside-WebApp')).toMatchObject({ members: ['Orders'] })
    expect(parseWorkspace(serializeWorkspace(shown))).toEqual(shown)
  })

  it('is an event', () => {
    const ws = opened()
    const event = { type: 'viewEnclosingSet', view: 'inside-WebApp', shown: false } as const
    expect(enclosingOf(applyEvent(ws, event), 'inside-WebApp')).toBeUndefined()
    expect(describeEvent(ws, event)).toBe('Hid the boundary of "Online Shop" on Web App')
    expect(describeEvent(ws, { ...event, shown: true })).toBe('Drew the boundary of "Online Shop" on Web App')
  })

  it('keeps cards that are not in it out, and its siblings in, as a frame does', () => {
    const ws = opened()
    const view = viewOf(ws, 'inside-WebApp')
    const at = (id: string) => view.positions[id]!
    // Payments into the boundary, beside the sibling: refused.
    expect(enclosingStaysClear(ws, 'inside-WebApp', { Payments: { x: at('Orders').x + CARD.width + 30, y: at('Orders').y } })).toBe(false)
    // The sibling far beyond Payments takes the boundary over it: refused.
    expect(enclosingStaysClear(ws, 'inside-WebApp', { Orders: { x: at('Payments').x + 2000, y: at('Payments').y } })).toBe(false)
    // Far away from all, Payments is fine; and so is the sibling next to the frame.
    expect(enclosingStaysClear(ws, 'inside-WebApp', { Payments: { x: at('Payments').x, y: at('Payments').y + 3000 } })).toBe(true)
    // Without a boundary there is nothing to keep clear.
    expect(enclosingStaysClear(setViewEnclosing(ws, 'inside-WebApp', false), 'inside-WebApp', { Payments: { x: at('Orders').x + CARD.width + 30, y: at('Orders').y } })).toBe(true)
  })

  it('is sized by no sticky note: one far out inside the box takes it over no card (J69)', () => {
    const ws = addObject(opened(), 'inside-WebApp', 'box', 'Todo', { shape: 'stickyNote' })
    const at = viewOf(ws, 'inside-WebApp').positions.Payments!
    expect(enclosingStaysClear(ws, 'inside-WebApp', { Todo: { x: at.x + 2000, y: at.y } })).toBe(true)
  })

  it('is written by the export: around the frame and the siblings, nested in Mermaid and D2', () => {
    const diagram = diagramOfView(opened(), 'inside-WebApp')
    expect(diagram.boundary).toMatchObject({ id: 'WebApp', kind: 'container', members: ['Checkout'] })
    expect(diagram.enclosing).toEqual({ id: 'OnlineShop', kind: 'softwareSystem', name: 'Online Shop', members: ['Orders'] })
    validateDiagram(diagram)
    const mermaid = mermaidFormat.serialize(diagram)
    expect(mermaid).toMatch(/System_Boundary\(OnlineShop, "Online Shop"\) \{\n\s+Container\(Orders[^\n]*\n\s+Container_Boundary\(WebApp, "Web App"\) \{\n\s+Component\(Checkout/)
    expect(mermaidFormat.parse(mermaid)).toEqual(diagram)
    const d2 = d2Format.serialize(diagram)
    expect(d2).toContain('"OnlineShop": "Online Shop\\n[Software System]" {')
    expect(d2).toContain('"OnlineShop"."WebApp"."Checkout" -> "OnlineShop"."Orders"')
    expect(d2Format.parse(d2)).toEqual(diagram)
    // Switched off, no word of it.
    expect(diagramOfView(setViewEnclosing(opened(), 'inside-WebApp', false), 'inside-WebApp').enclosing).toBeUndefined()
  })

  it('is refused by the check of a diagram when it holds what the boundary holds', () => {
    const diagram = diagramOfView(opened(), 'inside-WebApp')
    expect(() => validateDiagram({ ...diagram, enclosing: { ...diagram.enclosing!, members: ['Checkout'] } })).toThrow('enclosing')
    expect(() => validateDiagram({ ...diagram, boundary: undefined })).toThrow('enclosing')
  })
})
