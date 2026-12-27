import { readFile } from 'node:fs/promises'
import { join } from 'node:path'
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { ROOT_VIEW_ID } from '@drillgram/model'
import type { History, LogEntry, WorkspaceEvent } from '@drillgram/model'
import type * as Core from '../core'
import type * as Log from '../coreLog'
import { LARGEST_CHANGE, TOO_LARGE, weightOf } from '../largeChange'
import type { LogDeps, Problem, ServerEntry } from '../workspaceLog'

// The log of the open workspace on the core in Rust (lib/coreLog.ts): what the app adds to the
// core's client, whose own rules packages/core/js/__tests__/workspaceLog*.spec.ts hold.

let file: Uint8Array<ArrayBuffer>
beforeAll(async () => {
  file = new Uint8Array(await readFile(join(process.cwd(), '../../packages/core/pkg/drillgram_small.wasm')))
})

/** The modules as a page has them that has just been opened: no core loaded. */
let core: typeof Core
let coreLog: typeof Log
/** Lets the core come; until then the page waits for it. */
let come: (answer?: Response | Error) => void

beforeEach(async () => {
  vi.resetModules()
  core = await import('../core')
  coreLog = await import('../coreLog')
  const answer = new Promise<Response>((resolve, reject) => {
    come = (given = new Response(file, { headers: { 'Content-Type': 'application/wasm' } })) => (given instanceof Error ? reject(given) : resolve(given))
  })
  vi.stubGlobal('fetch', async () => (await answer).clone())
})
afterEach(() => {
  vi.unstubAllGlobals()
  vi.unstubAllEnvs()
  vi.restoreAllMocks()
})

const AT = '2026-01-01T09:00:00.000Z'
const add = (name: string): WorkspaceEvent => ({ type: 'objectAdded', view: ROOT_VIEW_ID, kind: 'softwareSystem', name })
const change = (id: string, event: WorkspaceEvent): LogEntry => ({ id, type: 'change', at: AT, event })
/** What the model takes and the core does not know: a key's entry named as every object of JavaScript has one. */
const STRANGE = { type: 'exampleLoaded', edition: '2' } as unknown as WorkspaceEvent
const names = (history: History) => history.states[history.cursor]!.model.objects.map(({ name }) => name)

/** A page on a server's log that others write to with `write`; `waiting`: what its outbox holds, `sent`: what the server was asked to append, by the ids. */
function page(waiting?: { after: number; entries: LogEntry[] }) {
  const entries: ServerEntry[] = []
  const reads: number[] = []
  const problems: Problem[] = []
  const shown: History[] = []
  const saves: unknown[] = []
  const sent: string[][] = []
  let made = 0
  const head = () => entries.length
  const write = (...more: LogEntry[]) => {
    for (const entry of more) entries.push({ seq: head() + 1, entry })
  }
  const deps: LogDeps<Problem> = {
    server: {
      read: async (after) => {
        reads.push(after)
        return { head: head(), entries: entries.filter(({ seq }) => seq > after) }
      },
      append: async (after, more) => {
        sent.push(more.map(({ id }) => id!))
        // Answered later, as every server does.
        await new Promise((resolve) => setTimeout(resolve))
        if (after !== head()) return { ok: false, head: head() }
        write(...more)
        return { ok: true, head: head() }
      },
      clear: async () => ({ head: head() }),
    },
    outbox: { load: () => waiting, save: (...of) => void saves.push(of) },
    onHistory: (history) => void shown.push(history),
    onProblem: (problem) => void problems.push(problem),
    newId: () => `here-${++made}`,
    wait: async () => {},
  }
  return { deps, entries, reads, problems, shown, saves, sent, write }
}
const thrownBy = (opening: Promise<unknown>) =>
  opening.then(
    () => undefined,
    (thrown: unknown) => thrown,
  )
const noise = () => vi.spyOn(console, 'error').mockImplementation(() => {})

