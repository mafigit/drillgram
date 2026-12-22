// What the log in the core shows (#120): each history comes as what changed since the one shown
// before, and js/workspaceLog.ts makes it whole again. Here the changes are the corpus's, on the
// corpus's workspaces, so that every part of a workspace changes, and the log grows past the most
// a history keeps; whole histories are compared with the reference's, the order of records too.
// And what the class on top adds of its own: states asked for later, inputs from its callbacks,
// a log the core cannot apply.
import { readFile } from 'node:fs/promises'
import type { History, LogEntry, WorkspaceEvent } from '@drillgram/model'
import { beforeAll, describe, expect, it } from 'vitest'
import { WorkspaceLog as Reference } from '../../../../apps/web/src/lib/workspaceLog'
import { loadCore } from '../index'
import type { Core } from '../index'
import { WorkspaceLog } from '../workspaceLog'
import type { LogDeps, ServerEntry } from '../workspaceLog'
import { chains } from './corpus'
import { drained, seeded, shownOf, wholeOf } from './logWorld'
import type { AnyLog, Open } from './logWorld'

let core: Core
beforeAll(async () => {
  core = await loadCore(await readFile(new URL('../../pkg/drillgram_core.wasm', import.meta.url)))
})
const REFERENCE: Open = (deps) => Reference.open(deps)
const CORE: Open = (deps) => WorkspaceLog.open(core, deps)

/** A log on a server that takes everything at once. */
async function page(open: Open, entries: LogEntry[] = [], more: Partial<LogDeps> = {}) {
  const kept: ServerEntry[] = entries.map((entry, i) => ({ seq: i + 1, entry }))
  const outbox: string[] = []
  const shown: History[] = []
  const problems: string[] = []
  let ids = 0
  const log = await open({
    server: {
      read: async (after) => ({ head: kept.length, entries: kept.slice(after) }),
      append: async (after, batch) => {
        expect(after).toBe(kept.length)
        for (const entry of batch) kept.push({ seq: kept.length + 1, entry })
        return { ok: true, head: kept.length }
      },
      clear: async () => ({ head: kept.length }),
    },
    outbox: { load: () => undefined, save: (_, waiting) => void outbox.push(JSON.stringify(waiting)) },
    onHistory: (history) => void shown.push(history),
    onProblem: (problem) => void problems.push(problem),
    newId: () => `e${++ids}`,
    wait: () => new Promise(() => {}),
    ...more,
  })
  return { log, kept, shown, outbox, problems }
}
const change = (id: string, event: WorkspaceEvent): LogEntry => ({ id, type: 'change', at: '2026-01-01T00:00:00.000Z', event })
const added = (name: string): WorkspaceEvent => ({ type: 'objectAdded', view: 'landscape', kind: 'person', name })
const AT = '2026-01-01T00:00:00.000Z'

/** What an input comes to: done, or thrown; the core also says when it does not take a change yet. */
function done(act: () => void): 'done' | 'refused' | 'not ported' {
  try {
    act()
    return 'done'
  } catch (failure) {
    return String(failure).includes('does not take the change yet') ? 'not ported' : 'refused'
  }
}

