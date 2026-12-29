// How a session's open view is looked at (src/session/look.rs, drag.rs, #119), by hand: a card pulled
// and let go, cards dragged, fingers, a port on a frame. The fit of every view of the corpus and the
// seeded sessions, each beside a small model of the web's (lookModel.ts), are in
// canvasSession.fits.spec.ts, .looks and .drags, side by side.
import { describe, expect, it } from 'vitest'
import { CARD, ROOT_VIEW_ID, addObject, applyEvent, emptyWorkspace, enclosingOf, ensureViewInside, groupCards, openView } from '@drillgram/model'
import type { ElementKind, ObjectDetails, Point, Size, Workspace, WorkspaceEvent } from '@drillgram/model'
import { boxFormOf } from '../../../../apps/web/src/components/canvas/boxForm'
import { resizedCard } from '../../../../apps/web/src/components/canvas/cardResize'
import { triedOn } from '../../../../apps/web/src/lib/tried'
import { addBoxEvent } from '../../../../apps/web/src/session/boxes'
import type { CanvasBox, CanvasPoint, CardsDropped, CardsHeld, LookStep } from '../index'
import { CANVASES } from './canvasWorld'
import { coreFitting } from './coreMeasure'
import { LookModel } from './lookModel'
import { client, core, engine, flow, labelSize, looked, nameWidth, text } from './lookWorld'

