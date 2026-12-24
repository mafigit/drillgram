import { readFile } from 'node:fs/promises'
import { join } from 'node:path'
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { ROOT_VIEW_ID, addObject, applyEvent, emptyWorkspace, goTo, parseHistory, parseWorkspace, record, serializeHistory, serializeWorkspace, startHistory } from '@drillgram/model'
import type { History, Workspace, WorkspaceEvent } from '@drillgram/model'
import { HISTORY_KEY, STORAGE_KEY, localHistory } from '../localWorkspace'
import type { Brought } from '../localWorkspace'
import { canonical } from '@drillgram/core/canonical'

const AT = '2026-01-01T09:00:00.000Z'
const add = (name: string): WorkspaceEvent => ({ type: 'objectAdded', view: ROOT_VIEW_ID, kind: 'softwareSystem', name })
/** The workspace that what was found leads to. */
const shown = ({ base, log, cursor }: Brought): Workspace => log.slice(0, cursor).reduce((ws, { event }) => applyEvent(ws, event), base)
const names = (found: Brought | undefined) => found && shown(found).model.objects.map((o) => o.name)

/** As the app kept a workspace in the browser before it had a server. */
function keep(history: History) {
  window.localStorage.setItem(STORAGE_KEY, serializeWorkspace(history.states[history.cursor]!))
  window.localStorage.setItem(HISTORY_KEY, serializeHistory(history))
}

/** The reference: how the app found it with the model in TypeScript, until the core did (#119). */
function byTheModel(storage: Storage = window.localStorage): History | undefined {
  const saved = storage.getItem(STORAGE_KEY)
  if (saved === null) return undefined
  let history: History
  try {
    const workspace = parseWorkspace(saved)
    history = startHistory(workspace)
    const log = storage.getItem(HISTORY_KEY)
    if (log !== null) {
      try {
        const logged = parseHistory(log)
        // Another version of the app, or another tab, may have written a different workspace.
        if (serializeWorkspace(logged.states[logged.cursor]!) === serializeWorkspace(workspace)) history = logged
      } catch {
        // A broken log: the workspace alone.
      }
    }
  } catch {
    return undefined
  }
  const { model } = history.states[history.cursor]!
  // Nothing in it, and nothing was ever done in it: not worth bringing.
  return model.objects.length === 0 && model.connections.length === 0 && history.log.length === 0 ? undefined : history
}


beforeAll(async () => {
  const file = await readFile(join(process.cwd(), '../../packages/core/pkg/drillgram_small.wasm'))
  vi.stubGlobal('fetch', async () => new Response(file))
})
afterAll(() => vi.unstubAllGlobals())
beforeEach(() => window.localStorage.clear())

describe.each([
  ['the model', async () => byTheModel()],
  ['the core', () => localHistory()],
])('what this browser kept, read by %s', (_, read) => {
  it('finds nothing in a browser that kept nothing', async () => {
    expect(await read()).toBeUndefined()
  })

  it('finds nothing worth bringing in a workspace that is empty and never was changed', async () => {
    keep(startHistory(emptyWorkspace()))
    expect(await read()).toBeUndefined()
  })

  it('gives the workspace with its change log and the place the editor was at', async () => {
    const history = goTo(record(record(startHistory(emptyWorkspace()), add('Shop'), AT), add('Bank'), AT), 1)
    keep(history)
    const found = await read()
    expect(names(found)).toEqual(['Shop'])
    expect(found?.log).toEqual(history.log)
    expect(found?.cursor).toBe(1)
  })

  it('gives the workspace alone when its change log is gone, broken or leads elsewhere', async () => {
    const history = record(startHistory(emptyWorkspace()), add('Shop'), AT)
    for (const log of [null, 'not JSON', serializeHistory(record(history, add('Bank'), AT))]) {
      keep(history)
      if (log === null) window.localStorage.removeItem(HISTORY_KEY)
      else window.localStorage.setItem(HISTORY_KEY, log)
      const found = await read()
      expect(names(found), String(log)).toEqual(['Shop'])
      expect(found?.log).toEqual([])
    }
  })

  it('finds nothing in a workspace that cannot be read', async () => {
    window.localStorage.setItem(STORAGE_KEY, '{"model":')
    expect(await read()).toBeUndefined()
  })

  it('reads what an earlier version of the app wrote', async () => {
    const icons = ['a', 'b', 'c']
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify({ model: { objects: [{ id: 'Shop', kind: 'softwareSystem', name: 'Shop', icons }], connections: [] }, views: [{ id: 'context', level: 'context', positions: { Shop: { x: 0, y: 0 } }, connections: [] }] }))
    const found = await read()
    expect(found?.base.views.map(({ id }) => id)).toEqual([ROOT_VIEW_ID])
    expect(found?.base.model.objects[0]!.icons).toEqual(['a'])
  })
})

