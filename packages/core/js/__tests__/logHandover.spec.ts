// The open log handed from the small core to the canvas build once that is there (#119,
// `WorkspaceLog.moveTo`): one core then has the log and draws and edits what it shows. Handing over
// loses nothing and does nothing twice, so the schedules of inputs, answers, faults and words of the
// room (logWorld.ts) are played on the reference, which knows of no such thing, and on a log that
// moves somewhere on the way, a stretch at a time between them, and that goes back where the canvas
// build breaks: at any call of it, with what the call did done or not. Whatever they do is compared
// in its order after each step, as in workspaceLog.spec.ts. Then by hand what a schedule does not say.
//
// `LOG_COUNTS=1` prints what the schedules reached, from which the floors are set; `LOG_SEEDS`
// plays so many of them, for a longer look.
import type { LogEntry, WorkspaceEvent } from '@drillgram/model'
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest'
import { WorkspaceLog as Reference } from '../../../../apps/web/src/lib/workspaceLog'
import { loadCanvasCore, loadSmallCore } from '../index'
import type { CanvasCore, CoreLogs, SmallCore } from '../index'
import { CoreBroken, WorkspaceLog } from '../workspaceLog'
import type { LogDeps, Pace, ServerEntry } from '../workspaceLog'
import { canonical } from '../canonical'
import { moduleOf } from './builds'
import { compared, drained, scheduleOf, seeded, shortest, shownOf } from './logWorld'
import type { Open } from './logWorld'

const SEEDS = (count: number) => Number(process.env.LOG_SEEDS ?? count)
const LONGEST = process.env.LOG_SEEDS ? 3_600_000 : 120_000

beforeAll(() => void vi.useFakeTimers({ toFake: ['Date'], now: Date.UTC(2026, 0, 1) }))
afterAll(() => void vi.useRealTimers())

let small: SmallCore
let canvas: CanvasCore
beforeAll(async () => {
  small = await loadSmallCore(await moduleOf('small'))
  canvas = await loadCanvasCore(await moduleOf('canvas'))
})

const REFERENCE: Open = (deps) => Reference.open(deps)

/** A core whose logs are asked through `on`; `breaks` as a trap does: its hearers are told, and it answers nothing more. */
function listened<Logs extends CoreLogs>(logs: Logs, on: (call: string, ask: () => unknown, breaks: () => never) => unknown) {
  const hearers = new Set<() => void>()
  /** The logs opened in it: they go with it when it breaks. */
  const held = new Set<number>()
  let broken = false
  const breaks = (): never => {
    broken = true
    for (const log of held) logs.free(log)
    held.clear()
    for (const hear of [...hearers]) hear()
    hearers.clear()
    throw new WebAssembly.RuntimeError('unreachable')
  }
  const through = Object.fromEntries(
    Object.entries(logs).map(([call, ask]: [string, (...given: unknown[]) => unknown]) => [
      call,
      (...given: unknown[]) => {
        if (broken) throw new Error('the core broke before')
        if (call === 'free') held.delete(given[0] as number)
        return on(
          call,
          () => {
            const said = ask(...given)
            if (call === 'open') held.add((said as { log: number }).log)
            return said
          },
          breaks,
        )
      },
    ]),
  ) as unknown as Logs
  return {
    logs: through,
    onBroken: (hear: () => void) => {
      hearers.add(hear)
      return () => void hearers.delete(hear)
    },
    hearers,
    breaks,
  }
}

type Counts = Record<string, number>

/** Has a log move somewhere on the way, a stretch now and then, and the canvas build break or not. */
class Mover {
  log?: WorkspaceLog
  private gates: (() => void)[] = []
  private begun = false
  private done?: 'moved' | 'back'
  private clock = 0
  private calls = 0
  private gives = { small: 0, canvas: 0 }
  private readonly soon: number
  private readonly quick: number
  /** At which call of the canvas build it breaks, and whether that did what it was asked; or by itself, asked for something else. */
  private readonly breaksAt: number
  private readonly acts: boolean
  private readonly byItself: boolean
  private readonly small = listened(small.logs, (call, ask) => {
    if (call === 'give') this.gives.small++
    return ask()
  })
  private readonly canvas = listened(canvas.logs, (call, ask, breaks) => {
    if (call === 'free') return ask()
    this.calls++
    if (this.calls === this.breaksAt && !this.byItself) {
      if (this.acts) ask()
      this.count(`broke ${this.phase}, in ${call}`)
      breaks()
    }
    if (call === 'give') this.gives.canvas++
    return ask()
  })
  private readonly pace: Pace = {
    pause: () => new Promise((resolve) => this.gates.push(resolve)),
    now: () => (this.clock += this.random() * 5),
    most: 8,
  }