describe('a card pulled and let go in a session (#119, J68)', () => {
  it('is one change, size and place, and nothing before its text was measured', () => {
    const { sessions } = core
    const handle = sessions.open() as number
    sessions.tool(handle, 'add_box', { name: '\u10e1\u10d0\u10ec\u10e7\u10dd\u10d1\u10d8', at: { x: 400, y: 400 } }, {}, client.measure)
    const card = sessions.shown(handle).workspace.model.objects[0]!.id
    const from = { x: 400, y: 400 }
    const shown = sessions.pull(handle, { card, grip: 'top-left', from, to: { x: 340, y: 371 } }, client.measure)
    expect(shown).toEqual({ x: 340, y: 380, width: 280, height: 140 })
    // A client that measures nothing is asked, and the card is as it was.
    core.text.forget()
    const smaller = { x: 460, y: 400, width: 160, height: 120 }
    expect(() => sessions.resize(handle, card, smaller, '2026-12-22T11:00:00.000Z')).toThrow('a run no font of the core draws')
    expect(sessions.state(handle).length).toBe(1)
    expect(sessions.resize(handle, card, shown as CanvasBox, '2026-12-22T11:00:00.000Z', client.measure)).toEqual({ box: shown, resized: true })
    const { log } = sessions.state(handle)
    expect(log).toHaveLength(2)
    expect(log[1]).toMatchObject({ at: '2026-12-22T11:00:00.000Z', event: { type: 'cardResized', view: 'landscape', object: card, size: { width: 280, height: 140 }, to: { x: 340, y: 380 } } })
    sessions.free(handle)
  })

  it('goes back out to a size its text surely shows at, where the core cannot say whether it does at the size asked', () => {
    // Code wider than the card scrolls, and a bar under it takes room in some browsers alone (at 80 px).
    const { sessions } = core
    const card = { name: 'Shop', description: '```\nlet a_long_line = 1\n```' }
    const fits = (height: number) => core.text.cardFits({ ...card, kind: 'box', icons: 0 }, { width: 120, height }, client.measure)
    expect([fits(60), fits(80), fits(100)]).toEqual([false, { unported: 'a block of code wider than the card' }, true])
    const handle = sessions.open() as number
    sessions.tool(handle, 'add_box', { ...card, at: { x: 0, y: 0 } }, {}, client.measure)
    const { id } = sessions.shown(handle).workspace.model.objects[0]!
    const resized = (width: number, height: number) => sessions.resize(handle, id, { x: 0, y: 0, width, height }, undefined, client.measure)
    expect(resized(120, 80)).toEqual({ box: { x: 0, y: 0, width: 120, height: 100 }, resized: true })
    // Wide enough for the code, 80 px are enough.
    expect(resized(160, 80)).toEqual({ box: { x: 0, y: 0, width: 160, height: 80 }, resized: true })
    sessions.free(handle)
  })

  // As in cardResize.spec.ts of the web app: the log would take the size and move the other card away.
  const box = (name: string, view: string, x: number, kind: ElementKind = 'box'): WorkspaceEvent => ({ type: 'objectAdded', view, kind, name, at: { x, y: 40 } })
  const placed = (object: string, view: string, x: number): WorkspaceEvent => ({ type: 'objectPlaced', view, object, at: { x, y: 40 } })
  it.each<[string, string, number, WorkspaceEvent[]]>([
    ['the frame of the opened box', 'inside-Shop', 560, [box('Shop', ROOT_VIEW_ID, 40), box('Ann', ROOT_VIEW_ID, 480), box('Pulled', 'inside-Shop', 40), placed('Ann', 'inside-Shop', 640)]],
    ['the frame of a group', ROOT_VIEW_ID, 580, [box('Pulled', ROOT_VIEW_ID, 40), box('Ann', ROOT_VIEW_ID, 640), { type: 'cardsGrouped', view: ROOT_VIEW_ID, objects: ['Pulled'], name: 'Team' }]],
    [
      'the boundary of the box around the opened one',
      'inside-Web',
      620,
      [box('Shop', ROOT_VIEW_ID, 40, 'softwareSystem'), box('Ann', ROOT_VIEW_ID, 480, 'person'), box('Web', 'inside-Shop', 40, 'container'), box('Pulled', 'inside-Web', 40, 'component'), placed('Ann', 'inside-Web', 740)],
    ],
  ])('keeps the size of a card that would take %s over another one', (_, view, first, events) => {
    const { sessions } = core
    const base = events.reduce((ws, event) => applyEvent(ws, event), emptyWorkspace())
    const handle = sessions.open({ base }) as number
    sessions.set(handle, { view })
    const at = base.views.find((one) => one.id === view)!.positions['Pulled']!
    const pulled = (width: number) => sessions.resize(handle, 'Pulled', { ...at, width, height: 120 }, undefined, client.measure)
    expect(pulled(first)).toMatchObject({ resized: false, refused: expect.stringMatching(/^"Pulled" would reach into another card/) as string })
    expect(pulled(first - 20)).toMatchObject({ resized: true })
    sessions.free(handle)
  })

  it('lets a card that already stood in the way of the boundary of the box around take another size there', () => {
    const { sessions } = core
    let ws = addObject(emptyWorkspace(), ROOT_VIEW_ID, 'softwareSystem', 'Shop')
    ws = addObject(ws, ROOT_VIEW_ID, 'softwareSystem', 'Payments')
    ws = ensureViewInside(ws, 'Shop')
    ws = addObject(ws, 'inside-Shop', 'container', 'Web')
    ws = addObject(ws, 'inside-Shop', 'container', 'Orders')
    ws = ensureViewInside(ws, 'Web')
    ws = addObject(ws, 'inside-Web', 'component', 'Checkout')
    ws = { ...ws, model: { ...ws.model, connections: [{ id: 'c1', from: 'Checkout', to: 'Orders' }, { id: 'c2', from: 'Checkout', to: 'Payments' }] } }
    ws = openView(ws, 'inside-Web')
    // The boundary of the shop goes around Checkout's frame and Orders, and so over Payments.
    const positions = { Checkout: { x: 40, y: 40 }, Orders: { x: 700, y: 600 }, Payments: { x: 700, y: 40 } }
    ws = { ...ws, views: ws.views.map((view) => (view.id === 'inside-Web' ? { ...view, positions } : view)) }
    expect(enclosingOf(ws, 'inside-Web')).toMatchObject({ members: ['Orders'] })
    const handle = sessions.open({ base: ws }) as number
    sessions.set(handle, { view: 'inside-Web' })
    const larger = { x: 700, y: 40, width: 300, height: 240 }
    expect(sessions.resize(handle, 'Payments', larger, undefined, client.measure)).toEqual({ box: larger, resized: true })
    const { workspace } = sessions.shown(handle)
    const opened = { workspace, view: workspace.views.find((view) => view.id === 'inside-Web')! }
    expect(resizedCard(opened, 'Payments', larger, coreFitting(core, client.measure), (event, view) => triedOn(workspace, event, view)).event).toBeDefined()
    sessions.free(handle)
  })
})

