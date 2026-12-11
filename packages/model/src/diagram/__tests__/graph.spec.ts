import { describe, it, expect } from 'vitest'
import fc from 'fast-check'
import {
  ROOT_VIEW_ID,
  addObject,
  addView,
  connect,
  drillDown,
  emptyWorkspace,
  ensureViewInside,
  openView,
  placeObject,
  setConnectionLabel,
} from '../workspace'
import type { Workspace } from '../workspace'
import { modelGraph, modelTree } from '../graph'
import { GAP, forceLayout } from '../forceLayout'

// Other views of the model (J98; the book, ch. 12: alternative visualisations): the whole model as
// a graph of nodes and edges, for a force-directed drawing and for a graph database, and as a
// tree of what stands in what, with the deployment nodes and what is deployed in them.

/**
 * "Customer" buys from "Online Shop", which holds "API" and "Database"; "API" reads from
 * "Database" [SQL]. A sticky note on the Overview. The Overview's view "Deployment" has the node
 * "web-01" with "API" deployed in it, and inside the node the node "vm" (a part of it).
 */
function shop(): Workspace {
  let ws = emptyWorkspace()
  ws = addObject(ws, ROOT_VIEW_ID, 'person', 'Customer')
  ws = addObject(ws, ROOT_VIEW_ID, 'softwareSystem', 'Online Shop')
  ws = addObject(ws, ROOT_VIEW_ID, 'box', 'Remember', { shape: 'stickyNote' })
  ws = connect(ws, ROOT_VIEW_ID, 'Customer', 'OnlineShop', 'Buys from')
  ws = ensureViewInside(ws, 'OnlineShop')
  ws = addObject(ws, 'inside-OnlineShop', 'container', 'API', { technology: 'Go', description: 'Takes the orders' })
  ws = addObject(ws, 'inside-OnlineShop', 'container', 'Database', { technology: 'PostgreSQL' })
  ws = connect(ws, 'inside-OnlineShop', 'API', 'Database', 'Reads from')
  ws = setConnectionLabel(ws, 'c2', 'Reads from', 'SQL')
  ws = addView(ws, ROOT_VIEW_ID, 'Deployment', false)
  ws = addObject(ws, 'view-1', 'deploymentNode', 'web-01', { technology: 'Ubuntu' })
  ws = drillDown(ws, 'view-1', 'web01')!.workspace
  ws = placeObject(ws, 'inside-web01', 'API')
  ws = addObject(ws, 'inside-web01', 'deploymentNode', 'vm')
  return openView(ws, ROOT_VIEW_ID)
}

describe('the model as a graph', () => {
  it('has every box as a node, no sticky note, with what it says and the box it is in', () => {
    expect(modelGraph(shop()).nodes).toEqual([
      { id: 'Customer', name: 'Customer', kind: 'person' },
      { id: 'OnlineShop', name: 'Online Shop', kind: 'softwareSystem' },
      { id: 'API', name: 'API', kind: 'container', technology: 'Go', description: 'Takes the orders', parent: 'OnlineShop' },
      { id: 'Database', name: 'Database', kind: 'container', technology: 'PostgreSQL', parent: 'OnlineShop' },
      { id: 'web01', name: 'web-01', kind: 'deploymentNode', technology: 'Ubuntu' },
      { id: 'vm', name: 'vm', kind: 'deploymentNode', parent: 'web01' },
    ])
  })

  it('has every connection as an edge, then each part to its box, then what is deployed to its node', () => {
    expect(modelGraph(shop()).edges).toEqual([
      { type: 'connection', id: 'c1', from: 'Customer', to: 'OnlineShop', label: 'Buys from' },
      { type: 'connection', id: 'c2', from: 'API', to: 'Database', label: 'Reads from', technology: 'SQL' },
      { type: 'partOf', from: 'API', to: 'OnlineShop' },
      { type: 'partOf', from: 'Database', to: 'OnlineShop' },
      { type: 'partOf', from: 'vm', to: 'web01' },
      { type: 'deployedIn', from: 'API', to: 'web01' },
    ])
  })

  it('says an external box is one', () => {
    const ws = addObject(emptyWorkspace(), ROOT_VIEW_ID, 'softwareSystem', 'Payments', { external: true })
    expect(modelGraph(ws).nodes).toEqual([{ id: 'Payments', name: 'Payments', kind: 'softwareSystem', external: true }])
  })

  it('has an end for every edge, for any workspace the editor makes', () => {
    fc.assert(
      fc.property(fc.array(fc.constantFrom('add', 'inside', 'connect'), { maxLength: 12 }), (steps) => {
        let ws = emptyWorkspace()
        let n = 0
        for (const step of steps) {
          const ids = ws.model.objects.map((o) => o.id)
          if (step === 'add') ws = addObject(ws, ROOT_VIEW_ID, 'softwareSystem', `S${n++}`)
          else if (step === 'inside' && ids.length > 0) {
            ws = ensureViewInside(ws, ids[0]!)
            ws = addObject(ws, `inside-${ids[0]}`, 'container', `C${n++}`)
          } else if (step === 'connect' && ids.length > 1) ws = connect(ws, ROOT_VIEW_ID, ids[0]!, ids[1]!, 'Uses')
        }
        const graph = modelGraph(ws)
        const nodes = new Set(graph.nodes.map((node) => node.id))
        return graph.edges.every((edge) => nodes.has(edge.from) && nodes.has(edge.to))
      }),
    )
  })
})