  constructor(
    private random: () => number,
    private counts: Counts,
  ) {
    this.soon = random() * 0.4
    this.quick = 0.15 + random() * 0.85
    this.breaksAt = random() < 0.35 ? Infinity : Math.ceil(random() * [4, 12, 40][Math.floor(random() * 3)]!)
    this.acts = random() < 0.5
    this.byItself = random() < 0.25
  }

  private count(what: string, by = 1): void {
    this.counts[what] = (this.counts[what] ?? 0) + by
  }
  private get phase(): string {
    return this.done === 'moved' ? 'after' : this.gives.canvas > 0 ? 'catching up' : 'opening'
  }

  /** The log itself is given, no small task later than the reference gives its own. */
  open(deps: LogDeps): Promise<WorkspaceLog> {
    const opening = WorkspaceLog.open({ ...small, logs: this.small.logs }, { ...deps, mayMove: true })
    opening.then((log) => (this.log = log), () => {})
    return opening
  }

  /** What happens before a step, in its task: the small tasks of both run among each other. */
  step(): void {
    if (!this.log) return
    if (!this.begun && this.random() < this.soon) {
      this.begun = true
      void this.move(this.log)
    }
    if (this.random() < this.quick) for (const go of this.gates.splice(0)) go()
    if (this.byItself && this.done === 'moved' && this.breaksAt < this.calls && this.canvas.hearers.size > 0) {
      this.count('broke after, by itself')
      expect(this.canvas.breaks).toThrow('unreachable')
    }
  }

  private async move(log: WorkspaceLog): Promise<void> {
    this.count('begun')
    let tail = 0
    try {
      const moved = await log.moveTo(this.canvas, this.pace, (there) => {
        if (there === undefined) {
          expect(this.done).toBe('moved')
          this.done = 'back'
          this.count('went back')
          if (this.gives.small > tail) this.count('went back and had to catch up')
          return
        }
        expect(this.done).toBeUndefined()
        this.done = 'moved'
        tail = this.gives.small
        this.count('moved')
        this.count('inputs caught up', this.gives.canvas)
        if (this.gives.canvas > 0) this.count('moved past inputs')
        if (log.unwritten().length > 0) this.count('moved while entries waited')
        // What it shows is what this core has.
        expect(canonical(canvas.logs.state(there, log.history.cursor))).toBe(canonical(log.history.states[log.history.cursor]))
      })
      expect(moved).toBe(this.done !== undefined)
      if (!moved) this.count('let go of meanwhile')
    } catch (failure) {
      expect(failure).toBeInstanceOf(CoreBroken)
      expect(this.done).toBeUndefined()
      this.count('did not move')
    }
  }

  async end(): Promise<void> {
    this.count('inputs in the canvas build', this.gives.canvas)
    this.log?.free()
    while (this.gates.length > 0) {
      for (const go of this.gates.splice(0)) go()
      await drained()
    }
    // Nobody hears of a core any more that holds nothing of its.
    expect(this.canvas.hearers.size).toBe(0)
  }
}

/** Plays a schedule on the reference and on logs that move; the first difference. */
async function played(seed: number, steps: Parameters<typeof compared>[2], writers: number, counts: Counts = {}, reached: Counts = {}): Promise<string | undefined> {
  const random = seeded(seed * 7919)
  const movers: Mover[] = []
  const moving: Open = (deps) => {
    const mover = new Mover(seeded(Math.floor(random() * 2 ** 31)), counts)
    movers.push(mover)
    return mover.open(deps)
  }
  try {
    return await compared(REFERENCE, moving, steps, writers, reached, () => movers.forEach((mover) => mover.step()))
  } finally {
    for (const mover of movers) await mover.end()
  }
}

