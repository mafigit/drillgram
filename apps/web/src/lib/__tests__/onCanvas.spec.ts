import { readFile } from 'node:fs/promises'
import { join } from 'node:path'
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { ROOT_VIEW_ID } from '@drillgram/model'
import type { History, LogEntry, WorkspaceEvent } from '@drillgram/model'
import type { CanvasCore } from '@drillgram/core'
import { loadCanvasCore } from '@drillgram/core/canvas'
import type { Pace } from '@drillgram/core/workspaceLog'
import { coreThere } from '../core'
import { DIFFERS } from '../coreBeside'
import { openCoreLog } from '../coreLog'
import type { LogDeps, OpenLog, Problem, ServerEntry } from '../workspaceLog'

// The log of the open workspace in the core's canvas build (lib/onCanvas.ts), as a canvas meets it:
// where the log is, a session's change made in it, and all of it gone when that core breaks. That
// nothing is lost on the way, whatever comes when, is held in packages/core's logHandover.spec.ts.

let core: CanvasCore
beforeAll(async () => {
  const pkg = join(process.cwd(), '../../packages/core/pkg')
  const file = new Uint8Array(await readFile(join(pkg, 'drillgram_small.wasm')))
  vi.stubGlobal('fetch', async () => new Response(file, { headers: { 'Content-Type': 'application/wasm' } }))
  await coreThere()
  vi.unstubAllGlobals()
  core = await loadCanvasCore(new Uint8Array(await readFile(join(pkg, 'drillgram_canvas.wasm'))))
  await import('../modelBeside')
})
let errors: unknown[][] = []
beforeEach(() => {
  vi.stubEnv('VITE_CORE_CANVAS', '1')
  // The model checks all that is shown, before the log has moved and after.
  vi.stubEnv('VITE_CORE_BESIDE', '1')
  errors = []
  vi.spyOn(console, 'error').mockImplementation((...said: unknown[]) => void errors.push(said))
})
afterEach(() => {
  vi.unstubAllEnvs()
  vi.restoreAllMocks()
  expect(errors.filter(([said]) => String(said).startsWith(DIFFERS))).toEqual([])
})

const AT = '2026-01-01T09:00:00.000Z'
const LATER = '2026-01-01T10:00:00.000Z'
const add = (name: string): WorkspaceEvent => ({ type: 'objectAdded', view: ROOT_VIEW_ID, kind: 'softwareSystem', name })
const pace: Pace = { pause: async () => {}, now: () => 0, most: 8 }

/** A log of two boxes; `written`, what the server was sent since. */
async function opened(): Promise<{ log: OpenLog; written: LogEntry[]; problems: Problem[]; now: () => string[] }> {
  const entries: ServerEntry[] = ['Shop', 'Bank'].map((name, at) => ({ seq: at + 1, entry: { id: name, type: 'change', at: AT, event: add(name) } }))
  const problems: Problem[] = []
  const written: LogEntry[] = []
  let made = 0
  let history: History | undefined
  const deps: LogDeps<Problem> = {
    server: {
      read: async (after) => ({ head: entries.length, entries: entries.filter(({ seq }) => seq > after) }),
      append: async (after, sent) => {
        await Promise.resolve()
        written.push(...sent)
        return { ok: true, head: after + sent.length }
      },
      clear: () => new Promise(() => {}),
    },
    outbox: { load: () => undefined, save: () => {} },
    onHistory: (next) => void (history = next),
    onProblem: (problem) => void problems.push(problem),
    newId: () => `here-${++made}`,
    wait: async () => {},
  }
  const log = await openCoreLog(deps)
  return { log, written, problems, now: () => namesOf((history ??= log.history)) }
}
const namesOf = ({ states, cursor }: History) => states[cursor]!.model.objects.map(({ name }) => name)

/** The core for a canvas, to be broken: from then on every call of it ends in a trap. */
function fragile(): { core: CanvasCore; breaks: () => void } {
  const hearers = new Set<() => void>()
  let broken = false
  const guarded = <T extends object>(part: T): T =>
    new Proxy(part, {
      get: (from, name) => {
        const own = Reflect.get(from, name) as unknown
        if (typeof own !== 'function') return own
        return (...given: unknown[]) => {
          if (!broken) return (own as (...given: unknown[]) => unknown)(...given)
          for (const hear of [...hearers]) hear()
          hearers.clear()
          throw new WebAssembly.RuntimeError('unreachable')
        }
      },
    })
  return {
    core: { ...core, logs: guarded(core.logs), sessions: guarded(core.sessions), onBroken: (hear) => (hearers.add(hear), () => void hearers.delete(hear)) },
    breaks: () => (broken = true),
  }
}