/** A session of some boxes on the Overview, each at its place, open in the core. */
function sessionOf(places: Record<string, Point>, made: (ws: Workspace) => Workspace = (ws) => ws): number {
  let ws = emptyWorkspace()
  for (const name of Object.keys(places)) ws = addObject(ws, ROOT_VIEW_ID, 'box', name, name === 'Idea' ? { shape: 'stickyNote' } : {})
  ws = made({ ...ws, views: ws.views.map((view) => ({ ...view, positions: { ...places } })) })
  const handle = core.sessions.open({ base: ws })
  if (typeof handle !== 'number') throw new Error(JSON.stringify(handle))
  return handle
}
const NOON = '2026-12-22T12:00:00.000Z'

describe('cards dragged and let go in a session (#119, J23, J26, J27)', () => {
  it('land beside the card they are held over, as one change once the client gives its clock', () => {
    const { sessions } = core
    const handle = sessionOf({ Shop: { x: 0, y: 0 }, Billing: { x: 603, y: 0 } })
    const drag = { card: 'Billing', from: { x: 700, y: 50 }, to: { x: 700, y: 50 } }
    // Off the grid until now: taken, it goes onto it.
    expect(sessions.drag(handle, drag)).toMatchObject({ cards: [{ card: 'Billing', at: { x: 600, y: 0 } }], lands: { x: 600, y: 0 }, frames: { groups: [] } })
    const over = { ...drag, to: { x: 120, y: 61 } }
    const held = sessions.drag(handle, over) as CardsHeld
    expect(held.cards).toEqual([{ card: 'Billing', at: { x: 20, y: 20 } }])
    const { x, y } = held.lands!
    expect(x >= 240 || y >= 140).toBe(true)
    const dropped = { moved: true, glides: [{ card: 'Billing', from: { x: 20, y: 20 }, to: { x, y } }] }
    expect(sessions.drop(handle, over)).toEqual(dropped)
    expect(sessions.state(handle).log).toEqual([])
    expect(sessions.drop(handle, over, NOON)).toEqual(dropped)
    expect(sessions.state(handle).log).toMatchObject([{ at: NOON, event: { type: 'objectsMoved', view: ROOT_VIEW_ID, moves: [{ object: 'Billing', to: { x, y } }] } }])
    // Of what does not move nothing is said, and nothing is made.
    expect(sessions.drag(handle, { ...over, card: 'gone' })).toBeNull()
    sessions.set(handle, { locked: true })
    expect(sessions.drag(handle, over)).toBeNull()
    expect(sessions.drop(handle, over, NOON)).toBeNull()
    expect(sessions.state(handle).length).toBe(1)
    sessions.free(handle)
  })

  it('go together by one step of the grid, that of the first, and all go back where a frame would run over another card', () => {
    const { sessions } = core
    const places = { A: { x: 0, y: 0 }, B: { x: 7, y: 300 }, C: { x: 700, y: 0 }, D: { x: 700.6, y: 1200 } }
    const handle = sessionOf(places, (ws) => groupCards(ws, ROOT_VIEW_ID, ['A', 'B'], 'Zone'))
    sessions.look(handle, { do: 'select', cards: ['D', 'B'] })
    const drag = { card: 'D', from: { x: 710, y: 1210 }, to: { x: 2110.4, y: 1210 } }
    const held = sessions.drag(handle, drag) as CardsHeld
    // B at 7 goes to 1400, on the grid; D as far, off it, to whole pixels.
    expect(held).toMatchObject({ cards: [{ card: 'B', at: { x: 1400, y: 300 } }, { card: 'D', at: { x: 2094, y: 1200 } }], frames: { groups: [{ box: { x: -14 } }] } })
    expect(held).not.toHaveProperty('lands')
    // Up beside C: the frame of the zone would run over it.
    const over = { ...drag, to: { x: 2110.4, y: 910 } }
    const said = sessions.drop(handle, over, NOON) as CardsDropped
    expect(said).toMatchObject({ moved: false, refused: 'A frame would run over a card that is not in it there, so the cards stay where they were.' })
    expect(said.glides).toEqual([{ card: 'B', from: { x: 1400, y: 0 }, to: places.B }, { card: 'D', from: { x: 2094, y: 900 }, to: places.D }])
    expect(sessions.state(handle).length).toBe(0)
    // Shift and an arrow key: a step, from where the cards are.
    const step = sessions.drop(handle, { card: 'D', by: { x: 0, y: 20 } }, NOON) as CardsDropped
    expect(step.moved).toBe(true)
    expect(sessions.state(handle).length).toBe(1)
    sessions.free(handle)
  })

  it('stay where they are where no place is near, and say why when they are let go', () => {
    const { sessions } = core
    const places = { Wall: { x: 0, y: 0 }, Shop: { x: -600, y: 0 }, Bank: { x: -600, y: 300 } }
    const handle = sessionOf(places, (ws) => ({ ...ws, views: ws.views.map((view) => ({ ...view, sizes: { Wall: { width: 5000, height: 5000 } } })) }))
    const drag = { card: 'Shop', from: { x: -590, y: 10 }, to: { x: 2410, y: 2410 } }
    expect(sessions.drag(handle, drag)).toMatchObject({ lands: places.Shop })
    const back = { card: 'Shop', to: places.Shop }
    expect(sessions.drop(handle, drag, NOON)).toMatchObject({ moved: false, refused: 'There is no free place near there, so the card stays where it was.', glides: [back] })
    sessions.look(handle, { do: 'select', cards: ['Shop', 'Bank'] })
    expect(sessions.drop(handle, drag, NOON)).toMatchObject({ moved: false, refused: 'There is no free place near there for each of the cards, so they stay where they were.' })
    expect(sessions.state(handle).length).toBe(0)
    sessions.free(handle)
  })

  it('take a note along, and a note let go over a card sticks on it', () => {
    const { sessions } = core
    const handle = sessionOf({ Shop: { x: 0, y: 0 }, Idea: { x: 600, y: 0 } })
    const drag = { card: 'Idea', from: { x: 610, y: 10 }, to: { x: 17, y: -21 } }
    expect(sessions.drag(handle, drag)).toMatchObject({ lands: { x: 0, y: -40 }, over: 'Shop' })
    expect(sessions.drop(handle, drag, NOON)).toEqual({ moved: true, glides: [] })
    expect(sessions.state(handle).log).toMatchObject([{ event: { type: 'noteAttached', view: ROOT_VIEW_ID, note: 'Idea', object: 'Shop', to: { x: 0, y: -40 } } }])
    const both = { card: 'Shop', from: { x: 5, y: 5 }, to: { x: 105, y: 45 } }
    expect(sessions.drag(handle, both)).toMatchObject({ cards: [{ card: 'Shop', at: { x: 100, y: 40 } }, { card: 'Idea', at: { x: 100, y: 0 } }] })
    sessions.free(handle)
    // Over a card that lies on a larger one it is the smaller's, whichever is drawn first.
    const over = sessionOf({ Small: { x: 40, y: 40 }, Large: { x: 0, y: 0 }, Idea: { x: 900, y: 0 } }, (ws) => ({ ...ws, views: ws.views.map((view) => ({ ...view, sizes: { Large: { width: 800, height: 600 } } })) }))
    expect(sessions.drag(over, { card: 'Idea', from: { x: 900, y: 0 }, to: { x: 40, y: 40 } })).toMatchObject({ over: 'Small' })
    expect(sessions.drag(over, { card: 'Idea', from: { x: 900, y: 0 }, to: { x: 500, y: 400 } })).toMatchObject({ over: 'Large' })
    sessions.free(over)
  })

  // The page runs d3-zoom with one line mended (patches/). A camera of nulls here, or in the seeded
  // sessions, is an install from before that: `pnpm install`.
  it('moves the view with two fingers in one point and keeps its zoom, as the page does', () => {
    const { sessions } = core
    const handle = sessionOf({ A: { x: 0, y: 0 } })
    const model = new LookModel(sessions.shown(handle), labelSize, nameWidth, flow, engine)
    model.settle(sessions.shown(handle))
    const look = (step: LookStep) => {
      const answer = looked(sessions.look(handle, step, client.measure))
      model.step(step)
      // By their text: no number is null there, and `NaN` would be equal to `NaN`.
      expect(text(answer)).toBe(text(model.say()))
      return answer.camera
    }
    const [x, y] = [138.63, 78.87]
    const at = (dx: number, second = dx) => [{ id: 308533597, x: x + dx, y }, { id: 107169207, x: x + second, y }]
    const start = { x: 10, y: 20, zoom: 0.8 }
    look({ do: 'camera', camera: start })
    look({ do: 'touch', what: 'down', fingers: at(0).slice(0, 1) })
    look({ do: 'touch', what: 'down', fingers: at(0) })
    expect(look({ do: 'touch', what: 'move', fingers: at(0) })).toEqual(start)
    const moved = look({ do: 'touch', what: 'move', fingers: at(30) })!
    expect(moved.x).toBeCloseTo(40)
    expect(moved).toMatchObject({ y: expect.closeTo(20) as number, zoom: 0.8 })
    // The next look starts from a camera there is.
    expect(look({ do: 'zoom', canvas: CANVASES.phone, by: 1.2 })!.zoom).toBeCloseTo(0.96)
    // Held anew where they lie, they grow apart as near as it goes, and come back into one point as far as it goes.
    expect(look({ do: 'touch', what: 'move', fingers: at(0, 50) })!.zoom).toBe(2)
    look({ do: 'touch', what: 'up', fingers: [] })
    look({ do: 'touch', what: 'down', fingers: at(0, 50) })
    expect(look({ do: 'touch', what: 'move', fingers: at(0) })!.zoom).toBe(0.2)
    sessions.free(handle)
  })

  /** A drag in a session and by the web's rules, which must say the same. */
  function besideTheWeb(handle: number, card: string, by: CanvasPoint): CardsHeld {
    const { sessions } = core
    const model = new LookModel(sessions.shown(handle), labelSize, nameWidth, flow, engine)
    model.settle(sessions.shown(handle))
    const from = { x: 0, y: 0 }
    const held = model.grab(card, from)!
    const shown = sessions.drag(handle, { card, from, to: by }, client.measure) as CardsHeld
    expect(shown).toEqual(model.drag(card, held.to(by)))
    held.letGo(by)
    return shown
  }

  it('leave a note on a lifeline behind until it is let go, as the web does', () => {
    const { sessions } = core
    const talk = (ws: Workspace) => {
      let now = applyEvent(ws, { type: 'interactionAdded', view: ROOT_VIEW_ID, name: 'Talk', notation: 'umlSequence' } as WorkspaceEvent)
      const { id } = now.views.at(-1)!
      for (const object of ['Shop', 'Bank']) now = applyEvent(now, { type: 'objectPlaced', view: id, object } as WorkspaceEvent)
      now = addObject(now, id, 'box', 'Reminder', { shape: 'stickyNote' })
      return applyEvent(now, { type: 'noteAttached', view: id, note: 'Reminder', object: 'Shop', to: { x: 20, y: 20 } } as WorkspaceEvent)
    }
    const handle = sessionOf({ Shop: { x: 0, y: 0 }, Bank: { x: 600, y: 0 } }, talk)
    const view = sessions.state(handle).workspace.views.at(-1)!
    expect(view.attached).toEqual({ Reminder: 'Shop' })
    sessions.set(handle, { view: view.id })
    expect(besideTheWeb(handle, 'Shop', { x: 700, y: 40 }).cards.map(({ card }) => card)).toEqual(['Shop'])
    sessions.free(handle)
  })

  it('that hold a part land right beside where they were: the part goes along and is in no way', () => {
    const { sessions } = core
    // Two steps right, the frame of the group would run over Other; one is free, where the part stood.
    const handle = sessionOf({ Car: { x: 0, y: 0 }, Engine: { x: 40, y: 80 }, Other: { x: 460, y: 0 } }, (ws) => ({
      ...ws,
      model: { ...ws.model, objects: ws.model.objects.map((object) => (object.id === 'Engine' ? { ...object, parent: 'Car' } : object)) },
      views: ws.views.map((view) => ({ ...view, notation: 'sysmlInterconnection' as const, sizes: { Car: { width: 400, height: 300 } }, groups: [{ id: 'g', name: 'Zone', members: ['Car'] }] })),
    }))
    expect(besideTheWeb(handle, 'Car', { x: 40, y: 0 }).lands).toEqual({ x: 20, y: 0 })
    sessions.free(handle)
  })

  it('in the frame of the opened box land where that keeps clear, which no note in it makes larger', () => {
    const { sessions } = core
    const shop = (ws: Workspace) => {
      let now = ensureViewInside(ws, 'Shop')
      const { id } = now.views.at(-1)!
      for (const name of ['Cart', 'Prices']) now = addObject(now, id, 'box', name)
      now = addObject(now, id, 'box', 'Reminder', { shape: 'stickyNote' })
      // Bank stands under the note, not under the frame.
      return { ...now, views: now.views.map((view) => (view.id === id ? { ...view, positions: { Cart: { x: 0, y: 0 }, Prices: { x: 400, y: 0 }, Reminder: { x: 0, y: 640 }, Bank: { x: 0, y: 800 } } } : view)) }
    }
    const handle = sessionOf({ Shop: { x: 0, y: 0 }, Bank: { x: 600, y: 0 } }, shop)
    sessions.set(handle, { view: sessions.state(handle).workspace.views.at(-1)!.id })
    // Free there, but the frame would run over Bank: up to where it does not.
    const { x, y } = besideTheWeb(handle, 'Prices', { x: 0, y: 760 }).lands!
    expect(x).toBeGreaterThan(100)
    expect(y).toBeGreaterThan(300)
    expect(y).toBeLessThan(700)
    sessions.free(handle)
  })

  it('ask for the widths of labels no font of the core draws, and change nothing before', () => {
    const { sessions } = core
    const handle = sessionOf({ Shop: { x: 0, y: 0 }, Bank: { x: 600, y: 0 } }, (ws) => applyEvent(ws, { type: 'connected', view: ROOT_VIEW_ID, from: 'Shop', to: 'Bank', label: '\u10e1\u10d0\u10ec\u10e7\u10dd\u10d1\u10d8' } as WorkspaceEvent))
    core.text.forget()
    const drag = { card: 'Bank', from: { x: 610, y: 10 }, to: { x: 310, y: 10 } }
    expect(() => sessions.drop(handle, drag, NOON)).toThrow('a run no font of the core draws')
    expect(sessions.state(handle).length).toBe(0)
    expect(sessions.drop(handle, drag, NOON, client.measure)).toMatchObject({ moved: true })
    sessions.free(handle)
  })
})

