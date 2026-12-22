// The client of a workspace's log in the core (#120, src/workspace_log.rs) with its class on top
// (js/workspaceLog.ts) against the reference, apps/web's `WorkspaceLog`: the same schedules of
// inputs, answers, faults and words from the room played on both, side by side (logWorld.ts), and
// all they do compared in its order after each step. Then what must hold whatever happens, on the
// core alone, and by hand what the reference does wrong. The reference's own spec runs on the core
// in workspaceLogReference.spec.ts.
//
// `LOG_COUNTS=1` prints what the schedules reached, from which the floors are set; `LOG_SEEDS`
// plays so many of them, for a longer look.
import { readFile } from 'node:fs/promises'
import { Session } from 'node:inspector/promises'
import { replay } from '@drillgram/model'
import type { LogEntry, WorkspaceEvent } from '@drillgram/model'
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest'
import { WorkspaceLog as Reference } from '../../../../apps/web/src/lib/workspaceLog'
import { loadCore } from '../index'
import type { Core } from '../index'
import { WorkspaceLog } from '../workspaceLog'
import type { ServerEntry } from '../workspaceLog'
import { World, scheduleOf, shownOf, wholeOf } from './logWorld'
import type { AnyLog, Made, Open, Request, Step } from './logWorld'

/** So many schedules, or as many as `LOG_SEEDS` says. */
const SEEDS = (count: number) => Number(process.env.LOG_SEEDS ?? count)
const LONGEST = process.env.LOG_SEEDS ? 3_600_000 : 120_000

// `bring` asks for the time when the history brought has none: one time for both. All other time is the world's.
beforeAll(() => void vi.useFakeTimers({ toFake: ['Date'], now: Date.UTC(2026, 0, 1) }))
afterAll(() => void vi.useRealTimers())

let core: Core
beforeAll(async () => {
  core = await loadCore(await readFile(new URL('../../pkg/drillgram_core.wasm', import.meta.url)))
})

const REFERENCE: Open = (deps) => Reference.open(deps)
const CORE: Open = (deps) => WorkspaceLog.open(core, deps)

// A failure nobody meets (the reference's `void this.flush()` that throws): noted, in both, where
// the page would say an unhandled rejection.
const escapes: { log: AnyLog; failure: unknown }[] = []
beforeAll(() => {
  const reference = Reference.prototype as unknown as { flush: () => Promise<void> }
  const { flush } = reference
  reference.flush = function (this: AnyLog) {
    const done = flush.call(this)
    done.catch((failure) => escapes.push({ log: this, failure }))
    return done
  }
  const ours = WorkspaceLog.prototype as unknown as { escaped: (failure: unknown) => void }
  ours.escaped = function (this: AnyLog, failure) {
    void Promise.reject(failure).catch((failure) => escapes.push({ log: this, failure }))
  }
})

/** What each writer of a world is like after a step, beyond what it told. */
function standing(world: World, whole: boolean): string[] {
  const out = escapes.splice(0).map(({ log, failure }) => `writer ${world.writers.find((writer) => writer.log === log)?.index}: escaped ${JSON.stringify(failure)}`)
  for (const writer of world.writers) {
    if (!writer.log) out.push(`writer ${writer.index}: ${writer.opening ? 'opening' : 'closed'}`)
    else out.push(`writer ${writer.index}: ${JSON.stringify(writer.log.unwritten())} ${whole ? wholeOf(writer.log.history) : shownOf(writer.log.history)}`)
    out.push(`outbox ${writer.index}: ${writer.outbox ?? 'empty'}`)
  }
  return out
}

