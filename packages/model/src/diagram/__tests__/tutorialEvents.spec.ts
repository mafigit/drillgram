import { describe, it, expect } from 'vitest'
import { applyEvent, describeEvent, eventView } from '../events'
import type { WorkspaceEvent } from '../events'
import { record, redo, startHistory, undo } from '../history'
import { replay } from '../log'
import type { LogEntry } from '../log'
import { readWorkspaceFile, writeWorkspaceFile } from '../workspaceFile'
import { ROOT_VIEW_ID, emptyWorkspace, parseWorkspace } from '../workspace'
import type { Workspace } from '../workspace'

// The two events of the tutorials (Tutorial 1/11): "Do it for me" as one change, and a jump to a
// module's checkpoint that carries the workspace it puts in place.

const AT = '2026-01-01T09:00:00.000Z'
const apply = (events: WorkspaceEvent[], ws = emptyWorkspace()) => events.reduce(applyEvent, ws)

const platform: WorkspaceEvent = { type: 'objectAdded', view: ROOT_VIEW_ID, kind: 'softwareSystem', name: 'Ride Platform' }
const rider: WorkspaceEvent = { type: 'objectAdded', view: ROOT_VIEW_ID, kind: 'person', name: 'Rider' }
const books: WorkspaceEvent = { type: 'connected', view: ROOT_VIEW_ID, from: 'Rider', to: 'RidePlatform', label: 'Books rides with' }
const described: WorkspaceEvent = { type: 'objectEdited', object: 'Rider', name: 'Rider', details: { description: 'Rents a bike for a ride.' } }

/** What a module of a course starts from: the Bike Share's first picture. */
function checkpoint(): Workspace {
  return apply([platform, rider, books, described])
}

describe('changesApplied', () => {
  it('applies its events in their order, as the events one after the other do', () => {
    const together = applyEvent(emptyWorkspace(), { type: 'changesApplied', label: 'Did step 3 for me', events: [platform, rider, books] })
    expect(together).toEqual(apply([platform, rider, books]))
  })

  it('changes nothing when none of its events does, so that it is not logged', () => {
    const ws = apply([platform])
    expect(applyEvent(ws, { type: 'changesApplied', label: 'Did it for me', events: [] })).toBe(ws)
    // The box is there already: adding a connection to a box that is not there does nothing.
    expect(applyEvent(ws, { type: 'changesApplied', label: 'Did it for me', events: [{ ...books, from: 'Nobody' }] })).toBe(ws)
    expect(record(startHistory(ws), { type: 'changesApplied', label: 'Did it for me', events: [] }, AT).log).toEqual([])
  })

  it('keeps what its events do to the settings, as each of them would alone', () => {
    // The last meaning of the key taken off inside it: the key is gone, as after that change alone.
    const meant = applyEvent(apply([platform]), { type: 'keyMeaningSet', entry: 'fill:blue', label: 'Blue', meaning: 'New in this release' })
    expect(meant.key).toBeDefined()
    const off: WorkspaceEvent = { type: 'keyMeaningSet', entry: 'fill:blue', label: 'Blue', meaning: '' }
    const together = applyEvent(meant, { type: 'changesApplied', label: 'Did it for me', events: [off, rider] })
    expect(together).toEqual(apply([off, rider], meant))
    expect(together.key).toBeUndefined()
  })

  it('passes over what is no list of events, as a log a later version wrote', () => {
    const ws = apply([platform])
    expect(applyEvent(ws, { type: 'changesApplied', label: 'x', events: 'nothing' } as unknown as WorkspaceEvent)).toBe(ws)
    expect(applyEvent(ws, { type: 'changesApplied', label: 'x', events: [null, 7, rider] } as unknown as WorkspaceEvent)).toEqual(apply([rider], ws))
  })

  it('is said in the words it carries, else by how many changes it made', () => {
    expect(describeEvent(emptyWorkspace(), { type: 'changesApplied', label: 'Did "Add the platform" for me', events: [platform] })).toBe('Did "Add the platform" for me')
    expect(describeEvent(emptyWorkspace(), { type: 'changesApplied', label: '  ', events: [platform, rider] })).toBe('Made 2 changes')
    expect(describeEvent(emptyWorkspace(), { type: 'changesApplied', label: '', events: [platform] })).toBe('Made 1 change')
    expect(eventView({ type: 'changesApplied', label: 'x', events: [platform] })).toBeUndefined()
  })

  it('is one entry of the log: one undo takes all of it back, one redo brings it again', () => {
    const before = startHistory(apply([platform]))
    const done = record(before, { type: 'changesApplied', label: 'Did it for me', events: [rider, books, described] }, AT)
    expect(done.log).toHaveLength(1)
    expect(done.states[done.cursor]).toEqual(apply([rider, books, described], before.base))
    const undone = undo(done)
    expect(undone.states[undone.cursor]).toBe(before.base)
    const redone = redo(undone)
    expect(redone.states[redone.cursor]).toEqual(done.states[done.cursor])
  })

  it('is deterministic: replayed, the same workspace again', () => {
    const event: WorkspaceEvent = { type: 'changesApplied', label: 'Did it for me', events: [platform, rider, books, described] }
    expect(applyEvent(emptyWorkspace(), event)).toEqual(applyEvent(emptyWorkspace(), event))
  })
})

