// What the menus of the open view offer, in their words (session/menus.ts, session/commentsHere.ts):
// the core is compared with these (packages/core editorMenus.spec.ts), so their words stand here.
import { applyComment, applyEvent, emptyWorkspace } from '@drillgram/model'
import type { CommentThread, View, Workspace, WorkspaceEvent } from '@drillgram/model'
import { describe, expect, it } from 'vitest'
import { cardUnder, commentsHere } from '../commentsHere'
import { interactionMenu, notationMenu, stepOffers, sysmlViewMenu } from '../menus'

const after = (ws: Workspace, ...events: WorkspaceEvent[]) => events.reduce(applyEvent, ws)
const at = { x: 0, y: 0 }

/** A shop and a bank on the Overview, a line between them, and a flow with no steps. */
function shop() {
  let ws = after(
    emptyWorkspace(),
    { type: 'objectAdded', view: 'landscape', kind: 'softwareSystem', name: 'Shop', at },
    { type: 'objectAdded', view: 'landscape', kind: 'softwareSystem', name: 'Bank', at: { x: 400, y: 0 } },
  )
  const [from, to] = ws.model.objects.map((object) => object.id) as [string, string]
  ws = after(ws, { type: 'connected', view: 'landscape', from, to, label: 'Pays', technology: 'HTTPS' }, { type: 'flowAdded', view: 'landscape', name: 'Buy' })
  return { ws, from, to, line: ws.model.connections[0]!.id, flow: ws.views.at(-1)!.id }
}

describe('"Add step" (J13)', () => {
  it('offers a line of the box’s diagrams, said by its ends, label and technology, and none on a view that is no flow', () => {
    const { ws, line, flow } = shop()
    expect(stepOffers(ws, flow)).toEqual({ along: [{ id: line, says: 'Shop to Bank: Pays [HTTPS]' }], elsewhere: [] })
    expect(stepOffers(ws, 'landscape')).toEqual({ along: [], elsewhere: [] })
  })

  it('offers a line drawn on no diagram of the box elsewhere, until both its ends stand on the flow', () => {
    const { ws, line, flow } = shop()
    const undrawn = { ...ws, views: ws.views.map((view) => (view.id === 'landscape' ? { ...view, connections: [] } : view)) }
    expect(stepOffers(undrawn, flow)).toEqual({ along: [], elsewhere: [{ id: line, says: 'Shop to Bank: Pays [HTTPS]' }] })
    const stepped = after(undrawn, { type: 'flowStepAdded', view: flow, connection: line, text: 'Pays' })
    expect(stepOffers(stepped, flow).along).toHaveLength(1)
  })
})

describe('"Notation" (J89, J93, J117, J140)', () => {
  it('offers any shapes and C4, UML’s and SysML’s folded while unused, no sequence among them', () => {
    const menu = notationMenu(emptyWorkspace(), 'landscape')!
    expect(menu.choices).toEqual([
      { label: 'Any shapes', picked: true },
      { notation: 'c4', label: 'C4 diagram', picked: false },
    ])
    expect(menu.groups.map(({ title, used, sequence }) => ({ title, used, sequence }))).toEqual([
      { title: 'UML', used: false, sequence: { notation: 'umlSequence', label: 'New sequence diagram…' } },
      { title: 'SysML', used: false, sequence: { notation: 'sysmlSequence', label: 'New SysML sequence view…' } },
    ])
    const offered = menu.groups.flatMap((group) => group.choices.map((choice) => choice.notation))
    expect(offered).toContain('umlClass')
    expect(offered).toContain('sysmlGeneral')
    for (const drawnFromAnInteraction of ['umlSequence', 'umlCommunication', 'umlTiming', 'sysmlSequence']) expect(offered).not.toContain(drawnFromAnInteraction)
  })

  it('says what a view takes on from around it, and what it would without its own', () => {
    const { ws, from } = shop()
    const inside = after(ws, { type: 'viewNotationSet', view: 'landscape', notation: 'umlClass' }, { type: 'objectAdded', view: `inside-${from}`, kind: 'container', name: 'API', at })
    const view = inside.views.find((one) => one.scope === from)!.id
    const taken = notationMenu(inside, view)!
    expect([taken.own, taken.drawnIn, taken.choices[0], taken.groups[0]!.used]).toEqual([undefined, 'umlClass', { label: 'As around it: UML class diagram', picked: true }, true])
    const own = notationMenu(after(inside, { type: 'viewNotationSet', view, notation: 'c4' }), view)!
    expect([own.own, own.drawnIn, own.choices.map((choice) => choice.picked), own.choices[0]!.label]).toEqual(['c4', 'c4', [false, true], 'As around it: UML class diagram'])
  })

  it('offers none on a flow', () => {
    const { ws, flow } = shop()
    expect(notationMenu(ws, flow)).toBeUndefined()
  })
})

