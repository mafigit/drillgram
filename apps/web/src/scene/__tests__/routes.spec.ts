import fc from 'fast-check'
import { describe, expect, it } from 'vitest'
import { ROOT_VIEW_ID, applyEvent, emptyWorkspace, openView } from '@drillgram/model'
import type { ElementKind, Workspace, WorkspaceEvent } from '@drillgram/model'
import { framesOff } from '../../components/canvas/routeLabels'
import { linesOfView } from '../lines'
import { groupFramesAt, routeRequestOfView } from '../routes'

// What the layout engine is asked to lay a view's lines for (#112): the cards in its way, each
// line between them with its label's size, the names of frames as more cards, and the frames whose
// lines the labels keep off; its answer read back by line. The frame of the opened box is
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
    // Shop to Bank stays in the frame: its label may lie anywhere in it. Shop to Mail leaves it.
    expect(framesOff(asked.keepOff, 0)).toEqual([])
    expect(framesOff(asked.keepOff, 1)).toHaveLength(4)
    // The canvas asks by line, for the labels drawn larger far out.
    const { around } = asked.finish({ routes: [], labels: [] })
    const [pays, mails] = ws.model.connections.map((c) => c.id)
    expect([around.keepOff(pays!), around.keepOff(mails!), around.keepOff('no line')].map((boxes) => boxes.length)).toEqual([0, 4, 0])
  })

  // Written out per line, the frames of a large diagram were most of what the worker is sent:
  // 12 MB at 1,000 cards in 53 frames, each frame's line once per connection.
  it('names a frame once, however many lines keep off it, and per line only those that hold it', () => {
    const names = Array.from({ length: 12 }, (_, i) => `Card ${i}`)
    let ws = play(names.map((name) => add(name)))
    ws = play(names.slice(1).map((name, i): WorkspaceEvent => ({ type: 'connected', view: ROOT_VIEW_ID, from: idOf(ws, names[i]!), to: idOf(ws, name) })), ws)
    ws = play([0, 4, 8].map((at): WorkspaceEvent => ({ type: 'cardsGrouped', view: ROOT_VIEW_ID, objects: names.slice(at, at + 4).map((name) => idOf(ws, name)), name: `Area ${at}` })), ws)
    const { keepOff } = request(ws)!.ask()
    expect(keepOff.frames).toHaveLength(3)
    // Eleven lines in a row: three in each area, two from one area to the next.
    expect(keepOff.holding.map((frames) => frames.length)).toEqual([1, 1, 1, 0, 1, 1, 1, 0, 1, 1, 1])
  })

  it('keeps each label off the lines of just the frames that do not hold both ends of its line, group in group and the opened box\'s too', () => {
    const cards = ['A', 'B', 'C', 'D', 'E', 'F', 'Bank']
    const pick = fc.integer({ min: 0, max: cards.length - 1 })
    const some = fc.uniqueArray(pick, { minLength: 1, maxLength: 4 })
    fc.assert(
      fc.property(fc.array(some, { maxLength: 4 }), fc.array(fc.tuple(pick, pick), { minLength: 1, maxLength: 6 }), fc.boolean(), (areas, pairs, inside) => {
        let ws = play([add('Shop'), add('Bank')])
        const viewId = inside ? `inside-${idOf(ws, 'Shop')}` : ROOT_VIEW_ID
        if (inside) ws = openView(ws, viewId)
        ws = play(cards.slice(0, -1).map((name) => add(name, viewId, inside ? 'container' : 'softwareSystem')), ws)
        // The bank stands outside the opened box: a line to it runs across the box's frame.
        if (inside) ws = play([{ type: 'objectPlaced', view: viewId, object: idOf(ws, 'Bank') }], ws)
        const id = (i: number) => idOf(ws, cards[i]!)
        ws = play(areas.map((area, i): WorkspaceEvent => ({ type: 'cardsGrouped', view: viewId, objects: area.map(id), name: `Area ${i}` })), ws)
        ws = play(pairs.filter(([a, b]) => a !== b).map(([a, b]): WorkspaceEvent => ({ type: 'connected', view: viewId, from: id(a), to: id(b) })), ws)
        const lines = linesOfView(ws, viewId, new Set())
        const asking = request(ws, viewId)
        if (!asking) return
        const frame = asking.first
        expect(frame !== undefined).toBe(inside)
        const groups = groupFramesAt(ws.views.find((v) => v.id === viewId)!, new Set(), {}, MEASURE.textWidth)
        const edges = ({ x, y, width, height }: { x: number; y: number; width: number; height: number }) => [
          { x, y, width, height: 0 },
          { x, y: y + height, width, height: 0 },
          { x, y, width: 0, height },
          { x: x + width, y, width: 0, height },
        ]
        const { keepOff } = asking.ask(frame)
        lines.forEach((line, i) => {
          const frames = groups.filter((group) => !(group.cards.has(line.from) && group.cards.has(line.to))).map((group) => group.frame)
          if (frame && [line.from, line.to].includes(idOf(ws, 'Bank'))) frames.push(frame)
          expect(framesOff(keepOff, i)).toEqual(frames.flatMap(edges))
        })
      }),
      { numRuns: 150 },
    )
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
    const within = { found: new Map([[call, { route: [{ x: mx, y: my }, { x: mx + 10, y: my }] }]]), around: { obstacles: [], keepOff: () => [] } }
    expect(asked.grown(within)).toBeUndefined()
    const below = { found: new Map([[call, { route: within.found.get(call)!.route, labelAt: { x: first.x + 30, y: first.y + first.height + 200 } }]]), around: { obstacles: [], keepOff: () => [] } }
    expect(asked.grown(below)!.height).toBeGreaterThan(first.height)
    // The frame holds the one line there is: its label keeps off no line of it.
    expect(asked.ask(first).keepOff).toEqual({ frames: [first], holding: [[0]] })
  })
})
