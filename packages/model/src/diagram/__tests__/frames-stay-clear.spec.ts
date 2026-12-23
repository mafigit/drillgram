import { describe, it, expect } from 'vitest'
import fc from 'fast-check'
import { applyEvent } from '../events'
import type { WorkspaceEvent } from '../events'
import { CARD, CARD_GAP, ROOT_VIEW_ID, emptyWorkspace, enclosingOf, frameBoxes, frameOfView, holdsCard, openView } from '../workspace'
import type { Point, Size, Workspace } from '../workspace'

// The frame of an opened box, and the boundary of the box around it (J96), hold only what belongs
// in them (C4 draws a system's people and neighbours around its frame, never in it). The editor
// keeps a drag from bringing a card into them; a change of the model that makes a frame larger (a
// part added, placed or moved in) moves each card it comes over out of it, above or below.

type Box = Point & Size
const PLATFORM = 'inside-RidePlatform'

const apart = (a: Box, b: Box) => a.x >= b.x + b.width + CARD_GAP || a.x + a.width + CARD_GAP <= b.x || a.y >= b.y + b.height + CARD_GAP || a.y + a.height + CARD_GAP <= b.y

/** The cards of a view that its frame, or the boundary around it, runs over though they do not belong in it. */
function inFrames(ws: Workspace, viewId: string): string[] {
  const opened = openView(ws, viewId)
  const view = opened.views.find((v) => v.id === viewId)!
  const frame = frameOfView(opened, viewId)!
  const card = (id: string): Box => ({ ...view.positions[id]!, ...(view.sizes?.[id] ?? CARD) })
  const outside = Object.keys(view.positions).filter((id) => !holdsCard(opened, viewId, id))
  const wrong = outside.filter((id) => !apart(card(id), frame))
  const around = enclosingOf(opened, viewId)
  if (around) {
    const boxes = [frame, ...around.members.map(card)]
    const x = Math.min(...boxes.map((b) => b.x)) - 24
    const y = Math.min(...boxes.map((b) => b.y)) - 52
    const boundary = { x, y, width: Math.max(...boxes.map((b) => b.x + b.width)) + 24 - x, height: Math.max(...boxes.map((b) => b.y + b.height)) + 24 - y }
    wrong.push(...outside.filter((id) => !around.members.includes(id) && !apart(card(id), boundary)))
  }
  return [...new Set(wrong)].sort()
}

const played = (events: readonly unknown[], ws = emptyWorkspace()) => events.reduce<Workspace>((made, event) => applyEvent(made, event as WorkspaceEvent), ws)

/** A Rider who uses "Ride Platform", which charges through an outside "Payment Provider"; the platform opened, the two around its empty frame. */
function platform(): Workspace {
  const ws = played([
    { type: 'objectAdded', view: ROOT_VIEW_ID, kind: 'person', name: 'Rider' },
    { type: 'objectAdded', view: ROOT_VIEW_ID, kind: 'softwareSystem', name: 'Ride Platform' },
    { type: 'objectAdded', view: ROOT_VIEW_ID, kind: 'softwareSystem', name: 'Payment Provider', details: { external: true } },
    { type: 'connected', view: ROOT_VIEW_ID, from: 'Rider', to: 'RidePlatform', label: 'Rents bikes with' },
    { type: 'connected', view: ROOT_VIEW_ID, from: 'RidePlatform', to: 'PaymentProvider', label: 'Charges riders through' },
  ])
  return openView(ws, PLATFORM)
}