describe('a log that is handed over while it is worked on', () => {
  it('does what one that stays does, in the same order, whatever comes when and wherever the canvas build breaks', { timeout: LONGEST }, async () => {
    const counts: Counts = {}
    const reached: Counts = {}
    const wrong: string[] = []
    for (let seed = 1; seed <= SEEDS(400) && wrong.length === 0; seed++) {
      const { steps, writers } = scheduleOf(seed, 100)
      const found = await played(seed, steps, writers, counts, reached)
      if (!found) continue
      const fewest = await shortest(steps, async (fewer) => (await played(seed, fewer, writers)) !== undefined)
      wrong.push(`seed ${seed}, ${writers} writers, ${found}\nthe shortest schedule: ${JSON.stringify(fewest)}\n${await played(seed, fewest, writers)}`)
    }
    if (process.env.LOG_COUNTS) console.info(`handed over: ${JSON.stringify(Object.fromEntries(Object.entries({ ...counts, ...reached }).sort()), null, 1)}`)
    expect(wrong.join('\n')).toBe('')
    // Every log is let go of in both cores, wherever it was then.
    expect([small.logs.kept(), canvas.logs.kept()]).toEqual([0, 0])
    if (process.env.LOG_SEEDS) return
    expect(Object.entries(FLOORS).filter(([what, floor]) => (counts[what] ?? 0) < floor)).toEqual([])
  })
})

/** What the schedules reached at least, a little below what it was at first. */
const FLOORS = {
  begun: 850, moved: 650, 'moved past inputs': 350, 'inputs caught up': 1600, 'moved while entries waited': 200, 'inputs in the canvas build': 12_000, 'let go of meanwhile': 4,
  'did not move': 160, 'broke opening, in open': 50, 'broke opening, in fill': 45, 'broke opening, in give': 28, 'broke catching up, in give': 28,
  'went back': 300, 'went back and had to catch up': 220, 'broke after, by itself': 100, 'broke after, in give': 110, 'broke after, in opened': 25, 'broke after, in state': 8, 'broke after, in tried': 38,
}

const at = '2026-01-01T00:00:00.000Z'
const added = (name: string): WorkspaceEvent => ({ type: 'objectAdded', view: 'landscape', kind: 'person', name })
const kept = (...names: string[]): ServerEntry[] => names.map((name, i) => ({ seq: i + 1, entry: { id: `s${i + 1}`, type: 'change', at, event: added(name) } }))

/** A log on a server that takes everything, `until` then nothing, opened on the small core. */
async function opened({ entries = [] as ServerEntry[], waiting = undefined as { after: number; entries: LogEntry[] } | undefined, on = {} as Partial<LogDeps>, core = small, until = Promise.resolve() } = {}) {
  const server = [...entries]
  let ids = 0
  const log = await WorkspaceLog.open(core, {
    server: {
      read: async (after) => ({ head: server.length, entries: server.filter(({ seq }) => seq > after) }),
      append: async (after, sent) => {
        await until
        if (after !== server.length) return { ok: false, head: server.length }
        for (const entry of sent) server.push({ seq: server.length + 1, entry })
        return { ok: true, head: server.length }
      },
      clear: async () => ({ head: server.length }),
    },
    outbox: { load: () => waiting, save: () => {} },
    onHistory: () => {},
    onProblem: () => {},
    newId: () => `w${++ids}`,
    wait: () => new Promise(() => {}),
    mayMove: true,
    ...on,
  })
  return { log, server, names: () => log.history.states[log.history.cursor]!.model.objects.map(({ name }) => name) }
}
/** Goes on at once, a stretch for each entry and input. */
const AT_ONCE = (): Pace => {
  let clock = 0
  return { pause: async () => {}, now: () => (clock += 10), most: 5 }
}

