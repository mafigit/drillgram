// The client of a workspace's log in the core (#120, src/workspace_log.rs) with its class on top
// (js/workspaceLog.ts) against the reference, apps/web's `WorkspaceLog`: the same schedules of
// inputs, answers, faults and words from the room played on both, side by side (logWorld.ts), and
// all they do compared in its order after each step. Then what must hold whatever happens, on the
// core alone, and by hand the schedules that went wrong once (#121). The reference's own spec runs
// on the core in workspaceLogReference.spec.ts.
//
// `LOG_COUNTS=1` prints what the schedules reached, from which the floors are set; `LOG_SEEDS`
// plays so many of them, for a longer look.
import { Session } from 'node:inspector/promises'
import { replay } from '@drillgram/model'
import type { LogEntry, WorkspaceEvent } from '@drillgram/model'
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest'
import { WorkspaceLog as Reference } from '../../../../apps/web/src/lib/workspaceLog'
import type { SmallCore } from '../index'
import { loadBuild } from './builds'
import { WorkspaceLog } from '../workspaceLog'
import type { ServerEntry } from '../workspaceLog'
import { World, compared, drained, free, scheduleOf, seeded, shortest, shownOf } from './logWorld'
import type { AnyLog, Made, Open, Request, Step } from './logWorld'

/** So many schedules, or as many as `LOG_SEEDS` says. */
const SEEDS = (count: number) => Number(process.env.LOG_SEEDS ?? count)
const LONGEST = process.env.LOG_SEEDS ? 3_600_000 : 120_000

// `bring` asks for the time when the history brought has none: one time for both. All other time is the world's.
beforeAll(() => void vi.useFakeTimers({ toFake: ['Date'], now: Date.UTC(2026, 0, 1) }))
afterAll(() => void vi.useRealTimers())

let core: SmallCore
beforeAll(async () => {
  core = await loadBuild()
})

const REFERENCE: Open = (deps) => Reference.open(deps)
const CORE: Open = (deps) => WorkspaceLog.open(core, deps)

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
      // What Vite puts there for an `export`.
      if (scriptSource.startsWith('() => { try { return', ranges[0]!.startOffset)) continue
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
    const [counts, large]: Record<string, number>[] = [{}, {}]
    let blocks = new Map<string, number>()
    const wrong: string[] = []
    blocks = await blocksOfReference(async () => {
      const play = async (seed: number, counts: Record<string, number>, large: boolean) => {
        const { steps, writers: some } = scheduleOf(seed, 120)
        // With large changes never one alone: what others wrote meanwhile matters to what is taken back.
        const writers = large ? 2 + (seed % 2) : some
        const found = await compared(REFERENCE, CORE, steps, writers, counts, undefined, large)
        if (!found) return
        const fewest = await shortest(steps, async (fewer) => (await compared(REFERENCE, CORE, fewer, writers, {}, undefined, large)) !== undefined)
        wrong.push(`seed ${seed}, ${writers} writers${large ? ', large' : ''}, ${found}\nthe shortest schedule: ${JSON.stringify(fewest)}\n${await compared(REFERENCE, CORE, fewest, writers, {}, undefined, large)}`)
      }
      for (let seed = 1; seed <= SEEDS(540) && wrong.length === 0; seed++) await play(seed, counts, false)
      for (let seed = 40_001; seed <= 40_000 + SEEDS(420) && wrong.length === 0; seed++) await play(seed, large, true)
    })
    if (process.env.LOG_COUNTS) {
      console.info(`side by side: ${JSON.stringify(Object.fromEntries(Object.entries(counts).sort()), null, 1)}`)
      console.info(`with large changes: ${JSON.stringify(Object.fromEntries(Object.entries(large).sort()), null, 1)}`)
      console.info([...blocks].map(([block, count]) => `${String(count).padStart(7)}  ${block}`).join('\n'))
    }
    expect(wrong.join('\n')).toBe('')
    if (process.env.LOG_SEEDS) return
    // What they reached, a little below what it was when the first 400 of them did.
    const floors = {
      steps: 48_000, moves: 42_000,
      append: 5500, read: 4000, clear: 430, save: 14_500, show: 12_500,
      'wait 1500': 480, 'wait 1000': 1100, 'wait 2000': 320, 'wait 4000': 170, 'wait 8000': 110, 'wait 15000': 240,
      'problem offline': 1050, 'problem signInEnded': 45, 'problem online': 700, 'problem conflict': 590, 'problem readOnly': 50, 'problem signedOut': 35, 'problem gone': 25,
      saved: 1050, declined: 2100, settled: 660, pulled: 1750, cleared: 290, 'not cleared': 85, opened: 1000, 'not opened': 100, refused: 200,
    }
    expect(Object.entries(floors).filter(([what, floor]) => (counts[what] ?? 0) < floor)).toEqual([])
    // With large changes (J197), half of what these came to.
    const ofLarge = { 'problem tooLarge': 150, 'problem takenBack': 90, 'problem takenBackWithMore': 30, 'problem offline': 450 }
    expect(Object.entries(ofLarge).filter(([what, floor]) => (large[what] ?? 0) < floor)).toEqual([])
    const WRITING = /^(flush|batch|held|takeBack|answered|met|late|knows|wrote|lookAhead|catchUp|reload|confirm|stop|clear):/
    // Every branch of the reference was taken, but the one for an entry of a request without an id, which it always gives.
    expect([...blocks].filter(([, count]) => count === 0).map(([block]) => block)).toEqual(['confirm: continue;'])
    expect([...blocks].filter(([block, count]) => WRITING.test(block) && count > 0 && count < 15)).toEqual([])
    expect([...blocks.keys()].filter((block) => WRITING.test(block)).length).toBeGreaterThan(35)
  })
})