describe('the frame of an opened box', () => {
  it('stands clear of the people and systems around it however many parts are added, each where the model puts it', () => {
    let ws = platform()
    expect(inFrames(ws, PLATFORM)).toEqual([])
    for (const name of ['Rider App', 'Ops Console', 'Ride API', 'Ride Store', 'Lock Gateway', 'Smart Lock']) {
      ws = applyEvent(ws, { type: 'objectAdded', view: PLATFORM, kind: 'container', name })
      expect(inFrames(ws, PLATFORM), `after ${name}`).toEqual([])
    }
    // Who uses it still stands above the frame, what it uses below.
    const view = ws.views.find((v) => v.id === PLATFORM)!
    const frame = frameOfView(ws, PLATFORM)!
    expect(view.positions.Rider!.y + CARD.height).toBeLessThan(frame.y)
    expect(view.positions.PaymentProvider!.y).toBeGreaterThan(frame.y + frame.height)
  })

  it('stands clear of them when boxes of the Overview are moved into it one by one (J121)', () => {
    let ws = played(
      [
        ...['Rider App', 'Ops Console', 'Ride API', 'Ride Store', 'Smart Lock'].map((name) => ({ type: 'objectAdded', view: ROOT_VIEW_ID, kind: 'container', name })),
        { type: 'connected', view: ROOT_VIEW_ID, from: 'Rider', to: 'RiderApp', label: 'Rents bikes with' },
        { type: 'connected', view: ROOT_VIEW_ID, from: 'RideAPI', to: 'PaymentProvider', label: 'Charges riders through' },
        { type: 'connected', view: ROOT_VIEW_ID, from: 'RiderApp', to: 'RideAPI', label: 'Calls' },
        { type: 'connected', view: ROOT_VIEW_ID, from: 'SmartLock', to: 'RideAPI', label: 'Reports to' },
      ],
      platform(),
    )
    for (const id of ['RiderApp', 'OpsConsole', 'RideAPI', 'RideStore', 'SmartLock']) {
      ws = applyEvent(ws, { type: 'objectMovedInto', object: id, into: 'RidePlatform' })
      expect(inFrames(ws, PLATFORM), `after ${id}`).toEqual([])
    }
  })

  it('stands clear of them when a part is wanted where one of them stands, or placed from elsewhere', () => {
    let ws = platform()
    const rider = ws.views.find((v) => v.id === PLATFORM)!.positions.Rider!
    ws = applyEvent(ws, { type: 'objectAdded', view: PLATFORM, kind: 'container', name: 'Rider App', at: { x: rider.x + 300, y: rider.y } })
    expect(inFrames(ws, PLATFORM)).toEqual([])
    ws = played([{ type: 'objectAdded', view: ROOT_VIEW_ID, kind: 'person', name: 'Clerk' }], ws)
    ws = applyEvent(ws, { type: 'objectsMoved', view: PLATFORM, moves: [{ object: 'RiderApp', to: { x: rider.x, y: rider.y + 400 } }] })
    expect(inFrames(ws, PLATFORM)).toEqual([])
  })

  it('leaves every card where it is when no frame comes over it', () => {
    let ws = platform()
    ws = applyEvent(ws, { type: 'objectAdded', view: PLATFORM, kind: 'container', name: 'Rider App' })
    const before = ws.views.find((v) => v.id === PLATFORM)!.positions
    ws = applyEvent(ws, { type: 'objectEdited', object: 'RiderApp', name: 'Rider App', details: { description: 'Rents bikes.' } })
    ws = applyEvent(ws, { type: 'objectAdded', view: ROOT_VIEW_ID, kind: 'person', name: 'Clerk' })
    expect(ws.views.find((v) => v.id === PLATFORM)!.positions).toEqual(before)
  })

  it('keeps every card around it clear, whatever parts come in where (property)', () => {
    fc.assert(
      fc.property(fc.array(fc.option(fc.record({ x: fc.integer({ min: -400, max: 1600 }), y: fc.integer({ min: -400, max: 1600 }) }), { nil: undefined }), { minLength: 1, maxLength: 8 }), (places) => {
        let ws = platform()
        places.forEach((at, i) => (ws = applyEvent(ws, { type: 'objectAdded', view: PLATFORM, kind: 'container', name: `Part ${i}`, ...(at && { at }) })))
        expect(inFrames(ws, PLATFORM)).toEqual([])
      }),
      { numRuns: 60 },
    )
  })
})

