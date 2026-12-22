import { readFile } from 'node:fs/promises'
import { join } from 'node:path'
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest'
import { ROOT_VIEW_ID, emptyWorkspace, record, startHistory } from '@drillgram/model'
import type { History, WorkspaceEvent } from '@drillgram/model'
import { loadSmallCore } from '@drillgram/core'
import { canonical, firstDifference } from '@drillgram/core/canonical'
import { DIFFERS, besideCore, type CoreToCompare, changeEntry, commentEntry, coreBeside, moveEntry, replay, restoreEntry } from '../coreBeside'

const AT = '2026-01-01T09:00:00.000Z'
const add = (name: string): WorkspaceEvent => ({ type: 'objectAdded', view: ROOT_VIEW_ID, kind: 'softwareSystem', name })

let core: CoreToCompare
beforeAll(async () => {
  // The tests run in apps/web.
  core = { ...(await loadSmallCore(await readFile(join(process.cwd(), '../../packages/core/pkg/drillgram_small.wasm')))), canonical, firstDifference }
})

afterEach(() => {
  besideCore(undefined)
  vi.restoreAllMocks()
})

/** What the comparison said while `act` ran. */
function said(act: () => void): string[] {
  const errors = vi.spyOn(console, 'error').mockImplementation(() => {})
  act()
  const told = errors.mock.calls.map((call) => String(call[0]))
  errors.mockRestore()
  return told
}

/** A history made with every operation of the log, one after another. */
function worked(): History {
  let history = startHistory(emptyWorkspace())
  const step = (made: { history: History }) => (history = made.history)
  step(changeEntry(history, add('Shop'), AT, 'e1'))
  step(changeEntry(history, add('Bank'), AT, 'e2', 'agent', 'Ann'))
  const [shop, bank] = history.states[history.cursor]!.model.objects.map((o) => o.id)
  step(changeEntry(history, { type: 'connected', view: ROOT_VIEW_ID, from: shop!, to: bank! }, AT, 'e3'))
  const line = history.states[history.cursor]!.model.connections.at(-1)!.id
  // The label typed right after drawing joins the line's change.
  step(changeEntry(history, { type: 'connectionLabelled', connection: line, label: 'Pays' }, AT, 'e4'))
  // A change that changes nothing writes no entry.
  step(changeEntry(history, { type: 'viewRenamed', view: 'nowhere', name: 'X' } as WorkspaceEvent, AT, 'e5'))
  step(commentEntry(history, { type: 'started', thread: 't1', comment: 'c1', view: ROOT_VIEW_ID, at: { x: 1, y: 2 }, author: ' Ann ', text: 'Why?' }, AT, 'e6'))
  step(moveEntry(history, 1, 'e7'))
  step(moveEntry(history, 1, 'e8'))
  step(restoreEntry(history, 'e9'))
  step(changeEntry(history, add('Till'), AT, 'e10'))
  return replay([{ id: 'w', type: 'wentTo', position: 0 }, { type: 'later' }, { id: 'c', type: 'comment', at: AT, event: { type: 'resolved', thread: 't1', author: '' } }], history)
}

describe('the core beside the model', () => {
  it('passes the model through alone until a core is beside it', () => {
    expect(coreBeside()).toBe(false)
    expect(said(worked)).toEqual([])
  })

  it('makes every history of the log as the model does', () => {
    besideCore(core)
    let history: History | undefined
    expect(said(() => (history = worked()))).toEqual([])
    expect(history!.log).toHaveLength(2)
    expect(history!.comments[0]!.resolved?.by).toBe('Guest')
  })

  it('takes over a history made without it, its log applied again', () => {
    const made = record(record(startHistory(emptyWorkspace()), add('Shop'), AT), add('Bank'), AT)
    besideCore(core)
    expect(said(() => changeEntry(made, add('Till'), AT, 'e1'))).toEqual([])
  })

  it('says so when the core makes another history', () => {
    const view = core.histories.view
    besideCore({ ...core, histories: { ...core.histories, view: (handle) => ({ ...view(handle), cursor: 7 }) } })
    const told = said(() => changeEntry(startHistory(emptyWorkspace()), add('Shop'), AT, 'e1'))
    expect(told).toEqual([`${DIFFERS} change objectAdded: where the editor is: 1 ≠ 7`])
  })

  it('says so when the core does not take an operation', () => {
    const history = worked()
    besideCore({ ...core, histories: { ...core.histories, apply: () => ({ unported: 'a test' }) } })
    const told = said(() => moveEntry(history, 0, 'e1'))
    expect(told[0]).toContain(`${DIFFERS} move: the core said {"unported":"a test"}`)
  })

  it('keeps no more than a few histories in the core', () => {
    besideCore(core)
    const before = core.histories.kept()
    let history = startHistory(emptyWorkspace())
    for (let i = 0; i < 60; i++) history = changeEntry(history, add(`Box ${i}`), AT, `e${i}`).history
    expect(core.histories.kept() - before).toBeLessThanOrEqual(16)
    besideCore(undefined)
    expect(core.histories.kept()).toBe(before)
  })
})
