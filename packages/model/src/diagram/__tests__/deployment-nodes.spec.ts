import { describe, it, expect } from 'vitest'
import fc from 'fast-check'
import { d2Format } from '../d2'
import { writableAsMermaid } from '../mermaid'
import {
  ROOT_VIEW_ID,
  addObject,
  addView,
  breadcrumb,
  connect,
  connectable,
  diagramOfView,
  drillDown,
  emptyWorkspace,
  ensureViewInside,
  frameOfView,
  holdsCard,
  liftedConnections,
  openView,
  parseWorkspace,
  placeObject,
  placeableObjects,
  removeCards,
  serializeWorkspace,
  syncView,
  validateWorkspace,
  viewTitle,
  viewsOf,
} from '../workspace'
import type { View, Workspace } from '../workspace'

// C4's deployment node (c4model.com: a physical server, a virtual machine, a Docker container,
// an execution environment), a box like any other that can be opened (J83). Inside it stand its
// own nodes, one level at a time, and the containers deployed in it: the containers themselves,
// placed on the view inside the node, not copies. A connection between two containers is drawn
// on a node's diagram between the nodes they are deployed in. Nothing of a node comes onto the
// static diagrams by itself.

const viewOf = (ws: Workspace, id: string): View => ws.views.find((v) => v.id === id)!
const cards = (ws: Workspace, id: string) => Object.keys(viewOf(ws, id).positions).sort()

/**
 * The online shop with its containers "API" and "Database", "API" connected to "Database"; a view
 * "Deployment" of the Overview (`view-1`) with the node "Data centre", which holds the nodes
 * "web-01" and "db-01"; "API" is deployed in "web-01", "Database" in "db-01".
 */
function deployment(): Workspace {
  let ws = emptyWorkspace()
  ws = addObject(ws, ROOT_VIEW_ID, 'softwareSystem', 'Online Shop')
  ws = ensureViewInside(ws, 'OnlineShop')
  ws = addObject(ws, 'inside-OnlineShop', 'container', 'API', { technology: 'Go' })
  ws = addObject(ws, 'inside-OnlineShop', 'container', 'Database', { technology: 'PostgreSQL' })
  ws = connect(ws, 'inside-OnlineShop', 'API', 'Database', 'Reads from and writes to')
  ws = addView(ws, ROOT_VIEW_ID, 'Deployment', false)
  ws = addObject(ws, 'view-1', 'deploymentNode', 'Data centre', { technology: 'Hetzner' })
  ws = drillDown(ws, 'view-1', 'Datacentre')!.workspace
  ws = addObject(ws, 'inside-Datacentre', 'deploymentNode', 'web-01', { technology: 'Ubuntu' })
  ws = addObject(ws, 'inside-Datacentre', 'deploymentNode', 'db-01', { technology: 'Ubuntu' })
  ws = drillDown(ws, 'inside-Datacentre', 'web01')!.workspace
  ws = placeObject(ws, 'inside-web01', 'API')
  ws = drillDown(ws, 'inside-Datacentre', 'db01')!.workspace
  ws = placeObject(ws, 'inside-db01', 'Database')
  return ws
}

