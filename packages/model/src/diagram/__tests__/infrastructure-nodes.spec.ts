import { describe, it, expect } from 'vitest'
import fc from 'fast-check'
import { DiagramFormatError } from '../model'
import type { ElementKind } from '../model'
import { d2Format } from '../d2'
import { mermaidFormat, writableAsMermaid } from '../mermaid'
import {
  ROOT_VIEW_ID,
  addObject,
  addView,
  connect,
  diagramOfView,
  drillDown,
  editObject,
  emptyWorkspace,
  ensureViewInside,
  liftedConnections,
  openView,
  parseWorkspace,
  placeObject,
  removeCards,
  removeObjects,
  serializeWorkspace,
  syncView,
  validateWorkspace,
} from '../workspace'
import type { View, Workspace } from '../workspace'

// C4's infrastructure node (c4model.com: "DNS services, load balancers, firewalls, etc."), which
// belongs on deployment diagrams only. It comes onto no diagram by itself: not onto the Overview
// although it stands in no box, not around the frame of a box it is connected into, and no box
// comes anywhere because of it. Its connections are drawn only where it stands itself (J82).

const viewOf = (ws: Workspace, id: string): View => ws.views.find((v) => v.id === id)!
const cards = (ws: Workspace, id: string) => Object.keys(viewOf(ws, id).positions).sort()
const objectIds = (ws: Workspace) => ws.model.objects.map((o) => o.id).sort()

/**
 * The online shop with its container "API"; a view "Deployment" of the Overview (`view-1`) with
 * "API" placed on it and the infrastructure node "Load Balancer" added there, connected to it.
 */
function deployment(): Workspace {
  let ws = emptyWorkspace()
  ws = addObject(ws, ROOT_VIEW_ID, 'softwareSystem', 'Online Shop')
  ws = ensureViewInside(ws, 'OnlineShop')
  ws = addObject(ws, 'inside-OnlineShop', 'container', 'API', { technology: 'Go' })
  ws = addView(ws, ROOT_VIEW_ID, 'Deployment', false)
  ws = placeObject(ws, 'view-1', 'API')
  ws = addObject(ws, 'view-1', 'infrastructureNode', 'Load Balancer', { technology: 'nginx', shape: 'loadBalancer', description: 'Spreads requests' })
  ws = connect(ws, 'view-1', 'LoadBalancer', 'API', 'Forwards requests to')
  return ws
}