describe('what the log in the core shows', () => {
  it("shows every change of the corpus as the reference does, on the corpus's workspaces", { timeout: 120_000 }, async () => {
    // A third of them, and the few with files of SysML: all take half a minute, with `LOG_CHAINS=1`.
    const every = Number(process.env.LOG_CHAINS ?? 3)
    const all = chains().filter((chain, at) => at % every === 0 || JSON.stringify(chain).includes('sysmlSources'))
    expect(all.length, 'the corpus: pnpm corpus:record').toBeGreaterThan(100)
    const random = seeded(120)
    const counts = { chains: 0, shown: 0, refused: 0, notPorted: 0, moved: 0, others: 0 }
    const fields = new Set<string>()
    for (const [at, { file, base, events }] of all.entries()) {
      const brought = change('b', { type: 'workspaceBrought', workspace: base })
      const theirs = await page(REFERENCE, [brought])
      const ours = await page(CORE, [brought])
      const where = `${file}, chain ${at}`
      expect(wholeOf(ours.log.history), where).toBe(wholeOf(theirs.log.history))
      counts.chains++
      for (const event of events) {
        const roll = random()
        const both = (act: (log: AnyLog) => void) => {
          const said = done(() => act(ours.log))
          // What the core does not take yet changes nothing, here as there.
          if (said === 'not ported') return void counts.notPorted++
          expect(said, where).toBe(done(() => act(theirs.log)))
          if (said === 'refused') counts.refused++
        }
        if (roll < 0.12) {
          const place = Math.floor(random() * (theirs.log.history.log.length + 1))
          both((log) => log.goTo(place))
          counts.moved++
        }
        // Mostly this browser's own; now and then another's, told directly.
        if (roll > 0.94) {
          const said = change(`o${counts.others}`, event)
          both((log) => log.tentative(theirs.kept.length, [said]))
          both((log) => log.received(theirs.kept.length + 1, [{ seq: theirs.kept.length + 1, entry: said }]))
          for (const one of [theirs, ours]) one.kept.push({ seq: one.kept.length + 1, entry: said })
          counts.others++
        } else both((log) => log.dispatch(event, AT))
        const [was, is] = [shownOf(theirs.log.history), shownOf(ours.log.history)]
        if (was !== is) expect(is, `${where}, ${JSON.stringify(event).slice(0, 200)}`).toBe(was)
        for (const field of Object.keys(theirs.log.history.states[theirs.log.history.cursor]!)) fields.add(field)
        counts.shown++
        await drained()
      }
      expect(wholeOf(ours.log.history), where).toBe(wholeOf(theirs.log.history))
      expect(ours.shown.length, where).toBe(theirs.shown.length)
      ;(ours.log as WorkspaceLog).free()
    }
    if (process.env.LOG_COUNTS) console.info(`shown: ${JSON.stringify({ ...counts, fields: [...fields].sort() })}`)
    // Every field a workspace has was there, and every kind of input came often; no change of the corpus is left out.
    expect([...fields].sort()).toEqual(['decisions', 'hints', 'iconSets', 'interactions', 'key', 'lastDecision', 'model', 'sysmlSources', 'tags', 'views'])
    expect(counts.notPorted).toBe(0)
    expect(counts.chains).toBeGreaterThan(680)
    expect(counts.shown).toBeGreaterThan(6500)
    expect(counts.moved).toBeGreaterThan(700)
    expect(counts.others).toBeGreaterThan(350)
  })

  it('shows a log longer than a history keeps as the reference does, whoever writes', { timeout: 60_000 }, async () => {
    const random = seeded(7)
    const entries = Array.from({ length: 990 }, (_, i) => change(`s${i}`, added(`Box ${i % 40}`)))
    const [theirs, ours] = [await page(REFERENCE, entries), await page(CORE, entries)]
    let words = 0
    for (let i = 0; i < 60; i++) {
      const roll = random()
      const { objects, connections } = theirs.log.history.states[theirs.log.history.cursor]!.model
      const last = objects.at(-1)!.id
      const next = (log: AnyLog): void => {
        if (roll < 0.3) log.dispatch(added(`New ${i}`), AT)
        else if (roll < 0.45) log.dispatch({ type: 'connected', view: 'landscape', from: objects[0]!.id, to: last }, AT)
        // A label right after the line was drawn joins its change: the log grows by none.
        else if (roll < 0.6 && connections.length > 0) log.dispatch({ type: 'connectionLabelled', connection: connections.at(-1)!.id, label: `Label ${i}` }, AT)
        else if (roll < 0.7) log.goTo(log.history.log.length - 1 - (i % 3))
        else {
          const entry = change(`o${i}`, { type: 'objectRenamed', object: last, name: `Theirs ${i}` })
          const seq = theirs.kept.length + 1
          log.received(seq, [{ seq, entry }])
          words++
        }
      }
      const before = theirs.kept.length
      next(theirs.log)
      next(ours.log)
      if (roll >= 0.7) for (const one of [theirs, ours]) one.kept.push({ seq: before + 1, entry: change(`o${i}`, { type: 'objectRenamed', object: last, name: `Theirs ${i}` }) })
      await drained()
      expect(shownOf(ours.log.history) === shownOf(theirs.log.history), `step ${i}`).toBe(true)
      expect(ours.kept).toEqual(theirs.kept)
    }
    expect(theirs.log.history.log.length).toBe(1000)
    expect(theirs.log.history.base.model.objects.length).toBeGreaterThan(0)
    expect(words).toBeGreaterThan(10)
    expect(wholeOf(ours.log.history) === wholeOf(theirs.log.history)).toBe(true)
  })

  it('shows it when nothing but the order of a record changed: a card taken off a view and put back where it was', async () => {
    const orders: [string, unknown][][][] = []
    const view = 'view-1'
    const events: WorkspaceEvent[] = [
      added('Shop'),
      added('Bank'),
      { type: 'viewAdded', view: 'landscape', name: 'Copy', copy: true },
      { type: 'cardsRemoved', view, objects: ['Shop'] },
      { type: 'objectPlaced', view, object: 'Shop', at: { x: 40, y: 40 } },
    ]
    for (const open of [REFERENCE, CORE]) {
      // A page that never showed the state it goes to: one that did still has it.
      const { log } = await page(open, events.map((event, i) => change(`e${i}`, event)))
      const order = () => Object.entries(log.history.states[log.history.cursor]!.views.at(-1)!.positions)
      const put = order()
      log.goTo(3)
      orders.push([put, order()])
    }
    const [put, back] = orders[0]!
    expect(back!.map(([id]) => id)).toEqual(['Shop', 'Bank'])
    expect(put).toEqual([...back!].reverse())
    expect(orders[1]).toEqual(orders[0])
  })

  it('gives a state again as the same object, and asks the core for one never shown only when it is asked for', async () => {
    const { log } = await page(CORE, [change('a', added('Shop')), change('b', added('Bank'))])
    let asked = 0
    const logs = core.logs
    const { state } = logs
    logs.state = (...of) => (asked++, state(...of))
    try {
      log.dispatch(added('Mail'), AT)
      const { states, base, cursor } = log.history
      expect(asked).toBe(1)
      expect(base).toBe(states[0])
      expect(states[1]!.model.objects.map(({ name }) => name)).toEqual(['Shop'])
      expect(states[1]).toBe(states[1])
      expect(asked).toBe(2)
      expect(states[cursor]).toBe(states[3])
      expect(states).toHaveLength(4)
      expect(states[4]).toBeUndefined()
      expect([...states].map(({ model }) => model.objects.length)).toEqual([0, 1, 2, 3])
      // What did not change is the same object from one history to the next.
      const shop = states[3]!.model.objects[0]
      log.dispatch({ type: 'objectRenamed', object: 'Bank', name: 'Post' }, AT)
      expect(log.history.states[4]!.model.objects[0]).toBe(shop)
      expect(log.history.states[1]).toBe(states[1])
      expect(states[3]!.model.objects.map(({ name }) => name)).toEqual(['Shop', 'Bank', 'Mail'])
    } finally {
      logs.state = state
    }
  })

  it('says so when a state is asked of an older history that never gave it and the core no longer has it', async () => {
    const { log } = await page(CORE, [change('a', added('Shop')), change('b', added('Bank'))])
    const old = log.history
    log.goTo(0)
    log.dispatch(added('Mail'), AT)
    expect(old.states[2]!.model.objects).toHaveLength(2)
    expect(() => old.states[1]).toThrow('an older history')
    expect(log.history.states[1]!.model.objects.map(({ name }) => name)).toEqual(['Mail'])
  })
})

