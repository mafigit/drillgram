import { readFile } from 'node:fs/promises'
import { join } from 'node:path'
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { ROOT_VIEW_ID } from '@drillgram/model'
import type { WorkspaceEvent } from '@drillgram/model'
import type { SmallCore } from '@drillgram/core'
import { World, drained, scheduleOf } from '../../../../../packages/core/js/__tests__/logWorld'
import { coreThere } from '../core'
import { DIFFERS } from '../coreBeside'
import { openCoreLog } from '../coreLog'
import type { LogDeps, OpenLog, Problem, ServerEntry } from '../workspaceLog'

// The model beside the core's log (lib/modelBeside.ts), as the journeys' build has it: it finds
// nothing where the core is as it should be, whatever comes when, and every kind of difference.

let core: SmallCore
/** What the comparison said. */
let told: string[] = []

beforeAll(async () => {
  const file = new Uint8Array(await readFile(join(process.cwd(), '../../packages/core/pkg/drillgram_small.wasm')))
  vi.stubGlobal('fetch', async () => new Response(file, { headers: { 'Content-Type': 'application/wasm' } }))
  core = await coreThere()
  // Loaded before a log is opened, as the core: a schedule waits for no file, and would be over before it came.
  await import('../modelBeside')
  vi.unstubAllGlobals()
  // A log loads it when it opens. On a busy machine that took longer than all the schedules below,
  // which wait for no file: they were over before a log was open, and nothing was compared (#119).
  await import('../modelBeside')
})
beforeEach(() => {
  vi.stubEnv('VITE_CORE_BESIDE', '1')
  told = []
  vi.spyOn(console, 'error').mockImplementation((...said: unknown[]) => {
    if (String(said[0]).startsWith(DIFFERS)) told.push(String(said[0]).slice(DIFFERS.length + 1))
  })
})
afterEach(() => {
  vi.unstubAllEnvs()
  vi.restoreAllMocks()
})

const AT = '2026-01-01T09:00:00.000Z'
const add = (name: string): WorkspaceEvent => ({ type: 'objectAdded', view: ROOT_VIEW_ID, kind: 'softwareSystem', name })
/** A log that holds two boxes and a comment; the server takes what is written. */
async function opened(): Promise<OpenLog> {
  const entries: ServerEntry[] = [
    { seq: 1, entry: { id: 'a', type: 'change', at: AT, event: add('Shop') } },
    { seq: 2, entry: { id: 'b', type: 'change', at: AT, event: add('Bank') } },
    { seq: 3, entry: { id: 'c', type: 'comment', at: AT, event: { type: 'started', thread: 't', comment: 'c', view: ROOT_VIEW_ID, at: { x: 1, y: 2 }, author: 'Ann', text: 'Why?' } } },
  ]
  let made = 0
  const deps: LogDeps<Problem> = {
    server: {
      read: async (after) => ({ head: 3, entries: entries.filter(({ seq }) => seq > after) }),
      append: () => new Promise(() => {}),
      clear: () => new Promise(() => {}),
    },
    outbox: { load: () => undefined, save: () => {} },
    who: 'Ann',
    onHistory: () => {},
    onProblem: () => {},
    newId: () => `here-${++made}`,
    wait: async () => {},
  }
  return openCoreLog(deps)
}

/** What the core shows from now on, changed as told on its way to the page. */
function shows(as: (shown: Record<string, unknown>) => void): void {
  const { give } = core.logs
  vi.spyOn(core.logs, 'give').mockImplementation((log, input) => {
    const answer = structuredClone(give(log, input))
    for (const output of answer.outputs) if (output.do === 'show') as(output as unknown as Record<string, unknown>)
    return answer
  })
}

/** What the schedules came to, of what is told to a page. */
const reached = (counts: Record<string, number>): Record<string, number | undefined> => ({
  ...counts,
  conflict: counts['problem conflict'],
  refused: counts['problem refused'],
  over: (counts['problem gone'] ?? 0) + (counts['problem signedOut'] ?? 0),
})

