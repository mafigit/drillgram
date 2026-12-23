// What the log in the core shows (#120): each history comes as what changed since the one shown
// before, and js/workspaceLog.ts makes it whole again. Here the changes are the corpus's, on the
// corpus's workspaces, so that every part of a workspace changes, and the log grows past the most
// a history keeps; whole histories are compared with the reference's, the order of records too.
// And what the class on top adds of its own: states asked for later, inputs from its callbacks,
// a log the core cannot apply.
import { setFlagsFromString } from 'node:v8'
import { runInNewContext } from 'node:vm'
import type { History, LogEntry, Workspace, WorkspaceEvent } from '@drillgram/model'
import { beforeAll, describe, expect, it, vi } from 'vitest'
import { WorkspaceLog as Reference } from '../../../../apps/web/src/lib/workspaceLog'
import { canonical } from '../canonical'
import type { SmallCore } from '../index'
import { loadBuild } from './builds'
import { ChangeRefused, CoreBroken, LogUnreadable, WorkspaceLog } from '../workspaceLog'
import type { LogDeps, ServerEntry } from '../workspaceLog'
import { chains } from './corpus'
import { among, drawnFor } from './byName'
import { drained, seeded, shownOf, wholeOf } from './logWorld'
import type { AnyLog, Open } from './logWorld'