describe('the log on the core for a canvas', () => {
  it('is nowhere until it has moved, and then where that core has it, and shows what it did', async () => {
    const { log, now } = await opened()
    const canvas = log.canvas!
    expect(canvas.place.value).toBeUndefined()
    const moved = canvas.moveTo(core, pace)
    log.dispatch(add('Meanwhile'), AT)
    await moved
    const { core: has, log: there } = canvas.place.value!
    expect(has).toBe(core)
    expect(now()).toEqual(['Shop', 'Bank', 'Meanwhile'])
    expect(core.logs.state(there, 3)).toEqual(log.history.states[3])
    log.dispatch(add('After'), AT)
    expect(now()).toEqual(['Shop', 'Bank', 'Meanwhile', 'After'])
    expect(core.logs.state(there, 4)).toEqual(log.history.states[4])
    expect(errors).toEqual([])
  })

  it('has the change made on a session once that is taken: shown, written once, with its time, and undone as any other', async () => {
    const { log, now, written } = await opened()
    await log.canvas!.moveTo(core, pace)
    const { log: there, take } = log.canvas!.place.value!
    const session = core.sessions.open({ log: there }) as number
    core.sessions.set(session, { view: ROOT_VIEW_ID, person: true })
    const picture = core.pictures.keep({ session }) as { handle: number }
    const shop = log.history.states[2]!.model.objects[0]!.id
    core.sessions.drop(session, { card: shop, from: { x: 0, y: 0 }, to: { x: 40, y: 240 } }, LATER)
    core.sessions.event(session, { type: 'objectRenamed', object: shop, name: 'Store' }, LATER)
    expect(now()).toEqual(['Shop', 'Bank'])
    take(session)
    expect(now()).toEqual(['Store', 'Bank'])
    expect(log.history.log.slice(2)).toMatchObject([{ at: LATER, event: { type: 'objectsMoved' } }, { at: LATER, event: { type: 'objectRenamed' } }])
    expect(core.sessions.state(session).workspace).toEqual(log.history.states[4])
    take(session)
    await vi.waitFor(() => expect(written.map((entry) => entry.type === 'change' && entry.event.type)).toEqual(['objectsMoved', 'objectRenamed']))
    core.pictures.keep({ handle: picture.handle })
    log.goTo(3)
    expect(core.sessions.state(session).workspace).toEqual(log.history.states[3])
    expect(core.pictures.keep({ handle: picture.handle })).toMatchObject({ put: [{ id: `card:${shop}` }] })
    core.pictures.free(picture.handle)
    core.sessions.free(session)
    expect(log.history.log).toHaveLength(4)
    expect(errors).toEqual([])
  })

  it('is nowhere again as soon as that core breaks: the change that met it is made, once, and the log goes on', async () => {
    const { log, now, written, problems } = await opened()
    const { core: once, breaks } = fragile()
    await log.canvas!.moveTo(once, pace)
    log.dispatch(add('Before'), AT)
    expect(log.canvas!.place.value).toBeDefined()
    breaks()
    log.dispatch(add('With it'), AT)
    expect(log.canvas!.place.value).toBeUndefined()
    log.dispatch(add('After'), AT)
    expect(now()).toEqual(['Shop', 'Bank', 'Before', 'With it', 'After'])
    await vi.waitFor(() => expect(written).toHaveLength(3))
    expect(problems).toEqual([])
  })

  it('that breaks while a session is asked throws there, and what the session had not given is not made', async () => {
    const { log, now } = await opened()
    const { core: once, breaks } = fragile()
    await log.canvas!.moveTo(once, pace)
    const { log: there, take } = log.canvas!.place.value!
    const session = once.sessions.open({ log: there }) as number
    once.sessions.event(session, { type: 'objectAdded', view: ROOT_VIEW_ID, kind: 'person', name: 'Lost' }, AT)
    breaks()
    expect(() => take(session)).toThrow('unreachable')
    expect(log.canvas!.place.value).toBeUndefined()
    log.dispatch(add('After'), AT)
    expect(now()).toEqual(['Shop', 'Bank', 'After'])
  })

  it('stays where it is where that core does not take it, and only the console hears why', async () => {
    const { log, now, problems } = await opened()
    const { core: once, breaks } = fragile()
    breaks()
    await log.canvas!.moveTo(once, pace)
    expect(log.canvas!.place.value).toBeUndefined()
    log.dispatch(add('Mail'), AT)
    expect(now()).toEqual(['Shop', 'Bank', 'Mail'])
    expect(problems).toEqual([])
    expect(errors).toHaveLength(1)
  })

  it('stays for good where no such core comes', async () => {
    const { log, now } = await opened()
    log.canvas!.stay()
    await log.canvas!.moveTo(core, pace)
    expect(log.canvas!.place.value).toBeUndefined()
    log.dispatch(add('Mail'), AT)
    expect(now()).toEqual(['Shop', 'Bank', 'Mail'])
  })

  it('hears that the diagram is drawn from the canvas that draws it, and says it to who waits for that', async () => {
    const { canvas } = (await opened()).log
    const heard = vi.fn()
    void canvas!.drawn.then(heard)
    await Promise.resolve()
    expect(heard).not.toHaveBeenCalled()
    canvas!.isDrawn()
    await canvas!.drawn
    expect(heard).toHaveBeenCalledOnce()
  })

  it('has no such place in a build without that core', async () => {
    vi.stubEnv('VITE_CORE_CANVAS', '')
    expect((await opened()).log.canvas).toBeUndefined()
  })
})
