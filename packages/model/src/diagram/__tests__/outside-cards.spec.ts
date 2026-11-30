import { describe, it, expect } from 'vitest'
import fc from 'fast-check'
import type { ElementKind } from '../model'
import {
  ROOT_VIEW_ID,
  addObject,
  diagramOfView,
  emptyWorkspace,
  ensureViewInside,
  liftedConnections,
  liftedLabel,
  openView,
  parseWorkspace,
  serializeWorkspace,
  validateWorkspace,
} from '../workspace'
import type { Connection, ModelObject, View, Workspace } from '../workspace'

// The card that stands for something outside the opened box (C4: on a Container diagram another
// software system is drawn as that system, never as its containers; on a Component diagram the
// other containers of the same system stand as themselves). Everything is a box, so the rule is
// one for any kind: the card is the box that holds the other end beside the opened box.

const viewOf = (ws: Workspace, id: string): View => ws.views.find((v) => v.id === id)!
const cards = (ws: Workspace, id: string) => Object.keys(viewOf(ws, id).positions).sort()
const lifted = (ws: Workspace, viewId: string) => liftedConnections(ws, viewId).map((l) => [l.from, l.to, l.connections.map((c) => c.id)])

/**
 * A customer, an online shop with the containers "Web App" (with the component "Checkout") and
 * "Orders", and payments with the container "Card API". The shop's parts reach into payments.
 */
function shop(kinds: { system: ElementKind; container: ElementKind; component: ElementKind } = { system: 'softwareSystem', container: 'container', component: 'component' }): Workspace {
  let ws = emptyWorkspace()
  ws = addObject(ws, ROOT_VIEW_ID, 'person', 'Customer')
  ws = addObject(ws, ROOT_VIEW_ID, kinds.system, 'Online Shop')
  ws = addObject(ws, ROOT_VIEW_ID, kinds.system, 'Payments')
  ws = ensureViewInside(ws, 'OnlineShop')
  ws = addObject(ws, 'inside-OnlineShop', kinds.container, 'Web App')
  ws = addObject(ws, 'inside-OnlineShop', kinds.container, 'Orders')
  ws = ensureViewInside(ws, 'WebApp')
  ws = addObject(ws, 'inside-WebApp', kinds.component, 'Checkout')
  ws = ensureViewInside(ws, 'Payments')
  ws = addObject(ws, 'inside-Payments', kinds.container, 'Card API')
  const connections: Connection[] = [
    { id: 'c1', from: 'WebApp', to: 'CardAPI', label: 'Charges cards with', technology: 'HTTPS' },
    { id: 'c2', from: 'Checkout', to: 'Orders', label: 'Places orders in', technology: 'JSON' },
    { id: 'c3', from: 'Checkout', to: 'CardAPI', label: 'Pays with' },
    { id: 'c4', from: 'Customer', to: 'WebApp', label: 'Shops in' },
  ]
  return { ...ws, model: { ...ws.model, connections } }
}

