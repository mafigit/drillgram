import { ROOT_VIEW_ID, applyEvent, emptyWorkspace } from '@drillgram/model'
import type { WorkspaceEvent } from '@drillgram/model'
import { describe, expect, it } from 'vitest'
import { examplesMenu, gatherMenu, gatherOffered, gatherSaid } from '../bringMenus'

const made = (...events: WorkspaceEvent[]) => events.reduce(applyEvent, emptyWorkspace())
const shop: WorkspaceEvent = { type: 'objectAdded', view: ROOT_VIEW_ID, kind: 'softwareSystem', name: 'Shop', at: { x: 0, y: 0 } }

describe('what "Examples" says of where one goes (J90)', () => {
  it('fills an empty workspace, comes beside what is there, and refuses a flow and a System Context view in words', () => {
    expect(examplesMenu(emptyWorkspace(), ROOT_VIEW_ID)).toEqual({
      entry: { label: 'Examples', hint: 'C4, AWS, Google Cloud', group: 'Examples and workspaces' },
      title: 'Examples',
      says: 'Whole sets of diagrams to build on. The one you add fills this workspace; Undo takes it back.',
      here: true,
    })
    const ws = made(shop)
    expect(examplesMenu(ws, ROOT_VIEW_ID)).toMatchObject({ here: false, says: 'Whole sets of diagrams to build on. The one you add comes onto this diagram, beside what is there; Undo takes it back.' })
    expect(examplesMenu(ws, ROOT_VIEW_ID)).not.toHaveProperty('refused')

    const flow = applyEvent(ws, { type: 'flowAdded', view: ROOT_VIEW_ID, name: 'Buys' })
    expect(examplesMenu(flow, flow.views.at(-1)!.id).refused).toBe('An example goes onto a diagram of boxes: a flow shows its steps. Open another view and add it there.')
    const context = applyEvent(ws, { type: 'contextViewAdded', object: ws.model.objects[0]!.id })
    const view = context.views.find((one) => one.context !== undefined)!
    expect(examplesMenu(context, view.id).refused).toBe('An example goes onto a diagram of boxes: a System Context view fills itself. Open another view and add it there.')
  })
})

describe('what "From other workspaces" says (J99)', () => {
  it('is offered on the Overview, and to no guest', () => {
    expect(gatherOffered(ROOT_VIEW_ID, false)).toBe(true)
    expect(gatherOffered(ROOT_VIEW_ID, true)).toBe(false)
    expect(gatherOffered('v2', false)).toBe(false)
  })

  it('lists the others with those gathered marked, and the sources with the names they have now', () => {
    const menu = gatherMenu('w0', [{ workspace: 'w1', name: 'Payments team' }, { workspace: 'gone', name: 'Old team' }], [{ id: 'w2', name: 'Core team' }, { id: 'w0', name: 'Landscape' }, { id: 'w1', name: 'Payments' }])
    expect(menu.workspaces).toEqual([{ id: 'w2', name: 'Core team', gathered: false }, { id: 'w1', name: 'Payments', gathered: true }])
    expect(menu.sources).toEqual([{ workspace: 'w1', name: 'Payments team', now: 'Payments' }, { workspace: 'gone', name: 'Old team', now: 'Old team' }])
    expect(menu).not.toHaveProperty('none')
  })

  it('says what a landscape needs where there is no other workspace', () => {
    expect(gatherMenu('w0', [], [{ id: 'w0', name: 'Landscape' }]).none).toEqual({
      says: 'There is no other workspace to gather from yet. Give each team a workspace of its own, its people and systems on its Overview; then gather them here.',
      make: 'New workspace',
    })
  })

  it('says on a card each what could not be read, and at the field where nothing was', () => {
    expect(gatherSaid({ read: 1, unread: [] })).toEqual({ cards: [] })
    expect(gatherSaid({ read: 1, unread: ['A', 'B'], later: ['C'], broken: ['D'] })).toEqual({
      cards: [
        'A, B could not be read: it is gone, or no longer shared with you. What came from it stays as it was.',
        'C holds a change that this version of Drillgram cannot read. What came from it stays as it was.',
        'D could not be read: something in Drillgram broke over it. What came from it stays as it was.',
      ],
    })
    expect(gatherSaid({ read: 0, unread: [], later: ['C', 'D'] })).toEqual({
      cards: ['C, D hold a change that this version of Drillgram cannot read. What came from it stays as it was.'],
      problem: 'No workspace could be read. Try again in a moment.',
    })
  })
})