describe('the boundary of the box around the opened one (J96)', () => {
  it('stands clear of the outside systems when components are added, its sibling containers inside it', () => {
    let ws = played(
      [
        { type: 'objectAdded', view: PLATFORM, kind: 'container', name: 'Ride API' },
        { type: 'objectAdded', view: PLATFORM, kind: 'container', name: 'Ride Store' },
        { type: 'objectAdded', view: PLATFORM, kind: 'container', name: 'Trip Archive' },
        { type: 'connected', view: PLATFORM, from: 'RideAPI', to: 'RideStore', label: 'Reads and writes' },
        { type: 'connected', view: PLATFORM, from: 'RideAPI', to: 'TripArchive', label: 'Writes trips to' },
        { type: 'connected', view: PLATFORM, from: 'RideAPI', to: 'PaymentProvider', label: 'Charges riders through' },
        { type: 'connected', view: PLATFORM, from: 'Rider', to: 'RideAPI', label: 'Rents bikes with' },
      ],
      platform(),
    )
    ws = openView(ws, 'inside-RideAPI')
    expect(enclosingOf(ws, 'inside-RideAPI')?.box.id).toBe('RidePlatform')
    for (const name of ['Handlers', 'Accounts', 'Pricing', 'Payments', 'Notifier', 'Audit Log']) {
      ws = applyEvent(ws, { type: 'objectAdded', view: 'inside-RideAPI', kind: 'component', name })
      expect(inFrames(ws, 'inside-RideAPI'), `after ${name}`).toEqual([])
    }
  })
})

