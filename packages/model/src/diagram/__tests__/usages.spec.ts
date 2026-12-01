import { describe, it, expect } from 'vitest'
import fc from 'fast-check'
import {
  ROOT_VIEW_ID,
  addFlow,
  addFlowStep,
  addObject,
  addView,
  connect,
  drillDown,
  emptyWorkspace,
  ensureViewInside,
  openView,
  placeObject,
  removeCards,
  setConnectionLabel,
} from '../workspace'
import type { Workspace } from '../workspace'
import { deletionImpact, dependencyMatrix, findUsages, impactText } from '../usages'

// Where a box is used and what depends on it (J88), whatever its kind: the views it stands on,
// its connections and those of its parts, the flows that go through it and the nodes it is
// deployed in; what a delete takes with it; the dependency matrix of a box's parts.

/**
 * "Customer" buys from "Online Shop", which holds "API", "Database" and "Cache". "API" reads from
 * "Database" (c2), sends mail through the system "Mail" (c3), and its component "Orders" writes
 * to "Database" (c4). "Online Shop" has the added view "Runtime" (`view-1`) with "API" on it and
 * the flow "Checkout" (`view-2`), whose one step goes along c2. The Overview's view "Deployment"
 * (`view-3`) has the node "web-01", where "API" is deployed.
 */
function shop(): Workspace {
  let ws = emptyWorkspace()
  ws = addObject(ws, ROOT_VIEW_ID, 'person', 'Customer')
  ws = addObject(ws, ROOT_VIEW_ID, 'softwareSystem', 'Online Shop')
  ws = addObject(ws, ROOT_VIEW_ID, 'softwareSystem', 'Mail')
  ws = connect(ws, ROOT_VIEW_ID, 'Customer', 'OnlineShop', 'Buys from')
  ws = ensureViewInside(ws, 'OnlineShop')
  ws = addObject(ws, 'inside-OnlineShop', 'container', 'API', { technology: 'Go' })
  ws = addObject(ws, 'inside-OnlineShop', 'container', 'Database', { technology: 'PostgreSQL' })
  ws = addObject(ws, 'inside-OnlineShop', 'container', 'Cache', { technology: 'Redis' })
  ws = connect(ws, 'inside-OnlineShop', 'API', 'Database', 'Reads from')
  ws = setConnectionLabel(ws, 'c2', 'Reads from', 'SQL')
  ws = placeObject(ws, 'inside-OnlineShop', 'Mail')
  ws = connect(ws, 'inside-OnlineShop', 'API', 'Mail', 'Sends mail through')
  ws = drillDown(ws, 'inside-OnlineShop', 'API')!.workspace
  ws = addObject(ws, 'inside-API', 'component', 'Orders')
  ws = connect(ws, 'inside-API', 'Orders', 'Database', 'Writes to')
  ws = addView(ws, 'inside-OnlineShop', 'Runtime', false)
  ws = placeObject(ws, 'view-1', 'API')
  ws = addFlow(ws, 'inside-OnlineShop', 'Checkout')
  ws = addFlowStep(ws, 'view-2', 'c2', 'Loads the cart')
  ws = addView(ws, ROOT_VIEW_ID, 'Deployment', false)
  ws = addObject(ws, 'view-3', 'deploymentNode', 'web-01')
  ws = drillDown(ws, 'view-3', 'web01')!.workspace
  ws = placeObject(ws, 'inside-web01', 'API')
  return openView(ws, ROOT_VIEW_ID)
}

const ids = (list: { connection: { id: string } }[]) => list.map((entry) => entry.connection.id)