/** Plays steps on a world of the reference and one of the core; the first difference, with the step it came at. */
async function compared(steps: Iterable<Step>, writers: number, counts: Record<string, number> = {}): Promise<string | undefined> {
  const [theirs, ours] = [new World(REFERENCE, writers), new World(CORE, writers)]
  let at = 0
  let found: string | undefined
  const play = async (world: World, step: Step) => {
    const done = step.map((move) => world.move(move))
    await world.drained()
    return { done, told: world.told(), standing: standing(world, at % 16 === 0) }
  }
  for (const step of steps) {
    // One after the other: what escapes is noted in one list.
    const a = await play(theirs, step)
    const b = await play(ours, step)
    counts.steps = (counts.steps ?? 0) + 1
    counts.moves = (counts.moves ?? 0) + a.done.filter(Boolean).length
    counts.escaped = (counts.escaped ?? 0) + a.standing.filter((line) => line.includes(': escaped')).length
    const lines = (one: typeof a) => [JSON.stringify(one.done), ...one.told, ...one.standing]
    const [was, is] = [lines(a), lines(b)]
    const line = was.findIndex((said, i) => said !== is[i])
    if (line >= 0 || was.length !== is.length) {
      const place = line >= 0 ? line : was.length
      found = `step ${at} (${step.map((move) => move.do).join(', ')}):\n  the reference: ${was[place]?.slice(0, 600)}\n  the core:      ${is[place]?.slice(0, 600)}\nall the reference told:\n${a.told.map((said) => `    ${said.slice(0, 160)}`).join('\n')}\nall the core told:\n${b.told.map((said) => `    ${said.slice(0, 160)}`).join('\n')}`
      break
    }
    at++
  }
  for (const [what, count] of Object.entries(theirs.counts)) counts[what] = (counts[what] ?? 0) + count
  for (const world of [theirs, ours]) free(world)
  return found
}

function free(world: World): void {
  for (const writer of world.writers) (writer.log as WorkspaceLog & Partial<AnyLog>)?.free?.()
}

/** The fewest of the steps that still fail, by leaving out ever smaller runs of them; then the fewest moves. */
async function shortest(steps: Step[], fails: (steps: Step[]) => Promise<boolean>): Promise<Step[]> {
  let left = steps
  for (let size = Math.ceil(left.length / 2); size >= 1; size = size === 1 ? 0 : Math.ceil(size / 2)) {
    for (let at = 0; at < left.length; ) {
      const fewer = [...left.slice(0, at), ...left.slice(at + size)]
      if (await fails(fewer)) left = fewer
      else at += size
    }
  }
  for (let at = 0; at < left.length; at++) {
    for (let move = left[at]!.length - 1; move >= 0 && left[at]!.length > 1; move--) {
      const fewer = left.map((step, i) => (i === at ? step.filter((_, j) => j !== move) : step))
      if (await fails(fewer)) left = fewer
    }
  }
  return left
}

/** How often each block of the reference's file ran, by the function it is in and how its code begins. */
async function blocksOfReference(run: () => Promise<void>): Promise<Map<string, number>> {
  const session = new Session()
  session.connect()
  await session.post('Profiler.enable')
  await session.post('Debugger.enable')
  await session.post('Profiler.startPreciseCoverage', { callCount: true, detailed: true })
  try {
    await run()
    const { result } = await session.post('Profiler.takePreciseCoverage')
    const script = result.find(({ url }) => url.endsWith('apps/web/src/lib/workspaceLog.ts'))
    if (!script) throw new Error('no coverage of the reference')
    const { scriptSource } = await session.post('Debugger.getScriptSource', { scriptId: script.scriptId })
    const blocks = new Map<string, number>()
    for (const { functionName, ranges } of script.functions) {
      for (const { startOffset, endOffset, count } of ranges) {
        const code = scriptSource.slice(startOffset, Math.min(endOffset, startOffset + 90)).replace(/\s+/g, ' ')
        blocks.set(`${functionName}: ${code}`, count)
      }
    }
    return blocks
  } finally {
    await session.post('Profiler.stopPreciseCoverage')
    session.disconnect()
  }
}