describe('an infrastructure node', () => {
  it('is a leaf with a name, a description, a technology and an outline, never external', () => {
    const ws = addObject(emptyWorkspace(), ROOT_VIEW_ID, 'infrastructureNode', 'Firewall', {
      technology: 'pf',
      description: 'Lets HTTPS in',
      shape: 'firewall',
      external: true,
      icons: ['nginx'],
    })
    expect(ws.model.objects).toEqual([
      { id: 'Firewall', kind: 'infrastructureNode', name: 'Firewall', technology: 'pf', description: 'Lets HTTPS in', shape: 'firewall', icons: ['nginx'] },
    ])
    expect(cards(ws, ROOT_VIEW_ID)).toEqual(['Firewall'])
    validateWorkspace(ws)
    const edited = editObject(ws, 'Firewall', 'Edge Firewall', { technology: 'nftables', shape: 'router', external: true })
    expect(edited.model.objects[0]).toEqual({ id: 'Firewall', kind: 'infrastructureNode', name: 'Edge Firewall', technology: 'nftables', description: 'Lets HTTPS in', shape: 'router', icons: ['nginx'] })
  })

  it('stands on the view it was added to, connected as drawn', () => {
    const ws = openView(deployment(), 'view-1')
    expect(cards(ws, 'view-1')).toEqual(['API', 'LoadBalancer'])
    expect(viewOf(ws, 'view-1').connections).toEqual(['c1'])
    expect(diagramOfView(ws, 'view-1').relationships).toEqual([{ from: 'LoadBalancer', to: 'API', label: 'Forwards requests to' }])
    validateWorkspace(ws)
  })

  it('does not come onto the Overview by itself, and neither does its connection', () => {
    const ws = openView(deployment(), ROOT_VIEW_ID)
    expect(cards(ws, ROOT_VIEW_ID)).toEqual(['OnlineShop'])
    expect(liftedConnections(ws, ROOT_VIEW_ID)).toEqual([])
    expect(diagramOfView(ws, ROOT_VIEW_ID).relationships).toEqual([])
    validateWorkspace(ws)
  })

  it('is no card around the frame of the box it is connected into', () => {
    const ws = openView(deployment(), 'inside-OnlineShop')
    expect(cards(ws, 'inside-OnlineShop')).toEqual(['API'])
    expect(liftedConnections(ws, 'inside-OnlineShop')).toEqual([])
    expect(diagramOfView(ws, 'inside-OnlineShop').relationships).toEqual([])
    // Not by drilling down either.
    const down = drillDown(openView(deployment(), ROOT_VIEW_ID), ROOT_VIEW_ID, 'OnlineShop')!
    expect(cards(down.workspace, down.viewId)).toEqual(['API'])
  })

  it('connected to a box itself, brings no card and no line to the frame', () => {
    let ws = deployment()
    ws = placeObject(ws, 'view-1', 'OnlineShop')
    ws = connect(ws, 'view-1', 'LoadBalancer', 'OnlineShop', 'Fronts')
    ws = openView(ws, 'inside-OnlineShop')
    expect(cards(ws, 'inside-OnlineShop')).toEqual(['API'])
    expect(diagramOfView(ws, 'inside-OnlineShop').relationships).toEqual([])
  })

  it('brings no box onto a diagram for it, when it stands inside one', () => {
    // A deployment environment as a box, with a firewall in it in front of the shop's API.
    let ws = deployment()
    ws = addObject(ws, ROOT_VIEW_ID, 'box', 'Production')
    ws = ensureViewInside(ws, 'Production')
    ws = addObject(ws, 'inside-Production', 'infrastructureNode', 'Firewall')
    ws = placeObject(ws, 'inside-Production', 'API')
    ws = connect(ws, 'inside-Production', 'Firewall', 'API', 'Lets requests in')
    expect(cards(ws, 'inside-Production')).toEqual(['API', 'Firewall'])

    // The Overview has both boxes, but no line between them for the firewall's connection.
    ws = openView(ws, ROOT_VIEW_ID)
    expect(cards(ws, ROOT_VIEW_ID)).toEqual(['OnlineShop', 'Production'])
    expect(liftedConnections(ws, ROOT_VIEW_ID)).toEqual([])
    // Inside the shop "Production" is no neighbour.
    ws = openView(ws, 'inside-OnlineShop')
    expect(cards(ws, 'inside-OnlineShop')).toEqual(['API'])
    expect(liftedConnections(ws, 'inside-OnlineShop')).toEqual([])
    validateWorkspace(ws)
  })

  it('inside a box, brings nothing onto a view of the box it is not on', () => {
    // On the shop's deployment view its DNS asks the payments system; not on its first view.
    let ws = addObject(deployment(), ROOT_VIEW_ID, 'softwareSystem', 'Payments')
    ws = addView(ws, 'inside-OnlineShop', 'Deployment', false)
    ws = addObject(ws, 'view-2', 'infrastructureNode', 'DNS')
    ws = placeObject(ws, 'view-2', 'Payments')
    ws = connect(ws, 'view-2', 'DNS', 'Payments', 'Asks')
    expect(ws.model.objects.find((o) => o.id === 'DNS')).toMatchObject({ parent: 'OnlineShop' })
    expect(ws.model.connections.map((c) => [c.from, c.to])).toContainEqual(['DNS', 'Payments'])
    ws = openView(ws, 'inside-OnlineShop')
    expect(cards(ws, 'inside-OnlineShop')).toEqual(['API'])
    // On the view it stands on, it is connected as drawn.
    expect(cards(openView(ws, 'view-2'), 'view-2')).toEqual(['DNS', 'Payments'])
  })

  it('in a box placed around the frame, draws no line from that box to the frame', () => {
    let ws = addObject(deployment(), ROOT_VIEW_ID, 'box', 'Production')
    ws = ensureViewInside(ws, 'Production')
    ws = addObject(ws, 'inside-Production', 'infrastructureNode', 'Firewall')
    ws = placeObject(ws, 'inside-Production', 'OnlineShop')
    ws = connect(ws, 'inside-Production', 'Firewall', 'OnlineShop', 'Lets requests in')
    expect(ws.model.connections.map((c) => [c.from, c.to])).toContainEqual(['Firewall', 'OnlineShop'])
    // "Production" put by hand beside the shop's frame: the firewall's connection is not its.
    ws = placeObject(openView(ws, 'inside-OnlineShop'), 'inside-OnlineShop', 'Production')
    expect(cards(ws, 'inside-OnlineShop')).toEqual(['API', 'Production'])
    expect(diagramOfView(ws, 'inside-OnlineShop').relationships).toEqual([])
  })

  it('has its connections drawn one level up from where it stands itself', () => {
    // On a view with the node and the shop, the line to the shop's container runs to the shop.
    let ws = addView(deployment(), ROOT_VIEW_ID, 'Systems', false)
    ws = placeObject(ws, 'view-2', 'OnlineShop')
    ws = placeObject(ws, 'view-2', 'LoadBalancer')
    expect(liftedConnections(ws, 'view-2').map((l) => [l.from, l.to, l.connections.map((c) => c.id)])).toEqual([['LoadBalancer', 'OnlineShop', ['c1']]])
  })

  it('is added inside a box on one of its views, and stays off the box\'s other views', () => {
    let ws = deployment()
    ws = addView(ws, 'inside-OnlineShop', 'Deployment', false)
    ws = addObject(ws, 'view-2', 'infrastructureNode', 'DNS')
    ws = placeObject(ws, 'view-2', 'API')
    ws = connect(ws, 'view-2', 'DNS', 'API', 'Resolves to')
    expect(ws.model.objects.find((o) => o.id === 'DNS')).toMatchObject({ parent: 'OnlineShop' })
    ws = openView(ws, 'inside-OnlineShop')
    expect(cards(ws, 'inside-OnlineShop')).toEqual(['API'])
    expect(viewOf(ws, 'inside-OnlineShop').connections).toEqual([])
    ws = openView(ws, ROOT_VIEW_ID)
    expect(liftedConnections(ws, ROOT_VIEW_ID)).toEqual([])
    validateWorkspace(ws)
  })

  it('is deleted by Delete on the last view it stands on; elsewhere only its card goes', () => {
    let ws = addView(deployment(), ROOT_VIEW_ID, 'Network', false)
    ws = placeObject(ws, 'view-2', 'LoadBalancer')
    ws = removeCards(ws, 'view-2', ['LoadBalancer'])
    expect(objectIds(ws)).toContain('LoadBalancer')
    expect(cards(ws, 'view-2')).toEqual([])
    expect(cards(ws, 'view-1')).toEqual(['API', 'LoadBalancer'])
    ws = removeCards(ws, 'view-1', ['LoadBalancer'])
    expect(objectIds(ws)).toEqual(['API', 'OnlineShop'])
    expect(ws.model.connections).toEqual([])
    expect(cards(ws, 'view-1')).toEqual(['API'])
    validateWorkspace(ws)
  })

  it('added on the Overview, is only taken off it while it stands on another view too', () => {
    let ws = addObject(deployment(), ROOT_VIEW_ID, 'infrastructureNode', 'DNS')
    ws = placeObject(ws, 'view-1', 'DNS')
    ws = removeCards(ws, ROOT_VIEW_ID, ['DNS'])
    expect(objectIds(ws)).toContain('DNS')
    expect(cards(ws, ROOT_VIEW_ID)).toEqual(['OnlineShop'])
    // And the Overview does not bring it back.
    expect(cards(syncView(ws, ROOT_VIEW_ID), ROOT_VIEW_ID)).toEqual(['OnlineShop'])
    ws = removeCards(ws, 'view-1', ['DNS'])
    expect(objectIds(ws)).not.toContain('DNS')
  })

  it('placed from outside on the view inside a box, is taken off it by Delete', () => {
    let ws = placeObject(deployment(), 'inside-OnlineShop', 'LoadBalancer')
    expect(cards(ws, 'inside-OnlineShop')).toEqual(['API', 'LoadBalancer'])
    ws = removeCards(ws, 'inside-OnlineShop', ['LoadBalancer'])
    expect(cards(ws, 'inside-OnlineShop')).toEqual(['API'])
    expect(objectIds(ws)).toContain('LoadBalancer')
  })

  it('is kept in a saved workspace, which loads as it was saved', () => {
    const ws = openView(deployment(), ROOT_VIEW_ID)
    expect(parseWorkspace(serializeWorkspace(ws))).toEqual(ws)
  })

  it('is refused as external, or with a kind no version knows', () => {
    const saved = JSON.parse(serializeWorkspace(deployment()))
    saved.model.objects.find((o: { id: string }) => o.id === 'LoadBalancer').external = true
    expect(() => parseWorkspace(JSON.stringify(saved))).toThrow(DiagramFormatError)
    saved.model.objects.find((o: { id: string }) => o.id === 'LoadBalancer').kind = 'infrastructure'
    delete saved.model.objects.find((o: { id: string }) => o.id === 'LoadBalancer').external
    expect(() => parseWorkspace(JSON.stringify(saved))).toThrow(/unknown kind/)
  })
})

