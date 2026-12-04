import { describe, it, expect } from 'vitest'
import { CONTRACT_DIAGRAMS } from '../contract'
import { applyEvent, describeEvent } from '../events'
import { bookshopExample } from '../examples'
import { flowchartFormat } from '../flowchart'
import { mermaidFormat } from '../mermaid'
import {
  ROOT_VIEW_ID,
  addObject,
  diagramOfView,
  drillDown,
  emptyWorkspace,
  findViewInside,
  importDiagram,
  importedLines,
  openView,
  validateWorkspace,
} from '../workspace'
import type { Workspace } from '../workspace'

const J2 = CONTRACT_DIAGRAMS[0]!
const FRAMED = CONTRACT_DIAGRAMS[3]!
const view = (ws: Workspace, id: string) => ws.views.find((v) => v.id === id)!
const names = (ws: Workspace, id: string) =>
  Object.keys(view(ws, id).positions).map((o) => ws.model.objects.find((x) => x.id === o)!.name)

describe('importDiagram', () => {
  it('puts people and systems on the open diagram, where they are wanted, with their connections', () => {
    const ws = importDiagram(emptyWorkspace(), ROOT_VIEW_ID, J2, { customer: { x: 400, y: 300 } })
    validateWorkspace(ws)
    expect(names(ws, ROOT_VIEW_ID)).toEqual(['Customer', 'Online Shop'])
    expect(view(ws, ROOT_VIEW_ID).positions.Customer).toEqual({ x: 400, y: 300 })
    expect(ws.model.connections).toEqual([{ id: 'c1', from: 'Customer', to: 'OnlineShop', label: 'Places orders in' }])
    expect(view(ws, ROOT_VIEW_ID).connections).toEqual(['c1'])
  })

  it('names new objects after the file, beside what has the same name already', () => {
    const once = importDiagram(emptyWorkspace(), ROOT_VIEW_ID, J2)
    const twice = importDiagram(once, ROOT_VIEW_ID, J2)
    validateWorkspace(twice)
    expect(twice.model.objects.map((o) => o.id)).toEqual(['Customer', 'OnlineShop', 'Customer2', 'OnlineShop2'])
    expect(twice.model.connections.map((c) => [c.id, c.from, c.to])).toEqual([
      ['c1', 'Customer', 'OnlineShop'],
      ['c2', 'Customer2', 'OnlineShop2'],
    ])
  })

  it('makes a new system of the boundary, with its containers on its own diagram', () => {
    const ws = importDiagram(emptyWorkspace(), ROOT_VIEW_ID, FRAMED)
    validateWorkspace(ws)
    expect(names(ws, ROOT_VIEW_ID)).toEqual(['Online Shop', 'Customer', 'Mail Service'])
    const inside = findViewInside(ws, 'OnlineShop')!
    expect(names(ws, inside.id)).toEqual(['Web App', 'API'])
    expect(ws.model.objects.find((o) => o.name === 'API')).toMatchObject({ parent: 'OnlineShop', technology: 'Go', description: 'Takes orders' })
    // The connections of the containers are made inside the system, and show one level up too.
    const shown = diagramOfView(openView(ws, ROOT_VIEW_ID), ROOT_VIEW_ID)
    // One connection each: the line says it.
    expect(shown.relationships).toContainEqual({ from: 'Customer', to: 'OnlineShop', label: 'Shops in' })
    expect(diagramOfView(ws, inside.id).relationships).toContainEqual({ from: 'WebApp', to: 'API', label: 'Calls', technology: 'HTTPS' })
  })

  it("takes the open diagram's object as the boundary of the same kind", () => {
    let ws = addObject(emptyWorkspace(), ROOT_VIEW_ID, 'softwareSystem', 'Shop')
    const context = drillDown(ws, ROOT_VIEW_ID, 'Shop')!
    const inside = drillDown(context.workspace, context.viewId, 'Shop')!
    ws = importDiagram(inside.workspace, inside.viewId, FRAMED)
    validateWorkspace(ws)
    expect(ws.model.objects.filter((o) => o.parent === 'Shop').map((o) => o.name)).toEqual(['Web App', 'API'])
    expect(names(ws, inside.viewId)).toEqual(expect.arrayContaining(['Customer', 'Web App', 'API', 'Mail Service']))
    expect(ws.model.objects.some((o) => o.name === 'Online Shop')).toBe(false)
  })

  it('takes containers anywhere, on the Overview too: no kind needs something to live in', () => {
    const containers = CONTRACT_DIAGRAMS[1]!
    const ws = importDiagram(emptyWorkspace(), ROOT_VIEW_ID, containers)
    validateWorkspace(ws)
    expect(names(ws, ROOT_VIEW_ID)).toEqual(['Customer', 'API', 'Database', 'Payment Provider'])
    expect(ws.model.objects.every((o) => o.parent === undefined)).toBe(true)
  })

  it('takes back what diagramOfView gave: every diagram of the bookshop', () => {
    const shop = bookshopExample()
    const landscape = diagramOfView(openView(shop, ROOT_VIEW_ID), ROOT_VIEW_ID)
    const ws = importDiagram(emptyWorkspace(), ROOT_VIEW_ID, mermaidFormat.parse(mermaidFormat.serialize(landscape)))
    validateWorkspace(ws)
    const again = diagramOfView(openView(ws, ROOT_VIEW_ID), ROOT_VIEW_ID)
    expect(again.elements.map((e) => e.name).sort()).toEqual(landscape.elements.map((e) => e.name).sort())
    expect(again.relationships).toHaveLength(landscape.relationships.length)
  })

  it('is one change of the log, said in words', () => {
    const event = { type: 'diagramImported', view: ROOT_VIEW_ID, diagram: J2 } as const
    const after = applyEvent(emptyWorkspace(), event)
    expect(after.model.objects).toHaveLength(2)
    expect(describeEvent(emptyWorkspace(), event)).toBe('Imported 2 objects')
  })
})