// A view a change does not touch is only gone over where something its frames come from is another
// now: a box it shows, the one it is inside or a box around one of those.
describe('the frames of a view that a change does not touch', () => {
  const add = (view: string, kind: string, name: string, at?: Point) => ({ type: 'objectAdded', view, kind, name, ...(at && { at }) })
  const cards = (ws: Workspace, view: string) => ws.views.find((v) => v.id === view)!.positions
  /** The change, and where the card stands before and after it. */
  const moved = (ws: Workspace, event: WorkspaceEvent, view: string, card: string) => {
    const after = applyEvent(ws, event)
    expect(inFrames(after, view)).toEqual([])
    return [cards(ws, view)[card], cards(after, view)[card]]
  }

  /** A Shop of an Api, with a view inside the Api, and a Bank just above the frame there. */
  const shop = () => {
    const ws = openView(played([add(ROOT_VIEW_ID, 'box', 'Shop'), add(ROOT_VIEW_ID, 'softwareSystem', 'Bank')]), 'inside-Shop')
    return played(
      [{ type: 'objectPlaced', view: 'inside-Api', object: 'Bank', at: { x: 40, y: -212 } }],
      openView(played([add('inside-Shop', 'box', 'Api')], ws), 'inside-Api'),
    )
  }

  it('stand clear when the box around the opened one becomes one that is drawn as a boundary', () => {
    const [was, is] = moved(shop(), { type: 'objectKindChanged', object: 'Shop', kind: 'softwareSystem' }, 'inside-Api', 'Bank')
    expect(is!.y).toBeLessThan(was!.y)
  })

  it('stand clear when the opened box goes into one that is drawn as a boundary', () => {
    const ws = played([add(ROOT_VIEW_ID, 'softwareSystem', 'Store')], shop())
    const [was, is] = moved(ws, { type: 'objectMovedInto', object: 'Api', into: 'Store' }, 'inside-Api', 'Bank')
    expect(is!.y).toBeLessThan(was!.y)
  })

  // What a frame is drawn by though no card stands elsewhere. Each of these is seen by one thing that
  // the rule asks (`OF_A_BOX`, `OF_A_VIEW`, `framedAsBefore`); without that the card stays in the frame.
  const CAR = 'inside-Car'
  const NODE = 'inside-Node'
  /** A card put right of the frame of a view, as near as it may be. */
  const beside = (ws: Workspace, view: string, object: string) => {
    const frame = frameOfView(ws, view)!
    return played([{ type: 'objectPlaced', view, object, at: { x: frame.x + frame.width + CARD_GAP, y: 40 } }], ws)
  }
  const edited = (object: string, details: object) => ({ type: 'objectEdited', object, name: object, details })

  /** A Car of an Engine with a port on its right side, whose name stands beside it, and a Bank there just clear of the frame. */
  const car = () => {
    const ws = openView(played([add(ROOT_VIEW_ID, 'box', 'Car'), add(ROOT_VIEW_ID, 'box', 'Bank')]), CAR)
    const parts = [add(CAR, 'box', 'Engine', { x: 40, y: 40 }), { type: 'portAdded', view: CAR, object: 'Engine', name: 'p' }, edited('p', { sysml: { metaclass: 'PortUsage' }, uml: null })]
    return beside(played(parts, ws), CAR, 'Bank')
  }

  /** A deployment node with an Api deployed in it, and what else is on the Overview. */
  const node = (...others: unknown[]) => openView(played([add(ROOT_VIEW_ID, 'deploymentNode', 'Node'), add(ROOT_VIEW_ID, 'container', 'Api'), add(ROOT_VIEW_ID, 'box', 'Bank'), ...others]), NODE)
  const place = (view: string, object: string, x: number) => ({ type: 'objectPlaced', view, object, at: { x, y: 40 } })
  const artifact = edited('File', { uml: { metaclass: 'Artifact' } })

  it.each<[string, () => Workspace, unknown, string]>([
    ['the name of a port that stands beside it is longer', car, { type: 'objectRenamed', object: 'p', name: 'the port with the long name' }, CAR],
    ['a port says its type beside it', car, edited('p', { sysml: { metaclass: 'PortUsage', type: 'ThePortWithTheLongName' } }), CAR],
    [
      'what is deployed in a node is deployed again: a UML artifact that was none for a while',
      () => played([edited('File', { uml: null }), place(NODE, 'Bank', 600)], played([place(NODE, 'Api', 40), place(NODE, 'File', 1100)], node(add(ROOT_VIEW_ID, 'box', 'File'), artifact))),
      artifact,
      NODE,
    ],
    [
      'the first view of a node has another box deployed in it, which this one shows too',
      () => played([{ type: 'viewAdded', view: NODE, name: 'Second', copy: false }, place(NODE, 'Api', 40), place('view-1', 'Api', 40), place('view-1', 'Bank', 600), place('view-1', 'Far', 1100)], node(add(ROOT_VIEW_ID, 'container', 'Far'))),
      place(NODE, 'Far', 360),
      'view-1',
    ],
    [
      'a card is deployed where it stands',
      () => played([artifact], played([place(NODE, 'Api', 40), place(NODE, 'Bank', 600), place(NODE, 'File', 1100)], node(add(ROOT_VIEW_ID, 'box', 'File')))),
      { type: 'changesApplied', label: 'Deployed', events: [{ type: 'cardsRemoved', view: NODE, objects: ['File'] }, place(NODE, 'File', 1100)] },
      NODE,
    ],
    [
      'a sticky note goes off the port on the frame it was stuck on',
      () => played([{ ...add(CAR, 'box', 'Note', { x: 1100, y: 40 }), details: { shape: 'stickyNote' } }, { type: 'noteAttached', view: CAR, note: 'Note', object: 'q' }, { type: 'objectsMoved', view: CAR, moves: [{ object: 'Bank', to: { x: 600, y: 40 } }] }], played([{ type: 'portAdded', view: CAR, object: 'Car', name: 'q' }], car())),
      { type: 'noteDetached', view: CAR, note: 'Note' },
      CAR,
    ],
  ])('stand clear when %s', (_, world, event, view) => {
    const ws = world()
    const [was, is] = moved(ws, event as WorkspaceEvent, view, 'Bank')
    expect(is).not.toEqual(was)
  })
})