describe('an infrastructure node in the text formats', () => {
  it('is written to Mermaid as a container, with its technology and description: Mermaid\'s C4 diagrams have no such node', () => {
    const diagram = diagramOfView(openView(deployment(), 'view-1'), 'view-1')
    expect(() => mermaidFormat.serialize(diagram)).toThrow(DiagramFormatError)
    const text = mermaidFormat.serialize(writableAsMermaid(diagram))
    expect(text).toContain('Container(LoadBalancer, "Load Balancer", "nginx", "Spreads requests")')
    expect(text).toContain('Rel(LoadBalancer, API, "Forwards requests to")')
  })

  it('is written to D2 as an infrastructure node, and read back as one', () => {
    const diagram = diagramOfView(openView(deployment(), 'view-1'), 'view-1')
    const text = d2Format.serialize(diagram)
    expect(text).toContain('"LoadBalancer": "Load Balancer\\n[Infrastructure Node: nginx]\\n\\nSpreads requests"')
    // D2 has no load balancer: the outline is left out, as for every shape D2 does not have.
    expect(d2Format.parse(text)).toEqual({ ...diagram, elements: diagram.elements.map(({ shape: _shape, ...element }) => element) })
  })
})

// Property tests (docs/agents/verification.md).
describe('any sequence of edits with infrastructure nodes', () => {
  const INFRA: ElementKind = 'infrastructureNode'
  const kinds = fc.constantFrom<ElementKind>('box', 'person', 'softwareSystem', 'container', 'component', 'code', INFRA, INFRA)
  const objectAt = (ws: Workspace, n: number) => ws.model.objects[n % (ws.model.objects.length || 1)]?.id ?? 'x'
  const viewAt = (ws: Workspace, n: number) => ws.views[n % ws.views.length]!.id
  /** A card of a view, so that connecting finds two ends often. */
  const cardAt = (ws: Workspace, viewId: string, n: number) => {
    const placed = Object.keys(viewOf(ws, viewId).positions)
    return placed[n % (placed.length || 1)] ?? 'x'
  }

  /** An edit, and the view on which it may put an infrastructure node: the one it adds or places a card on. */
  interface Step {
    run: (ws: Workspace) => Workspace
    puts?: (ws: Workspace) => string
    /** It makes a view that starts with the cards of another (`addView` with `copy`). */
    copies?: boolean
  }
  // Weighted towards what brings cards and lines: adding, placing, connecting, opening boxes.
  const name = fc.constantFrom('Web', 'API', 'DNS', 'Shop', ' ')
  const step: fc.Arbitrary<Step> = fc.oneof(
    {
      weight: 5,
      arbitrary: fc.tuple(fc.nat(), kinds, name, fc.boolean()).map(([v, kind, name, external]): Step => ({
        run: (ws) => addObject(ws, viewAt(ws, v), kind, name, { technology: 'tech', external }),
        puts: (ws) => viewAt(ws, v),
      })),
    },
    {
      weight: 3,
      arbitrary: fc.tuple(fc.nat(), fc.nat()).map(([v, n]): Step => ({
        run: (ws) => placeObject(ws, viewAt(ws, v), objectAt(ws, n)),
        puts: (ws) => viewAt(ws, v),
      })),
    },
    {
      weight: 5,
      arbitrary: fc.tuple(fc.nat(), fc.nat(), fc.nat()).map(([v, a, b]): Step => ({
        run: (ws) => connect(ws, viewAt(ws, v), cardAt(ws, viewAt(ws, v), a), cardAt(ws, viewAt(ws, v), b), 'uses'),
      })),
    },
    {
      // A load balancer in front of a card, as on a deployment diagram.
      weight: 3,
      arbitrary: fc.tuple(fc.nat(), fc.nat(), fc.boolean()).map(([v, a, inwards]): Step => ({
        run: (ws) => {
          const view = viewAt(ws, v)
          const added = addObject(ws, view, INFRA, 'LB')
          const node = added.model.objects.at(-1)!.id
          const card = cardAt(ws, view, a)
          return inwards ? connect(added, view, node, card, 'forwards to') : connect(added, view, card, node, 'asks')
        },
        puts: (ws) => viewAt(ws, v),
      })),
    },
    { weight: 1, arbitrary: fc.nat().map((n): Step => ({ run: (ws) => ensureViewInside(ws, objectAt(ws, n)) })) },
    { weight: 2, arbitrary: fc.nat().map((n): Step => ({ run: (ws) => openView(ws, `inside-${objectAt(ws, n)}`) })) },
    {
      weight: 3,
      arbitrary: fc.tuple(fc.nat(), fc.nat()).map(([v, n]): Step => ({ run: (ws) => drillDown(ws, viewAt(ws, v), objectAt(ws, n))?.workspace ?? ws })),
    },
    { weight: 2, arbitrary: fc.nat().map((v): Step => ({ run: (ws) => syncView(ws, viewAt(ws, v)) })) },
    {
      weight: 1,
      arbitrary: fc.tuple(fc.nat(), fc.boolean()).map(([v, copy]): Step => ({ run: (ws) => addView(ws, viewAt(ws, v), 'Deployment', copy), copies: copy })),
    },
    {
      weight: 1,
      arbitrary: fc.tuple(fc.nat(), fc.nat()).map(([v, n]): Step => ({ run: (ws) => removeCards(ws, viewAt(ws, v), [objectAt(ws, n)]) })),
    },
    { weight: 1, arbitrary: fc.nat().map((n): Step => ({ run: (ws) => removeObjects(ws, [objectAt(ws, n)]) })) },
  )
  const steps = fc.array(step, { minLength: 20, maxLength: 50 })

  const isInfra = (ws: Workspace, id: string) => ws.model.objects.find((o) => o.id === id)?.kind === INFRA
  /** Every card of an infrastructure node, as `<view> <object>`. */
  const infraCards = (ws: Workspace) =>
    new Set(ws.views.flatMap((view) => Object.keys(view.positions).filter((id) => isInfra(ws, id)).map((id) => `${view.id} ${id}`)))

  it('gives a valid workspace that survives a round trip', () => {
    fc.assert(
      fc.property(steps, (all) => {
        const ws = all.reduce((at, s) => s.run(at), emptyWorkspace())
        validateWorkspace(ws)
        expect(parseWorkspace(serializeWorkspace(ws))).toEqual(ws)
      }),
      { numRuns: 200 },
    )
  })

  it('never puts an infrastructure node on a view it was not added or placed on', () => {
    fc.assert(
      fc.property(steps, (all) => {
        let ws = emptyWorkspace()
        for (const s of all) {
          const before = infraCards(ws)
          const allowed = s.puts?.(ws)
          const views = new Set(ws.views.map((v) => v.id))
          const next = s.run(ws)
          for (const card of infraCards(next)) {
            if (before.has(card)) continue
            const [view] = card.split(' ')
            // A view made as a copy of another starts with its cards.
            if (s.copies && !views.has(view!)) continue
            expect(view, `${card} came by itself`).toBe(allowed)
          }
          ws = next
        }
      }),
      { numRuns: 200 },
    )
  })

  it('never draws a line one level up for an infrastructure node that is not on the view', () => {
    fc.assert(
      fc.property(steps, (all) => {
        const ws = all.reduce((at, s) => s.run(at), emptyWorkspace())
        const parentOf = (id: string) => ws.model.objects.find((o) => o.id === id)?.parent
        for (const view of ws.views) {
          for (const line of liftedConnections(ws, view.id)) {
            for (const connection of line.connections) {
              for (const [end, card] of [[connection.from, line.from], [connection.to, line.to]] as const) {
                for (let at: string | undefined = end; at !== undefined && at !== card; at = parentOf(at)) {
                  expect(isInfra(ws, at), `${line.from} -> ${line.to} on ${view.id} for ${connection.id}`).toBe(false)
                }
              }
            }
          }
        }
      }),
      { numRuns: 200 },
    )
  })
})