describe('the log in the core against the reference, side by side', () => {
  it('does the same in the same order, whatever comes when', { timeout: LONGEST }, async () => {
    const counts: Record<string, number> = {}
    let blocks = new Map<string, number>()
    const wrong: string[] = []
    blocks = await blocksOfReference(async () => {
      for (let seed = 1; seed <= SEEDS(400) && wrong.length === 0; seed++) {
        const { steps, writers } = scheduleOf(seed, 120)
        const found = await compared(steps, writers, counts)
        if (!found) continue
        const fewest = await shortest(steps, async (fewer) => (await compared(fewer, writers)) !== undefined)
        wrong.push(`seed ${seed}, ${writers} writers, ${found}\nthe shortest schedule: ${JSON.stringify(fewest)}\n${await compared(fewest, writers)}`)
      }
    })
    if (process.env.LOG_COUNTS) {
      console.info(`side by side: ${JSON.stringify(Object.fromEntries(Object.entries(counts).sort()), null, 1)}`)
      console.info([...blocks].map(([block, count]) => `${String(count).padStart(7)}  ${block}`).join('\n'))
    }
    expect(wrong.join('\n')).toBe('')
    if (process.env.LOG_SEEDS) return
    // What they reached, a little below what it was when this was written.
    const floors = {
      steps: 48_000, moves: 42_000, escaped: 20,
      append: 5500, read: 4000, clear: 430, save: 14_500, show: 12_500,
      'wait 1500': 480, 'wait 1000': 1100, 'wait 2000': 320, 'wait 4000': 170, 'wait 8000': 110, 'wait 15000': 240,
      'problem offline': 1050, 'problem signInEnded': 45, 'problem online': 700, 'problem conflict': 590, 'problem readOnly': 50, 'problem signedOut': 35, 'problem gone': 25,
      saved: 1050, declined: 2100, settled: 660, pulled: 1750, cleared: 290, 'not cleared': 85, opened: 1000, 'not opened': 100, refused: 200,
    }
    expect(Object.entries(floors).filter(([what, floor]) => (counts[what] ?? 0) < floor)).toEqual([])
    // Every branch of the reference was taken, but the one for an entry of a request without an id, which it always gives.
    expect([...blocks].filter(([, count]) => count === 0).map(([block]) => block)).toEqual(['wrote: continue;'])
    expect([...blocks].filter(([block, count]) => /^(flush|wrote|lookAhead|catchUp|reload|takeBack|stop):/.test(block) && count > 0 && count < 15)).toEqual([])
    expect([...blocks.keys()].filter((block) => /^(flush|wrote|lookAhead|catchUp|reload|takeBack|stop):/.test(block)).length).toBeGreaterThan(35)
  })
})

/** What stays unsettled of a world is settled: all are open, every word heard, every request answered, every wait over. */
async function settled(world: World): Promise<string | undefined> {
  for (let round = 0; round < 400; round++) {
    let still = false
    for (const writer of world.writers) {
      // Closed, or stopped by a 401 or 404: the page is loaded again, signed in.
      const over = world.problems.some(({ writer: index, page, problem }) => index === writer.index && page === writer.page && (problem === 'signedOut' || problem === 'gone'))
      if (over || (!writer.log && !writer.opening)) {
        world.reload(writer)
        still = true
      }
      while (writer.log && writer.words.length > 0) {
        world.hear(writer, writer.words.shift()!)
        still = true
      }
    }
    while (world.move({ do: 'answer', r: [0, 0, 0, 0] })) still = true
    while (world.move({ do: 'waited', r: [0, 0, 0, 0] })) still = true
    await world.drained()
    if (still) continue
    // Nothing moves any more. A page a known fault happened to is loaded again.
    const faulty = world.writers.filter((writer) => writer.faults.size > 0)
    for (const writer of faulty) world.reload(writer)
    if (faulty.length > 0) continue
    if (world.goOn()) continue
    // Who missed a word hears a later one, which says how far the log is.
    const behind = world.writers.filter((writer) => writer.missed)
    if (behind.length === 0) return undefined
    for (const writer of behind) {
      writer.missed = false
      world.hear(writer, { tentative: false, head: world.head, entries: [] })
    }
    await world.drained()
  }
  return 'it never settles'
}