describe('a deployment node', () => {
  it('is a box with a name, a description and a technology, its nodes inside it', () => {
    const ws = deployment()
    const node = ws.model.objects.find((o) => o.id === 'web01')
    expect(node).toEqual({ id: 'web01', kind: 'deploymentNode', name: 'web-01', parent: 'Datacentre', technology: 'Ubuntu' })
    expect(ws.model.objects.find((o) => o.id === 'Datacentre')).toEqual({ id: 'Datacentre', kind: 'deploymentNode', name: 'Data centre', technology: 'Hetzner' })
    validateWorkspace(ws)
  })

  it('opens one level at a time: its own nodes, then the containers deployed in them', () => {
    const ws = deployment()
    expect(cards(openView(ws, 'view-1'), 'view-1')).toEqual(['Datacentre'])
    expect(cards(openView(ws, 'inside-Datacentre'), 'inside-Datacentre')).toEqual(['db01', 'web01'])
    // Each with what it is connected to around its frame, as where that runs.
    expect(cards(openView(ws, 'inside-web01'), 'inside-web01')).toEqual(['API', 'db01'])
    expect(cards(openView(ws, 'inside-db01'), 'inside-db01')).toEqual(['Database', 'web01'])
  })

  it('holds the containers deployed in it in its frame, and only on its own diagram', () => {
    const ws = deployment()
    expect(holdsCard(ws, 'inside-web01', 'API')).toBe(true)
    expect(holdsCard(ws, 'inside-db01', 'API')).toBe(false)
    expect(holdsCard(ws, 'inside-Datacentre', 'web01')).toBe(true)
    // A container's own system keeps it as its part, as before.
    expect(holdsCard(ws, 'inside-OnlineShop', 'API')).toBe(true)
    expect(holdsCard(ws, ROOT_VIEW_ID, 'OnlineShop')).toBe(false)
  })

  it('draws a connection between containers between the nodes they are deployed in', () => {
    const ws = openView(deployment(), 'inside-Datacentre')
    expect(liftedConnections(ws, 'inside-Datacentre')).toEqual([
      { from: 'web01', to: 'db01', connections: [{ id: 'c1', from: 'API', to: 'Database', label: 'Reads from and writes to' }] },
    ])
    // One level up both are inside one card: no line.
    expect(liftedConnections(openView(ws, 'view-1'), 'view-1')).toEqual([])
  })

  it('shows the connections between containers deployed in it as its own', () => {
    let ws = deployment()
    ws = placeObject(ws, 'inside-web01', 'Database')
    ws = syncView(ws, 'inside-web01')
    expect(viewOf(ws, 'inside-web01').connections).toEqual(['c1'])
    expect(liftedConnections(ws, 'inside-web01')).toEqual([])
  })

  it('connects what is deployed in it on its diagram', () => {
    let ws = deployment()
    ws = addObject(ws, 'inside-web01', 'container', 'Cache')
    expect(connectable(ws, 'inside-web01', 'API', 'Cache')).toBe(true)
  })

  it('comes onto no static diagram by itself, and nothing of it comes there', () => {
    const ws = openView(openView(deployment(), ROOT_VIEW_ID), 'inside-OnlineShop')
    expect(cards(ws, ROOT_VIEW_ID)).toEqual(['OnlineShop'])
    expect(cards(ws, 'inside-OnlineShop')).toEqual(['API', 'Database'])
    expect(viewOf(ws, 'inside-OnlineShop').connections).toEqual(['c1'])
    expect(liftedConnections(ws, ROOT_VIEW_ID)).toEqual([])
    validateWorkspace(ws)
  })

  it('brings its neighbours around its frame as any box does, each where it runs', () => {
    let ws = deployment()
    // An external system the API calls, deployed nowhere: it stands as itself.
    ws = addObject(ws, ROOT_VIEW_ID, 'softwareSystem', 'Payments', { external: true })
    ws = openView(ws, 'inside-OnlineShop')
    ws = placeObject(ws, 'inside-OnlineShop', 'Payments')
    ws = connect(ws, 'inside-OnlineShop', 'API', 'Payments', 'Charges through')
    // A gateway in another node in front of the API: it stands as that node.
    ws = addObject(ws, 'view-1', 'deploymentNode', 'Cloud')
    ws = drillDown(ws, 'view-1', 'Cloud')!.workspace
    ws = addObject(ws, 'inside-Cloud', 'infrastructureNode', 'Gateway')
    ws = placeObject(ws, 'inside-Cloud', 'API')
    ws = connect(ws, 'inside-Cloud', 'Gateway', 'API', 'Forwards to')
    ws = removeCards(ws, 'inside-Cloud', ['API'])
    // On a node's diagram: the external system, the node of the gateway, and the node the database runs in.
    expect(cards(openView(ws, 'inside-web01'), 'inside-web01')).toEqual(['API', 'Cloud', 'Payments', 'db01'])
    expect(liftedConnections(openView(ws, 'inside-web01'), 'inside-web01')).toEqual(
      expect.arrayContaining([
        { from: 'API', to: 'db01', connections: [expect.objectContaining({ id: 'c1' })] },
        { from: 'Cloud', to: 'API', connections: [expect.objectContaining({ label: 'Forwards to' })] },
      ]),
    )
    // One level up the database is inside: no card for it.
    expect(cards(openView(ws, 'inside-Datacentre'), 'inside-Datacentre')).toEqual(['Cloud', 'Payments', 'db01', 'web01'])
    // A structure diagram gets no deployment node around its frame.
    expect(cards(openView(ws, 'inside-OnlineShop'), 'inside-OnlineShop')).toEqual(['API', 'Database', 'Payments'])
    validateWorkspace(openView(openView(ws, 'inside-web01'), 'inside-Datacentre'))
  })

  it('deploys only what was put in it: a neighbour around its frame is not deployed and brings no more', () => {
    let ws = deployment()
    ws = addObject(ws, ROOT_VIEW_ID, 'softwareSystem', 'Payments', { external: true })
    ws = addObject(ws, ROOT_VIEW_ID, 'softwareSystem', 'Bank', { external: true })
    ws = connect(ws, ROOT_VIEW_ID, 'Payments', 'Bank', 'Settles with')
    ws = openView(ws, 'inside-OnlineShop')
    ws = placeObject(ws, 'inside-OnlineShop', 'Payments')
    ws = connect(ws, 'inside-OnlineShop', 'API', 'Payments', 'Charges through')
    ws = openView(openView(ws, 'inside-web01'), 'inside-web01')
    expect(cards(ws, 'inside-web01')).toEqual(['API', 'Payments', 'db01'])
    expect(holdsCard(ws, 'inside-web01', 'Payments')).toBe(false)
    expect(holdsCard(ws, 'inside-web01', 'API')).toBe(true)
    // One level up Payments is no part of web-01: it stands around the frame, and Bank does not come.
    ws = openView(ws, 'inside-Datacentre')
    expect(cards(ws, 'inside-Datacentre')).toEqual(['Payments', 'db01', 'web01'])
    validateWorkspace(ws)
  })

  it('keeps what a workspace saved before deployments were written down deploys, and checks them', () => {
    const ws = openView(deployment(), 'inside-Datacentre')
    const old = JSON.parse(serializeWorkspace(ws))
    for (const view of old.views ?? old.workspace?.views ?? []) delete view.deployed
    const read = parseWorkspace(JSON.stringify(old))
    expect(holdsCard(read, 'inside-web01', 'API')).toBe(true)
    expect(liftedConnections(read, 'inside-Datacentre').map(({ from, to }) => [from, to])).toEqual([['web01', 'db01']])
    const wrong = { ...ws, views: ws.views.map((v) => (v.id === 'inside-web01' ? { ...v, deployed: ['Database'] } : v)) }
    expect(() => validateWorkspace(wrong)).toThrow()
  })

  it('reads a node that deploys nothing itself as it was: its neighbours around the frame stay outside', () => {
    // The Datacentre holds two nodes and deploys nothing itself; Payments stands around its frame.
    let ws = deployment()
    ws = addObject(ws, ROOT_VIEW_ID, 'softwareSystem', 'Payments', { external: true })
    ws = openView(ws, 'inside-OnlineShop')
    ws = placeObject(ws, 'inside-OnlineShop', 'Payments')
    ws = connect(ws, 'inside-OnlineShop', 'API', 'Payments', 'Charges through')
    ws = openView(openView(ws, 'inside-web01'), 'inside-Datacentre')
    expect(cards(ws, 'inside-Datacentre')).toEqual(['Payments', 'db01', 'web01'])
    expect(holdsCard(ws, 'inside-Datacentre', 'Payments')).toBe(false)
    const read = parseWorkspace(serializeWorkspace(ws))
    expect(holdsCard(read, 'inside-Datacentre', 'Payments')).toBe(false)
    expect(viewOf(read, 'inside-Datacentre').deployed).toBeUndefined()
    expect(frameOfView(read, 'inside-Datacentre')).toEqual(frameOfView(ws, 'inside-Datacentre'))
  })

  it('deploys a card that stands around its frame when it is put in', () => {
    let ws = deployment()
    ws = addObject(ws, ROOT_VIEW_ID, 'softwareSystem', 'Mail')
    ws = openView(ws, 'inside-OnlineShop')
    ws = placeObject(ws, 'inside-OnlineShop', 'Mail')
    ws = connect(ws, 'inside-OnlineShop', 'API', 'Mail', 'Sends mail through')
    ws = openView(ws, 'inside-web01')
    expect(holdsCard(ws, 'inside-web01', 'Mail')).toBe(false)
    expect(placeableObjects(ws, 'inside-web01').map((o) => o.id)).toContain('Mail')
    ws = placeObject(ws, 'inside-web01', 'Mail')
    expect(holdsCard(ws, 'inside-web01', 'Mail')).toBe(true)
    expect(placeableObjects(ws, 'inside-web01').map((o) => o.id)).not.toContain('Mail')
    validateWorkspace(ws)
  })

  it('takes a software system made of containers for its containers: no neighbour for its own connections', () => {
    let ws = deployment()
    // Mail is deployed in web-01; the shop as a whole sends mail through it.
    ws = addObject(ws, ROOT_VIEW_ID, 'softwareSystem', 'Mail')
    ws = connect(ws, ROOT_VIEW_ID, 'OnlineShop', 'Mail', 'Sends mail through')
    ws = placeObject(ws, 'inside-web01', 'Mail')
    ws = openView(ws, 'inside-web01')
    // Not "Online Shop" around the frame: its containers stand where they run.
    expect(cards(ws, 'inside-web01')).toEqual(['API', 'Mail', 'db01'])
    expect(liftedConnections(ws, 'inside-web01').map(({ from, to }) => [from, to])).toEqual([['API', 'db01']])
    validateWorkspace(ws)
  })

  it('takes a neighbour it put around the frame off again when it no longer stands for a connection', () => {
    let ws = deployment()
    // While only API is deployed in a new node, Database stands around it as the node it runs in.
    ws = addObject(ws, 'inside-Datacentre', 'deploymentNode', 'web-02')
    ws = drillDown(ws, 'inside-Datacentre', 'web02')!.workspace
    ws = removeCards(ws, 'inside-db01', ['Database'])
    ws = removeCards(ws, 'inside-web01', ['API'])
    ws = placeObject(ws, 'inside-web02', 'API')
    ws = openView(ws, 'inside-web02')
    // Database is deployed nowhere now: it stands as its system.
    expect(cards(ws, 'inside-web02')).toEqual(['API', 'OnlineShop'])
    // Deployed here too, the system around the frame stands for nothing any more: it goes.
    ws = placeObject(ws, 'inside-web02', 'Database')
    ws = openView(ws, 'inside-web02')
    expect(cards(ws, 'inside-web02')).toEqual(['API', 'Database'])
    validateWorkspace(ws)
  })

  it('keeps a card somebody put around the frame, whatever it stands for', () => {
    let ws = deployment()
    ws = addObject(ws, ROOT_VIEW_ID, 'person', 'Operator')
    ws = placeObject(ws, 'inside-web01', 'Operator')
    ws = openView(openView(ws, 'inside-web01'), 'inside-web01')
    expect(cards(ws, 'inside-web01')).toContain('Operator')
    validateWorkspace(ws)
  })

  it('calls its first view "Deployment" and says so in the title', () => {
    const ws = deployment()
    expect(viewsOf(ws, 'inside-web01')).toEqual([{ id: 'inside-web01', name: 'Deployment' }])
    expect(viewTitle(ws, 'inside-web01')).toBe('Deployment: web-01')
    // Any other box keeps its "Structure", titled by its name.
    expect(viewsOf(ws, 'inside-OnlineShop')[0]!.name).toBe('Structure')
    expect(viewTitle(ws, 'inside-OnlineShop')).toBe('Online Shop')
    expect(diagramOfView(openView(ws, 'inside-web01'), 'inside-web01').title).toBe('Deployment: web-01')
  })

  it('leads the breadcrumb back through the view each node was opened from', () => {
    const ws = deployment()
    expect(breadcrumb(ws, 'inside-web01')).toEqual([
      { viewId: 'view-1', label: 'Overview: Deployment' },
      { viewId: 'inside-Datacentre', label: 'Data centre' },
      { viewId: 'inside-web01', label: 'web-01' },
    ])
    // A system on the Overview's own diagram: back to that one, as before.
    expect(breadcrumb(ws, 'inside-OnlineShop')).toEqual([
      { viewId: ROOT_VIEW_ID, label: 'Overview' },
      { viewId: 'inside-OnlineShop', label: 'Online Shop' },
    ])
  })

  it('lets the card of a deployed container be taken off its diagram, the container staying in its system', () => {
    const ws = removeCards(deployment(), 'inside-web01', ['API'])
    expect(cards(ws, 'inside-web01')).toEqual([])
    expect(ws.model.objects.some((o) => o.id === 'API')).toBe(true)
    expect(liftedConnections(openView(ws, 'inside-Datacentre'), 'inside-Datacentre')).toEqual([])
    validateWorkspace(ws)
  })

  it('rolls an infrastructure node that stands in it up into its card', () => {
    let ws = deployment()
    ws = addObject(ws, 'inside-Datacentre', 'infrastructureNode', 'Switch')
    ws = addObject(ws, 'inside-web01', 'infrastructureNode', 'Bridge')
    ws = placeObject(ws, 'inside-web01', 'Switch')
    ws = connect(ws, 'inside-web01', 'Switch', 'Bridge', 'Connects through')
    expect(liftedConnections(openView(ws, 'inside-Datacentre'), 'inside-Datacentre')).toContainEqual(
      { from: 'Switch', to: 'web01', connections: [{ id: 'c2', from: 'Switch', to: 'Bridge', label: 'Connects through' }] },
    )
  })

  it('is kept by a saved workspace and checked when one is read', () => {
    const ws = openView(deployment(), 'inside-Datacentre')
    expect(parseWorkspace(serializeWorkspace(ws))).toEqual(ws)
  })

  it('is written by D2 as a deployment node, and Mermaid writes the diagram with it as a container', () => {
    const ws = openView(deployment(), 'inside-Datacentre')
    const d2 = d2Format.serialize(diagramOfView(ws, 'inside-Datacentre'))
    expect(d2).toContain('"web01": "web-01\\n[Deployment Node: Ubuntu]"')
    expect(d2Format.parse(d2).elements.find((e) => e.id === 'web01')?.kind).toBe('deploymentNode')
    expect(writableAsMermaid(diagramOfView(ws, 'inside-Datacentre')).elements.every((e) => e.kind !== 'deploymentNode')).toBe(true)
  })

  it('keeps any sequence of deployments a workspace that the check accepts', () => {
    const nodes = ['web01', 'db01'] as const
    const containers = ['API', 'Database'] as const
    fc.assert(
      fc.property(
        fc.array(fc.record({ node: fc.constantFrom(...nodes), container: fc.constantFrom(...containers), off: fc.boolean() }), { maxLength: 8 }),
        (steps) => {
          let ws = deployment()
          for (const { node, container, off } of steps) {
            ws = off ? removeCards(ws, `inside-${node}`, [container]) : placeObject(ws, `inside-${node}`, container)
            ws = openView(ws, 'inside-Datacentre')
          }
          validateWorkspace(ws)
          for (const lifted of liftedConnections(ws, 'inside-Datacentre')) {
            expect(lifted.from).not.toBe(lifted.to)
          }
        },
      ),
    )
  })
})