describe('a port on the frame of the opened box, in a session (#119, J109)', () => {
  it('stands where it is drawn, not where the view has it, for the minimap and for a new card', () => {
    const { sessions } = core
    let ws = addObject(emptyWorkspace(), ROOT_VIEW_ID, 'box', 'Checkout', { uml: { metaclass: 'Component' } })
    ws = ensureViewInside(ws, 'Checkout')
    ws = addObject(ws, 'inside-Checkout', 'box', 'orders', { uml: { metaclass: 'Port' } })
    ws = addObject(ws, 'inside-Checkout', 'box', 'Engine')
    ws = addObject(ws, 'inside-Checkout', 'box', 'New')
    // The frame goes round what is shown: with Engine hidden it ends well left of where the port was put.
    ws = {
      ...ws,
      tags: [{ id: 'status', name: 'Status', tags: [{ id: 't1', name: 'Old' }] }],
      model: { ...ws.model, objects: ws.model.objects.map((object) => (object.id === 'Engine' ? { ...object, tags: ['t1'] } : object)) },
      views: ws.views.map((view) => {
        if (view.id !== 'inside-Checkout') return view
        const positions = { orders: { x: 1200, y: 100 }, Engine: { x: 900, y: 40 }, New: { x: 100, y: 40 } }
        return { ...view, positions, groups: [{ id: 'g1', name: 'Way in', members: ['New', 'orders'] }] }
      }),
    }
    const handle = sessions.open({ base: ws }) as number
    sessions.set(handle, { view: 'inside-Checkout', lens: { focus: [], hidden: ['t1'] } })
    const shown = sessions.shown(handle)
    expect(shown.hidden).toEqual(['Engine'])
    const model = new LookModel(shown, labelSize, nameWidth, flow, engine)
    model.settle(shown)
    const port = model.parts().cards.find((card) => card.id === 'orders')!.position
    expect(port.x).toBeLessThan(400)
    const steps: LookStep[] = [
      { do: 'camera', camera: { x: 20, y: 10, zoom: 1 } },
      { do: 'minimap', canvas: CANVASES.phone, map: { width: 180, height: 120 }, by: { x: -25.5, y: 13 } },
    ]
    for (const step of steps) {
      model.step(step)
      expect(sessions.look(handle, step, client.measure)).toEqual(model.say())
    }
    // The frame of the last card and the port ends at the port: the new card goes beside it.
    const event = { type: 'objectAdded', view: 'inside-Checkout', kind: 'box', name: 'Newer' } as WorkspaceEvent
    for (const canvas of Object.values(CANVASES)) for (const added of ['New', 'Engine']) expect(sessions.placeNew(handle, event, { canvas, added }, client.measure)).toEqual(model.placeNew(event, { canvas, added }))
    sessions.free(handle)
  })
})