describe('where a box is used', () => {
  it('lists the views it stands on: as itself, around a frame, deployed, or through a box that holds it', () => {
    const ws = shop()
    expect(findUsages(ws, 'API')!.views).toEqual([
      // Its connection to "Mail" is drawn one level up, at "Online Shop".
      { view: ROOT_VIEW_ID, title: 'Overview', as: 'lifted', card: 'OnlineShop' },
      { view: 'inside-OnlineShop', title: 'Online Shop', as: 'card', card: 'API' },
      { view: 'view-1', title: 'Online Shop: Runtime', as: 'card', card: 'API' },
      { view: 'inside-web01', title: 'Deployment: web-01', as: 'deployed', card: 'API' },
    ])
    expect(findUsages(ws, 'Database')!.views).toEqual([
      { view: 'inside-OnlineShop', title: 'Online Shop', as: 'card', card: 'Database' },
      { view: 'inside-API', title: 'API', as: 'around', card: 'Database' },
    ])
  })

  it('lists its connections in and out, its own and those of its parts, but none between two of its parts', () => {
    const ws = shop()
    const api = findUsages(ws, 'API')!
    expect(api.connections.map(({ connection, direction, end, other }) => ({ id: connection.id, direction, end, other }))).toEqual([
      { id: 'c2', direction: 'outgoing', end: 'API', other: 'Database' },
      { id: 'c3', direction: 'outgoing', end: 'API', other: 'Mail' },
      { id: 'c4', direction: 'outgoing', end: 'Orders', other: 'Database' },
    ])
    expect(api.connections[0]!.connection).toMatchObject({ label: 'Reads from', technology: 'SQL' })
    expect(ids(findUsages(ws, 'Database')!.connections)).toEqual(['c2', 'c4'])
    expect(findUsages(ws, 'Database')!.connections.map((entry) => entry.direction)).toEqual(['incoming', 'incoming'])
    // "Online Shop" holds both ends of c2 and c4: they are no dependency of it.
    expect(ids(findUsages(ws, 'OnlineShop')!.connections)).toEqual(['c1', 'c3'])
    expect(findUsages(ws, 'Cache')!.connections).toEqual([])
  })

  it('says where a connection is opened, with the box as its card', () => {
    const ws = shop()
    const [reads, mail, writes] = findUsages(ws, 'API')!.connections
    expect(reads).toMatchObject({ view: 'inside-OnlineShop', card: 'API' })
    expect(mail).toMatchObject({ view: 'inside-OnlineShop', card: 'API' })
    // Drawn one level up at "API" on the diagram of "Online Shop".
    expect(writes).toMatchObject({ view: 'inside-OnlineShop', card: 'API' })
    // A part's connection of "Online Shop" is opened where it is drawn at "Online Shop".
    expect(findUsages(ws, 'OnlineShop')!.connections[1]).toMatchObject({ view: ROOT_VIEW_ID, card: 'OnlineShop' })
  })

  it('lists the flows whose steps go through it or its parts, with the numbers of those steps', () => {
    const ws = shop()
    expect(findUsages(ws, 'API')!.flows).toEqual([{ view: 'view-2', title: 'Online Shop: Checkout', steps: [1], card: 'API' }])
    expect(findUsages(ws, 'Database')!.flows).toEqual([{ view: 'view-2', title: 'Online Shop: Checkout', steps: [1], card: 'Database' }])
    expect(findUsages(ws, 'Cache')!.flows).toEqual([])
  })

  it('lists the nodes it is deployed in', () => {
    const ws = shop()
    expect(findUsages(ws, 'API')!.deployment).toEqual(['web01'])
    expect(findUsages(ws, 'Database')!.deployment).toEqual([])
    // A node's own connections are those of what is deployed in it.
    expect(ids(findUsages(ws, 'web01')!.connections)).toEqual(['c2', 'c3', 'c4'])
  })

  it('knows no box that is not there', () => {
    expect(findUsages(shop(), 'Nowhere')).toBeUndefined()
  })

  it('lists for every box exactly the views it stands on itself, and only connections with one end in it', () => {
    const ws = shop()
    fc.assert(
      fc.property(fc.constantFrom(...ws.model.objects.map((o) => o.id)), (id) => {
        const usages = findUsages(ws, id)!
        const placed = ws.views.filter((v) => !v.flow && Object.hasOwn(v.positions, id)).map((v) => v.id)
        expect(usages.views.filter((entry) => entry.as !== 'lifted').map((entry) => entry.view)).toEqual(placed)
        for (const { connection, direction, end, other } of usages.connections) {
          expect(direction === 'outgoing' ? [connection.from, connection.to] : [connection.to, connection.from]).toEqual([end, other])
        }
      }),
    )
  })
})

describe('what a delete takes with it', () => {
  it('counts the connections and flow steps it deletes and the other views it takes the box off', () => {
    const ws = shop()
    const impact = deletionImpact(ws, 'inside-OnlineShop', ['API'])
    expect(impact).toEqual({ connections: 3, steps: 1, views: 3 })
    expect(impactText(impact, 1)).toBe('Deletes 3 connections and 1 flow step, and takes it off 3 views.')
    // As the delete itself does.
    const after = removeCards(ws, 'inside-OnlineShop', ['API'])
    expect(ws.model.connections.length - after.model.connections.length).toBe(3)
  })

  it('says nothing when only a card of an added view goes', () => {
    const impact = deletionImpact(shop(), 'view-1', ['API'])
    expect(impact).toEqual({ connections: 0, steps: 0, views: 0 })
    expect(impactText(impact, 1)).toBeUndefined()
  })

  it('says it in words, one or many', () => {
    expect(impactText({ connections: 1, steps: 0, views: 0 }, 1)).toBe('Deletes 1 connection.')
    expect(impactText({ connections: 0, steps: 2, views: 0 }, 1)).toBe('Deletes 2 flow steps.')
    expect(impactText({ connections: 0, steps: 0, views: 1 }, 1)).toBe('Takes it off 1 view.')
    expect(impactText({ connections: 4, steps: 2, views: 3 }, 2)).toBe('Deletes 4 connections and 2 flow steps, and takes them off 3 views.')
  })
})

describe('the dependency matrix', () => {
  it('has the parts of a box as rows and columns, a cell the connections from row to column, parts included', () => {
    const matrix = dependencyMatrix(shop(), 'OnlineShop')
    expect(matrix.boxes).toEqual(['API', 'Database', 'Cache'])
    expect(matrix.cells.map(({ from, to, connections }) => ({ from, to, ids: connections.map((c) => c.id) }))).toEqual([
      { from: 'API', to: 'Database', ids: ['c2', 'c4'] },
    ])
  })

  it('on the Overview, has the boxes that stand in no other, with what their parts and deployments do', () => {
    const matrix = dependencyMatrix(shop())
    expect(matrix.boxes).toEqual(['Customer', 'OnlineShop', 'Mail', 'web01'])
    expect(matrix.cells.map(({ from, to, connections }) => [from, to, connections.length])).toEqual([
      ['Customer', 'OnlineShop', 1],
      ['OnlineShop', 'Mail', 1],
    ])
  })

  it('of a deployment node, has what is deployed in it', () => {
    expect(dependencyMatrix(shop(), 'web01').boxes).toEqual(['API'])
  })

  it('counts each connection once at most, and none inside one box', () => {
    const ws = shop()
    for (const scope of [undefined, ...ws.model.objects.map((o) => o.id)]) {
      const counted = dependencyMatrix(ws, scope).cells.flatMap((cell) => cell.connections.map((c) => c.id))
      expect(new Set(counted).size).toBe(counted.length)
      expect(dependencyMatrix(ws, scope).cells.every((cell) => cell.from !== cell.to)).toBe(true)
    }
  })
})