describe('the card for what is outside the opened box', () => {
  it('inside a software system is the other software system, not its container', () => {
    const ws = openView(shop(), 'inside-OnlineShop')
    validateWorkspace(ws)
    expect(cards(ws, 'inside-OnlineShop')).toEqual(['Customer', 'Orders', 'Payments', 'WebApp'])
    // The line runs from the part to the system that holds the other end: one for both.
    expect(lifted(ws, 'inside-OnlineShop')).toEqual([
      ['WebApp', 'Payments', ['c1', 'c3']],
      ['WebApp', 'Orders', ['c2']],
    ])
    expect(viewOf(ws, 'inside-OnlineShop').connections).toEqual(['c4'])
  })

  it('inside a container is a sibling container as itself, and another system as that system', () => {
    const ws = openView(shop(), 'inside-WebApp')
    validateWorkspace(ws)
    expect(cards(ws, 'inside-WebApp')).toEqual(['Checkout', 'Customer', 'Orders', 'Payments'])
    expect(viewOf(ws, 'inside-WebApp').connections).toEqual(['c2'])
    expect(lifted(ws, 'inside-WebApp')).toEqual([['Checkout', 'Payments', ['c3']]])
  })

  it('is the same for plain boxes: no kind says it', () => {
    const ws = openView(openView(shop({ system: 'box', container: 'box', component: 'box' }), 'inside-OnlineShop'), 'inside-WebApp')
    validateWorkspace(ws)
    expect(cards(ws, 'inside-OnlineShop')).toEqual(['Customer', 'Orders', 'Payments', 'WebApp'])
    expect(cards(ws, 'inside-WebApp')).toEqual(['Checkout', 'Customer', 'Orders', 'Payments'])
  })

  it('is the box beside the opened one at any depth, and whatever stands at the top when they share none', () => {
    // A > A1 > A2, A > A3 > A4, B > B1 > B2; A2 is connected to A4 and to B2.
    let ws = emptyWorkspace()
    ws = addObject(ws, ROOT_VIEW_ID, 'box', 'A')
    ws = addObject(ws, ROOT_VIEW_ID, 'box', 'B')
    for (const [box, parts] of [['A', ['A1', 'A3']], ['A1', ['A2']], ['A3', ['A4']], ['B', ['B1']], ['B1', ['B2']]] as const) {
      ws = ensureViewInside(ws, box)
      for (const part of parts) ws = addObject(ws, `inside-${box}`, 'box', part)
    }
    ws = {
      ...ws,
      model: {
        ...ws.model,
        connections: [
          { id: 'c1', from: 'A2', to: 'A4', label: 'Reads' },
          { id: 'c2', from: 'B2', to: 'A2', label: 'Writes' },
        ],
      },
    }
    for (const box of ['A', 'A1', 'A3', 'B', 'B1']) ws = openView(ws, `inside-${box}`)
    validateWorkspace(ws)
    expect(cards(ws, 'inside-A1')).toEqual(['A2', 'A3', 'B'])
    expect(cards(ws, 'inside-A3')).toEqual(['A1', 'A4'])
    expect(cards(ws, 'inside-A')).toEqual(['A1', 'A3', 'B'])
    expect(cards(ws, 'inside-B1')).toEqual(['A', 'B2'])
    expect(cards(ws, 'inside-B')).toEqual(['A', 'B1'])
    expect(lifted(ws, 'inside-A1')).toEqual([
      ['A2', 'A3', ['c1']],
      ['B', 'A2', ['c2']],
    ])
  })

  it('leaves a card that a view had before for it, as an earlier version saved it', () => {
    // The container of the other system on the view inside the shop, with its connection.
    const before = shop()
    const saved: Workspace = {
      ...before,
      views: before.views.map((v) =>
        v.id === 'inside-OnlineShop' ? { ...v, positions: { ...v.positions, CardAPI: { x: 40, y: 600 } }, connections: ['c1'] } : v,
      ),
    }
    validateWorkspace(saved)
    const loaded = parseWorkspace(serializeWorkspace(saved))
    expect(loaded).toEqual(saved)
    const opened = openView(loaded, 'inside-OnlineShop')
    validateWorkspace(opened)
    // The card stays and keeps standing for its system: no second card for the same thing.
    expect(cards(opened, 'inside-OnlineShop')).toEqual(['CardAPI', 'Customer', 'Orders', 'WebApp'])
    // Its own connection is drawn to it, and stands for the component's one to the same card.
    expect(viewOf(opened, 'inside-OnlineShop').connections).toEqual(['c1', 'c4'])
    expect(lifted(opened, 'inside-OnlineShop')).toEqual([['WebApp', 'Orders', ['c2']]])
  })
})

describe('liftedLabel', () => {
  it("says a line's one connection, with its technology, and how many it stands for when they are several", () => {
    const ws = openView(openView(shop(), 'inside-OnlineShop'), 'inside-WebApp')
    const says = (viewId: string) => liftedConnections(ws, viewId).map((l) => [l.from, l.to, liftedLabel(l)])
    expect(says('inside-WebApp')).toEqual([['Checkout', 'Payments', { label: 'Pays with' }]])
    expect(says('inside-OnlineShop')).toEqual([
      ['WebApp', 'Payments', { label: '2 connections' }],
      ['WebApp', 'Orders', { label: 'Places orders in', technology: 'JSON' }],
    ])
    expect(says(ROOT_VIEW_ID)).toEqual([
      ['OnlineShop', 'Payments', { label: '2 connections' }],
      ['Customer', 'OnlineShop', { label: 'Shops in' }],
    ])
  })

  it('says nothing for a line whose one connection says nothing', () => {
    const line = { from: 'A', to: 'B', connections: [{ id: 'c1', from: 'A1', to: 'B' }] }
    expect(liftedLabel(line)).toEqual({})
  })
})

describe('diagramOfView with cards for what is outside', () => {
  it('writes the same cards and labelled lines as the canvas draws', () => {
    let ws = shop()
    for (const id of ['inside-OnlineShop', 'inside-WebApp']) ws = openView(ws, id)
    const component = diagramOfView(ws, 'inside-WebApp')
    expect(component.elements.map((e) => e.id).sort()).toEqual(['Checkout', 'Customer', 'Orders', 'Payments'])
    expect(component.relationships).toEqual([
      { from: 'Checkout', to: 'Orders', label: 'Places orders in', technology: 'JSON' },
      { from: 'Checkout', to: 'Payments', label: 'Pays with' },
      // The container's own connection from outside: to the boundary, as no part has it.
      { from: 'Customer', to: 'WebApp', label: 'Shops in' },
    ])
    const container = diagramOfView(ws, 'inside-OnlineShop')
    expect(container.elements.map((e) => e.id).sort()).toEqual(['Customer', 'Orders', 'Payments', 'WebApp'])
    expect(container.relationships).toEqual([
      { from: 'Customer', to: 'WebApp', label: 'Shops in' },
      { from: 'WebApp', to: 'Payments', label: '2 connections' },
      { from: 'WebApp', to: 'Orders', label: 'Places orders in', technology: 'JSON' },
    ])
  })
})