let core: SmallCore
beforeAll(async () => {
  core = await loadBuild()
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

const workspaceOf = (history: History) => history.states[history.cursor]!

/** What a part of a list is called in it: a box by its id, a decision by its number, a set of icons by its prefix; else by its place. */
function called(part: unknown, at: number): string {
  const { id, number, prefix } = (part ?? {}) as { id?: unknown; number?: unknown; prefix?: unknown }
  return String(id ?? number ?? prefix ?? at)
}

/** The first part of a workspace that says what it said in the one before and is another object all the same. */
function madeAnew(was: unknown, now: unknown, counts: { same: number }, path = 'workspace'): string | undefined {
  if (typeof now !== 'object' || now === null || typeof was !== 'object' || was === null) return undefined
  if (was === now) return void counts.same++
  // A workspace after a change is another one, whatever is in it: that is how the app sees that there was a change.
  if (path !== 'workspace' && JSON.stringify(was) === JSON.stringify(now)) return path
  const before = new Map(Array.isArray(was) ? was.map((part, at) => [called(part, at), part]) : Object.entries(was))
  const parts = Array.isArray(now) ? now.map((part, at) => [called(part, at), part] as const) : Object.entries(now)
  for (const [key, part] of parts) {
    const found = madeAnew(before.get(key), part, counts, `${path}.${key}`)
    if (found) return found
  }
  return undefined
}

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
  // Half a minute on a quiet machine, 80 s of its two minutes on a busy one (#119), and more with
  // every case of the corpus.
  it("shows every change of the corpus as the reference does, on the corpus's workspaces", { timeout: 600_000 }, async () => {
    // Half of them, and the few with files of SysML; all of them with `LOG_CHAINS=1`.
    const share = Number(process.env.LOG_CHAINS ?? 1 / 2)
    const all = chains().filter((chain) => among(chain.name, share) || JSON.stringify(chain).includes('sysmlSources'))
    expect(all.length, 'the corpus: pnpm corpus:record').toBeGreaterThan(100)
    const counts = { chains: 0, shown: 0, refused: 0, notPorted: 0, moved: 0, others: 0, words: 0, tried: 0, untouched: 0, opened: 0, asIs: 0, down: 0 }
    const fields = new Set<string>()
    const kept = { same: 0 }
    for (const [at, { file, name, base, events }] of all.entries()) {
      const random = drawnFor(`shown ${name}`)
      const brought = change('b', { type: 'workspaceBrought', workspace: base })
      const theirs = await page(REFERENCE, [brought])
      const ours = await page(CORE, [brought])
      const where = `${file}, chain ${at}`
      expect(wholeOf(ours.log.history), where).toBe(wholeOf(theirs.log.history))
      // The states asked for or shown so far: each comes back as the object it is.
      const made = new Set<Workspace>(ours.log.history.states)
      counts.chains++
      for (const event of events) {
        const roll = random()
        let before = workspaceOf(ours.log.history)
        const seen = ours.shown.length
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
        // Tried before it is made, on its own view: what it would do, and its words. Neither is heard of it.
        const on = 'view' in event && typeof event.view === 'string' ? event.view : 'landscape'
        const asked = [ours, theirs].map(({ log, shown, outbox }) => {
          const [history, heard, saved] = [log.history, shown.length, outbox.length]
          const answer = { tried: undefined as unknown, says: undefined as unknown }
          const said = [done(() => (answer.tried = log.tried(event, on))), done(() => (answer.says = log.wouldSay(event)))]
          expect([log.history === history, shown.length, outbox.length], where).toEqual([true, heard, saved])
          return canonical([said, answer])
        })
        expect(asked[0], `${where}, ${JSON.stringify(event).slice(0, 200)}: tried`).toBe(asked[1])
        if (asked[0]!.includes('"changed":true')) counts.tried++
        else if (asked[0]!.includes('"changed":false')) counts.untouched++
        // A view opened as the editor shows it: this one, one inside a box, one that is not there. Nothing
        // is made of it, and what opening leaves as it is, is the object it was, the workspace too.
        const now = workspaceOf(theirs.log.history)
        const inside = now.model.objects[Math.floor(random() * now.model.objects.length)]
        const other = random() < 0.1 ? 'nowhere' : random() < 0.5 && inside ? `inside-${inside.id}` : now.views[Math.floor(random() * now.views.length)]!.id
        for (const views of [[on], [other], [on, other]]) {
          const [is, was] = [ours, theirs].map(({ log, shown }) => {
            const [history, heard] = [log.history, shown.length]
            const opened = log.opened(...views)
            expect([log.history === history, shown.length], where).toEqual([true, heard])
            return { stored: workspaceOf(history), opened }
          }) as [{ stored: Workspace; opened: Workspace }, { stored: Workspace; opened: Workspace }]
          const text = canonical(was.opened)
          if (canonical(is.opened) !== text) expect(canonical(is.opened), `${where}: ${views.join(', then ')} opened`).toBe(text)
          expect(is.opened === is.stored, `${where}: ${views.join(', then ')} opened, as it was`).toBe(was.opened === was.stored)
          const odd = madeAnew(is.stored, is.opened, kept)
          if (odd) expect.fail(`${where}: ${views.join(', then ')} opened: ${odd} is another object`)
          counts[is.opened === is.stored ? 'asIs' : 'opened']++
          if (is.opened.views.length > is.stored.views.length + 1) counts.down++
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
        // What a change leaves as it was is the same object after it, whatever part of a workspace it is.
        for (const history of ours.shown.slice(seen)) {
          const now = workspaceOf(history)
          const anew = made.has(now) ? undefined : madeAnew(before, now, kept)
          made.add(now)
          if (anew) expect(anew, `${where}, ${JSON.stringify(event).slice(0, 200)}: made anew`).toBeUndefined()
          before = now
        }
        counts.shown++
        // The words of a stretch: of the last change, of some that were asked for before and some not, or of all.
        const long = theirs.log.history.log.length
        const [from, to] = random() < 0.5 ? [long - 1, long] : [Math.floor(random() * long), Math.floor(random() * (long + 3))]
        expect(ours.log.words(from, to), where).toEqual(theirs.log.words(from, to))
        counts.words += Math.max(0, Math.min(to, long) - from)
        await drained()
      }
      expect(ours.log.words(0, Infinity), where).toEqual(theirs.log.words(0, Infinity))
      expect(wholeOf(ours.log.history), where).toBe(wholeOf(theirs.log.history))
      expect(ours.shown.length, where).toBe(theirs.shown.length)
      ;(ours.log as WorkspaceLog).free()
    }
    if (process.env.LOG_COUNTS) console.info(`shown: ${JSON.stringify({ ...counts, ...kept, fields: [...fields].sort() })}`)
    // Every field a workspace has was there, and every kind of input came often; no change of the corpus is left out.
    expect([...fields].sort()).toEqual(['decisions', 'hints', 'iconSets', 'interactions', 'key', 'lastDecision', 'model', 'sysmlSources', 'tags', 'views'])
    expect(counts.notPorted).toBe(0)
    expect(counts.chains).toBeGreaterThan(680)
    expect(counts.shown).toBeGreaterThan(6500)
    expect(counts.moved).toBeGreaterThan(700)
    expect(counts.others).toBeGreaterThan(350)
    expect(kept.same).toBeGreaterThan(300_000)
    expect(counts.words).toBeGreaterThan(6_000)
    expect(counts.tried).toBeGreaterThan(3_000)
    expect(counts.untouched).toBeGreaterThan(200)
    expect(counts.opened).toBeGreaterThan(2_000)
    expect(counts.asIs).toBeGreaterThan(2_000)
    expect(counts.down).toBeGreaterThan(20)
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

  it('asks the core for the words of the changes they are asked of, once, and for no state', async () => {
    const names = Array.from({ length: 40 }, (_, i) => `Box ${i}`)
    const { log } = await page(CORE, names.map((name, i) => change(`c${i}`, added(name))))
    const asked: string[] = []
    const logs = core.logs
    const { state, words } = logs
    logs.state = (...of) => (asked.push('a state'), state(...of))
    logs.words = (of, from, to) => (asked.push(`${from} to ${to}`), words(of, from, to))
    const says = (from: number, to: number) => log.words(from, to).map((said) => said.says)
    const news = () => asked.splice(0)
    const all = names.map((name) => `Added person "${name}"`)
    try {
      // What an undo says, right after a reload.
      expect(says(39, 40)).toEqual([all[39]])
      log.goTo(39)
      expect(news()).toEqual(['39 to 40'])
      // An agent reads some, then the history is opened, and stays open while the log goes on.
      expect(says(10, 15)).toEqual(all.slice(10, 15))
      expect(says(12, 18)).toEqual(all.slice(12, 18))
      expect(news()).toEqual(['10 to 15', '15 to 18'])
      expect(says(0, 40)).toEqual(all)
      expect(news()).toEqual(['0 to 39'])
      expect(says(0, 40)).toEqual(all)
      log.goTo(40)
      expect(says(0, 40)).toEqual(all)
      expect(news()).toEqual([])
      log.dispatch({ type: 'connected', view: 'landscape', from: 'Box0', to: 'Box1' }, AT)
      expect(says(0, 41)).toEqual([...all, 'Connected "Box 0" to "Box 1"'])
      expect(news()).toEqual(['40 to 41'])
      // The label typed right after joins the change: its words are others.
      log.dispatch({ type: 'connectionLabelled', connection: log.history.states[41]!.model.connections[0]!.id, label: 'Uses' }, AT)
      expect(log.history.log).toHaveLength(41)
      expect(says(0, 41)).toEqual([...all, 'Connected "Box 0" to "Box 1": Uses'])
      expect(news()).toEqual(['40 to 41'])
      // A change after an undo takes the place of what came after.
      log.goTo(20)
      log.dispatch({ type: 'objectsRemoved', objects: ['Box3'] }, AT)
      expect(log.words(19, 30)).toEqual([{ says: all[19] }, { says: 'Deleted "Box 3"', deleted: 'Deleted "Box 3"' }])
      expect(news()).toEqual(['20 to 21'])
      expect([log.words(21, 30), log.words(30, 40), log.words(5, 5), log.words(8, 5)]).toEqual([[], [], [], []])
      expect(news()).toEqual([])
    } finally {
      Object.assign(logs, { state, words })
    }
  })

  it('has words for a change the core has none for', async () => {
    const { log } = await page(CORE, [change('a', added('Shop'))])
    const { words } = core.logs
    core.logs.words = () => [{ unported: 'why' }]
    try {
      expect(log.words(0, 1)).toEqual([{ says: 'Made a change' }])
    } finally {
      core.logs.words = words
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

// What the web app asks with `===`, or has watched and computed values ask for it: whether there was
// a change, whether an import went into the open interaction (session/imports.ts), whether a card,
// a view, the tags or the custom icons have to be drawn again. On the reference as well: what holds
// there today has to hold here.
describe.each([
  ['the reference', REFERENCE],
  ['the core', CORE],
])('what is the same object after a change, in %s', (of, open) => {
  const VIEW = { positions: { Shop: { x: 40, y: 40 }, Bank: { x: 400, y: 40 } }, connections: [] }
  const DRAWN = { lifelines: [{ object: 'Shop' }, { object: 'Bank' }], fragments: [] }
  const FULL = {
    model: {
      objects: [
        { id: 'Shop', name: 'Shop', kind: 'softwareSystem', tags: ['t1'] },
        { id: 'Bank', name: 'Bank', kind: 'softwareSystem' },
      ],
      connections: [{ id: 'pays', from: 'Shop', to: 'Bank', label: 'pays' }],
    },
    views: [
      { id: 'landscape', ...VIEW },
      { id: 'view-1', name: 'Copy', ...VIEW },
      { id: 'view-2', name: 'Order', ...VIEW, interaction: 'interaction-1' },
      { id: 'view-3', name: 'Refund', ...VIEW, interaction: 'interaction-2' },
    ],
    interactions: { 'interaction-1': DRAWN, 'interaction-2': DRAWN },
    tags: [{ id: 'g1', name: 'Team', tags: [{ id: 't1', name: 'Red' }] }],
    decisions: [
      { number: 1, title: 'Use a bank', status: 'accepted', date: '2026-01-01' },
      { number: 2, title: 'Use a shop', status: 'accepted', date: '2026-01-01' },
    ],
    lastDecision: 2,
    hints: { off: ['c4'] },
    key: { meanings: { 'fill:blue': 'ours' } },
    iconSets: [{ prefix: 'own', name: 'Our symbols', licence: 'MIT', icons: { x: '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24"><path d="M1 1h1"/></svg>' } }],
    sysmlSources: [{ id: 's1', text: 'part def Driver;', view: 'landscape' }],
  } as unknown as Workspace
  const start = [change('b', { type: 'workspaceBrought', workspace: FULL })]
  const here = (log: AnyLog) => workspaceOf(log.history)
  const FIELDS = ['interactions', 'tags', 'decisions', 'hints', 'key', 'iconSets', 'sysmlSources'] as const
  /** The workspace before a change and after it. */
  async function around(event: WorkspaceEvent) {
    const { log } = await page(open, start)
    const was = here(log)
    log.dispatch(event, AT)
    expect(log.history.log).toHaveLength(2)
    return [was, here(log)] as const
  }
  const moved = (x: number): WorkspaceEvent => ({ type: 'objectsMoved', view: 'landscape', moves: [{ object: 'Shop', to: { x, y: 40 } }] })

  it('every other list and record of the workspace, the other view, the box and the line, when a card moves', async () => {
    const [was, now] = await around(moved(80))
    for (const field of FIELDS) {
      expect(was[field], field).toBeDefined()
      expect(now[field], field).toBe(was[field])
    }
    expect(now.model).toBe(was.model)
    expect(now.views[0]).not.toBe(was.views[0])
    expect(now.views[1]).toBe(was.views[1])
  })

  it('each of them when a box is renamed, and the other box and the line', async () => {
    const [was, now] = await around({ type: 'objectRenamed', object: 'Bank', name: 'Post' })
    for (const field of FIELDS) expect(now[field], field).toBe(was[field])
    expect(now.model.objects[0]).toBe(was.model.objects[0])
    expect(now.model.objects[1]).not.toBe(was.model.objects[1])
    expect(now.model.connections[0]).toBe(was.model.connections[0])
  })

  it('the interaction that a change of another one leaves alone, so that an import tells which it went into', async () => {
    const [was, now] = await around({ type: 'messageAdded', view: 'view-2', kind: 'sync', from: 'Shop', to: 'Bank', text: 'pay' })
    expect(now.interactions!['interaction-1']).not.toBe(was.interactions!['interaction-1'])
    expect(now.interactions!['interaction-2']).toBe(was.interactions!['interaction-2'])
    for (const field of FIELDS) if (field !== 'interactions') expect(now[field], field).toBe(was[field])
  })

  it('the decision, the set of icons and the group of tags that a change of another one leaves alone', async () => {
    const [was, now] = await around({ type: 'decisionStatusSet', number: 1, status: 'deprecated' })
    expect(now.decisions![0]).not.toBe(was.decisions![0])
    expect(now.decisions![1]).toBe(was.decisions![1])
    const icons = { y: was.iconSets![0]!.icons.x! }
    const [before, after] = await around({ type: 'iconsImported', set: { prefix: 'more', name: 'More', licence: 'MIT' }, icons })
    expect(after.iconSets).toHaveLength(2)
    expect(after.iconSets!.find(({ prefix }) => prefix === 'own')).toBe(before.iconSets![0])
    const [old, tagged] = await around({ type: 'objectTagged', object: 'Bank', group: 'Size', tag: 'Big' })
    expect(tagged.tags).toHaveLength(2)
    expect(tagged.tags!.find(({ id }) => id === 'g1')).toBe(old.tags![0])
  })

  it('the thread of comments that a word on another one leaves alone, and the workspace', async () => {
    const { log } = await page(open, start)
    const said = (thread: string) => ({ type: 'started', thread, comment: `${thread}1`, view: 'landscape', at: { x: 1, y: 1 }, author: 'Ada', text: 'Why?' }) as const
    log.comment(said('a'), AT)
    log.comment(said('b'), AT)
    const [was, workspace] = [log.history.comments, here(log)]
    log.comment({ type: 'replied', thread: 'b', comment: 'b2', author: 'Bo', text: 'So.' }, AT)
    expect(log.history.comments[0]).toBe(was[0])
    expect(log.history.comments[1]).not.toBe(was[1])
    expect(here(log)).toBe(workspace)
  })

  it('no workspace after a change that is in the log, though all in it is as it was: the app has it that there was one', async () => {
    // A port pulled away from its box is put back on the border, where it was.
    const small = { width: 24, height: 24 }
    const ported = {
      model: {
        objects: [
          { id: 'Shop', name: 'Shop', kind: 'box', uml: { metaclass: 'Component' } },
          { id: 'orders', name: 'orders', kind: 'box', uml: { metaclass: 'Port' }, parent: 'Shop' },
        ],
        connections: [],
      },
      views: [{ id: 'landscape', positions: { Shop: { x: 0, y: 300 }, orders: { x: 90, y: 408 } }, connections: [], notation: 'umlComponent', attached: { orders: 'Shop' }, sizes: { orders: small } }],
    } as unknown as Workspace
    const { log, kept } = await page(open, [change('b', { type: 'workspaceBrought', workspace: ported })])
    const was = here(log)
    log.dispatch({ type: 'objectsMoved', view: 'landscape', moves: [{ object: 'orders', to: { x: 90, y: 900 } }] }, AT)
    expect(log.history.log).toHaveLength(2)
    expect(here(log)).toEqual(was)
    expect(here(log)).not.toBe(was)
    expect(here(log).model).toBe(was.model)
    // After a reload too.
    await log.settled()
    const { states } = (await page(open, kept.map(({ entry }) => entry))).log.history
    expect(states[1]).toEqual(states[2])
    expect(states[1]).not.toBe(states[2])
  })

  it('the workspace after what is no change', async () => {
    const { log } = await page(open, start)
    const was = here(log)
    log.dispatch({ type: 'objectsRemoved', objects: ['nobody'] }, AT)
    log.goTo(1)
    expect(log.history.log).toHaveLength(1)
    expect(here(log)).toBe(was)
  })

  it('the workspace that was shown, when undo and redo come back to it', async () => {
    const { log } = await page(open, start)
    const was = here(log)
    log.dispatch(moved(80), AT)
    const now = here(log)
    log.goTo(1)
    expect(here(log)).toBe(was)
    log.goTo(2)
    expect(here(log)).toBe(now)
  })

  it('what an undo right after a reload leaves alone, also when the state before was looked at first', async () => {
    for (const looked of [false, true]) {
      const { log } = await page(open, [...start, change('m', moved(80))])
      const was = here(log)
      if (looked) expect(log.history.states[1]!.views[0]!.positions.Shop!.x).toBe(40)
      log.goTo(1)
      const now = here(log)
      for (const field of FIELDS) expect(now[field], `${of}: ${field}`).toBe(was[field])
      expect(now.model).toBe(was.model)
      expect(now.views[1]).toBe(was.views[1])
      expect(now.views[0]!.positions.Bank).toBe(was.views[0]!.positions.Bank)
    }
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

// A panic of the core is a trap: its memory is as the panic left it, so it is asked nothing more.
// Here the module's functions trap when told to; what they did before is the real core's.
describe('a core that breaks', () => {
  const trap = () => {
    throw new WebAssembly.RuntimeError('unreachable')
  }
  /** Runs with some of the log's functions broken, and gives how often the core was asked for something. */
  async function broken(functions: readonly (keyof SmallCore['logs'])[], act: () => Promise<void> | void): Promise<number> {
    const whole = { ...core.logs }
    let asked = 0
    for (const name of Object.keys(whole) as (keyof SmallCore['logs'])[])
      Object.assign(core.logs, {
        [name]: (...of: never[]) => {
          asked++
          return functions.includes(name) ? trap() : (whole[name] as (...of: never[]) => unknown)(...of)
        },
      })
    try {
      await act()
    } finally {
      Object.assign(core.logs, whole)
    }
    return asked
  }

  it('is told once; what waits stays in the outbox, who waits hears no, and the core is asked nothing more', async () => {
    const failures: unknown[] = []
    // The server answers nothing: the first change waits.
    const { log, outbox, shown } = await page(CORE, [], {
      server: { read: async () => ({ head: 0, entries: [] }), append: () => new Promise(() => {}), clear: () => new Promise(() => {}) },
      onBroken: (failure) => void failures.push(failure),
    })
    const first = log.dispatchSaved(added('Shop'), AT)
    const settled = log.settled()
    const asked = await broken(['give'], async () => {
      const second = log.dispatchSaved(added('Bank'), AT)
      expect(await Promise.all([first, second])).toEqual([false, false])
      await settled
      log.dispatch(added('Mail'), AT)
      log.goTo(0)
      log.received(9, [])
      expect(await log.dispatchSaved(added('Mail'), AT)).toBe(false)
      await log.pull()
      await log.settled()
      await expect(log.clear()).rejects.toBeInstanceOf(CoreBroken)
    })
    expect(asked).toBe(1)
    expect(failures).toHaveLength(1)
    expect(failures[0]).toBeInstanceOf(CoreBroken)
    expect((failures[0] as CoreBroken).cause).toBeInstanceOf(WebAssembly.RuntimeError)
    // What was shown and saved before is as it was.
    expect((JSON.parse(outbox.at(-1)!) as LogEntry[]).map(({ id }) => id)).toEqual(['e1'])
    expect(shown.at(-1)).toBe(log.history)
    expect(log.history.states[1]!.model.objects.map(({ name }) => name)).toEqual(['Shop'])
    expect(log.unwritten()).toHaveLength(1)
  })

  it('ends a look at the server that is under way, and a clear it breaks over', async () => {
    let reads = 0
    const { log } = await page(CORE, [], {
      // Opened by the first read; the next one is not answered.
      server: { read: () => (reads++ ? new Promise(() => {}) : Promise.resolve({ head: 0, entries: [] })), append: () => new Promise(() => {}), clear: () => new Promise(() => {}) },
      onBroken: () => {},
    })
    const pulled = log.pull()
    await drained()
    expect(reads).toBe(2)
    await broken(['give'], () => expect(log.clear()).rejects.toBeInstanceOf(CoreBroken))
    await pulled
  })

  // The server clears the log whether the core lives or not: who asked hears what the server says.
  it('leaves a clear that is on its way to the server its answer', async () => {
    let answer: (of: { head: number }) => void = () => {}
    const { log } = await page(CORE, [], {
      server: { read: async () => ({ head: 0, entries: [] }), append: () => new Promise(() => {}), clear: () => new Promise((resolve) => (answer = resolve)) },
      onBroken: () => {},
    })
    const cleared = log.clear()
    await broken(['give'], () => log.dispatch(added('Shop'), AT))
    answer({ head: 1 })
    await cleared
  })

  it('is told when only a state or words were asked for', async () => {
    for (const [name, ask] of [
      ['state', (log: AnyLog) => log.history.states[1]],
      ['words', (log: AnyLog) => log.words(0, 1)],
    ] as const) {
      const failures: unknown[] = []
      const { log } = await page(CORE, [change('a', added('Shop')), change('b', added('Bank'))], { onBroken: (failure) => void failures.push(failure) })
      await broken([name], () => {
        expect(() => ask(log)).toThrow(CoreBroken)
        expect(() => ask(log)).toThrow(CoreBroken)
      })
      expect(failures, name).toHaveLength(1)
    }
  })

  it('opens no log, and writes nothing', async () => {
    const saved: unknown[] = []
    const outbox = { load: () => ({ after: 0, entries: [change('a', added('Shop'))] }), save: (...of: unknown[]) => void saved.push(of) }
    await broken(['open'], () => expect(page(CORE, [], { outbox })).rejects.toBeInstanceOf(CoreBroken))
    expect(saved).toEqual([])
  })

  it('throws where nobody asked to be told', async () => {
    const { log } = await page(CORE)
    await broken(['give'], () => expect(() => log.dispatch(added('Shop'), AT)).toThrow(CoreBroken))
  })
})

describe('a log nobody holds any more', () => {
  it('is let go of in the core, and one that is held is not', { timeout: 30_000 }, async () => {
    setFlagsFromString('--expose-gc')
    const collect = runInNewContext('gc') as () => void
    const { logs, ...rest } = await loadBuild()
    const open: Open = (deps) => WorkspaceLog.open({ logs, ...rest }, deps)
    const held = (await page(open)).log
    await (async () => void (await page(open)).log.dispatch(added('Shop'), AT))()
    expect(logs.kept()).toBe(2)
    await vi.waitFor(() => {
      collect()
      expect(logs.kept()).toBe(1)
    }, 20_000)
    held.dispatch(added('Bank'), AT)
    expect(held.history.log).toHaveLength(1)
    ;(held as WorkspaceLog).free()
  })
})

// An entry of the log that the reducer applies and the core does not: an example whose edition is
// written as text. A newer version may write what an older core does not know.
const strange = change('x', { type: 'exampleLoaded', edition: '2' } as unknown as WorkspaceEvent)

describe('a log that the core cannot apply', () => {
  it('is not opened', async () => {
    const { log } = await page(REFERENCE, [strange])
    expect(log.history.log).toHaveLength(1)
    // Nothing of it is touched: what waits in the outbox stays there too.
    const saved: unknown[] = []
    const outbox = { load: () => ({ after: 1, entries: [change('w', added('Shop'))] }), save: (...of: unknown[]) => void saved.push(of) }
    await expect(page(CORE, [strange], { outbox })).rejects.toThrow(LogUnreadable)
    expect(saved).toEqual([])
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
    expect(() => log.dispatch(event, AT)).toThrow(ChangeRefused)
    expect(await log.dispatchSaved(added('Shop'), AT)).toBe(true)
    expect(kept).toHaveLength(1)
  })
})
