// What the menus of the open view offer, in their words (session/menus.ts, session/commentsHere.ts):
// the core is compared with these (packages/core editorMenus.spec.ts), so their words stand here.
import { applyComment, applyEvent, emptyWorkspace } from '@drillgram/model'
import type { CommentThread, Workspace, WorkspaceEvent } from '@drillgram/model'
import { describe, expect, it } from 'vitest'
import { cardUnder, commentsHere } from '../commentsHere'
import { notationMenu, stepOffers } from '../menus'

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