describe('a log that is opened on the core', () => {
  it('is asked of the server while the core is on its way, once; what came since is asked for when it is there', async () => {
    const { deps, reads, shown, write } = page()
    write(change('a', add('Shop')))
    const opening = coreLog.openCoreLog(deps)
    expect(core.coreState.value).toBe('loading')
    await vi.waitFor(() => expect(reads).toEqual([0]))
    write(change('b', add('Bank')))
    come()
    const log = await opening
    expect(names(log.history)).toEqual(['Shop'])
    await vi.waitFor(() => expect(names(log.history)).toEqual(['Shop', 'Bank']))
    expect(reads).toEqual([0, 1])
    expect(shown.at(-1)).toBe(log.history)
  })

  it('is asked for once where the core was there', async () => {
    come()
    await core.coreThere()
    const { deps, entries, reads, write } = page()
    write(change('a', add('Shop')))
    const log = await coreLog.openCoreLog(deps)
    // A log that asks again does so as it opens: before it writes what is made on it then.
    log.dispatch(add('Bank'), AT)
    await vi.waitFor(() => expect(entries).toHaveLength(2))
    expect(reads).toEqual([0])
  })

  it('takes up what waited in the outbox, and writes it', async () => {
    come()
    const { deps, entries, write } = page({ after: 1, entries: [change('w', add('Bank'))] })
    write(change('a', add('Shop')))
    const log = await coreLog.openCoreLog(deps)
    expect(names(log.history)).toEqual(['Shop', 'Bank'])
    await vi.waitFor(() => expect(entries.map(({ entry }) => entry.id)).toEqual(['a', 'w']))
  })

  it('that the server does not give fails as the server said, and nobody hears of it before', async () => {
    const unheard = vi.fn()
    process.on('unhandledRejection', unheard)
    const { deps } = page()
    const refused = { status: 404 }
    deps.server.read = () => Promise.reject(refused)
    const opening = thrownBy(coreLog.openCoreLog(deps))
    // Node tells of a refusal that nobody took before it goes on to the next turn of its loop.
    await new Promise((resolve) => setImmediate(resolve))
    come()
    expect(await opening).toBe(refused)
    expect(unheard).not.toHaveBeenCalled()
    process.off('unhandledRejection', unheard)
  })

  it('is not opened by other means when the core does not come', async () => {
    const { deps, saves } = page({ after: 0, entries: [change('w', add('Bank'))] })
    const opening = thrownBy(coreLog.openCoreLog(deps))
    come(new TypeError('Load failed'))
    expect(await opening).toBeInstanceOf(core.CoreNotLoaded)
    expect(saves).toEqual([])
  })
})

