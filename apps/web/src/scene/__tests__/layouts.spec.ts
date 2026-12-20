import { describe, expect, it } from 'vitest'
import { ROOT_VIEW_ID, applyEvent, emptyWorkspace, openView } from '@drillgram/model'
import type { Workspace, WorkspaceEvent } from '@drillgram/model'
import { interactionEventsOf, interactionLaidOf, sequenceOfView, timingLaidOf } from '../layouts'

// The layouts of a view (#112): a flow drawn as a sequence diagram (J97), a sequence diagram
// (J107), a timing diagram (J115) and SysML's event occurrences on its lifelines. Each is worked out
// from the workspace and the view alone; the sizes of the labels come in.

const play = (events: WorkspaceEvent[], ws: Workspace = emptyWorkspace()) => events.reduce(applyEvent, ws)
const SIZE = (text: string) => ({ width: text.length * 7, height: 16 })

/** A shop with a web app and an API inside, and the flow "Checkout" through them. */
function checkout(): { ws: Workspace; flow: string } {
  const inside = 'inside-OnlineShop'
  let ws = play([
    { type: 'objectAdded', view: ROOT_VIEW_ID, kind: 'person', name: 'Customer' },
    { type: 'objectAdded', view: ROOT_VIEW_ID, kind: 'softwareSystem', name: 'Online Shop' },
  ])
  ws = play(
    [
      { type: 'objectAdded', view: inside, kind: 'container', name: 'Web App' },
      { type: 'objectAdded', view: inside, kind: 'container', name: 'API' },
      { type: 'objectPlaced', view: inside, object: 'Customer' },
      { type: 'connected', view: inside, from: 'Customer', to: 'WebApp', label: 'Uses' },
      { type: 'connected', view: inside, from: 'WebApp', to: 'API', label: 'Calls' },
      { type: 'flowAdded', view: inside, name: 'Checkout' },
    ],
    openView(ws, inside),
  )
  const flow = ws.views.at(-1)!.id
  const [uses, calls] = ws.model.connections.map((c) => c.id)
  ws = play(
    [
      { type: 'flowStepAdded', view: flow, connection: uses!, text: 'Submits the cart', technology: 'HTTPS' },
      { type: 'flowStepAdded', view: flow, connection: calls!, text: 'Places the order' },
      { type: 'flowStepAdded', view: flow, connection: uses!, text: 'Shows the order', reverse: true },
    ],
    openView(ws, flow),
  )
  return { ws, flow }
}

/** The sequence diagram "Pay" with a shop and a bank as its lifelines. */
function paying(): { ws: Workspace; view: string } {
  let ws = play([
    { type: 'objectAdded', view: ROOT_VIEW_ID, kind: 'softwareSystem', name: 'Shop' },
    { type: 'objectAdded', view: ROOT_VIEW_ID, kind: 'softwareSystem', name: 'Bank' },
    { type: 'interactionAdded', view: ROOT_VIEW_ID, name: 'Pay', lifelines: ['Shop', 'Bank'] },
  ])
  const view = ws.views.at(-1)!.id
  ws = play(
    [
      { type: 'messageAdded', view, kind: 'sync', from: 'Shop', to: 'Bank', text: 'charge()' },
      { type: 'messageAdded', view, kind: 'reply', from: 'Bank', to: 'Shop', text: 'charged' },
    ],
    openView(ws, view),
  )
  return { ws, view }
}

