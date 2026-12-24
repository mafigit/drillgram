// The way back from the core (#119): the release before the one that is out opens the logs that this one
// wrote, and the other way about, also a release whose log is still the one in TypeScript (the reference here). The same person does the same things on both: what
// comes of it on the server is the same text, entry for entry, each opens the other's, shows the
// same history, every state of it, and goes on. What they do is every change of the corpus, undone
// and redone in between, and comments. Pages of both on one workspace at the same time, with
// faults, reloads and what waits in an outbox: workspaceLog.spec.ts.
import type { ChangeAuthor, WorkspaceEvent } from '@drillgram/model'
import { beforeAll, describe, expect, it } from 'vitest'
import { WorkspaceLog as Reference } from '../../../../apps/web/src/lib/workspaceLog'
import { loadSmallCore } from '../index'
import type { SmallCore } from '../index'
import { WorkspaceLog } from '../workspaceLog'
import type { LogDeps, ServerEntry } from '../workspaceLog'
import { moduleOf } from './builds'
import { among, drawnFor, fewOf } from './byName'
import { chains } from './corpus'
import type { Chain } from './corpus'
import { wholeOf } from './logWorld'
import type { AnyLog, Open } from './logWorld'

// The small build, which is the one the app holds.
let core: SmallCore
beforeAll(async () => {
  core = await loadSmallCore(await moduleOf('small'))
})
const MODEL: Open = (deps) => Reference.open(deps)
const CORE: Open = (deps) => WorkspaceLog.open(core, deps)

/** A server that keeps the text of what it is sent. */
class Server {
  constructor(readonly lines: string[] = []) {}

  get entries(): ServerEntry[] {
    return this.lines.map((line, at) => ({ seq: at + 1, entry: JSON.parse(line) as ServerEntry['entry'] }))
  }

  /** A page that opens the log; `from`: the number its ids start at. */
  page(open: Open, from = 0): Promise<AnyLog> {
    let ids = from
    const deps: LogDeps = {
      server: {
        read: (after) => Promise.resolve({ head: this.lines.length, entries: this.entries.slice(after) }),
        append: (after, entries) => {
          if (after !== this.lines.length) return Promise.reject(new Error(`it writes after ${after} of ${this.lines.length}`))
          this.lines.push(...entries.map((entry) => JSON.stringify(entry)))
          return Promise.resolve({ ok: true, head: this.lines.length })
        },
        clear: () => Promise.reject(new Error('nobody clears')),
      },
      outbox: { load: () => undefined, save: () => {} },
      who: 'Ada',
      onHistory: () => {},
      onProblem: (problem) => {
        throw new Error(problem)
      },
      newId: () => `e${++ids}`,
      wait: () => new Promise(() => {}),
    }
    return open(deps)
  }
}

type Act = { event: WorkspaceEvent; by?: ChangeAuthor } | { back: number } | { restore: true } | { comment: string }

/** What a person does on a chain: its changes, some an agent's, a step or two back and forth between them, a comment. */
function actsOf(chain: Chain): Act[] {
  const random = drawnFor(`going back ${chain.name}`)
  return chain.events.flatMap((event, at) => {
    const acts: Act[] = [{ event, ...(random() < 0.2 && { by: 'agent' as const }) }]
    const roll = random()
    if (roll < 0.15) acts.push({ back: 1 }, { back: -1 })
    else if (roll < 0.2) acts.push({ back: 2 })
    else if (roll < 0.23) acts.push({ back: 1 }, { restore: true })
    else if (roll < 0.3) acts.push({ comment: `t${at}` })
    return acts
  })
}

/** A quarter of the chains, and some with each kind of change, however rare. */
function played(all: readonly Chain[]): Set<Chain> {
  const having = new Map<string, Chain[]>()
  for (const chain of all) for (const kind of new Set(chain.events.map(({ type }) => type))) having.set(kind, [...(having.get(kind) ?? []), chain])
  const few = [...having.values()].flatMap((some) => fewOf(some, 10, ({ name }) => name))
  return new Set([...all.filter(({ name }) => among(name, 0.25)), ...few])
}