describe('the model as a tree', () => {
  it('nests the boxes as they stand in each other, and lists under a node what is deployed in it', () => {
    expect(modelTree(shop())).toEqual([
      { id: 'Customer', children: [] },
      {
        id: 'OnlineShop',
        children: [
          { id: 'API', children: [] },
          { id: 'Database', children: [] },
        ],
      },
      {
        id: 'web01',
        children: [
          { id: 'API', deployed: true, children: [] },
          { id: 'vm', children: [] },
        ],
      },
    ])
  })
})

describe('a force-directed layout', () => {
  const graph = {
    nodes: ['a', 'b', 'c', 'd', 'e', 'f'].map((id) => ({ id })),
    links: [
      { from: 'a', to: 'b' },
      { from: 'b', to: 'c' },
      { from: 'c', to: 'a' },
      { from: 'd', to: 'e' },
    ],
  }
  const distance = (p: { x: number; y: number }, q: { x: number; y: number }) => Math.hypot(p.x - q.x, p.y - q.y)

  it('places every node, the same way for the same graph and seed', () => {
    const once = forceLayout({ ...graph, seed: 7 })
    expect(Object.keys(once).sort()).toEqual(['a', 'b', 'c', 'd', 'e', 'f'])
    expect(forceLayout({ ...graph, seed: 7 })).toEqual(once)
    expect(forceLayout({ ...graph, seed: 8 })).not.toEqual(once)
  })

  it('keeps nodes apart and linked nodes nearer than the others', () => {
    const at = forceLayout({ ...graph, seed: 1 })
    const ids = Object.keys(at)
    for (const p of ids) for (const q of ids) if (p < q) expect(distance(at[p]!, at[q]!)).toBeGreaterThan(60)
    const linked = graph.links.map(({ from, to }) => distance(at[from]!, at[to]!))
    const apart = [distance(at.a!, at.f!), distance(at.d!, at.a!), distance(at.e!, at.c!)]
    expect(Math.max(...linked)).toBeLessThan(Math.min(...apart))
  })

  /** How far two boxes are apart at their nearest, on the axis they are furthest apart on; below 0 they overlap. */
  const room = (p: { x: number; y: number; width: number; height: number }, q: { x: number; y: number; width: number; height: number }) =>
    Math.max(Math.abs(p.x - q.x) - (p.width + q.width) / 2, Math.abs(p.y - q.y) - (p.height + q.height) / 2)

  it('keeps every two boxes apart by their size, with room between them, for any graph', () => {
    fc.assert(
      fc.property(
        fc.array(fc.record({ width: fc.integer({ min: 96, max: 220 }), height: fc.constant(44) }), { minLength: 2, maxLength: 30 }),
        fc.array(fc.tuple(fc.nat(29), fc.nat(29)), { maxLength: 50 }),
        fc.integer(),
        (sizes, pairs, seed) => {
          const nodes = sizes.map((size, i) => ({ id: `n${i}`, ...size }))
          const links = pairs.filter(([p, q]) => p < nodes.length && q < nodes.length && p !== q).map(([p, q]) => ({ from: `n${p}`, to: `n${q}` }))
          const at = forceLayout({ nodes, links, seed })
          const boxes = nodes.map((node) => ({ ...node, ...at[node.id]! }))
          // Whole pixels: a box may sit up to a pixel nearer than the gap.
          return boxes.every((p, i) => boxes.every((q, j) => j <= i || room(p, q) >= GAP - 1))
        },
      ),
      { numRuns: 40 },
    )
  })

  it('unfolds a chain of wide boxes: no two of its links cross', () => {
    const nodes = Array.from({ length: 12 }, (_, i) => ({ id: `n${i}`, width: 160, height: 44 }))
    const links = nodes.slice(1).map((node, i) => ({ from: `n${i}`, to: node.id }))
    const at = forceLayout({ nodes, links, seed: 1 })
    const turn = (a: { x: number; y: number }, b: { x: number; y: number }, c: { x: number; y: number }) => Math.sign((b.x - a.x) * (c.y - a.y) - (b.y - a.y) * (c.x - a.x))
    const crossings = links.flatMap((one, i) =>
      links.slice(i + 2).filter((other) => {
        const [a, b, c, d] = [at[one.from]!, at[one.to]!, at[other.from]!, at[other.to]!]
        return turn(a, b, c) * turn(a, b, d) < 0 && turn(c, d, a) * turn(c, d, b) < 0
      }),
    )
    expect(crossings).toEqual([])
  })

  it('keeps a part linked to nothing else near the rest', () => {
    const nodes = Array.from({ length: 12 }, (_, i) => ({ id: `n${i}`, width: 160, height: 44 }))
    const links = [...nodes.slice(1, 10).map((node, i) => ({ from: `n${i}`, to: node.id })), { from: 'n10', to: 'n11' }]
    const at = forceLayout({ nodes, links, seed: 1 })
    const nearest = Math.min(...['n10', 'n11'].flatMap((loose) => nodes.slice(0, 10).map((node) => distance(at[loose]!, at[node.id]!))))
    expect(nearest).toBeLessThan(600)
  })

  it('gives finite places for any graph', () => {
    fc.assert(
      fc.property(fc.integer({ min: 0, max: 25 }), fc.array(fc.tuple(fc.nat(24), fc.nat(24)), { maxLength: 40 }), fc.integer(), (count, pairs, seed) => {
        const nodes = Array.from({ length: count }, (_, i) => ({ id: `n${i}` }))
        const links = pairs.filter(([p, q]) => p < count && q < count && p !== q).map(([p, q]) => ({ from: `n${p}`, to: `n${q}` }))
        const at = forceLayout({ nodes, links, seed })
        return Object.keys(at).length === count && Object.values(at).every((p) => Number.isFinite(p.x) && Number.isFinite(p.y))
      }),
      { numRuns: 30 },
    )
  })
})