describe('the model beside the log of the core', () => {
  it('finds no difference in any schedule of inputs, answers, faults and words from others', { timeout: 120_000 }, async () => {
    const counts: Record<string, number> = {}
    for (let seed = 1; seed <= 60 && told.length === 0; seed++) {
      const { steps, writers } = scheduleOf(seed, 120)
      const world = new World(async (deps) => {
        const log = await openCoreLog(deps as LogDeps<Problem>)
        // What the app does not use of a log.
        return Object.assign(Object.create(log), { onHistory: deps.onHistory, settled: async () => {} })
      }, writers)
      for (const step of steps) {
        for (const move of step) world.move(move)
        await drained()
        if (told.length === 0) continue
        told.push(`seed ${seed}, at ${step.map((move) => move.do).join(', ')}`)
        break
      }
      for (const [what, count] of Object.entries(world.counts)) counts[what] = (counts[what] ?? 0) + count
    }
    expect(told).toEqual([])
    // About half of what they reached when this was written.
    for (const [what, floor] of Object.entries({ opened: 65, show: 700, conflict: 34, refused: 6, over: 3 })) expect(reached(counts)[what], what).toBeGreaterThanOrEqual(floor)
  })

  // As an output of the core has them (packages/core/js/index.ts).
  type Shown = { cursor: number; log: { put: { at: string }[] }; comments?: { text?: string; author?: string }[]; workspace: { objects?: { put: { name: string }[] } } }
  it.each<[string, (log: OpenLog) => void, (shown: Shown) => void, string]>([
    ['where the editor is', (log) => log.goTo(1), (shown) => (shown.cursor = 0), 'move: where the editor is: 1 ≠ 0'],
    ['the workspace after a change', (log) => log.dispatch(add('Mail'), AT), (shown) => (shown.workspace.objects!.put[0]!.name = 'Post'), 'change objectAdded: the workspace: '],
    ['the entry of a change', (log) => log.dispatch(add('Mail'), AT), (shown) => (shown.log.put[0]!.at = 'never'), 'change objectAdded: change 3 of the log: '],
    ['a comment', (log) => log.comment({ type: 'resolved', thread: 't', author: 'Ann' }, AT), (shown) => (shown.comments = []), 'comment resolved: the comments: '],
    ['what others wrote', (log) => log.received(4, [{ seq: 4, entry: { id: 'd', type: 'change', at: AT, event: add('Mail') } }]), (shown) => (shown.workspace.objects!.put[0]!.name = 'Post'), 'what others wrote: the workspace: '],
    ['what others said directly', (log) => log.tentative(3, [{ id: 'd', type: 'change', at: AT, event: add('Mail') }]), (shown) => (shown.workspace = {}), 'what others wrote: the workspace: '],
  ])('says so when the core shows something else: %s', async (_, act, as, said) => {
    const log = await opened()
    expect(told).toEqual([])
    shows((shown) => as(shown as unknown as Shown))
    act(log)
    expect(told).toEqual([expect.stringContaining(said)])
  })

  it('says so when the core opens the log otherwise', async () => {
    const { open } = core.logs
    vi.spyOn(core.logs, 'open').mockImplementation((from) => {
      const answer = structuredClone(open(from))
      if ('shown' in answer) answer.shown.cursor = 1
      return answer
    })
    await opened()
    expect(told).toEqual(['open: where the editor is: 2 ≠ 1'])
  })

  it('says so when the core does nothing where the model does, and the other way round', async () => {
    const log = await opened()
    const { give } = core.logs
    const deaf = vi.spyOn(core.logs, 'give').mockImplementation((id, input) => ({ ...give(id, input), outputs: [] }))
    log.dispatch(add('Mail'), AT)
    expect(told.splice(0)).toEqual(['change objectAdded: the model changed the history, the core did not'])
    deaf.mockImplementation((id, input) => give(id, input.do === 'move' ? { ...input, position: 1 } : input))
    log.goTo(2)
    expect(told).toEqual(['move: the model kept the history, the core changed it'])
  })

  it('says so when a change that is only tried would be another in the core', async () => {
    const log = await opened()
    const { tried } = core.logs
    const lies = vi.spyOn(core.logs, 'tried')
    const news = () => told.splice(0)
    expect([log.tried(add('Mail'), ROOT_VIEW_ID).changed, log.wouldSay(add('Mail')), news()]).toEqual([true, 'Added software system "Mail"', []])
    lies.mockImplementation((id, asked) => ({ ...tried(id, asked), changed: false, says: 'Did nothing' }))
    log.tried(add('Mail'), ROOT_VIEW_ID)
    expect(news()).toEqual(['tried objectAdded: $.changed: true ≠ false'])
    log.wouldSay(add('Mail'))
    expect(news()).toEqual(['the words of objectAdded: Added software system "Mail" ≠ Did nothing'])
    lies.mockImplementation((id, asked) => {
      const answer = structuredClone(tried(id, asked)) as { changed: boolean; view: { positions: Record<string, { x: number }> } }
      answer.view.positions.Mail!.x++
      return answer as never
    })
    log.tried(add('Mail'), ROOT_VIEW_ID)
    expect(news()).toEqual([expect.stringMatching(/^tried objectAdded: \$\.view\./)])
    // One that the model refuses, and the core as well: nothing to hold against each other.
    lies.mockRestore()
    log.tried(add(5 as unknown as string), ROOT_VIEW_ID)
    expect(news()).toEqual([])
  })

  it('says so when the core opens a view another way', async () => {
    const log = await opened()
    const news = () => told.splice(0)
    expect([log.opened('inside-Shop').views.length, log.opened(ROOT_VIEW_ID), news()]).toEqual([2, log.history.states[2], []])
    const { opened: opens } = core.logs
    const lies = vi.spyOn(core.logs, 'opened').mockImplementation(() => ({}))
    log.opened('inside-Shop')
    expect(news()).toEqual([expect.stringMatching(/^the view inside-Shop opened: /)])
    lies.mockImplementation((id) => opens(id, ['inside-Shop']))
    log.opened(ROOT_VIEW_ID)
    expect(news()).toEqual([expect.stringMatching(/^the view landscape opened: /)])
  })

  it('expects no answer of a core that broke', async () => {
    const log = await opened()
    vi.spyOn(core.logs, 'give').mockImplementation(() => {
      throw new WebAssembly.RuntimeError('unreachable')
    })
    log.dispatch(add('Mail'), AT)
    expect(told).toEqual([])
  })
})