describe('the class on top of the log in the core', () => {
  it('takes an input from a callback after what was to be done before it, and loses none', async () => {
    let log: AnyLog | undefined
    const told: string[] = []
    const opened = await page(CORE, [], {
      onHistory: (history) => {
        const names = history.states[history.cursor]!.model.objects.map(({ name }) => name)
        told.push(`shown ${names.join(' ')}`)
        if (names.length < 3) log!.dispatch(added(`More ${names.length}`), AT)
        told.push(`back ${names.length}`)
      },
    })
    log = opened.log
    log.dispatch(added('Shop'), AT)
    expect(told).toEqual(['shown Shop', 'back 1', 'shown Shop More 1', 'back 2', 'shown Shop More 1 More 2', 'back 3'])
    await log.settled()
    expect(opened.kept.map(({ entry }) => ('id' in entry ? entry.id : ''))).toEqual(['e1', 'e2', 'e3'])
    expect(JSON.parse(opened.outbox.at(-1)!)).toEqual([])
  })

  it('does all it has to when a callback throws, and throws that on', async () => {
    const { log, kept } = await page(CORE, [], {
      onHistory: () => {
        throw new Error('the page is broken')
      },
    })
    expect(() => log.dispatch(added('Shop'), AT)).toThrow('the page is broken')
    expect(log.unwritten()).toHaveLength(1)
    await log.settled()
    expect(kept).toHaveLength(1)
  })

  it('tells a tool whether its change was refused, and goes on', async () => {
    const { log } = await page(CORE)
    const wrong = { type: 'objectAdded', view: 'landscape', kind: 'person', name: 5 } as unknown as WorkspaceEvent
    expect(() => void log.dispatchSaved(wrong, AT)).toThrow('cannot be applied')
    expect(log.history.log).toEqual([])
    expect(await log.dispatchSaved(added('Shop'), AT)).toBe(true)
  })

  it('lets go of the log in the core, and takes nothing that comes after', async () => {
    const before = core.logs.kept()
    const { log, shown } = await page(CORE)
    expect(core.logs.kept()).toBe(before + 1)
    log.dispatch(added('Shop'), AT)
    ;(log as WorkspaceLog).free()
    expect(core.logs.kept()).toBe(before)
    await drained()
    log.dispatch(added('Bank'), AT)
    expect(shown).toHaveLength(1)
  })
})