describe('opening the views of any model', () => {
  /** A model of up to 8 boxes of any kind, each in another one or at the top, and connections between any two. */
  const model = fc
    .record({
      parents: fc.array(fc.nat(), { minLength: 1, maxLength: 8 }),
      kinds: fc.array(fc.constantFrom<ElementKind>('box', 'softwareSystem', 'container', 'component', 'person'), { minLength: 8, maxLength: 8 }),
      links: fc.array(fc.tuple(fc.nat(7), fc.nat(7), fc.option(fc.constantFrom('Reads', 'Writes'), { nil: undefined })), { maxLength: 10 }),
      order: fc.array(fc.nat(7), { maxLength: 12 }),
    })
    .map(({ parents, kinds, links, order }) => {
      let ws = emptyWorkspace()
      const ids: string[] = []
      parents.forEach((p, i) => {
        // A box stands at the top, or in one made before it.
        const parent = p % (i + 1) === i ? undefined : ids[p % (i + 1)]
        if (parent !== undefined) ws = ensureViewInside(ws, parent)
        ws = addObject(ws, parent === undefined ? ROOT_VIEW_ID : `inside-${parent}`, kinds[i]!, `Box ${i}`)
        ids.push(ws.model.objects.at(-1)!.id)
      })
      const connections: Connection[] = links
        .filter(([a, b]) => a < ids.length && b < ids.length && a !== b)
        .map(([a, b, label], i) => ({ id: `c${i + 1}`, from: ids[a]!, to: ids[b]!, ...(label && { label }) }))
      ws = { ...ws, model: { ...ws.model, connections } }
      // Some opened before others, then all of them, as an editor brings each up to date when it is shown.
      for (const n of order) if (n < ids.length) ws = openView(ws, `inside-${ids[n]}`)
      for (const id of ids) ws = openView(ws, `inside-${id}`)
      return openView(ws, ROOT_VIEW_ID)
    })

  const above = (ws: Workspace, id: string | undefined): ModelObject[] => {
    const chain: ModelObject[] = []
    for (let at = id; at !== undefined; ) {
      const object = ws.model.objects.find((o) => o.id === at)!
      chain.push(object)
      at = object.parent
    }
    return chain
  }

  it('gives a valid workspace that loads again as it was', () => {
    fc.assert(
      fc.property(model, (ws) => {
        validateWorkspace(ws)
        expect(parseWorkspace(serializeWorkspace(ws))).toEqual(ws)
      }),
    )
  })

  it('puts outside the frame only boxes that stand beside the opened box, and draws every connection of its parts', () => {
    fc.assert(
      fc.property(model, (ws) => {
        for (const view of ws.views.filter((v) => v.scope !== undefined)) {
          const around = above(ws, view.scope)
          const inside = (id: string) => above(ws, id).some((o) => o.id === view.scope)
          for (const id of Object.keys(view.positions).filter((id) => !inside(id))) {
            const parent = ws.model.objects.find((o) => o.id === id)!.parent
            // Its box holds the opened box too, or it stands at the top.
            expect(parent === undefined || around.some((o) => o.id === parent), `${id} on ${view.id}`).toBe(true)
          }
          const onView = (id: string) => above(ws, id).find((o) => Object.hasOwn(view.positions, o.id))?.id
          const drawn = new Set([
            ...ws.model.connections.filter((c) => view.connections.includes(c.id)).map((c) => `${c.from} ${c.to}`),
            ...liftedConnections(ws, view.id).map((l) => `${l.from} ${l.to}`),
          ])
          for (const c of ws.model.connections) {
            // A part's connection to something outside that the view may show.
            const [part, other] = inside(c.from) && c.from !== view.scope ? [c.from, c.to] : inside(c.to) && c.to !== view.scope ? [c.to, c.from] : []
            if (part === undefined || other === undefined || inside(other) || around.some((o) => o.id === other)) continue
            const from = onView(c.from)
            const to = onView(c.to)
            if (onView(part) === undefined) continue
            expect(from !== undefined && to !== undefined && drawn.has(`${from} ${to}`), `${c.id} on ${view.id}`).toBe(true)
          }
        }
      }),
    )
  })
})
