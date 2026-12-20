import { describe, expect, it } from 'vitest'
import { FRAME, ROOT_VIEW_ID, applyEvent, emptyWorkspace, openView } from '@drillgram/model'
import type { ElementKind, ObjectDetails, Workspace, WorkspaceEvent } from '@drillgram/model'
import { cardsOfView } from '../cards'
import { boundaryOf, enclosureOf, frameTag, framedOf, groupFramesOf, tethersOf } from '../frames'
import { linesOfView } from '../lines'

// The frames a view draws (#112): the frame of the opened box around its parts and what runs
// between them, the box around that one (J96), the frames of groups (J79), and the lines from
// sticky notes (J69). Each is drawn around the cards where they stand now: they come in as boxes.

const play = (events: WorkspaceEvent[], ws: Workspace = emptyWorkspace()) => events.reduce(applyEvent, ws)
const idOf = (ws: Workspace, name: string) => ws.model.objects.find((o) => o.name === name)!.id
const add = (name: string, view = ROOT_VIEW_ID, kind: ElementKind = 'softwareSystem', details?: ObjectDetails): WorkspaceEvent => ({ type: 'objectAdded', view, kind, name, ...(details && { details }) })
const SIZE = (text: string) => ({ width: text.length * 7, height: 16 })
const boxesOf = (ws: Workspace, viewId: string) => new Map(cardsOfView(ws, viewId, { hidden: new Set(), notesHidden: false }, {}, false).map((card) => [card.id, { ...card.position, width: card.width, height: card.height }]))

/** A shop with two containers inside, connected, and a bank around them. */
function shop() {
  let ws = play([add('Shop'), add('Bank')])
  ws = play([{ type: 'connected', view: ROOT_VIEW_ID, from: idOf(ws, 'Shop'), to: idOf(ws, 'Bank') }], ws)
  const inside = `inside-${idOf(ws, 'Shop')}`
  ws = play([add('Web', inside, 'container'), add('API', inside, 'container')], openView(ws, inside))
  ws = play([{ type: 'connected', view: inside, from: idOf(ws, 'Web'), to: idOf(ws, 'API'), label: 'Calls' }], ws)
  return { ws: openView(ws, inside), inside }
}

describe('framedOf', () => {
  it('has the opened box, its parts inside, what stands around outside; none on the Overview', () => {
    const { ws, inside } = shop()
    const framed = framedOf(ws, inside)!
    expect(framed.about.name).toBe('Shop')
    expect([framed.isInside(idOf(ws, 'Web')), framed.isInside(idOf(ws, 'Bank'))]).toEqual([true, false])
    expect(framedOf(openView(ws, ROOT_VIEW_ID), ROOT_VIEW_ID)).toBeUndefined()
  })
})

describe('boundaryOf', () => {
  it('goes around the parts, with room for its name, and around what runs between them', () => {
    const { ws, inside } = shop()
    const boxes = boxesOf(ws, inside)
    const [web, api] = [boxes.get(idOf(ws, 'Web'))!, boxes.get(idOf(ws, 'API'))!]
    const lines = linesOfView(ws, inside, new Set())
    const frame = boundaryOf(ws, inside, boxes, lines, new Map(), SIZE)!
    const left = Math.min(web.x, api.x) - FRAME.side
    const top = Math.min(web.y, api.y) - FRAME.top
    expect(frame).toEqual({
      name: 'Shop',
      kind: 'softwareSystem',
      tag: frameTag({ kind: 'softwareSystem' }),
      instances: undefined,
      x: left,
      y: top,
      width: Math.max(web.x + web.width, api.x + api.width) + FRAME.side - left,
      height: Math.max(web.y + web.height, api.y + api.height) + FRAME.bottom - top,
    })
    // A route that runs below the cards, its label there too: the frame goes around them.
    const call = lines.find((line) => line.label === 'Calls')!
    const low = Math.max(web.y + web.height, api.y + api.height) + 200
    const routed = boundaryOf(ws, inside, boxes, lines, new Map([[call.id, { route: [{ x: web.x, y: low }], labelAt: { x: web.x, y: low + 10 } }]]), SIZE)!
    expect(routed.y + routed.height).toBe(low + 10 + SIZE('Calls').height + FRAME.bottom)
  })

  it('stands round the participants as a sequence lays them out, and is none without them', () => {
    const { ws, inside } = shop()
    const around = { x: 1, y: 2, width: 3, height: 4 }
    expect(boundaryOf(ws, inside, new Map(), [], new Map(), SIZE, { boundary: around })).toMatchObject({ name: 'Shop', ...around })
    expect(boundaryOf(ws, inside, new Map(), [], new Map(), SIZE, {})).toBeUndefined()
  })
})

describe('enclosureOf', () => {
  it('is none where the view draws no box around its box', () => {
    const { ws, inside } = shop()
    const boxes = boxesOf(ws, inside)
    expect(enclosureOf(ws, inside, boundaryOf(ws, inside, boxes, [], new Map(), SIZE), boxes)).toBeUndefined()
  })
})

describe('groupFramesOf', () => {
  it('draws a frame around its cards, an outer one before those in it', () => {
    let ws = play([add('Shop'), add('Bank'), add('Mail')])
    ws = play([{ type: 'cardsGrouped', view: ROOT_VIEW_ID, objects: [idOf(ws, 'Shop')], name: 'Inner' }], ws)
    const innerId = ws.views[0]!.groups![0]!.id
    ws = play([{ type: 'cardsGrouped', view: ROOT_VIEW_ID, objects: [idOf(ws, 'Bank')], name: 'Outer', style: undefined }], ws)
    const view = ws.views.find((v) => v.id === ROOT_VIEW_ID)!
    const frames = groupFramesOf(view, Object.fromEntries(boxesOf(ws, ROOT_VIEW_ID)), new Set())
    expect(frames.map((frame) => frame.name).sort()).toEqual(['Inner', 'Outer'])
    expect(frames.every((frame) => frame.depth === 0 && frame.width > 0)).toBe(true)
    expect(frames.find((frame) => frame.id === innerId)!.members).toEqual([idOf(ws, 'Shop')])
  })
})

describe('tethersOf', () => {
  it('runs a line from a sticky note to the card it is stuck on', () => {
    let ws = play([add('Shop'), add('Remember', ROOT_VIEW_ID, 'softwareSystem', { shape: 'stickyNote' })])
    ws = play([{ type: 'noteAttached', view: ROOT_VIEW_ID, note: idOf(ws, 'Remember'), object: idOf(ws, 'Shop') }], ws)
    const boxes = boxesOf(ws, ROOT_VIEW_ID)
    const lines = tethersOf(ws, ROOT_VIEW_ID, boxes, [], new Map())
    expect(lines.map((line) => line.note)).toEqual([idOf(ws, 'Remember')])
    expect(lines[0]!.from).toBeDefined()
    expect(lines[0]!.to).toBeDefined()
  })
})