/** mulberry32: a seeded stream of numbers in [0, 1). */
function seeded(seed: number): () => number {
  let a = seed
  return () => {
    a = (a + 0x6d2b79f5) >>> 0
    let t = Math.imul(a ^ (a >>> 15), a | 1)
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61)
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

describe('what the core finds', () => {
  it('is what the model finds, of logs that lead to the workspace, that lead elsewhere and that are broken', async () => {
    const found = { log: 0, alone: 0, none: 0 }
    for (let round = 0; round < 150; round++) {
      const random = seeded(610 + round)
      const pick = <T>(list: readonly T[]): T => list[Math.floor(random() * list.length)]!
      let history = startHistory(random() < 0.5 ? emptyWorkspace() : addObject(emptyWorkspace(), ROOT_VIEW_ID, 'person', 'Ann'))
      for (let i = Math.floor(random() * 12); i > 0; i--) {
        const ids = history.states[history.cursor]!.model.objects.map(({ id }) => id)
        const event = ids.length < 2 || random() < 0.5
          ? { ...add(pick(['Shop', 'Bank', 'shop ', 'Café 😀', '__proto__'])), ...(random() < 0.5 && { at: { x: Math.floor(random() * 900), y: 40.5 } }) }
          : pick([{ type: 'connected', view: ROOT_VIEW_ID, from: pick(ids), to: pick(ids), label: 'Uses' }, { type: 'objectRenamed', object: pick(ids), name: pick(['Shop', 'Till']) }, { type: 'objectsRemoved', objects: [pick(ids)] }])
        history = record(history, event as WorkspaceEvent, AT, random() < 0.2 ? 'agent' : undefined)
        if (random() < 0.15) history = goTo(history, history.cursor - 1)
      }
      keep(history)
      const broken = JSON.parse(serializeHistory(history)) as Record<string, unknown> & { log: Record<string, unknown>[] }
      const roll = random()
      if (roll < 0.1) window.localStorage.setItem(STORAGE_KEY, serializeWorkspace(history.base))
      else if (roll < 0.15) window.localStorage.removeItem(HISTORY_KEY)
      else if (roll < 0.5) {
        pick([
          () => (broken.cursor = broken.log.length + 1),
          () => (broken.cursor = 0.5),
          () => (broken.cursor = -1),
          () => delete broken.cursor,
          () => delete broken.base,
          () => (broken.base = { model: {}, views: [] }),
          () => (broken.log = {} as never),
          () => broken.log.push({ event: { type: 'later' } }),
          () => broken.log.push({ at: AT }),
          () => broken.log.push(null as never),
          () => broken.log.push({ at: AT, event: { type: 'objectRenamed', object: 'Ann', name: 5 } }),
        ])()
        window.localStorage.setItem(HISTORY_KEY, JSON.stringify(broken))
      }
      const [ours, theirs] = [await localHistory(), byTheModel()]
      const brought = theirs && { base: theirs.base, log: theirs.log, cursor: theirs.cursor }
      expect(canonical(ours ?? null), `round ${round}`).toBe(canonical(brought ?? null))
      if (!theirs) found.none++
      else if (theirs.log.length > 0) found.log++
      else found.alone++
    }
    // About half of what ran on 2026-12-23: 78, 62 and 10.
    expect(found.log).toBeGreaterThan(38)
    expect(found.alone).toBeGreaterThan(30)
    expect(found.none).toBeGreaterThan(4)
  })
})