describe('a log and the core it moves to', () => {
  it('stays where it is, as if nothing had been, where the canvas build takes nothing', async () => {
    const { log, server, names } = await opened({ entries: kept('Ann', 'Ben') })
    const { history } = log
    const core = listened(canvas.logs, (_, __, breaks) => breaks())
    const there = vi.fn()
    await expect(log.moveTo(core, AT_ONCE(), there)).rejects.toThrow(CoreBroken)
    expect(log.history).toBe(history)
    log.dispatch(added('Cem'), at)
    await log.settled()
    expect([names(), server.length]).toEqual([['Ann', 'Ben', 'Cem'], 3])
    expect(there).not.toHaveBeenCalled()
    // It does not try again: a log opened later does.
    expect(await log.moveTo(canvas, AT_ONCE(), there)).toBe(false)
    log.free()
  })

  it('takes what waited in the outbox along, whatever came after that was written, and the answer still on its way', async () => {
    const people = kept(...Array.from({ length: 60 }, (_, i) => `P${i + 1}`))
    const mine: LogEntry = { id: 'mine', type: 'change', at, event: added('Mine') }
    // Nobody wrote since; others did, a little and much; and of what waited all but the last arrived.
    const outboxes = [
      ...[60, 59, 45, 20, 19, 5, 0].map((after) => ({ after, entries: [mine], conflict: after < 60 })),
      ...[45, 20, 5].map((after) => ({ after, entries: [...people.slice(after).map(({ entry }) => entry), mine], conflict: false })),
    ]
    for (const { conflict, ...waiting } of outboxes) {
      const what = `after ${waiting.after}, ${waiting.entries.length} waiting`
      const problems: string[] = []
      let answer: () => void = () => {}
      const { log, server, names } = await opened({ entries: people, waiting, until: new Promise((resolve) => (answer = resolve)), on: { onProblem: (problem) => void problems.push(problem) } })
      let place = -1
      expect(await log.moveTo(canvas, AT_ONCE(), (there) => (place = there!)), what).toBe(true)
      log.dispatch(added('After'), at)
      answer()
      await log.settled()
      expect(problems, what).toEqual(conflict ? ['conflict'] : [])
      expect(names().slice(60), what).toEqual(conflict ? ['After'] : ['Mine', 'After'])
      expect(server.slice(60).map(({ entry }) => entry.type === 'change' && entry.event), what).toEqual([...(conflict ? [] : [added('Mine')]), added('After')])
      expect(canvas.logs.state(place, log.history.log.length), what).toEqual(log.history.states.at(-1))
      log.free()
    }
  })

  it('leaves nothing in a canvas build that goes on but does not take it', async () => {
    const { log, names } = await opened({ entries: kept('Ann', 'Ben') })
    const refusing = { ...canvas, logs: { ...canvas.logs, fill: () => ({ unported: 'why' }) } }
    await expect(log.moveTo(refusing, AT_ONCE(), () => {})).rejects.toThrow(/why/)
    expect(canvas.logs.kept()).toBe(0)
    log.dispatch(added('Cem'), at)
    expect(names()).toEqual(['Ann', 'Ben', 'Cem'])
    log.free()
  })

  // As after "Start over": what comes next is numbered on from there.
  it('knows there how far the log of the server is that holds nothing any more', async () => {
    const written: number[] = []
    const append = async (after: number, sent: LogEntry[]) => (written.push(after), { ok: true, head: after + sent.length })
    const { log } = await opened({ on: { server: { read: async () => ({ head: 5, entries: [] }), append, clear: async () => ({ head: 5 }) } } })
    expect(await log.moveTo(canvas, AT_ONCE(), () => {})).toBe(true)
    log.dispatch(added('Ann'), at)
    await log.settled()
    expect(written).toEqual([5])
    log.free()
  })

  // The first entry may be a whole workspace: a stretch as long as any.
  it('begins there no sooner than the page is quiet', async () => {
    const { log } = await opened({ entries: kept('Ann') })
    const fill = vi.spyOn(canvas.logs, 'fill')
    let quiet = () => {}
    const moving = log.moveTo(canvas, { ...AT_ONCE(), pause: () => new Promise((resolve) => (quiet = resolve)) }, () => {})
    await drained()
    expect(fill).not.toHaveBeenCalled()
    quiet()
    expect(await moving).toBe(true)
    expect(fill).toHaveBeenCalledOnce()
    fill.mockRestore()
    log.free()
  })

  it('has it all from then on in the small core too, once the page is quiet', async () => {
    const { log, names } = await opened({ entries: kept('Ann') })
    const quiet: (() => void)[] = []
    const pace: Pace = { ...AT_ONCE(), pause: () => new Promise((resolve) => quiet.push(resolve)) }
    const moving = log.moveTo(canvas, pace, () => {})
    for (let turns = 0; turns < 20; turns++) {
      for (const go of quiet.splice(0)) go()
      await drained()
    }
    expect(await moving).toBe(true)
    const give = vi.spyOn(small.logs, 'give')
    for (const name of ['Ben', 'Cem']) log.dispatch(added(name), at)
    await log.settled()
    expect(names()).toEqual(['Ann', 'Ben', 'Cem'])
    // Not in the way of the change.
    expect(give).not.toHaveBeenCalled()
    for (let turns = 0; turns < 20; turns++) {
      for (const go of quiet.splice(0)) go()
      await drained()
    }
    expect(give.mock.calls.map(([, input]) => (input as { event?: { name: string } }).event?.name).filter(Boolean)).toEqual(['Ben', 'Cem'])
    give.mockRestore()
    log.free()
    expect([small.logs.kept(), canvas.logs.kept()]).toEqual([0, 0])
  })

  it('is over, said once, where both cores broke', async () => {
    const onBroken = vi.fn()
    let breaking = false
    const [first, second] = [small.logs, canvas.logs].map((logs) => listened(logs, (_, ask, breaks) => (breaking ? breaks() : ask())))
    const { log, server } = await opened({ core: { ...small, logs: first!.logs }, on: { onBroken } })
    expect(await log.moveTo(second as never, AT_ONCE(), () => {})).toBe(true)
    breaking = true
    log.dispatch(added('Ann'), at)
    log.dispatch(added('Ben'), at)
    expect(onBroken).toHaveBeenCalledOnce()
    expect(server).toEqual([])
    expect(await log.dispatchSaved(added('Cem'), at)).toBe(false)
  })

  it('goes on in the canvas build where the small core broke that came after it', async () => {
    let breaking = false
    const first = listened(small.logs, (_, ask, breaks) => (breaking ? breaks() : ask()))
    const onBroken = vi.fn()
    const { log, names } = await opened({ core: { ...small, logs: first.logs }, on: { onBroken } })
    expect(await log.moveTo(canvas, AT_ONCE(), () => {})).toBe(true)
    breaking = true
    for (const name of ['Ann', 'Ben']) {
      log.dispatch(added(name), at)
      await log.settled()
      await drained()
    }
    expect(names()).toEqual(['Ann', 'Ben'])
    expect(onBroken).not.toHaveBeenCalled()
    log.free()
  })

  it('that was not told that it may move keeps nothing for it', async () => {
    const { log } = await opened({ on: { mayMove: false } })
    log.dispatch(added('Ann'), at)
    expect((log as unknown as { inputs: string[] }).inputs).toEqual([])
    expect(await log.moveTo(canvas, AT_ONCE(), () => {})).toBe(false)
    log.free()
  })

  it('moves once, and is let go of in both cores', async () => {
    const { log } = await opened()
    expect(await log.moveTo(canvas, AT_ONCE(), () => {})).toBe(true)
    // It has moved: there is nothing left to open another core with.
    expect(await log.moveTo(canvas, AT_ONCE(), () => {})).toBe(false)
    expect([small.logs.kept(), canvas.logs.kept()]).toEqual([1, 1])
    log.free()
    expect([small.logs.kept(), canvas.logs.kept()]).toEqual([0, 0])
  })

  it('shows after it a state nobody had asked for, and the words of a change', async () => {
    const { log } = await opened({ entries: kept('Ann', 'Ben', 'Cem') })
    const before = shownOf(log.history)
    expect(await log.moveTo(canvas, AT_ONCE(), () => {})).toBe(true)
    expect(shownOf(log.history)).toBe(before)
    expect(log.history.states[1]!.model.objects.map(({ name }) => name)).toEqual(['Ann'])
    expect(log.words(0, 3).map(({ says }) => says)).toEqual(['Added person "Ann"', 'Added person "Ben"', 'Added person "Cem"'])
    log.free()
  })
})