describe("a shape of a cloud's library added with its icon, in a session (#119, #105, J76, J124)", () => {
  it('is the change the form of "Add shape" makes on the web, put in sight, and its box carries the icon', () => {
    const { sessions } = core
    const icon = 'aws-aws-lambda'
    const base = addObject(emptyWorkspace(), ROOT_VIEW_ID, 'box', 'Shop')
    const handle = sessions.open({ base }) as number
    const model = new LookModel(sessions.shown(handle), labelSize, nameWidth, flow, engine)
    const camera: LookStep = { do: 'camera', camera: { x: 20, y: 10, zoom: 1 } }
    model.step(camera)
    sessions.look(handle, camera, client.measure)
    const cardRoom = (card: object): Size => {
      const room = core.text.cardRoom(card as Parameters<typeof core.text.cardRoom>[0], client.measure)
      if ('unported' in room) throw new Error(room.unported)
      return room.height === CARD.height ? CARD : room
    }
    for (const description of ['', 'Makes every picture small.\n\n- once\n- twice\n- and again\n- and again']) {
      // `commitAdding` of DiagramEditor.vue: what the form holds, and the icon the shape was picked with.
      const details = { ...boxFormOf({ kind: 'box', shape: 'icon' }), description, uml: undefined, sysml: undefined, icons: [icon] } as ObjectDetails
      const { workspace, view } = sessions.shown(handle)
      const opened = { workspace, view: workspace.views.find((one) => one.id === view)! }
      const theirs = addBoxEvent(opened, { cardRoom, engine }, 'box', 'Resize images', details)
      const ours = sessions.boxSaved(handle, { kind: 'box', name: 'Resize images', details }, client.measure)
      expect(JSON.stringify(ours)).toBe(JSON.stringify({ event: theirs }))
      const place = sessions.placeNew(handle, theirs, { canvas: CANVASES.phone }, client.measure)
      expect(place).toEqual(model.placeNew(theirs, { canvas: CANVASES.phone }))
      if (!('at' in place) || !place.at) throw new Error('no place')
      const put = { ...theirs, at: place.at } as WorkspaceEvent
      expect(sessions.event(handle, put, '2026-12-29T11:00:00.000Z')).toEqual({ changed: true })
      const after = sessions.shown(handle)
      expect(after.workspace).toEqual(applyEvent(workspace, put))
      expect(after.workspace.model.objects.at(-1)).toMatchObject({ name: 'Resize images', shape: 'icon', icons: [icon] })
      model.settle(after)
    }
    sessions.free(handle)
  })
})
