import { describe, expect, it } from 'vitest'
import { ROOT_VIEW_ID, applyEvent, emptyWorkspace, openView } from '@drillgram/model'
import type { ElementKind, Workspace, WorkspaceEvent } from '@drillgram/model'
import { sceneOfView } from '../scene'
import type { SceneInput } from '../scene'

// A view whole, as the export draws it (#112): its cards where they stand, its lines along the
// routes the engine laid where they still join their cards, the frame of the opened box with its
// ports on it and the lines to it, a flow drawn as a sequence, and the key. The engine's routes
// and the sizes of labels come in.

const play = (events: WorkspaceEvent[], ws: Workspace = emptyWorkspace()) => events.reduce(applyEvent, ws)
const idOf = (ws: Workspace, name: string) => ws.model.objects.find((o) => o.name === name)!.id
const add = (name: string, view = ROOT_VIEW_ID, kind: ElementKind = 'softwareSystem'): WorkspaceEvent => ({ type: 'objectAdded', view, kind, name })
const SIZE = (text: string) => ({ width: text.length * 7, height: 16 })
const input = (more: Partial<SceneInput> = {}): SceneInput => ({
  reader: { hidden: new Set(), notesHidden: false },
  labelSize: SIZE,
  routes: new Map(),
  frameRoutes: new Map(),
  decisions: new Map(),
  iconTitle: (name) => name,
  ...more,
})

/** A shop that pays through a bank. */
function shop() {
  let ws = play([add('Shop'), add('Bank')])
  ws = play([{ type: 'connected', view: ROOT_VIEW_ID, from: idOf(ws, 'Shop'), to: idOf(ws, 'Bank'), label: 'Pays' }], ws)
  return ws
}

