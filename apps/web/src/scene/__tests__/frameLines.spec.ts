import { describe, expect, it } from 'vitest'
import { ROOT_VIEW_ID, applyEvent, emptyWorkspace, openView } from '@drillgram/model'
import type { ElementKind, Workspace, WorkspaceEvent } from '@drillgram/model'
import { cardsOfView } from '../cards'
import { FRAME_CARD, boundaryLinesOf, frameLinesOf, frameRouteRequestOf, outsideOf } from '../frameLines'
import { boundaryOf } from '../frames'
import { linesOfView } from '../lines'

// The lines to the frame (#112): a connection of the opened box itself, made a level up, runs
// between the card outside and the frame, once per card and way round, until a line from a part
// inside says it more exactly.

const play = (events: WorkspaceEvent[], ws: Workspace = emptyWorkspace()) => events.reduce(applyEvent, ws)
const idOf = (ws: Workspace, name: string) => ws.model.objects.find((o) => o.name === name)!.id
const add = (name: string, view = ROOT_VIEW_ID, kind: ElementKind = 'softwareSystem'): WorkspaceEvent => ({ type: 'objectAdded', view, kind, name })
const SIZE = (text: string) => ({ width: text.length * 7, height: 16 })

function shop(connections: [string, string, string?][]) {
  let ws = play([add('Shop'), add('Bank'), add('Mail')])
  ws = play(connections.map(([from, to, label]) => ({ type: 'connected', view: ROOT_VIEW_ID, from: idOf(ws, from), to: idOf(ws, to), ...(label && { label }) })), ws)
  const inside = `inside-${idOf(ws, 'Shop')}`
  ws = play([add('Web', inside, 'container')], openView(ws, inside))
  ws = openView(ws, inside)
  const cards = cardsOfView(ws, inside, { hidden: new Set(), notesHidden: false }, {}, false)
  const boxes = new Map(cards.map((card) => [card.id, { ...card.position, width: card.width, height: card.height }]))
  return { ws, inside, cards, boxes }
}

describe('frameLinesOf', () => {
  it('runs one line per card outside and way round, saying what it stands for', () => {
    const { ws, inside, cards } = shop([
      ['Shop', 'Bank', 'Pays'],
      ['Shop', 'Bank', 'Refunds'],
      ['Mail', 'Shop', 'Notifies'],
    ])
    const lines = frameLinesOf(ws, inside, cards, linesOfView(ws, inside, new Set()))
    expect(lines).toEqual([
      { key: `${idOf(ws, 'Bank')} false`, other: idOf(ws, 'Bank'), inwards: false, label: '2 connections', says: 'Shop to Bank: 2 connections' },
      { key: `${idOf(ws, 'Mail')} true`, other: idOf(ws, 'Mail'), inwards: true, label: 'Notifies', says: 'Mail to Shop: Notifies' },
    ])
  })

  it('leaves a line to the frame out once a part inside has one to that card', () => {
    const made = shop([['Shop', 'Bank', 'Pays']])
    const ws = play([{ type: 'connected', view: made.inside, from: idOf(made.ws, 'Web'), to: idOf(made.ws, 'Bank') }], made.ws)
    expect(frameLinesOf(ws, made.inside, made.cards, linesOfView(ws, made.inside, new Set()))).toEqual([])
  })

  it('is none on a view about no box', () => {
    const { ws } = shop([['Shop', 'Bank']])
    expect(frameLinesOf(openView(ws, ROOT_VIEW_ID), ROOT_VIEW_ID, [], [])).toEqual([])
  })
})

describe('the lines to the frame, laid', () => {
  it('asks the engine for them with the frame as a card, and draws them along what it answers, else with a bend', () => {
    const { ws, inside, cards, boxes } = shop([['Shop', 'Bank', 'Pays']])
    const lines = linesOfView(ws, inside, new Set())
    const toFrame = frameLinesOf(ws, inside, cards, lines)
    const frame = boundaryOf(ws, inside, boxes, lines, new Map(), SIZE)!
    const outside = outsideOf(ws, inside, boxes)
    expect(outside.map((card) => card.id)).toEqual([idOf(ws, 'Bank')])
    const asked = frameRouteRequestOf(frame, outside, toFrame, SIZE)!
    expect(asked.request.cards.map((card) => card.id)).toEqual([idOf(ws, 'Bank'), FRAME_CARD])
    expect(asked.request.connections).toEqual([{ from: FRAME_CARD, to: idOf(ws, 'Bank'), label: SIZE('Pays') }])
    expect(asked.routed).toEqual(toFrame)
    // No answer yet: one bend at most, its label in the middle.
    const [bent] = boundaryLinesOf(frame, outside, toFrame, new Map(), SIZE)
    expect(bent).toMatchObject({ key: toFrame[0]!.key, label: 'Pays', says: 'Shop to Bank: Pays', other: idOf(ws, 'Bank'), inwards: false })
    expect(bent!.points.length).toBeGreaterThanOrEqual(2)
    // A card dragged onto the frame has no way to it.
    expect(frameRouteRequestOf(frame, outside.map((card) => ({ ...card, x: frame.x, y: frame.y })), toFrame, SIZE)).toBeUndefined()
  })
})