// While the app goes over to the core, and if it goes back to a release before that, pages of both have
// one workspace open, and a page finds the outbox a page of the other left.
describe('pages on the core and pages on the reference, on one workspace', () => {
  it('do what pages on the reference alone do, in the same order', { timeout: LONGEST }, async () => {
    const counts: Record<string, number> = {}
    const wrong: string[] = []
    for (let seed = 20_001; seed <= 20_000 + SEEDS(160) && wrong.length === 0; seed++) {
      const { steps, writers } = scheduleOf(seed, 120)
      // Now and then a page more is loaded again, with what waits in its outbox.
      const random = seeded(seed)
      const more = steps.map((step): Step => (random() < 0.08 ? [...step, { do: 'reload', r: [random(), random(), 0, 0] }] : step))
      const opened: ('core' | 'reference')[] = []
      const mixed = (): Open => {
        let page = seed
        return (deps) => {
          const which = page++ % 2 ? 'core' : 'reference'
          opened.push(which)
          return which === 'core' ? CORE(deps) : REFERENCE(deps)
        }
      }
      const found = await compared(REFERENCE, mixed(), more, writers, counts)
      for (const which of opened) counts[which] = (counts[which] ?? 0) + 1
      if (!found) continue
      const fewest = await shortest([...more], async (fewer) => (await compared(REFERENCE, mixed(), fewer, writers)) !== undefined)
      wrong.push(`seed ${seed}, ${writers} writers, ${found}\nthe shortest schedule: ${JSON.stringify(fewest)}`)
    }
    if (process.env.LOG_COUNTS) console.info(`both: ${JSON.stringify(Object.fromEntries(Object.entries(counts).sort()), null, 1)}`)
    expect(wrong.join('\n')).toBe('')
    if (process.env.LOG_SEEDS) return
    // Half of what these came to.
    const floors = { core: 500, reference: 500, load: 580, append: 980, 'problem conflict': 170, 'problem offline': 150, 'problem online': 65, saved: 130, cleared: 45 }
    expect(Object.entries(floors).filter(([what, floor]) => (counts[what] ?? 0) < floor)).toEqual([])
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
    await drained()
    if (still) continue
    // Nothing moves any more.
    if (world.goOn()) continue
    // Who missed a word hears a later one, which says how far the log is.
    const behind = world.writers.filter((writer) => writer.missed)
    if (behind.length === 0) return undefined
    for (const writer of behind) {
      writer.missed = false
      world.hear(writer, { tentative: false, head: world.head, entries: [] })
    }
    await drained()
  }
  return 'it never settles'
}

/** Plays steps on the core alone and says which law is broken, if one is. */
async function broken(steps: readonly Step[], writers: number, counts: Record<string, number> = {}, large = false): Promise<string | undefined> {
  const world = new World(CORE, writers, large)
  const count = (what: string, by = 1) => (counts[what] = (counts[what] ?? 0) + by)
  const waiting = new Map<string, Made>()
  let [made, told] = [0, 0]
  const check = (at: string): string | undefined => {
    // An entry a user made is in the log, or was when it was cleared; or it waits; or its maker was told.
    const ids = world.entries.map(({ entry }) => entry.id).filter((id) => id !== undefined)
    if (new Set(ids).size < ids.length || ids.some((id) => world.cleared.has(id))) return `${at}: an entry is in the log twice: ${ids.join(' ')}`
    const written = new Set(ids)
    for (; made < world.made.length; made++) waiting.set(world.made[made]!.id, world.made[made]!)
    const problems = world.problems.slice(told)
    told = world.problems.length
    const needless = problems.find((said) => said.needless)
    /** Taken back for its size (J197): one change for each word, unless the word says that more went. */
    const back = new Map<number, number>()
    for (const { writer, problem } of problems) if (problem === 'takenBack' || problem === 'takenBackWithMore') back.set(writer, (back.get(writer) ?? 0) + (problem === 'takenBack' ? 1 : Infinity))
    if (needless) return `${at}: writer ${needless.writer} is told of a conflict, though the log had nothing it did not know`
    for (const [id, entry] of waiting) {
      // The clear its maker asked for before is no reason: it was to be written after that.
      const by = world.cleared.get(id)
      if (by && by.writer.index === entry.writer && by.page === entry.page && by.clears <= entry.clears) return `${at}: ${id} went with a clear that was asked for before it was made`
      if (written.has(id) || by) {
        waiting.delete(id)
        count('written')
        continue
      }
      const writer = world.writers[entry.writer]!
      if (writer.outbox?.includes(`"id":"${id}"`)) continue
      waiting.delete(id)
      const reason =
        problems.find((said) => said.writer === writer.index && (said.problem === 'conflict' || said.problem === 'readOnly'))?.problem ??
        // Who clears the workspace clears what waited by then too.
        (writer.cleared > entry.clears ? 'cleared' : undefined) ??
        // Of a walk along the timeline only the end is written.
        (entry.type === 'wentTo' && [...waiting.values()].some((other) => other.writer === writer.index && other.type === 'wentTo') ? 'walked on' : undefined) ??
        // A step along the timeline to what was taken back goes without a word: nothing is lost by it.
        (back.has(writer.index) && (entry.type === 'wentTo' || entry.type === 'restored') ? 'no step any more' : undefined) ??
        ((back.get(writer.index) ?? 0) > 0 ? 'takenBack' : undefined)
      if (reason === 'takenBack') back.set(writer.index, back.get(writer.index)! - 1)
      count(`dropped: ${reason}`)
      if (reason === undefined) return `${at}: ${id} (${entry.type}) of writer ${writer.index} is lost, and nobody told`
    }
    return undefined
  }
  try {
    for (const [at, step] of steps.entries()) {
      for (const move of step) if (world.move(move)) count('moves')
      await drained()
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
    count('told directly, never kept', world.neverKept)
    return undefined
  } finally {
    free(world)
  }
}

describe('what holds whatever comes when, on the core alone', () => {
  it('writes nothing twice, loses nothing without a word nor for a conflict that is none, and in the end shows everybody the log of the server', { timeout: LONGEST }, async () => {
    const counts: Record<string, number> = {}
    const wrong: string[] = []
    for (let seed = 1; seed <= SEEDS(1900); seed++) {
      const { steps, writers } = scheduleOf(seed, 60)
      // One in five with large changes.
      const large = seed % 5 === 0
      const law = await broken(steps, writers, counts, large)
      if (!law) continue
      const fewest = await shortest(steps, async (fewer) => (await broken(fewer, writers, {}, large)) !== undefined)
      wrong.push(`seed ${seed}, ${writers} writers${large ? ', large' : ''}: ${await broken(fewest, writers, {}, large)}\n${fewest.map((step) => step.map((move) => `${move.do} ${move.r.map((r) => r.toFixed(2)).join(' ')}`).join(' + ')).join('\n')}`)
    }
    if (process.env.LOG_COUNTS) console.info(`laws: ${JSON.stringify(counts, null, 1)}`)
    expect(wrong.join('\n\n')).toBe('')
    if (process.env.LOG_SEEDS) return
    const floors = {
      written: 6800, moves: 51_000,
      'dropped: conflict': 3900, 'dropped: cleared': 670, 'dropped: readOnly': 110, 'dropped: walked on': 100, 'dropped: takenBack': 150, 'dropped: no step any more': 10,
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
    await drained()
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
  /** What was told since this was last asked, without the workspaces. */
  told(): string[] {
    return this.world.told().map((line) => line.replace(/^writer 0: /, '').replace(/^(show|opened) .*/, '$1').replace(/^append (after \d+): (.*)/, (_, after: string, sent: string) => `append ${after}: ${(JSON.parse(sent) as LogEntry[]).map(({ id }) => id).join(' ')}`).replace(/^save (.*)/, (_, kept: string) => {
      const { after, entries } = JSON.parse(kept) as { after: number; entries: LogEntry[] }
      return `save after ${after}: ${entries.map(({ id }) => id).join(' ')}`
    }))
  }
}
const added = (name: string): WorkspaceEvent => ({ type: 'objectAdded', view: 'landscape', kind: 'person', name })
const entryOf = (id: string, name: string): LogEntry => ({ id, type: 'change', at: '2026-01-01T00:00:00.000Z', event: added(name) })

// What went wrong once, in the web app and so in the core, each with the shortest schedule that
// showed it (#121): most by an answer older than what the page had learned since it asked.
describe.each([
  ['the reference', REFERENCE],
  ['the core', CORE],
])('schedules that went wrong once, in %s', (_, open) => {
  const problems = (hand: Hand) => hand.world.problems.map(({ problem }) => problem)

  it('tries again when the read that takes a refused change back fails, and then takes it back and says so', async () => {
    const hand = await new Hand(open).opened()
    hand.told()
    hand.add('Shop')
    await hand.failed('append', { status: 403 })
    await hand.failed('read')
    expect(hand.told()).toEqual(['save after 0: w0-1', 'show', 'append after 0: w0-1', 'read after 0', 'problem offline', 'wait 1000'])
    hand.add('Bank')
    let settled = false
    void hand.log.settled().then(() => (settled = true))
    await hand.over()
    expect(hand.told()).toEqual(['save after 0: w0-1 w0-2', 'show', 'append after 0: w0-1 w0-2'])
    await hand.failed('append', { status: 403 })
    await hand.answered('read')
    expect(hand.told()).toEqual(['read after 0', 'save after 0: ', 'show', 'problem online', 'problem readOnly'])
    expect(settled).toBe(true)
    expect(hand.shown).toEqual([])
  })

  it('keeps a change made while the workspace is being cleared, and writes it after that', async () => {
    const hand = await new Hand(open).opened()
    hand.told()
    void hand.log.clear()
    hand.add('Shop')
    const kept = hand.log.dispatchSaved(added('Bank'), '2026-01-01T00:00:00.000Z')
    await hand.answered('clear')
    expect(hand.shown).toEqual(['Shop', 'Bank'])
    expect(hand.told()).toEqual(['clear', 'save after 0: w0-1', 'show', 'save after 0: w0-1 w0-2', 'show', 'save after 1: w0-1 w0-2', 'show', 'append after 1: w0-1 w0-2'])
    await hand.answered('append')
    expect(await kept).toBe(true)
    expect(hand.kept).toEqual(['cleared', 'w0-1', 'w0-2'])
    expect(problems(hand)).toEqual([])
  })

  it('does not bring a cleared change back when the answer to it comes after the answer to the clear', async () => {
    const hand = await new Hand(open).opened()
    hand.add('Shop')
    hand.world.reach(hand.request('append'))
    void hand.log.clear()
    await hand.answered('clear')
    expect(hand.shown).toEqual([])
    await hand.answered('append')
    const said = await hand.stranger()
    hand.log.received(hand.world.head, said)
    expect(hand.shown).toEqual(['Stranger 3'])
    expect(hand.kept).toEqual(['cleared', 's-3'])
  })

  it('writes what waited when a clear fails', async () => {
    const hand = await new Hand(open).opened()
    hand.add('Shop')
    await hand.failed('append')
    let failed = false
    hand.log.clear().catch(() => (failed = true))
    await hand.failed('clear')
    expect(failed).toBe(true)
    expect(hand.world.writers[0]!.outbox).toContain('"id":"w0-1"')
    await hand.over()
    await hand.answered('append')
    expect(hand.kept).toEqual(['w0-1'])
    expect(hand.world.writers[0]!.outbox).toBeUndefined()
    expect(hand.shown).toEqual(['Shop'])
    expect(problems(hand)).toEqual(['offline', 'online'])
  })

  it('sends nothing when what waited behind others\' changes was cleared', async () => {
    const hand = await new Hand(open).opened()
    hand.log.tentative(0, [entryOf('o-1', 'Bank')])
    hand.add('Shop')
    await hand.rest()
    void hand.log.clear()
    await hand.answered('clear')
    expect(hand.told().slice(-2)).toEqual(['save after 1: ', 'show'])
    await hand.over()
    expect(hand.world.openRequests()).toEqual([])
    expect(hand.told()).toEqual([])
  })

  it('goes on after the change it shows when the word on that comes while it reads that very change', async () => {
    const hand = await new Hand(open).opened()
    const theirs = entryOf('o-1', 'Bank')
    hand.log.tentative(0, [theirs])
    hand.add('Shop')
    await hand.over()
    await hand.answered('read')
    hand.world.entries.push({ seq: ++hand.world.head, entry: theirs })
    await hand.answered('append')
    // Refused, and what the log holds is asked: only what is shown.
    hand.log.received(1, [{ seq: 1, entry: theirs }])
    await hand.answered('read')
    await hand.answered('append')
    expect(problems(hand)).toEqual([])
    expect(hand.shown).toEqual(['Bank', 'Shop'])
    expect(hand.kept).toEqual(['o-1', 'w0-1'])
    expect(hand.log.unwritten()).toEqual([])
  })

  it('stays with the cleared log when the whole log, asked before the clear, is answered after it', async () => {
    const hand = await new Hand(open).opened()
    hand.add('Shop')
    await hand.stranger()
    await hand.answered('append')
    await hand.answered('read')
    hand.world.reach(hand.request('read'))
    void hand.log.clear()
    await hand.answered('clear')
    await hand.answered('read')
    expect(hand.shown).toEqual([])
    expect(hand.kept).toEqual(['cleared'])
    expect(hand.world.openRequests()).toEqual([])
    expect(problems(hand)).toEqual([])
  })

  it('stays with what followed a clear when the answer to that comes after the word on it', async () => {
    const hand = await new Hand(open).opened()
    void hand.log.clear()
    hand.world.reach(hand.request('clear'))
    hand.log.received(1, [...hand.world.entries])
    hand.log.received(2, await hand.stranger())
    expect(hand.shown).toEqual(['Stranger 2'])
    await hand.answered('clear')
    expect(hand.shown).toEqual(['Stranger 2'])
    expect(hand.kept).toEqual(['cleared', 's-2'])
    expect(hand.world.openRequests()).toEqual([])
  })

  it('shows its own change once when a pull asked before it is answered after it was written', async () => {
    const hand = await new Hand(open).opened()
    void hand.log.pull()
    hand.add('Shop')
    await hand.answered('append')
    await hand.stranger()
    hand.told()
    await hand.answered('read')
    expect(hand.shown).toEqual(['Shop'])
    expect(hand.told()).toEqual(['read after 1'])
    await hand.answered('read')
    expect(hand.kept).toEqual(['w0-1', 's-2'])
    expect(hand.shown).toEqual(['Shop', 'Stranger 2'])
  })

  it('knows its own undo again when the answer to it got lost and the user went on since', async () => {
    const hand = await new Hand(open).opened()
    hand.add('Shop')
    hand.add('Bank')
    await hand.answered('append')
    await hand.answered('append')
    hand.log.goTo(1)
    hand.world.reach(hand.request('append'))
    await hand.failed('append')
    hand.log.goTo(0)
    await hand.over()
    await hand.answered('append')
    expect(hand.kept).toEqual(['w0-1', 'w0-2', 'w0-3', 'w0-4'])
    expect(problems(hand)).toEqual(['offline', 'online'])
    expect(hand.shown).toEqual([])
  })

  it('reads again when it was told that the log went on while a read was under way that then fails', async () => {
    const hand = await new Hand(open).opened()
    void hand.log.pull()
    hand.log.received(1, await hand.stranger())
    await hand.failed('read')
    await hand.answered('read')
    expect(hand.world.openRequests()).toEqual([])
    expect(hand.shown).toEqual(['Stranger 1'])
  })

  // Left as it is: only the one who said it knows that it was refused, and does not say so; one
  // that is slow and one that was refused look the same here (docs/agents/core.md).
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
