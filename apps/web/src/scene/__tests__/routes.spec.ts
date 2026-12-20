import { describe, expect, it } from 'vitest'
import { ROOT_VIEW_ID, applyEvent, emptyWorkspace, openView } from '@drillgram/model'
import type { ElementKind, Workspace, WorkspaceEvent } from '@drillgram/model'
import { linesOfView } from '../lines'
import { frameEdges, routeRequestOfView } from '../routes'

// What the layout engine is asked to lay a view's lines for (#112): the cards in its way, each
// line between them with its label's size, the names of frames as more cards, and per line the
// frames' lines its label keeps off; its answer read back by line. The frame of the opened box is
// asked for twice where the lines inside take it further.

const play = (events: WorkspaceEvent[], ws: Workspace = emptyWorkspace()) => events.reduce(applyEvent, ws)
const idOf = (ws: Workspace, name: string) => ws.model.objects.find((o) => o.name === name)!.id
const add = (name: string, view = ROOT_VIEW_ID, kind: ElementKind = 'softwareSystem'): WorkspaceEvent => ({ type: 'objectAdded', view, kind, name })
const MEASURE = { labelSize: (text: string) => ({ width: text.length * 7, height: 16 }), textWidth: (text: string) => text.length * 8 }

function shop() {
  let ws = play([add('Shop'), add('Bank'), add('Mail')])
  ws = play(
    [
      { type: 'connected', view: ROOT_VIEW_ID, from: idOf(ws, 'Shop'), to: idOf(ws, 'Bank'), label: 'Pays' },
      { type: 'connected', view: ROOT_VIEW_ID, from: idOf(ws, 'Shop'), to: idOf(ws, 'Mail') },
    ],
    ws,
  )
  return ws
}
const request = (ws: Workspace, viewId = ROOT_VIEW_ID, moved?: { id: string; place: { x: number; y: number } }) => routeRequestOfView(ws, viewId, linesOfView(ws, viewId, new Set()), MEASURE, moved)

describe('routeRequestOfView', () => {
  it('asks for every line between the cards, with its label measured; none without lines', () => {
    const ws = shop()
    const asked = request(ws)!.ask()
    expect(asked.request.cards.map((card) => card.id).sort()).toEqual(['Bank', 'Mail', 'Shop'])
    expect(asked.request.connections.map((c) => [c.from, c.to, c.label])).toEqual([
      ['Shop', 'Bank', { width: 28, height: 16 }],
      ['Shop', 'Mail', undefined],
    ])
    expect(request(play([add('Alone')]))).toBeUndefined()
  })

  it("reads the engine's answer back by line", () => {
    const ws = shop()
    const asked = request(ws)!.ask()
    const route = [{ x: 1, y: 2 }, { x: 3, y: 2 }]
    const laid = asked.finish({ routes: [route, []], labels: [{ x: 9, y: 9 }, null] } as never)
    const [pays, mails] = ws.model.connections.map((c) => c.id)
    expect(laid.found.get(pays!)).toEqual({ route, labelAt: { x: 9, y: 9 } })
    expect(laid.found.get(mails!)).toEqual({ route: [], labelAt: undefined })
  })

  it('counts a card being dragged where it would land', () => {
    const ws = shop()
    const asked = request(ws, ROOT_VIEW_ID, { id: 'Bank', place: { x: 900, y: 700 } })!.ask()
    expect(asked.request.cards.find((card) => card.id === 'Bank')).toMatchObject({ x: 900, y: 700 })
  })

  it('puts the names of group frames in the way, and keeps a label off a frame its line leaves', () => {
    const ws = play([{ type: 'cardsGrouped', view: ROOT_VIEW_ID, objects: ['Shop', 'Bank'], name: 'Payments area' }], shop())
    const asked = request(ws)!.ask()
    expect(asked.request.cards.some((card) => card.id.startsWith('\u0000name'))).toBe(true)
    const [pays, mails] = asked.keepOff
    // Shop to Bank stays in the frame: its label may lie anywhere in it. Shop to Mail leaves it.
    expect(pays).toEqual([])
    expect(mails).toHaveLength(4)
  })

  it('frames the opened box round its parts before the lines are laid, and again where they take it further', () => {
    let ws = shop()
    const inside = `inside-${idOf(ws, 'Shop')}`
    ws = play([add('Web', inside, 'container'), add('API', inside, 'container')], openView(ws, inside))
    ws = play([{ type: 'connected', view: inside, from: idOf(ws, 'Web'), to: idOf(ws, 'API'), label: 'Calls' }], openView(ws, inside))
    const asked = request(ws, inside)!
    expect(asked.first).toBeDefined()
    const first = asked.first!
    const call = ws.model.connections.find((c) => c.label === 'Calls')!.id
    // Laid inside the cards' frame, nothing grows; a label far below takes the frame there.
    const [mx, my] = [first.x + first.width / 2, first.y + first.height / 2]
    const within = { found: new Map([[call, { route: [{ x: mx, y: my }, { x: mx + 10, y: my }] }]]), around: { obstacles: [], keepOff: new Map() } }
    expect(asked.grown(within)).toBeUndefined()
    const below = { found: new Map([[call, { route: within.found.get(call)!.route, labelAt: { x: first.x + 30, y: first.y + first.height + 200 } }]]), around: { obstacles: [], keepOff: new Map() } }
    expect(asked.grown(below)!.height).toBeGreaterThan(first.height)
    // The frame's own line is what a label inside keeps off, with the frame asked for.
    expect(frameEdges(first)).toHaveLength(4)
  })
})