/**
 * Plays steps on the core alone and says which law is broken, if one is. The faults of the
 * reference the core repeats (`Fault`, each shown by hand below) are known by what the server and
 * the writer did, never by what came of it, and each is asked for just what it is known to do.
 */
async function broken(steps: readonly Step[], writers: number, counts: Record<string, number> = {}): Promise<string | undefined> {
  const world = new World(CORE, writers)
  const count = (what: string, by = 1) => (counts[what] = (counts[what] ?? 0) + by)
  const waiting = new Map<string, Made>()
  let [made, told, unmet] = [0, 0, 0]
  const check = (at: string): string | undefined => {
    // An entry a user made is in the log, or was when it was cleared; or it waits; or its maker was told.
    const ids = world.entries.map(({ entry }) => entry.id).filter((id) => id !== undefined)
    if (new Set(ids).size < ids.length || ids.some((id) => world.cleared.has(id))) return `${at}: an entry is in the log twice: ${ids.join(' ')}`
    const written = new Set(ids)
    for (; made < world.made.length; made++) waiting.set(world.made[made]!.id, world.made[made]!)
    const problems = world.problems.slice(told)
    told = world.problems.length
    for (const [id, entry] of waiting) {
      if (written.has(id) || world.cleared.has(id)) {
        waiting.delete(id)
        count('written')
        continue
      }
      const writer = world.writers[entry.writer]!
      if (writer.outbox?.includes(`"id":"${id}"`)) continue
      waiting.delete(id)
      const reason =
        problems.find((said) => said.writer === writer.index && (said.problem === 'conflict' || said.problem === 'readOnly'))?.problem ??
        // Who clears the workspace clears what waited too.
        (writer.clears > entry.clears ? 'cleared' : undefined) ??
        // Known: made while a clear was on its way, it goes with the answer.
        (entry.answered < entry.clears && writer.answered > entry.answered ? 'made while clearing' : undefined) ??
        // Of a walk along the timeline only the end is written.
        (entry.type === 'wentTo' && [...waiting.values()].some((other) => other.writer === writer.index && other.type === 'wentTo') ? 'walked on' : undefined)
      count(`dropped: ${reason}`)
      if (reason === undefined) return `${at}: ${id} (${entry.type}) of writer ${writer.index} is lost, and nobody told`
    }
    // A failure goes unmet where the read after a 403 failed, and nowhere else.
    unmet += escapes.splice(0).length
    const known = world.faults['the read after a 403 failed'] ?? 0
    return unmet === known ? undefined : `${at}: ${unmet} failures nobody met, ${known} known`
  }
  try {
    for (const [at, step] of steps.entries()) {
      for (const move of step) if (world.move(move)) count('moves')
      await world.drained()
      const wrong = check(`step ${at}`)
      if (wrong) return wrong
    }
    const wrong = (await settled(world)) ?? check('at the end')
    if (wrong) return wrong
    const truth = shownOf(replay(world.entries.map(({ entry }) => entry)))
    for (const { index, log, outbox } of world.writers) {
      if (outbox !== undefined) return `at the end writer ${index} still has ${outbox}`
      if (shownOf(log!.history) !== truth) return `at the end writer ${index} does not show the server's log:\n${shownOf(log!.history)}\n${truth}`
    }
    count('schedules')
    for (const [fault, times] of Object.entries(world.faults)) count(fault, times)
    return undefined
  } finally {
    escapes.splice(0)
    free(world)
  }
}

