import { describe, expect, it } from 'vitest'
import { ROOT_VIEW_ID, applyEvent, emptyWorkspace } from '@drillgram/model'
import type { WorkspaceEvent } from '@drillgram/model'
import { keyList } from '../key'
import { tutorialKey, viewKey } from '../viewKey'

// The key of a view worked out from the workspace alone (Tutorial 2/11): what a tutorial's checks
// and the course-integrity test read, the same entries the editor's key lists.

const build = (events: WorkspaceEvent[]) => events.reduce(applyEvent, emptyWorkspace())
const entries = (key: Parameters<typeof keyList>[0]) => keyList(key).map(({ id, words }) => ({ id, words }))

const rider: WorkspaceEvent = { type: 'objectAdded', view: ROOT_VIEW_ID, kind: 'person', name: 'Rider' }
const platform: WorkspaceEvent = { type: 'objectAdded', view: ROOT_VIEW_ID, kind: 'softwareSystem', name: 'Ride Platform' }
const payments: WorkspaceEvent = { type: 'objectAdded', view: ROOT_VIEW_ID, kind: 'softwareSystem', name: 'Card Payments', details: { external: true } }

describe('viewKey', () => {
  it('lists the kinds on the view and its relationships, as the editor does', () => {
    const ws = build([rider, platform, { type: 'connected', view: ROOT_VIEW_ID, from: 'Rider', to: 'RidePlatform', label: 'Rents bikes with' }])
    expect(entries(viewKey(ws, ROOT_VIEW_ID))).toEqual(entries({ kinds: ['person', 'softwareSystem'], external: false, relationships: true }))
  })

  it('says when a box on the view is external', () => {
    const ws = build([platform, payments])
    expect(entries(viewKey(ws, ROOT_VIEW_ID))).toEqual(entries({ kinds: ['softwareSystem'], external: true, relationships: false }))
  })

  it('lists the parts on the view of an opened box, not what is one level up', () => {
    const ws = build([rider, platform, { type: 'objectAdded', view: 'inside-RidePlatform', kind: 'container', name: 'Ride App' }])
    expect(viewKey(ws, 'inside-RidePlatform').kinds).toEqual(['container'])
  })
})

describe('tutorialKey', () => {
  it("gives the key's entries of the open view as the checks read them", () => {
    const ws = build([rider])
    expect(tutorialKey(ws, { view: ROOT_VIEW_ID })).toEqual(entries({ kinds: ['person'], external: false, relationships: false }))
  })
})