describe('sequenceOfView', () => {
  it('is only there for a flow drawn as a sequence diagram', () => {
    const { ws, flow } = checkout()
    expect(sequenceOfView(ws, flow, SIZE)).toBeUndefined()
    expect(sequenceOfView(ws, 'inside-OnlineShop', SIZE)).toBeUndefined()
    const drawn = play([{ type: 'flowStyleSet', view: flow, style: 'sequence' }], ws)
    expect(sequenceOfView(drawn, flow, SIZE)).toBeDefined()
  })

  it('has the participants in the order they take part, the steps numbered with their technology, a frame around the parts', () => {
    const { ws, flow } = checkout()
    const laid = sequenceOfView(play([{ type: 'flowStyleSet', view: flow, style: 'sequence' }], ws), flow, SIZE)!
    expect(laid.order).toEqual(['Customer', 'WebApp', 'API'])
    expect(Object.keys(laid.cards).sort()).toEqual(['API', 'Customer', 'WebApp'])
    expect(laid.messages.map((m) => [m.from, m.to, m.label, m.reply])).toEqual([
      ['Customer', 'WebApp', '1. Submits the cart [HTTPS]', false],
      ['WebApp', 'API', '2. Places the order', false],
      ['WebApp', 'Customer', '3. Shows the order', true],
    ])
    // The web app and the API are parts of the shop, the flow's box; the customer is not.
    const boundary = laid.boundary!
    expect(laid.cards.Customer!.x + laid.cards.Customer!.width).toBeLessThan(boundary.x)
    expect(laid.cards.WebApp!.x).toBeGreaterThan(boundary.x)
  })

  it('measures each label with the function it is given', () => {
    const { ws, flow } = checkout()
    const drawn = play([{ type: 'flowStyleSet', view: flow, style: 'sequence' }], ws)
    const narrow = sequenceOfView(drawn, flow, SIZE)!
    const wide = sequenceOfView(drawn, flow, (text) => ({ width: text.length * 30, height: 16 }))!
    expect(wide.messages[0]!.labelBox.width).toBeGreaterThan(narrow.messages[0]!.labelBox.width)
  })
})

describe('interactionLaidOf and timingLaidOf', () => {
  it('lay the sequence diagram out, its heads and its messages; no timing diagram there', () => {
    const { ws, view } = paying()
    const laid = interactionLaidOf(ws, view, SIZE)!
    expect(laid.order).toEqual(['Shop', 'Bank'])
    expect(laid.messages.map((m) => m.kind)).toEqual(['sync', 'reply'])
    expect(timingLaidOf(ws, view, SIZE)).toBeUndefined()
    expect(interactionLaidOf(ws, ROOT_VIEW_ID, SIZE)).toBeUndefined()
  })

  it('lay the same interaction out as a timing diagram once the view is drawn as one', () => {
    const { ws, view } = paying()
    const timed = play([{ type: 'viewNotationSet', view, notation: 'umlTiming' }], ws)
    expect(interactionLaidOf(timed, view, SIZE)).toBeUndefined()
    const laid = timingLaidOf(timed, view, SIZE)!
    expect(laid.order).toEqual(['Shop', 'Bank'])
    expect(laid.bands.map((band) => band.id)).toEqual(['Shop', 'Bank'])
  })

  it('leave a lifeline whose card is not on the view out', () => {
    const { ws, view } = paying()
    const taken = { ...ws, views: ws.views.map((v) => (v.id === view ? { ...v, positions: Object.fromEntries(Object.entries(v.positions).filter(([id]) => id !== 'Bank')) } : v)) }
    expect(interactionLaidOf(taken, view, SIZE)!.order).toEqual(['Shop'])
  })
})

describe('interactionEventsOf', () => {
  it('has none without a sequence diagram laid out', () => {
    const { ws, view } = paying()
    expect(interactionEventsOf(ws, view, undefined)).toEqual([])
    expect(interactionEventsOf(ws, ROOT_VIEW_ID, interactionLaidOf(ws, view, SIZE))).toEqual([])
  })

  it('puts the events of each message on its lifelines, where the message meets them', () => {
    const { ws, view } = paying()
    const id = ws.views.find((v) => v.id === view)!.interaction!
    const interaction = ws.interactions![id]!
    const fragments = interaction.fragments.map((f, i) => (i === 0 && 'from' in f ? { ...f, sysml: { fromEvent: 'asked', toEvent: 'told' } } : f))
    const evented = { ...ws, interactions: { ...ws.interactions, [id]: { ...interaction, fragments } } }
    const laid = interactionLaidOf(evented, view, SIZE)!
    const marks = interactionEventsOf(evented, view, laid)
    expect(marks.map((mark) => [mark.lifeline, mark.end, mark.name])).toEqual([
      ['Shop', 'from', 'asked'],
      ['Bank', 'to', 'told'],
    ])
    expect(marks[0]!.y).toBe(laid.messages[0]!.y)
    expect(interactionEventsOf(ws, view, laid)).toEqual([])
  })
})