describe('what holds whatever comes when, on the core alone', () => {
  it('writes nothing twice, loses nothing without a word, and in the end shows everybody the log of the server', { timeout: LONGEST }, async () => {
    const counts: Record<string, number> = {}
    const wrong: string[] = []
    for (let seed = 1; seed <= SEEDS(1000); seed++) {
      const { steps, writers } = scheduleOf(seed, 60)
      const law = await broken(steps, writers, counts)
      if (!law) continue
      const fewest = await shortest(steps, async (fewer) => (await broken(fewer, writers)) !== undefined)
      wrong.push(`seed ${seed}, ${writers} writers: ${await broken(fewest, writers)}\n${fewest.map((step) => step.map((move) => `${move.do} ${move.r.map((r) => r.toFixed(2)).join(' ')}`).join(' + ')).join('\n')}`)
    }
    if (process.env.LOG_COUNTS) console.info(`laws: ${JSON.stringify(counts, null, 1)}`)
    expect(wrong.join('\n\n')).toBe('')
    if (process.env.LOG_SEEDS) return
    const floors = {
      written: 6800, moves: 51_000,
      'dropped: conflict': 3900, 'dropped: cleared': 670, 'dropped: made while clearing': 220, 'dropped: readOnly': 110, 'dropped: walked on': 180,
      'a clear failed': 110, 'the read after a 403 failed': 25, 'an answer was older than what the page had': 20, 'an append was answered after the clear': 15, 'a pull was answered with what the page had written since': 2,
    }
    expect(Object.entries(floors).filter(([what, floor]) => (counts[what] ?? 0) < floor)).toEqual([])
  })
})

/** A world played by hand, with one writer unless more are asked for. */
class Hand {
  readonly world: World
  constructor(open: Open, writers = 1) {
    this.world = new World(open, writers)
  }

  get log(): AnyLog {
    return this.world.writers[0]!.log!
  }
  /** What the editor shows, by the names of the objects. */
  get shown(): string[] {
    return this.log.history.states[this.log.history.cursor]!.model.objects.map(({ name }) => name)
  }
  /** What the server keeps, by the ids of the entries. */
  get kept(): string[] {
    return this.world.entries.map(({ entry }) => ('id' in entry && entry.id) || entry.type)
  }
  request(kind: Request['kind'], writer = 0): Request {
    const found = this.world.openRequests().find((open) => open.kind === kind && open.writer.index === writer)
    if (!found) throw new Error(`writer ${writer} has no ${kind} on its way`)
    return found
  }
  async opened(): Promise<this> {
    for (const { index } of this.world.writers) this.world.answer(this.request('read', index))
    return this.rest()
  }
  async rest(): Promise<this> {
    await this.world.drained()
    return this
  }
  add(name: string, at = '2026-01-01T00:00:00.000Z'): void {
    this.log.dispatch(added(name), at)
  }
  async answered(kind: Request['kind'], writer = 0): Promise<void> {
    this.world.answer(this.request(kind, writer))
    await this.rest()
  }
  async failed(kind: Request['kind'], failure?: unknown): Promise<void> {
    this.world.fail(this.request(kind), failure)
    await this.rest()
  }
  async over(): Promise<void> {
    this.world.move({ do: 'waited', r: [0, 0, 0, 0] })
    await this.rest()
  }
  /** Somebody else writes; the room does not say so by itself. */
  async stranger(): Promise<ServerEntry[]> {
    const before = this.world.head
    this.world.move({ do: 'stranger', r: [0, 1, 0, 0] })
    await this.rest()
    return this.world.entries.filter(({ seq }) => seq > before)
  }
  /** What was told since this was last asked, without the workspaces, and what nobody met. */
  told(): string[] {
    const unmet = escapes.splice(0).map(({ failure }) => `nobody met ${JSON.stringify(failure)}`)
    return [...this.world.told().map((line) => line.replace(/^writer 0: /, '').replace(/^(show|opened) .*/, '$1').replace(/^append (after \d+): (.*)/, (_, after: string, sent: string) => `append ${after}: ${(JSON.parse(sent) as LogEntry[]).map(({ id }) => id).join(' ')}`).replace(/^save (.*)/, (_, kept: string) => {
      const { after, entries } = JSON.parse(kept) as { after: number; entries: LogEntry[] }
      return `save after ${after}: ${entries.map(({ id }) => id).join(' ')}`
    })), ...unmet]
  }
}
const added = (name: string): WorkspaceEvent => ({ type: 'objectAdded', view: 'landscape', kind: 'person', name })
const entryOf = (id: string, name: string): LogEntry => ({ id, type: 'change', at: '2026-01-01T00:00:00.000Z', event: added(name) })