/** Does it all, and says how often the log refused, which leaves the history as it was. */
async function done(log: AnyLog, acts: readonly Act[], from = 0): Promise<number> {
  let refused = 0
  for (const [i, act] of acts.entries()) {
    const at = new Date(Date.UTC(2026, 11, 23, 8, 0, from + i)).toISOString()
    try {
      if ('event' in act) log.dispatch(act.event, at, act.by)
      else if ('back' in act) log.goTo(Math.min(Math.max(log.history.cursor - act.back, 0), log.history.log.length))
      else if ('restore' in act) log.restore()
      else log.comment({ type: 'started', thread: act.comment, comment: 'c1', view: 'landscape', at: { x: 1, y: 2.5 }, author: 'Ada', text: 'Why?' }, at)
    } catch {
      refused++
    }
    if (i % 5 === 4) await log.settled()
  }
  await log.settled()
  return refused
}

const free = (log: AnyLog) => (log as AnyLog & Partial<WorkspaceLog>).free?.()

describe('a log written on the core and one written on the model', () => {
  it('are the same text, open on either, show the same and go on', { timeout: 600_000 }, async () => {
    const wrong: string[] = []
    const kinds = new Set<string>()
    const counts = { chains: 0, entries: 0, wentTo: 0, commented: 0, byAnAgent: 0 }
    for (const chain of played(chains(1))) {
      const [base, acts] = [{ id: 'start', type: 'change', at: '2026-12-23T07:00:00.000Z', event: { type: 'workspaceBrought', workspace: chain.base } }, actsOf(chain)]
      // Two thirds of it on each; what is left, each does on what the other wrote.
      const cut = Math.ceil((acts.length * 2) / 3)
      const written = [new Server([JSON.stringify(base)]), new Server([JSON.stringify(base)])] as const
      const refused: number[] = []
      for (const [server, open] of [[written[0], CORE], [written[1], MODEL]] as const) {
        const log = await server.page(open)
        refused.push(await done(log, acts.slice(0, cut)))
        free(log)
      }
      const same = written[0].lines.findIndex((line, at) => line !== written[1].lines[at])
      if (same >= 0 || written[0].lines.length !== written[1].lines.length || refused[0] !== refused[1]) {
        wrong.push(`${chain.name}: entry ${same}\n  the core:  ${written[0].lines[same]?.slice(0, 400)}\n  the model: ${written[1].lines[same]?.slice(0, 400)}`)
        continue
      }
      // The core's log on the model, the model's on the core; then each back again.
      const shown: string[] = []
      for (const [server, open] of [[written[0], MODEL], [written[1], CORE]] as const) {
        const log = await server.page(open, 1000)
        shown.push(wholeOf(log.history))
        await done(log, acts.slice(cut), cut)
        shown.push(wholeOf(log.history))
        free(log)
      }
      for (const [server, open] of [[written[0], CORE], [written[1], MODEL]] as const) {
        const log = await server.page(open, 2000)
        shown.push(wholeOf(log.history))
        free(log)
      }
      if (shown[0] !== shown[2]) wrong.push(`${chain.name}: they do not show the same`)
      if (new Set([shown[1], shown[3], shown[4], shown[5]]).size > 1) wrong.push(`${chain.name}: they do not show the same after going on`)
      if (written[0].lines.join('\n') !== written[1].lines.join('\n')) wrong.push(`${chain.name}: they do not go on alike`)
      counts.chains++
      for (const { entry } of written[0].entries as unknown as { entry: { type: string; by?: string; event?: { type: string } } }[]) {
        counts.entries++
        if (entry.type === 'change') kinds.add(entry.event!.type)
        if (entry.type === 'wentTo') counts.wentTo++
        if (entry.type === 'comment') counts.commented++
        if (entry.by) counts.byAnAgent++
      }
    }
    const reached = { ...counts, kinds: kinds.size }
    if (process.env.CORE_COUNTS) console.info(reached)
    expect(wrong.slice(0, 5)).toEqual([])
    // Half of what they came to (docs/agents/core.md, on floors), but of the kinds, each of which is asked for.
    const floors = { chains: 630, entries: 3700, wentTo: 950, commented: 230, byAnAgent: 370, kinds: 75 }
    expect(Object.entries(floors).filter(([what, floor]) => reached[what as keyof typeof reached] < floor)).toEqual([])
  })
})