describe('the frame of a group', () => {
  /** Who is in which frame, at any depth: the cards a group's frame runs over that are in none of it. */
  function strangers(ws: Workspace, viewId: string): string[] {
    const view = ws.views.find((v) => v.id === viewId)!
    const groups = view.groups ?? []
    const within = (groupId: string): Set<string> => new Set([...groups.filter((g) => g.id === groupId || g.parent === groupId).flatMap((g) => (g.id === groupId ? g.members : [...within(g.id)]))])
    const wrong: string[] = []
    for (const [id, frame] of frameBoxes(view)) {
      for (const card of Object.keys(view.positions)) if (!within(id).has(card) && !apart({ ...view.positions[card]!, ...CARD }, frame)) wrong.push(`${card} in ${groups.find((g) => g.id === id)!.name}`)
    }
    return wrong.sort()
  }
  /** Shop, Stock and Mail in a row on the Overview, a card apart; Files under Stock. */
  const row = () =>
    played(
      [['Shop', 40], ['Stock', 340], ['Mail', 640]].map(([name, x]) => ({ type: 'objectAdded', view: ROOT_VIEW_ID, kind: 'softwareSystem', name, at: { x, y: 300 } })),
    )

  it('made around cards with one between them that it does not hold: that one goes out of it, above or under it (M11)', () => {
    const ws = applyEvent(row(), { type: 'cardsGrouped', view: ROOT_VIEW_ID, objects: ['Shop', 'Mail'], name: 'Bike Share', what: 'Organisation' })
    expect(strangers(ws, ROOT_VIEW_ID)).toEqual([])
    const view = ws.views.find((v) => v.id === ROOT_VIEW_ID)!
    expect(view.groups![0]!.members).toEqual(['Shop', 'Mail'])
    expect(view.positions.Shop).toEqual({ x: 40, y: 300 })
    expect(view.positions.Mail).toEqual({ x: 640, y: 300 })
  })

  it('sends a card it moves out into no other frame, nor onto a card', () => {
    let ws = played([{ type: 'objectAdded', view: ROOT_VIEW_ID, kind: 'person', name: 'Rider', at: { x: 340, y: 40 } }, { type: 'objectAdded', view: ROOT_VIEW_ID, kind: 'person', name: 'Clerk', at: { x: 340, y: 560 } }], row())
    ws = applyEvent(ws, { type: 'cardsGrouped', view: ROOT_VIEW_ID, objects: ['Rider'], name: 'City' })
    ws = applyEvent(ws, { type: 'cardsGrouped', view: ROOT_VIEW_ID, objects: ['Clerk'], name: 'Vendors' })
    ws = applyEvent(ws, { type: 'cardsGrouped', view: ROOT_VIEW_ID, objects: ['Shop', 'Mail'], name: 'Bike Share' })
    expect(strangers(ws, ROOT_VIEW_ID)).toEqual([])
    const view = ws.views.find((v) => v.id === ROOT_VIEW_ID)!
    const cards = Object.keys(view.positions)
    for (const [i, a] of cards.entries()) for (const b of cards.slice(i + 1)) expect(apart({ ...view.positions[a]!, ...CARD }, { ...view.positions[b]!, ...CARD }), `${a} and ${b}`).toBe(true)
  })

  it("made around a card far from the others, over another frame's cards: that card goes beside the others, the other frame stays (M11)", () => {
    // Bike Share's frame around Shop and Mail; Adviser above it, then in Vendors with Stores far under it.
    let ws = played(
      [
        { type: 'objectAdded', view: ROOT_VIEW_ID, kind: 'person', name: 'Adviser', at: { x: 340, y: 40 } },
        { type: 'objectAdded', view: ROOT_VIEW_ID, kind: 'softwareSystem', name: 'Stores', at: { x: 40, y: 900 } },
        { type: 'objectAdded', view: ROOT_VIEW_ID, kind: 'softwareSystem', name: 'Bank', at: { x: 340, y: 900 } },
      ],
      row(),
    )
    ws = applyEvent(ws, { type: 'cardsGrouped', view: ROOT_VIEW_ID, objects: ['Shop', 'Stock', 'Mail'], name: 'Bike Share' })
    const before = ws.views.find((v) => v.id === ROOT_VIEW_ID)!.positions
    ws = applyEvent(ws, { type: 'cardsGrouped', view: ROOT_VIEW_ID, objects: ['Stores', 'Bank', 'Adviser'], name: 'Vendors' })
    expect(strangers(ws, ROOT_VIEW_ID)).toEqual([])
    const view = ws.views.find((v) => v.id === ROOT_VIEW_ID)!
    for (const id of ['Shop', 'Stock', 'Mail', 'Stores', 'Bank']) expect(view.positions[id], id).toEqual(before[id])
    const [bikeShare, vendors] = [...frameBoxes(view).values()]
    expect(apart(bikeShare!, vendors!)).toBe(true)
  })

  it('leaves a card where it is when it joins the frame; taken out of it, the card goes out of it', () => {
    let ws = applyEvent(row(), { type: 'cardsGrouped', view: ROOT_VIEW_ID, objects: ['Shop', 'Stock', 'Mail'], name: 'Bike Share' })
    expect(ws.views.find((v) => v.id === ROOT_VIEW_ID)!.positions.Stock).toEqual({ x: 340, y: 300 })
    ws = applyEvent(ws, { type: 'cardsUngrouped', view: ROOT_VIEW_ID, objects: ['Stock'] })
    expect(strangers(ws, ROOT_VIEW_ID)).toEqual([])
  })

  it('leaves a card a frame ran over before the change where it is (a workspace saved so)', () => {
    const saved = row()
    const view = saved.views.find((v) => v.id === ROOT_VIEW_ID)!
    const ws = { ...saved, views: saved.views.map((v) => (v === view ? { ...v, groups: [{ id: 'g1', name: 'Bike Share', members: ['Shop', 'Mail'] }] } : v)) }
    const after = applyEvent(ws, { type: 'objectAdded', view: ROOT_VIEW_ID, kind: 'person', name: 'Clerk', at: { x: 40, y: 900 } })
    expect(after.views.find((v) => v.id === ROOT_VIEW_ID)!.positions.Stock).toEqual({ x: 340, y: 300 })
  })
})

describe('a card the model puts somewhere by itself', () => {
  it('lands in no frame of a group it is not in (J79), as a dragged one does not', () => {
    let ws = played([
      ...['Fleet Technician', 'Support Agent', 'Finance Clerk'].map((name, i) => ({ type: 'objectAdded', view: ROOT_VIEW_ID, kind: 'person', name, at: { x: 40 + i * 640, y: 40 } })),
      { type: 'cardsGrouped', view: ROOT_VIEW_ID, objects: ['FleetTechnician', 'SupportAgent', 'FinanceClerk'], name: 'Bike Share', what: 'Organisation' },
    ])
    for (const name of ['Weather Service', 'Map Service', 'Journey Planner']) ws = applyEvent(ws, { type: 'objectAdded', view: ROOT_VIEW_ID, kind: 'softwareSystem', name })
    const view = ws.views.find((v) => v.id === ROOT_VIEW_ID)!
    const frame = frameBoxes(view).get(view.groups![0]!.id)!
    for (const id of ['WeatherService', 'MapService', 'JourneyPlanner']) expect(apart({ ...view.positions[id]!, ...CARD }, frame), id).toBe(true)
  })
})