// What the reference does wrong, each with the shortest schedule that shows it. The core does the
// same, since the reference decides: whoever mends one mends both and the case here. The laws
// above know these situations (`Fault` in logWorld.ts) and hold in all others.
describe.each([
  ['the reference', REFERENCE],
  ['the core', CORE],
])('faults of the reference, in %s', (_, open) => {
  it('never writes again once the read that takes a refused change back fails, and tells nobody', async () => {
    const hand = await new Hand(open).opened()
    hand.told()
    hand.add('Shop')
    await hand.failed('append', { status: 403 })
    await hand.failed('read')
    expect(hand.told()).toEqual(['save after 0: w0-1', 'show', 'append after 0: w0-1', 'read after 0', 'nobody met {}'])
    hand.add('Bank')
    let settled = false
    void hand.log.settled().then(() => (settled = true))
    await hand.rest()
    expect(hand.told()).toEqual(['save after 0: w0-1 w0-2', 'show'])
    expect(settled).toBe(false)
  })

  it('drops a change made while the workspace is being cleared, and tells nobody', async () => {
    const hand = await new Hand(open).opened()
    hand.told()
    void hand.log.clear()
    hand.add('Shop')
    const kept = hand.log.dispatchSaved(added('Bank'), '2026-01-01T00:00:00.000Z')
    await hand.answered('clear')
    expect(await kept).toBe(false)
    expect(hand.shown).toEqual([])
    expect(hand.told()).toEqual(['save after 0: ', 'clear', 'save after 0: w0-1', 'show', 'append after 0: w0-1', 'save after 0: w0-1 w0-2', 'show', 'save after 1: ', 'show'])
    // The one on its way is refused, for the log went on; nothing is left to say so.
    await hand.answered('append')
    await hand.answered('read')
    expect(hand.kept).toEqual(['cleared'])
    expect(hand.told().filter((line) => line.startsWith('problem'))).toEqual([])
  })

  it('shows a change again that was cleared, when the answer to it comes after the answer to the clear', async () => {
    const hand = await new Hand(open).opened()
    hand.add('Shop')
    hand.world.reach(hand.request('append'))
    void hand.log.clear()
    await hand.answered('clear')
    expect(hand.shown).toEqual([])
    await hand.answered('append')
    const said = await hand.stranger()
    hand.log.received(hand.world.head, said)
    expect(hand.shown).toEqual(['Shop', 'Stranger 3'])
    expect(hand.kept).toEqual(['cleared', 's-3'])
  })

  it('drops what waited when a clear fails, though it is shown on', async () => {
    const hand = await new Hand(open).opened()
    hand.add('Shop')
    await hand.failed('append')
    let failed = false
    hand.log.clear().catch(() => (failed = true))
    await hand.failed('clear')
    await hand.over()
    expect(failed).toBe(true)
    expect(hand.world.openRequests()).toEqual([])
    expect(hand.world.writers[0]!.outbox).toBeUndefined()
    expect(hand.shown).toEqual(['Shop'])
    expect(hand.world.problems.map(({ problem }) => problem)).toEqual(['offline'])
  })

  it('writes nothing at all when what waited behind others\' changes was cleared, and calls the refusal of it being offline', async () => {
    const hand = await new Hand(open).opened()
    hand.log.tentative(0, [entryOf('o-1', 'Bank')])
    hand.add('Shop')
    await hand.rest()
    void hand.log.clear()
    await hand.answered('clear')
    expect(hand.told().at(-1)).toBe('append after 1: ')
    await hand.answered('append')
    expect(hand.told()).toEqual(['problem offline', 'wait 1000'])
    // The wait for the others' word, then this one.
    await hand.over()
    await hand.over()
    // And nobody ever says it is online again.
    hand.add('Mail')
    await hand.answered('append')
    expect(hand.told().filter((line) => line.startsWith('problem'))).toEqual([])
  })

  it('calls it a conflict when the word on a change it shows comes while it reads that very change', async () => {
    const hand = await new Hand(open).opened()
    const theirs = entryOf('o-1', 'Bank')
    hand.log.tentative(0, [theirs])
    hand.add('Shop')
    await hand.over()
    await hand.answered('read')
    hand.world.entries.push({ seq: ++hand.world.head, entry: theirs })
    await hand.answered('append')
    // Refused, and what the log holds is asked: only what is shown. Without this word it goes on.
    hand.log.received(1, [{ seq: 1, entry: theirs }])
    await hand.answered('read')
    await hand.answered('read')
    expect(hand.world.problems.map(({ problem }) => problem)).toEqual(['conflict'])
    expect(hand.shown).toEqual(['Bank'])
    expect(hand.log.unwritten()).toEqual([])
  })

  it('goes back to an older log when the whole log, asked before a clear, is answered after it', async () => {
    const hand = await new Hand(open).opened()
    hand.add('Shop')
    await hand.stranger()
    await hand.answered('append')
    await hand.answered('read')
    hand.world.reach(hand.request('read'))
    void hand.log.clear()
    await hand.answered('clear')
    expect(hand.shown).toEqual([])
    await hand.answered('read')
    expect(hand.shown).toEqual(['Stranger 1'])
    expect(hand.kept).toEqual(['cleared'])
    expect(hand.world.openRequests()).toEqual([])
  })

  it('goes back to the empty log when the answer to a clear comes after the word on what followed it', async () => {
    const hand = await new Hand(open).opened()
    void hand.log.clear()
    hand.world.reach(hand.request('clear'))
    hand.log.received(1, [...hand.world.entries])
    hand.log.received(2, await hand.stranger())
    expect(hand.shown).toEqual(['Stranger 2'])
    await hand.answered('clear')
    expect(hand.shown).toEqual([])
    expect(hand.kept).toEqual(['cleared', 's-2'])
    expect(hand.world.openRequests()).toEqual([])
  })

  it('shows its own change twice when a pull asked before it is answered after it was written', async () => {
    const hand = await new Hand(open).opened()
    void hand.log.pull()
    hand.add('Shop')
    await hand.answered('append')
    await hand.stranger()
    await hand.answered('read')
    expect(hand.kept).toEqual(['w0-1', 's-2'])
    expect(hand.shown).toEqual(['Shop', 'Shop', 'Stranger 2'])
  })

  it('forgets that the log went on when the read under way then fails', async () => {
    const hand = await new Hand(open).opened()
    void hand.log.pull()
    hand.log.received(1, await hand.stranger())
    await hand.failed('read')
    expect(hand.world.openRequests()).toEqual([])
    expect(hand.shown).toEqual([])
  })

  it('shows on what somebody said directly and the log never kept, until the log goes on', async () => {
    const hand = await new Hand(open).opened()
    hand.log.tentative(0, [entryOf('o-1', 'Bank')])
    await hand.rest()
    expect(hand.shown).toEqual(['Bank'])
    expect(hand.world.openWaits()).toEqual([])
    expect(hand.world.openRequests()).toEqual([])
    hand.log.received(1, await hand.stranger())
    expect(hand.shown).toEqual(['Stranger 1'])
  })
})