describe('what the core cannot do', () => {
  beforeEach(() => come())

  it('a log it cannot read is not opened, and neither the log nor what waits is touched', async () => {
    const { deps, entries, saves, write } = page({ after: 1, entries: [change('w', add('Bank'))] })
    write(change('a', STRANGE))
    const failure = (await thrownBy(coreLog.openCoreLog(deps))) as Log.CannotRead
    expect(failure).toBeInstanceOf(coreLog.CannotRead)
    expect(failure).toBeInstanceOf(core.CoreFailed)
    expect(failure.needsNewPage).toBe(true)
    expect(failure.message).toMatch(/Nothing of it was touched\. Try again to load the page anew\.$/)
    expect(saves).toEqual([])
    expect(entries).toHaveLength(1)
  })

  it('an entry of somebody else that it cannot read ends the log, and what waits stays', async () => {
    noise()
    const { deps, entries, problems, saves, sent, write } = page()
    const log = await coreLog.openCoreLog(deps)
    log.dispatch(add('Shop'), AT)
    // It reaches the server first, so the server does not take the change, and the log is read again.
    write(change('b', STRANGE))
    await vi.waitFor(() => expect(problems).toEqual(['unreadable']))
    // What is still made before the page closes the editor waits as well.
    log.dispatch(add('Bank'), AT)
    expect(await log.dispatchSaved(add('Mail'), AT, 'agent')).toBe(false)
    // The server answers in the order it is asked: by the time it answers this, it has answered all the log asked of it.
    await deps.server.append(0, [])
    expect(sent).toEqual([['here-1'], []])
    expect(problems).toEqual(['unreadable'])
    expect(entries).toHaveLength(1)
    expect(names(log.history)).toEqual(['Shop', 'Bank'])
    expect((saves.at(-1) as [number, LogEntry[]])[1].map(({ id }) => id)).toEqual(['here-1', 'here-2'])
  })

  it('a change of the editor that it refuses is said, and all is as it was', async () => {
    noise()
    const { deps, entries, problems } = page()
    const log = await coreLog.openCoreLog(deps)
    const before = log.history
    log.dispatch(STRANGE, AT)
    expect(problems).toEqual(['refused'])
    expect(log.history).toBe(before)
    log.dispatch(add('Shop'), AT)
    await vi.waitFor(() => expect(entries).toHaveLength(1))
  })

  it('a workspace brought from this browser that it refuses is said, and all is as it was', async () => {
    noise()
    const { deps, entries, problems } = page()
    const log = await coreLog.openCoreLog(deps)
    const before = log.history
    log.bring({ ...before, log: [{ at: AT, event: add('Bank') }, { at: AT, event: add(5 as unknown as string) }], cursor: 2 })
    expect(problems).toEqual(['refused'])
    expect(log.history).toBe(before)
    log.dispatch(add('Shop'), AT)
    await vi.waitFor(() => expect(entries).toHaveLength(1))
  })

  it('a change of an agent or a dialog that it refuses is an error in plain words for who asked', async () => {
    const { deps, problems } = page()
    const log = await coreLog.openCoreLog(deps)
    expect(() => log.dispatchSaved(STRANGE, AT, 'agent')).toThrow(coreLog.CHANGE_REFUSED)
    expect(problems).toEqual([])
    expect(await log.dispatchSaved(add('Shop'), AT)).toBe(true)
  })

  it('a change that is too large is not made: said on a card to who edits, and to an agent or a dialog as the error of what it asked (J197)', async () => {
    const { deps, entries, problems } = page()
    const log = await coreLog.openCoreLog(deps)
    // The app's own limit, to the byte, in letters of one and of two.
    const weighing = (weight: number): WorkspaceEvent => add('é' + 'x'.repeat(weight - weightOf(add('é'))))
    expect(weightOf(weighing(LARGEST_CHANGE + 1))).toBe(16_000_001)
    const before = log.history
    expect(() => log.dispatchSaved(weighing(LARGEST_CHANGE + 1), AT, 'agent')).toThrow(TOO_LARGE)
    expect(problems).toEqual([])
    log.dispatch(weighing(LARGEST_CHANGE + 1), AT)
    expect(problems).toEqual(['tooLarge'])
    expect(log.history).toBe(before)
    expect(await log.dispatchSaved(weighing(LARGEST_CHANGE), AT, 'agent')).toBe(true)
    expect(entries).toHaveLength(1)
    expect(problems).toEqual(['tooLarge'])
  })

  it('a change that is only tried is not made: what it would do is said, and one it refuses is left to be refused when it is made', async () => {
    const { deps, problems, shown, saves } = page()
    const log = await coreLog.openCoreLog(deps)
    log.dispatch(add('Shop'), AT)
    const [before, told, saved] = [log.history, shown.length, saves.length]
    const tried = log.tried(add('Bank'), ROOT_VIEW_ID)
    expect(tried.changed).toBe(true)
    expect(Object.keys(tried.view!.positions)).toEqual(['Shop', 'Bank'])
    expect(log.tried({ type: 'objectRenamed', object: 'Shop', name: 'Shop' }, ROOT_VIEW_ID)).toEqual({ changed: false })
    expect(log.wouldSay({ type: 'objectRenamed', object: 'Shop', name: 'Mall' })).toBe('Renamed "Shop" to "Mall"')
    expect(log.tried(add(5 as unknown as string), ROOT_VIEW_ID)).toEqual({ changed: true })
    expect(log.history).toBe(before)
    expect([shown.length, saves.length, problems]).toEqual([told, saved, []])
  })

  it('a view is opened as the editor shows it, and nothing of that is in the log', async () => {
    const { deps, problems, shown, saves } = page()
    const log = await coreLog.openCoreLog(deps)
    log.dispatch(add('Shop'), AT)
    const [before, told, saved] = [log.history, shown.length, saves.length]
    const stored = before.states[before.cursor]!
    expect(log.opened(ROOT_VIEW_ID)).toBe(stored)
    expect(log.opened('inside-Nobody')).toBe(stored)
    const opened = log.opened(ROOT_VIEW_ID, 'inside-Shop')
    expect(opened.views.map(({ id }) => id)).toEqual([ROOT_VIEW_ID, 'inside-Shop'])
    expect([opened.model, opened.views[0]]).toEqual([stored.model, stored.views[0]])
    expect(opened.model).toBe(stored.model)
    expect(opened.views[0]).toBe(stored.views[0])
    expect(log.history).toBe(before)
    expect([shown.length, saves.length, problems]).toEqual([told, saved, []])
  })

  it('a view that it cannot open is shown as it was saved', async () => {
    const told = noise()
    const { deps, problems } = page()
    const log = await coreLog.openCoreLog(deps)
    log.dispatch(add('Shop'), AT)
    const { logs } = await core.coreThere()
    vi.spyOn(logs, 'opened').mockImplementation(() => ({ unported: 'a view of a later version' }))
    expect(log.opened('inside-Shop')).toBe(log.history.states[log.history.cursor])
    expect(problems).toEqual([])
    expect(told).toHaveBeenCalledWith('The core did not open a view:', expect.stringContaining('a view of a later version'))
  })

  it('a core that breaks over a view it opens ends the log as well', async () => {
    noise()
    const { deps, problems } = page()
    const log = await coreLog.openCoreLog(deps)
    const { logs } = await core.coreThere()
    vi.spyOn(logs, 'opened').mockImplementation(() => {
      throw new WebAssembly.RuntimeError('unreachable')
    })
    expect(log.opened('inside-Shop')).toBe(log.history.states[log.history.cursor])
    expect(problems).toEqual(['broken'])
  })

  it('a core that breaks over a change that is only tried ends the log as well', async () => {
    noise()
    const { deps, problems } = page()
    const log = await coreLog.openCoreLog(deps)
    const { logs } = await core.coreThere()
    vi.spyOn(logs, 'tried').mockImplementation(() => {
      throw new WebAssembly.RuntimeError('unreachable')
    })
    expect(log.tried(add('Shop'), ROOT_VIEW_ID)).toEqual({ changed: false })
    expect(log.wouldSay(add('Shop'))).toBe('')
    log.dispatch(add('Shop'), AT)
    expect(problems).toEqual(['broken'])
  })

  it('a core that breaks at a change ends the log: said once, and what waits stays in the outbox', async () => {
    const told = noise()
    const { deps, problems, saves } = page()
    deps.server.append = () => new Promise(() => {})
    const log = await coreLog.openCoreLog(deps)
    log.dispatch(add('Shop'), AT)
    const { logs } = await core.coreThere()
    vi.spyOn(logs, 'give').mockImplementation(() => {
      throw new WebAssembly.RuntimeError('unreachable')
    })
    log.dispatch(add('Bank'), AT)
    log.dispatch(add('Mail'), AT)
    expect(await log.dispatchSaved(add('Mail'), AT)).toBe(false)
    expect(problems).toEqual(['broken'])
    expect(told.mock.calls.map(([said]) => said)).toEqual(['The core broke:'])
    expect((saves.at(-1) as [number, LogEntry[]])[1].map(({ id }) => id)).toEqual(['here-1'])
    // The next log that is opened has a core of its own.
    const next = await coreLog.openCoreLog(page({ after: 0, entries: [change('w', add('Bank'))] }).deps)
    expect(names(next.history)).toEqual(['Bank'])
    expect((await core.coreThere()).logs).not.toBe(logs)
  })

  it('a core that breaks over a log opens none, and writes nothing', async () => {
    const { deps, saves } = page({ after: 0, entries: [change('w', add('Bank'))] })
    const { logs } = await core.coreThere()
    vi.spyOn(logs, 'open').mockImplementation(() => {
      throw new WebAssembly.RuntimeError('unreachable')
    })
    const failure = (await thrownBy(coreLog.openCoreLog(deps))) as Log.CoreBroke
    expect(failure).toBeInstanceOf(coreLog.CoreBroke)
    expect(failure.needsNewPage).toBe(false)
    expect(saves).toEqual([])
    expect((await core.coreThere()).logs).not.toBe(logs)
  })
})