describe('sceneOfView', () => {
  it('has the view titled, its cards where they stand and its line from outline to outline', () => {
    const ws = shop()
    const scene = sceneOfView(ws, ROOT_VIEW_ID, input())
    expect(scene.title).toBeTruthy()
    const view = ws.views.find((v) => v.id === ROOT_VIEW_ID)!
    expect(scene.cards.map((card) => [card.name, card.x, card.y])).toEqual([
      ['Shop', view.positions[idOf(ws, 'Shop')]!.x, view.positions[idOf(ws, 'Shop')]!.y],
      ['Bank', view.positions[idOf(ws, 'Bank')]!.x, view.positions[idOf(ws, 'Bank')]!.y],
    ])
    expect(scene.connectors).toHaveLength(1)
    const [line] = scene.connectors
    expect(line!.label).toBe('Pays')
    // From the shop's right border to the bank's left one: they stand side by side.
    const [shopCard, bankCard] = scene.cards
    expect(line!.points[0]!.x).toBe(shopCard!.x + shopCard!.width)
    expect(line!.points.at(-1)!.x).toBe(bankCard!.x)
    expect(scene.key.kinds).toEqual(['softwareSystem'])
    expect(scene.boundary).toBeUndefined()
  })

  it('says which box a card shows and which connection a line, for a client that lets them be touched (#116)', () => {
    const ws = shop()
    const scene = sceneOfView(ws, ROOT_VIEW_ID, input())
    expect(scene.cards.map((card) => card.id)).toEqual([idOf(ws, 'Shop'), idOf(ws, 'Bank')])
    expect(scene.connectors.map((line) => line.id)).toEqual([ws.model.connections[0]!.id])
  })

  it('draws a line along the route the engine laid where it joins its cards, its label at the corner given', () => {
    const ws = shop()
    const first = sceneOfView(ws, ROOT_VIEW_ID, input())
    const [shopCard, bankCard] = first.cards
    const y = shopCard!.y + 10
    const route = [
      { x: shopCard!.x + shopCard!.width, y },
      { x: bankCard!.x, y },
    ]
    const line = ws.model.connections[0]!.id
    const laid = sceneOfView(ws, ROOT_VIEW_ID, input({ routes: new Map([[line, { route, labelAt: { x: 500, y: 300 } }]]) }))
    expect(laid.connectors[0]!.points.map((p) => p.y)).toEqual([y, y])
    expect(laid.connectors[0]!.labelAt).toEqual({ x: 500 + SIZE('Pays').width / 2, y: 300 + SIZE('Pays').height / 2 })
    // A route that no longer joins its cards is not taken: one bend at most, as without one.
    const stale = sceneOfView(ws, ROOT_VIEW_ID, input({ routes: new Map([[line, { route: [{ x: -900, y: -900 }, { x: -800, y: -900 }] }]]) }))
    expect(stale.connectors[0]!.points).toEqual(first.connectors[0]!.points)
  })

  it('draws a line from a card to itself as a loop at its corner, until the engine has laid it, and ties a note on it to the loop', () => {
    let ws = play([add('Shop')])
    const shop = idOf(ws, 'Shop')
    ws = play([{ type: 'connected', view: ROOT_VIEW_ID, from: shop, to: shop, label: 'Retries' }], ws)
    const line = ws.model.connections[0]!.id
    const drawn = sceneOfView(ws, ROOT_VIEW_ID, input())
    const [card] = drawn.cards
    const [right, bottom] = [card!.x + card!.width, card!.y + card!.height]
    const loop = [{ x: right, y: bottom - 20 }, { x: right + 24, y: bottom - 20 }, { x: right + 24, y: bottom + 24 }, { x: right - 20, y: bottom + 24 }, { x: right - 20, y: bottom }]
    expect(drawn.connectors[0]!.points).toEqual(loop)

    const above = [{ x: card!.x + 20, y: card!.y }, { x: card!.x + 20, y: card!.y - 24 }, { x: card!.x + 60, y: card!.y - 24 }, { x: card!.x + 60, y: card!.y }]
    expect(sceneOfView(ws, ROOT_VIEW_ID, input({ routes: new Map([[line, { route: above }]]) })).connectors[0]!.points).toEqual(above)
    const stale = above.map((p) => ({ x: p.x + 500, y: p.y }))
    expect(sceneOfView(ws, ROOT_VIEW_ID, input({ routes: new Map([[line, { route: stale }]]) })).connectors[0]!.points).toEqual(loop)

    ws = play([{ type: 'constraintAdded', view: ROOT_VIEW_ID, connection: line, specification: 'at most 3' }], ws)
    const tied = sceneOfView(ws, ROOT_VIEW_ID, input())
    const { x, y } = tied.tethers![0]!.to
    expect(x > right || y > bottom, `the tether ends at ${x}, ${y}, not in the card`).toBe(true)
  })

  it('frames the opened box round its parts, its port on the frame, and runs the line to the frame from the card outside', () => {
    let ws = shop()
    const inside = `inside-${idOf(ws, 'Shop')}`
    ws = play([add('Web', inside, 'container'), { type: 'portAdded', view: inside, object: idOf(ws, 'Shop'), name: 'api' }], openView(ws, inside))
    ws = openView(ws, inside)
    const scene = sceneOfView(ws, inside, input())
    const frame = scene.boundary!
    expect(frame.name).toBe('Shop')
    const web = scene.cards.find((card) => card.name === 'Web')!
    expect(web.x).toBeGreaterThan(frame.x)
    expect(web.x + web.width).toBeLessThan(frame.x + frame.width)
    // The port stands on the frame's border, half in and half out, and says which side.
    const port = scene.cards.find((card) => card.name === 'api')!
    expect(port.portSide).toBeDefined()
    const middle = { x: port.x + port.width / 2, y: port.y + port.height / 2 }
    const onBorder = [frame.x, frame.x + frame.width].some((x) => Math.abs(middle.x - x) < 1) || [frame.y, frame.y + frame.height].some((y) => Math.abs(middle.y - y) < 1)
    expect(onBorder).toBe(true)
    // The bank stands outside; the shop's own connection to it runs to the frame.
    expect(scene.connectors.filter((c) => c.toFrame).map((c) => c.label)).toEqual(['Pays'])
    expect(scene.key.toFrame).toBe(true)
  })

  it('draws a flow as a sequence: its steps as messages under the lifelines', () => {
    let ws = shop()
    ws = play([{ type: 'flowAdded', view: ROOT_VIEW_ID, name: 'Pay' }], ws)
    const flow = ws.views.at(-1)!.id
    ws = play(
      [
        { type: 'flowStepAdded', view: flow, connection: ws.model.connections[0]!.id, text: 'Charges' },
        { type: 'flowStyleSet', view: flow, style: 'sequence' },
      ],
      openView(ws, flow),
    )
    const scene = sceneOfView(ws, flow, input())
    expect(scene.lifelines).toHaveLength(2)
    expect(scene.connectors.map((c) => c.label)).toContain('1. Charges')
    // A message is a step of the flow, no connection of the model: it names none.
    expect(scene.connectors.every((c) => c.id === undefined)).toBe(true)
    expect(scene.key.lifelines).toBe(true)
  })

  it('names what the view leaves off, and fades the cards a perspective has no tag for', () => {
    let ws = play([{ type: 'objectTagged', object: 'Shop', group: 'Team', tag: 'Checkout' }], shop())
    ws = play([add('Mail')], ws)
    ws = play([{ type: 'cardsLeftOff', view: ROOT_VIEW_ID, objects: [idOf(ws, 'Mail')] }], ws)
    const perspective = ws.tags!.find((group) => group.name === 'Team')!
    const scene = sceneOfView(ws, ROOT_VIEW_ID, input({ reader: { hidden: new Set(), notesHidden: false, perspective } }))
    expect(scene.leftOff).toEqual(['Mail'])
    expect(scene.cards.filter((card) => card.faded).map((card) => card.name)).toEqual(['Bank'])
    expect(scene.key.perspective?.group).toBe('Team')
  })
})
