import { describe, expect, it } from 'vitest'
import { ROOT_VIEW_ID, applyEvent, emptyWorkspace } from '@drillgram/model'
import { readOnlyStore } from '../readOnlyStore'

describe('the store of the viewer', () => {
  it('opens the view inside a box that its file has not, and leaves the file as it is', () => {
    const workspace = applyEvent(emptyWorkspace(), { type: 'objectAdded', view: ROOT_VIEW_ID, kind: 'box', name: 'Shop' })
    const store = readOnlyStore({ name: 'Shop', view: ROOT_VIEW_ID, workspace })
    expect(store.opened('inside-Shop').views.map((view) => view.id)).toEqual([ROOT_VIEW_ID, 'inside-Shop'])
    expect(store.opened(ROOT_VIEW_ID)).toBe(workspace)
    expect(store.workspace.value).toBe(workspace)
  })
})
