import { describe, it, expect } from 'vitest'
import { bookshopExample } from '../examples'
import { mermaidFormat } from '../mermaid'
import { validateDiagram } from '../model'
import {
  CARD,
  FRAME,
  ROOT_VIEW_ID,
  flowLines,
  frameBoxes,
  isFlow,
  liftedConnections,
  drillDown,
  findViewInside,
  syncView,
  validateWorkspace,
  viewToDiagram,
} from '../workspace'
import type { Workspace } from '../workspace'

const kinds = (ws: Workspace) =>
  Object.fromEntries(
    (['person', 'softwareSystem', 'container', 'component', 'infrastructureNode'] as const).map((kind) => [
      kind,
      ws.model.objects.filter((o) => o.kind === kind).length,
    ]),
  )

describe('bookshopExample', () => {
  const ws = bookshopExample()

  it('is a valid workspace and the same every time', () => {
    validateWorkspace(ws)
    expect(bookshopExample()).toEqual(ws)
  })

  it('is big enough to be a real test of the editor', () => {
    expect(kinds(ws)).toEqual({ person: 5, softwareSystem: 17, container: 10, component: 4, infrastructureNode: 1 })
    expect(ws.model.connections.length).toBeGreaterThanOrEqual(35)
    expect(ws.model.objects.filter((o) => o.external)).toHaveLength(7)
  })

  it('follows what c4model.com asks of elements and relationships', () => {
    for (const object of ws.model.objects) {
      expect(object.description, object.name).toBeTruthy()
      if (object.kind === 'container' || object.kind === 'component') {
        expect(object.technology, object.name).toBeTruthy()
      }
    }
    for (const connection of ws.model.connections) {
      expect(connection.label, connection.id).toBeTruthy()
      expect(connection.label).not.toBe('Uses')
    }
  })

  it('shows every person and software system on the landscape, each in its own place', () => {
    const landscape = ws.views.find((v) => v.id === ROOT_VIEW_ID)!
    expect(Object.keys(landscape.positions)).toHaveLength(22)
    expect(syncView(ws, ROOT_VIEW_ID)).toBe(ws)
    const places = Object.values(landscape.positions).map((p) => `${p.x},${p.y}`)
    expect(new Set(places).size).toBe(places.length)
  })

  it('has diagrams inside two systems and one container, and each exports as Mermaid', () => {
    expect(findViewInside(ws, 'WebShop')).toMatchObject({ scope: 'WebShop' })
    expect(findViewInside(ws, 'OrderManagement')).toMatchObject({ scope: 'OrderManagement' })
    expect(findViewInside(ws, 'ShopAPI')).toMatchObject({ scope: 'ShopAPI' })
    // A flow is told as a sequence diagram (J13), and Mermaid's C4 diagrams have no
    // infrastructure node (J82): the diagrams of the model's structure.
    const infrastructure = new Set(ws.model.objects.filter((o) => o.kind === 'infrastructureNode').map((o) => o.id))
    for (const view of ws.views.filter((v) => !isFlow(v) && !Object.keys(v.positions).some((id) => infrastructure.has(id)))) {
      const diagram = viewToDiagram(ws, view.id)
      validateDiagram(diagram)
      expect(mermaidFormat.parse(mermaidFormat.serialize(diagram))).toEqual(diagram)
    }
  })

  it('shows on the Overview what the Web Shop reaches through its parts', () => {
    const fromShop = liftedConnections(ws, ROOT_VIEW_ID).filter((l) => l.from === 'WebShop')
    expect([...new Set(fromShop.map((l) => l.to))].sort()).toEqual(['CustomerAccounts', 'OrderManagement', 'Payments'])
  })

  it('stays a valid workspace when every diagram is opened, and each then draws every connection of its parts', () => {
    const opened = ws.views.reduce((all, view) => syncView(all, view.id), ws)
    validateWorkspace(opened)
    // The first view of each box: nothing comes onto an added view or a flow by itself (J51, J13),
    // and an infrastructure node stands only on the views it was put on, its connections with it (J82).
    const infrastructure = new Set(opened.model.objects.filter((o) => o.kind === 'infrastructureNode').map((o) => o.id))
    for (const view of opened.views.filter((v) => v.scope !== undefined && v.name === undefined)) {
      const parts = new Set(opened.model.objects.filter((o) => o.parent === view.scope).map((o) => o.id))
      const inner = new Set(opened.model.objects.filter((o) => o.parent !== undefined && parts.has(o.parent)).map((o) => o.id))
      const theirs = opened.model.connections
        .filter((c) => !infrastructure.has(c.from) && !infrastructure.has(c.to))
        .filter((c) => (parts.has(c.from) && !inner.has(c.to)) || (parts.has(c.to) && !inner.has(c.from)))
      expect(view.connections, view.id).toEqual(expect.arrayContaining(theirs.map((c) => c.id)))
    }
  })

  it('stands every card from elsewhere clear of the frame inside a box', () => {
    const objects = new Map(ws.model.objects.map((o) => [o.id, o]))
    const within = (id: string, scope: string) => {
      for (let at = objects.get(id)?.parent; at !== undefined; at = objects.get(at)?.parent) if (at === scope) return true
      return false
    }
    const looked: string[] = []
    for (const view of ws.views.filter((v) => v.scope !== undefined)) {
      const box = (id: string) => ({ ...view.positions[id]!, ...(view.sizes?.[id] ?? CARD) })
      const ids = Object.keys(view.positions)
      const inside = ids.filter((id) => within(id, view.scope!)).map(box)
      const frame = {
        left: Math.min(...inside.map((c) => c.x)) - FRAME.side,
        top: Math.min(...inside.map((c) => c.y)) - FRAME.top,
        right: Math.max(...inside.map((c) => c.x + c.width)) + FRAME.side,
        bottom: Math.max(...inside.map((c) => c.y + c.height)) + FRAME.bottom,
      }
      for (const id of ids.filter((id) => !within(id, view.scope!))) {
        const c = box(id)
        looked.push(id)
        const clear = c.x + c.width <= frame.left || c.x >= frame.right || c.y + c.height <= frame.top || c.y >= frame.bottom
        expect(clear, `${objects.get(id)?.name} on the frame of ${objects.get(view.scope!)?.name}`).toBe(true)
      }
    }
    expect(looked).not.toEqual([])
  })

  it('tells a flow, "Checkout" inside the Shop API: numbered steps along connections of the model, a reply among them', () => {
    const flow = ws.views.find((v) => v.name === 'Checkout')!
    expect(flow).toMatchObject({ scope: 'ShopAPI' })
    expect(isFlow(flow)).toBe(true)
    const steps = flow.flow!.steps
    expect(steps.map((s) => s.text)).toEqual(['Reads the basket', 'Loads the basket', 'Starts the payment', 'Confirms the payment', 'Places the order'])
    expect(steps.filter((s) => s.reverse)).toHaveLength(1)
    // Each step goes along a connection that is there, and its ends are cards of the flow.
    const connections = new Map(ws.model.connections.map((c) => [c.id, c]))
    for (const step of steps) {
      const along = connections.get(step.connection)!
      expect(along, step.text).toBeDefined()
      expect(flow.positions, step.text).toHaveProperty(along.from)
      expect(flow.positions, step.text).toHaveProperty(along.to)
    }
    expect(flowLines(ws, flow.id).map((line) => line.label)).toContain('3. Starts the payment [HTTPS/JSON]')
  })

  it('has a deployment view of the Overview: nested frames for the deployment nodes, and an infrastructure node there only', () => {
    const deployment = ws.views.find((v) => v.name === 'Deployment')!
    expect(deployment.scope).toBeUndefined()
    expect(isFlow(deployment)).toBe(false)
    const groups = deployment.groups ?? []
    // Typed as C4 has them, at least one frame inside another, two drawn as a cloud draws them.
    for (const group of groups) expect(group.type, group.name).toMatch(/^Deployment Node/)
    expect(groups.filter((g) => g.parent !== undefined).length).toBeGreaterThanOrEqual(2)
    expect(groups.filter((g) => g.style !== undefined).length).toBeGreaterThanOrEqual(2)
    expect(frameBoxes(deployment).size).toBe(groups.length)
    // The containers of the Web Shop are placed there as their instances: the same objects.
    expect(deployment.positions).toHaveProperty('ShopAPI')
    expect(deployment.positions).toHaveProperty('ProductDatabase')
    const node = ws.model.objects.find((o) => o.kind === 'infrastructureNode')!
    expect(node).toMatchObject({ name: 'Load Balancer' })
    expect(node.technology).toBeTruthy()
    expect(ws.views.filter((v) => v.positions[node.id] !== undefined)).toEqual([deployment])
    expect(ws.model.connections.some((c) => c.from === node.id && c.to === 'ShopAPI' && c.label && c.technology)).toBe(true)
  })

  it('keeps its first edition for the changes made on it before the flow and the deployment came', () => {
    const first = bookshopExample(1)
    validateWorkspace(first)
    expect(first.views.some((v) => v.name !== undefined)).toBe(false)
    expect(first.model.objects.some((o) => o.kind === 'infrastructureNode')).toBe(false)
    // The rest is the same: the second edition only adds.
    expect(ws.model.objects.slice(0, first.model.objects.length)).toEqual(first.model.objects)
    expect(ws.model.connections.slice(0, first.model.connections.length)).toEqual(first.model.connections)
  })
})