// An entry of the log that the reducer applies and the core does not yet: a record's key named as
// one every object of JavaScript has. A newer version may write what an older core does not know.
const strange = change('x', { type: 'keyMeaningSet', entry: 'toString', meaning: 'x' } as unknown as WorkspaceEvent)

describe('a log that the core cannot apply', () => {
  it('is not opened', async () => {
    const { log } = await page(REFERENCE, [strange])
    expect(log.history.log).toHaveLength(1)
    await expect(page(CORE, [strange])).rejects.toThrow('the log cannot be opened')
  })

  it('stops the log when it comes later: nothing is taken or written any more, and what waits stays', async () => {
    const why: string[] = []
    const { log, kept, outbox, shown } = await page(CORE, [], { onUnported: (reason) => void why.push(reason) })
    log.received(1, [{ seq: 1, entry: strange }])
    expect(why).toHaveLength(1)
    expect(await log.dispatchSaved(added('Shop'), AT)).toBe(false)
    log.dispatch(added('Bank'), AT)
    await drained()
    expect(kept).toEqual([])
    expect((JSON.parse(outbox.at(-1)!) as LogEntry[]).map(({ id }) => id)).toEqual(['e2'])
    expect(shown.at(-1)!.states[1]!.model.objects.map(({ name }) => name)).toEqual(['Bank'])
    await log.settled()
    await log.pull()
    expect(why).toHaveLength(1)
  })

  it('throws where nobody asked to be told', async () => {
    const { log } = await page(CORE)
    expect(() => log.received(1, [{ seq: 1, entry: strange }])).toThrow('cannot apply')
  })

  it('refuses a change of this browser that the core does not take yet, and nothing else', async () => {
    const { log, kept } = await page(CORE)
    const event = (strange as { event: WorkspaceEvent }).event
    expect(() => log.dispatch(event, AT)).toThrow('does not take the change yet')
    expect(await log.dispatchSaved(added('Shop'), AT)).toBe(true)
    expect(kept).toHaveLength(1)
  })
})