describe('checkpointLoaded', () => {
  const loaded = (workspace: unknown): WorkspaceEvent => ({ type: 'checkpointLoaded', tutorial: 'c4', module: 3, workspace: workspace as Workspace })

  it('puts the snapshot it carries in place of what was there, also in a workspace that has something', () => {
    const mine = apply([{ type: 'objectAdded', view: ROOT_VIEW_ID, kind: 'box', name: 'My own box' }])
    expect(applyEvent(mine, loaded(checkpoint()))).toEqual(checkpoint())
    expect(applyEvent(emptyWorkspace(), loaded(checkpoint()))).toEqual(checkpoint())
  })

  it('takes the settings of the snapshot, not those of the workspace before', () => {
    const mine = applyEvent(apply([platform]), { type: 'keyMeaningSet', entry: 'fill:blue', label: 'Blue', meaning: 'Mine' })
    const after = applyEvent(mine, loaded(checkpoint()))
    expect(after.key).toBeUndefined()
    expect(after).toEqual(checkpoint())
  })

  it('checks the snapshot as a saved workspace is checked, and passes over one that is none', () => {
    const mine = apply([platform])
    expect(applyEvent(mine, loaded('not a workspace'))).toBe(mine)
    expect(applyEvent(mine, loaded({ model: { objects: 'x' } }))).toBe(mine)
    expect(applyEvent(mine, loaded(JSON.parse(JSON.stringify(checkpoint()))))).toEqual(parseWorkspace(JSON.stringify(checkpoint())))
  })

  it('changes nothing when the workspace is the snapshot already', () => {
    const ws = checkpoint()
    expect(applyEvent(ws, loaded(checkpoint()))).toEqual(ws)
    expect(record(startHistory(ws), loaded(checkpoint()), AT).log).toEqual([])
  })

  it('changes nothing when the workspace is the snapshot already, the keys of its objects in another order', () => {
    // Made by other steps than the snapshot's, a workspace alike in all may write its keys in another order.
    // Records (positions, sizes, …) keep their order: it is part of them.
    const records = new Set(['positions', 'sizes', 'attached', 'meanings', 'interactions', 'icons'])
    const reversed = (value: unknown): unknown =>
      Array.isArray(value)
        ? value.map(reversed)
        : typeof value === 'object' && value !== null
          ? Object.fromEntries(Object.entries(value).reverse().map(([k, v]) => [k, records.has(k) ? v : reversed(v)]))
          : value
    const ws = parseWorkspace(JSON.stringify(checkpoint()))
    const alike = reversed(ws) as Workspace
    expect(JSON.stringify(alike)).not.toBe(JSON.stringify(ws))
    expect(applyEvent(alike, loaded(checkpoint()))).toBe(alike)
    expect(record(startHistory(alike), loaded(checkpoint()), AT).log).toEqual([])
  })

  it('takes the snapshot when only the order of a record differs: the order of the cards is part of a view', () => {
    const ws = parseWorkspace(JSON.stringify(checkpoint()))
    const [view, ...rest] = ws.views
    const turned = { ...ws, views: [{ ...view!, positions: Object.fromEntries(Object.entries(view!.positions).reverse()) }, ...rest] }
    expect(Object.keys(turned.views[0]!.positions).length).toBeGreaterThan(1)
    expect(applyEvent(turned, loaded(checkpoint()))).toEqual(checkpoint())
    expect(applyEvent(turned, loaded(checkpoint()))).not.toBe(turned)
  })

  it('is said by the module it went to', () => {
    expect(describeEvent(emptyWorkspace(), loaded(checkpoint()))).toBe('Went to the start of module 3 of the tutorial "c4"')
    expect(eventView(loaded(checkpoint()))).toBeUndefined()
  })

  it('is one entry of the log: one undo brings back what was there', () => {
    const mine = apply([{ type: 'objectAdded', view: ROOT_VIEW_ID, kind: 'box', name: 'My own box' }])
    const jumped = record(startHistory(mine), loaded(checkpoint()), AT)
    expect(jumped.log).toHaveLength(1)
    expect(jumped.states[jumped.cursor]).toEqual(checkpoint())
    expect(undo(jumped).states[0]).toBe(mine)
  })

  it('is replayed from the snapshot it carries, never from a course: the log stays the learner\'s', () => {
    const snapshot = checkpoint()
    const entries: LogEntry[] = [{ id: 'a', type: 'change', at: AT, event: loaded(snapshot) }]
    // Stored as text and read back, as the server and a file keep it.
    const again = replay(JSON.parse(JSON.stringify(entries)))
    expect(again.states[again.cursor]).toEqual(snapshot)
  })
})

describe('a log with the tutorials\' events', () => {
  it('goes into a file and comes back with each of them one change, undone in one step', () => {
    const entries: LogEntry[] = [
      { id: 'a', type: 'change', at: AT, event: { type: 'checkpointLoaded', tutorial: 'c4', module: 1, workspace: apply([platform]) } },
      { id: 'b', type: 'change', at: AT, event: { type: 'changesApplied', label: 'Did "Who uses it" for me', events: [rider, books, described] } },
    ]
    const file = writeWorkspaceFile('C4 course', entries, AT)
    const read = readWorkspaceFile(file)
    expect(read.entries).toEqual(entries)
    const history = replay(read.entries)
    expect(history.log).toHaveLength(2)
    expect(history.states[2]).toEqual(checkpoint())
    expect(undo(history).states[undo(history).cursor]).toEqual(apply([platform]))
  })
})