describe('importDiagram with the sizes a file gives (#43)', () => {
  const DIAGRAM = {
    level: 'context' as const,
    elements: [
      { id: 'order', kind: 'box' as const, name: 'Order', uml: { metaclass: 'Class' as const } },
      { id: 'customer', kind: 'box' as const, name: 'Customer' },
      { id: 'web', kind: 'box' as const, name: 'web', attachedTo: 'order', uml: { metaclass: 'Port' as const } },
      { id: 'note', kind: 'box' as const, name: 'Check first', shape: 'stickyNote' as const, attachedTo: 'customer' },
      { id: 'start', kind: 'box' as const, name: 'Start', uml: { metaclass: 'Pseudostate' as const, kind: 'initial' as const } },
    ],
    relationships: [],
  }
  const PLACES = {
    order: { x: 40, y: 40, width: 400, height: 240 },
    customer: { x: 600, y: 40, width: 220, height: 120 },
    web: { x: 430, y: 100, width: 60, height: 60 },
    note: { x: 760, y: 0, width: 300, height: 300 },
    start: { x: 40, y: 400, width: 90, height: 90 },
  }

  it('gives a card the size the file says; a card that has its own size (a port, a note, a pseudostate) keeps it', () => {
    const ws = importDiagram(emptyWorkspace(), ROOT_VIEW_ID, DIAGRAM, PLACES)
    validateWorkspace(ws)
    const id = (name: string) => ws.model.objects.find((o) => o.name === name)!.id
    const shown = view(ws, ROOT_VIEW_ID)
    expect(shown.positions[id('Order')]).toEqual({ x: 40, y: 40 })
    expect(shown.sizes?.[id('Order')]).toEqual({ width: 400, height: 240 })
    // A card's usual size is kept as none.
    expect(shown.sizes?.[id('Customer')]).toBeUndefined()
    expect(shown.sizes?.[id('web')]).not.toEqual({ width: 60, height: 60 })
    expect(shown.sizes?.[id('Check first')]).toEqual({ width: 160, height: 160 })
    expect(shown.sizes?.[id('Start')]).not.toEqual({ width: 90, height: 90 })
  })

  it('does the same through the event of an import, and without sizes as before', () => {
    const ws = applyEvent(emptyWorkspace(), { type: 'diagramImported', view: ROOT_VIEW_ID, diagram: DIAGRAM, places: PLACES })
    const order = ws.model.objects.find((o) => o.name === 'Order')!.id
    expect(view(ws, ROOT_VIEW_ID).sizes?.[order]).toEqual({ width: 400, height: 240 })
    const bare = applyEvent(emptyWorkspace(), { type: 'diagramImported', view: ROOT_VIEW_ID, diagram: DIAGRAM, places: { order: { x: 40, y: 40 } } })
    expect(view(bare, ROOT_VIEW_ID).sizes?.[order]).toBeUndefined()
  })
})

describe('importedLines', () => {
  it('are the lines the open diagram draws between the imported cards, by the ids of the file, with what they say', () => {
    const diagram = flowchartFormat.parse(`flowchart LR
  subgraph shop [Online Shop]
    web[Web App]
    api[API]
  end
  web -->|Sends mail with| mail[Mail Service]
  api -->|Sends receipts with| mail
  web -->|Charges through| pay[Payments]
  pay -->|Confirms| api
  customer[Customer] -->|Buys from| pay
  customer -->|Visits| pay`)
    // One level up one line per pair of boxes and way round: its one connection's text, or how
    // many it stands for. A connection between two boxes on the diagram is a line of its own.
    expect(importedLines(emptyWorkspace(), ROOT_VIEW_ID, diagram)).toEqual([
      { from: 'customer', to: 'pay', label: 'Buys from' },
      { from: 'customer', to: 'pay', label: 'Visits' },
      { from: 'shop', to: 'mail', label: '2 connections' },
      { from: 'shop', to: 'pay', label: 'Charges through' },
      { from: 'pay', to: 'shop', label: 'Confirms' },
    ])
  })

  it('say the technology too, as the canvas does', () => {
    const ws = importDiagram(emptyWorkspace(), ROOT_VIEW_ID, J2)
    expect(importedLines(ws, ROOT_VIEW_ID, { ...J2, relationships: [{ ...J2.relationships[0]!, technology: 'HTTPS' }] })).toEqual([
      { from: 'customer', to: 'shop', label: 'Places orders in [HTTPS]' },
    ])
  })
})