/** Two boxes with operations, a sequence diagram of both, one more interaction, and one no view shows. */
function checkout() {
  const classifier = (operations: string[]) => ({ metaclass: 'Class' as const, operations: operations.map((name) => ({ name })) })
  let ws = after(
    emptyWorkspace(),
    { type: 'objectAdded', view: 'landscape', kind: 'box', name: 'Customer', at },
    { type: 'objectAdded', view: 'landscape', kind: 'box', name: 'Order', at: { x: 400, y: 0 }, details: { uml: classifier(['place', 'cancel']) } },
    { type: 'objectAdded', view: 'landscape', kind: 'box', name: 'Rush order', at: { x: 800, y: 0 }, details: { uml: classifier(['hurry', 'cancel']) } },
  )
  const [customer, order, rush] = ws.model.objects.map((object) => object.id) as [string, string, string]
  ws = after(
    ws,
    { type: 'connected', view: 'landscape', from: rush, to: order, uml: { metaclass: 'Generalization' } },
    { type: 'interactionAdded', view: 'landscape', name: 'Checkout', lifelines: [customer, rush] },
    { type: 'interactionAdded', view: 'landscape', name: 'Pay' },
    { type: 'interactionAdded', view: 'landscape', name: 'Gone' },
  )
  const [shown, pay, gone] = ws.views.slice(-3) as [View, View, View]
  // A view that is no diagram of its interaction any more: nobody can tell which one it is.
  ws = { ...ws, views: ws.views.filter((view) => view.id !== gone.id) }
  return { ws, customer, rush, shown, pay }
}

describe('the messages and fragments of an interaction (J107, J115, J116)', () => {
  it('offers the kinds of message and the operators in their order and words, and what each operator asks', () => {
    const { ws, shown } = checkout()
    const menu = interactionMenu(ws, shown.id)!
    expect(menu.kinds).toEqual([
      { kind: 'sync', label: 'Synchronous call' },
      { kind: 'async', label: 'Asynchronous message' },
      { kind: 'reply', label: 'Reply' },
      { kind: 'create', label: 'Create' },
      { kind: 'destroy', label: 'Destroy' },
    ])
    expect(menu.operators).toEqual([
      { operator: 'alt', help: 'alt: one of its operands happens, the one whose guard holds', asks: 'operands' },
      { operator: 'opt', help: 'opt: happens only when its guard holds', asks: 'operand' },
      { operator: 'loop', help: 'loop: happens again while its guard holds', asks: 'operand' },
      { operator: 'par', help: 'par: its operands happen at the same time', asks: 'operands' },
      { operator: 'break', help: 'break: happens instead of the rest, when its guard holds', asks: 'operand' },
      { operator: 'critical', help: 'critical: happens without anything in between', asks: 'operands' },
      { operator: 'ref', help: 'ref: another interaction happens here', asks: 'interaction' },
    ])
  })

  it('offers each lifeline’s operations, those it inherits after its own, and none on a box without', () => {
    const { ws, customer, rush, shown } = checkout()
    expect(interactionMenu(ws, shown.id)!.operations).toEqual({ [customer]: [], [rush]: ['hurry', 'cancel', 'place'] })
  })

  it('offers a ref the other interactions some view shows, by their names', () => {
    const { ws, shown, pay } = checkout()
    expect(interactionMenu(ws, shown.id)!.interactions).toEqual([{ id: pay.interaction, name: 'Pay' }])
    expect(interactionMenu(ws, pay.id)!.interactions).toEqual([{ id: shown.interaction, name: 'Checkout' }])
  })

  it('asks a message’s time on a timing diagram alone, and offers nothing on a view of no interaction', () => {
    const { ws, shown } = checkout()
    const drawn = (notation: 'umlCommunication' | 'umlTiming') => after(ws, { type: 'viewAdded', view: shown.id, name: 'Again', copy: false, interaction: shown.interaction!, notation })
    const timed = (one: Workspace) => interactionMenu(one, one.views.at(-1)!.id)!.timed
    expect([interactionMenu(ws, shown.id)!.timed, timed(drawn('umlCommunication')), timed(drawn('umlTiming'))]).toEqual([false, false, true])
    expect(interactionMenu(ws, 'landscape')).toBeUndefined()
    expect(interactionMenu(shop().ws, shop().flow)).toBeUndefined()
  })
})

describe('a SysML view’s form (J147)', () => {
  /** Boxes in no order, a port and a note among them, and an added SysML view that exposes one. */
  function garage() {
    let ws = after(
      emptyWorkspace(),
      { type: 'objectAdded', view: 'landscape', kind: 'box', name: 'Wheel', at },
      { type: 'objectAdded', view: 'landscape', kind: 'box', name: 'engine', at: { x: 400, y: 0 } },
      { type: 'objectAdded', view: 'landscape', kind: 'box', name: 'Äxle', at: { x: 800, y: 0 } },
      { type: 'objectAdded', view: 'landscape', kind: 'box', name: 'A note', at: { x: 0, y: 400 }, details: { shape: 'stickyNote' } },
      { type: 'objectAdded', view: 'landscape', kind: 'box', name: 'A port', at: { x: 400, y: 400 }, details: { sysml: { metaclass: 'PortUsage' } } },
    )
    const [wheel, engine, axle] = ws.model.objects.map((object) => object.id) as [string, string, string]
    ws = after(ws, { type: 'viewAdded', view: 'landscape', name: 'Parts', copy: false, sysml: { metaclass: 'ViewUsage' }, expose: [wheel] })
    return { ws, wheel, engine, axle, view: ws.views.at(-1)!.id }
  }

  it('offers a view and a view def, which waits with its reason while the view exposes boxes', () => {
    const { ws, wheel, view } = garage()
    expect(sysmlViewMenu(ws, view)!.metaclasses).toEqual([
      { metaclass: 'ViewUsage', label: 'view', picked: true },
      { metaclass: 'ViewDefinition', label: 'view def', picked: false, problem: 'A view def exposes nothing in SysML 2.0: take the boxes off the view "Parts" first, or keep it a view' },
    ])
    const bare = after(ws, { type: 'cardsRemoved', view, objects: [wheel] })
    expect(sysmlViewMenu(bare, view)!.metaclasses[1]).toEqual({ metaclass: 'ViewDefinition', label: 'view def', picked: false })
  })

  it('offers the Overview, then the boxes a view can stand in by their names, no port and no note', () => {
    const { ws, wheel, engine, axle, view } = garage()
    const homes = (picked: string | undefined) => [
      { name: 'The Overview', picked: picked === undefined },
      { id: axle, name: 'Äxle', picked: picked === axle },
      { id: engine, name: 'engine', picked: picked === engine },
      { id: wheel, name: 'Wheel', picked: picked === wheel },
    ]
    expect(sysmlViewMenu(ws, view)!.homes).toEqual(homes(undefined))
    // The box it is of stays offered: it is what the form has picked.
    expect(sysmlViewMenu(after(ws, { type: 'viewMoved', view, into: engine }), view)!.homes).toEqual(homes(engine))
  })

  it('has no form on a view of no SysML data', () => {
    expect(sysmlViewMenu(garage().ws, 'landscape')).toBeUndefined()
  })
})

describe('the comments of the open diagram (J17)', () => {
  it('has a pin go where its card goes, a resolved thread off the canvas, and none of another diagram', () => {
    const { ws, from, flow } = shop()
    const view = ws.views[0]!
    const stood = view.positions[from]!
    const card = cardUnder(view, { x: stood.x + 10, y: stood.y + 20 }, from)
    expect(card).toEqual({ object: from, offset: { x: 10, y: 20 } })
    expect(cardUnder(view, at, 'none')).toBeUndefined()
    let threads: readonly CommentThread[] = applyComment([], { type: 'started', thread: 't1', comment: 'c1', view: 'landscape', at, card, author: 'Ada', text: 'Why?' }, 'now')
    threads = applyComment(threads, { type: 'started', thread: 't2', comment: 'c2', view: 'landscape', at, author: 'Ada', text: 'Here' }, 'now')
    threads = applyComment(threads, { type: 'started', thread: 't3', comment: 'c3', view: flow, at, author: 'Ada', text: 'There' }, 'now')
    threads = applyComment(threads, { type: 'resolved', thread: 't2', author: 'Bo' }, 'now')
    const moved = after(ws, { type: 'objectsMoved', view: 'landscape', moves: [{ object: from, to: { x: 1000, y: 1000 } }] })
    const { pins, resolved } = commentsHere(threads, moved, 'landscape')
    expect(pins.map(({ id, place }) => ({ id, place }))).toEqual([{ id: 't1', place: { x: 1010, y: 1020 } }])
    expect(resolved.map((thread) => thread.id)).toEqual(['t2'])
  })
})
