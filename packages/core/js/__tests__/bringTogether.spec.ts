// Two logs of one workspace that went apart, brought together (src/together/): the core's answer
// against the reference's (packages/model, bringTogether.ts), word for word: on two people's work
// drawn at random, on what the model's own tests do, which name everything a workspace can hold, and on
// logs longer than what is kept. What the rule has to do is held by the reference's own specs.
import { MAX_LOG, ROOT_VIEW_ID, bringTogether, broughtNotice, replay } from '@drillgram/model'
import type { LogEntry, Together } from '@drillgram/model'
import { beforeAll, describe, expect, it } from 'vitest'
import { ANYTHING, AN_HOUR, AT, Side, streamOf, twoSides, work } from '../../../model/src/diagram/testing/twoSides'
import { loadCore } from '../index'
import type { Core } from '../index'
import { moduleOf } from './builds'
import { drawnFor } from './byName'
import { chains } from './corpus'
import type { Chain } from './corpus'

let core: Core
beforeAll(async () => {
  core = await loadCore(await moduleOf('full'))
})

const asJson = (value: unknown): unknown => JSON.parse(JSON.stringify(value))

const counts = { same: 0, fit: 0, unported: 0, landed: 0, left: 0, noticed: 0 }
/** The core's answer is the reference's, and the log it comes to the same history. */
function compare(name: string, first: readonly LogEntry[], second: readonly LogEntry[], synced?: readonly LogEntry[]): Together | undefined {
  const wanted = bringTogether(first, second, synced)
  const answer = core.bringTogether(first, second, synced)
  if ('unported' in answer) {
    counts.unported++
    return undefined
  }
  expect(answer, name).toEqual(asJson(wanted))
  counts.same++
  if (!wanted.fits) return undefined
  counts.fit++
  counts.landed += wanted.landed.length
  if (wanted.leftOut.length > 0) counts.left++
  const notice = broughtNotice(second, wanted)
  if (notice) counts.noticed++
  expect(core.broughtNotice(second, wanted), name).toEqual(notice)
  expect(core.broughtNotice(second, wanted, true), `${name}, the reader's own`).toEqual(broughtNotice(second, wanted, true))
  return wanted
}

describe('two people at work', () => {
  it('come together as in the reference, and once more with either side', { timeout: 300_000 }, () => {
    for (let seed = 0; seed < 1200; seed++) {
      const random = streamOf(seed * 104729 + 3)
      const { first, second } = twoSides(random, { start: Math.floor(random() * 14), first: 1 + Math.floor(random() * 7), second: 1 + Math.floor(random() * 7), habits: seed % 2 ? AN_HOUR : ANYTHING })
      const both = compare(`seed ${seed}`, first.entries, second.entries)
      if (!both) continue
      compare(`seed ${seed}, the file and the second`, both.entries, second.entries)
      compare(`seed ${seed}, the second and the file`, second.entries, both.entries)
      // A server's log names who made each change, a file's does not.
      if (seed % 10 === 0) {
        const named = first.entries.map((entry) => ({ ...entry, who: 'Ann' })) as LogEntry[]
        compare(`seed ${seed}, named`, named, second.entries)
        compare(`seed ${seed}, named, the file ahead`, named, both.entries)
      }
      // The second worked on while its sync ran.
      work(second, random, 2, AN_HOUR)
      compare(`seed ${seed}, the second went on`, both.entries, second.entries)
      const replayed = core.replay({ entries: both.entries })
      if (!('history' in replayed)) throw new Error(`seed ${seed}: ${JSON.stringify(replayed)}`)
      const history = replay(both.entries)
      expect(replayed.history.workspace, `seed ${seed}`).toEqual(asJson(history.states[history.cursor]))
    }
    expect(counts.unported).toBe(0)
    expect(counts.fit).toBeGreaterThan(1000)
    expect(Math.min(counts.left, counts.noticed)).toBeGreaterThan(200)
  })

  it('bring nothing back that was left out, as in the reference, though a third has it and what was in the way is gone', { timeout: 300_000 }, () => {
    let late = 0
    for (let seed = 0; seed < 900; seed++) {
      const random = streamOf(seed * 32452843 + 7)
      const habits = { ...AN_HOUR, deleteBox: 5, edit: 12, undo: 1 }
      const { first, second } = twoSides(random, { start: 9, first: 4, second: 5, habits })
      const third = work(new Side('h', second.entries), random, 4, habits)
      const both = compare(`seed ${seed}`, first.entries, second.entries)
      if (!both || both.leftOut.length === 0) continue
      late++
      const undone = new Side('u', both.entries).undo(1 + (seed % 4)).entries
      const again = compare(`seed ${seed}, the third`, undone, third.entries)
      if (again) compare(`seed ${seed}, the third again`, again.entries, third.entries)
      compare(`seed ${seed}, the file against the old log`, third.entries, undone)
    }
    expect(late).toBeGreaterThan(100)
  })

  it('put cards where the other has one by now, and they go nearby, as in the reference', { timeout: 300_000 }, () => {
    const before = counts.landed
    const moving = { add: 3, nudge: 3, move: 5, resize: 3, arrange: 2, frame: 1, addView: 1, rename: 1, undo: 0.5 }
    for (let seed = 0; seed < 1500; seed++) {
      const random = streamOf(seed * 15485863 + 5)
      const { first, second } = twoSides(random, { start: 10, first: 5, second: 5, habits: moving })
      const both = compare(`seed ${seed}`, first.entries, second.entries)
      if (both) compare(`seed ${seed}, the second and the file`, second.entries, both.entries)
    }
    expect(counts.landed - before).toBeGreaterThan(100)
  })

  it('start over, or have nothing in common, as in the reference', () => {
    for (let seed = 0; seed < 60; seed++) {
      const random = streamOf(seed + 11)
      const { shared, first, second } = twoSides(random, { habits: AN_HOUR })
      const fresh = work(new Side('o', shared.entries).startOver(), random, seed % 3, AN_HOUR)
      for (const synced of [undefined, shared.entries, first.entries, fresh.entries]) {
        compare(`seed ${seed}`, fresh.entries, second.entries, synced)
        compare(`seed ${seed}`, shared.entries, fresh.entries, synced)
        compare(`seed ${seed}`, [{ type: 'cleared' }], fresh.entries, synced)
      }
      // One entry says something else since, under the same id.
      const rewritten = structuredClone([...shared.entries])
      const one = rewritten.filter((entry) => entry.type === 'change').at(-1)
      if (one) one.at = '2026-01-09T09:00:00.000Z'
      compare(`seed ${seed}, rewritten`, fresh.entries, rewritten, shared.entries)
      compare(`seed ${seed}, rewritten`, rewritten, fresh.entries, shared.entries)
      compare(`seed ${seed}`, first.entries.slice(1), second.entries)
    }
  })
})

/** What the model's tests do to one workspace, done by two: some of it before they went apart, the rest by one or the other. */
function sidesOf({ name, base, events }: Chain): { first: LogEntry[]; second: LogEntry[] } {
  const random = drawnFor(name)
  const shared: LogEntry[] = [{ id: 'base', type: 'change', at: AT, event: { type: 'workspaceBrought', workspace: base } }]
  const [first, second]: [LogEntry[], LogEntry[]] = [[], []]
  const before = Math.floor(random() * events.length)
  const often = random()
  for (const [n, event] of events.entries()) {
    const side = n < before ? shared : random() < often ? first : second
    side.push({ id: `e${n}`, type: 'change', at: AT, event })
    if (side !== shared && random() < 0.1) side.push({ id: `went${n}`, type: 'wentTo', position: Math.floor(random() * (shared.length + side.length)) })
  }
  return { first: [...shared, ...first], second: [...shared, ...second] }
}

it('comes to the same on everything a workspace can hold', { timeout: 600_000 }, () => {
  const before = { ...counts }
  const reasons = new Set<string>()
  for (const chain of chains()) {
    const { first, second } = sidesOf(chain)
    const both = compare(chain.file, first, second)
    if (!both) continue
    for (const { reason } of both.leftOut) reasons.add(reason)
    const again = compare(`${chain.file}, again`, both.entries, second)
    expect(again, `${chain.file}, again`).toMatchObject({ fits: true, entries: asJson(both.entries), write: { first: false } })
  }
  const [same, unported] = [counts.same - before.same, counts.unported - before.unported]
  expect(same, 'was the corpus recorded? (`pnpm corpus:record`)').toBeGreaterThan(2500)
  expect(unported).toBe(0)
  expect([...reasons]).toEqual(expect.arrayContaining(['deleted', 'takesAlong', 'writesBack', 'otherEffect', 'undoesShared']))
})

it('says of what it cannot read, or not apply, what the reference says', () => {
  const change = (id: string, event: unknown): LogEntry => ({ id, type: 'change', at: AT, event }) as LogEntry
  const add = (name: string): unknown => ({ type: 'objectAdded', view: ROOT_VIEW_ID, kind: 'box', name })
  const shared = [change('a', add('Shop'))]
  const more = change('b', add('Bank'))
  const strange: LogEntry[] = [
    change('s', { type: 'fromLater', object: 'Shop' }),
    change('s', { type: 'changesApplied', label: 'Two', events: [add('Kiosk'), { type: 'fromLater' }] }),
    change('s', { type: 'objectsMoved', view: ROOT_VIEW_ID, moves: null }),
    change('s', { type: 'objectRenamed', object: 'nobody', name: 'Nobody' }),
    change('s', { type: 'objectRenamed', object: 'Shop' }),
    { id: 's', type: 'fromLater' } as unknown as LogEntry,
    { id: 's', type: 'leftOut' } as unknown as LogEntry,
    { id: 's', type: 'leftOut', entry: 'b' },
    { id: 's', type: 'leftOut', entry: 'nobody' },
    // Without an id nothing can say that it was left out.
    { type: 'change', at: AT, event: { type: 'objectsRemoved', objects: ['Shop'] } } as unknown as LogEntry,
    { type: 'wentTo', position: 0 } as unknown as LogEntry,
  ]
  for (const [n, entry] of strange.entries()) {
    compare(`${n} on the second's side`, [...shared, more], [...shared, entry])
    compare(`${n} on the first's side`, [...shared, entry], [...shared, more])
    compare(`${n} against a change of the same`, [...shared, change('n', { type: 'objectRenamed', object: 'Shop', name: 'Store' })], [...shared, entry, more])
    compare(`${n} before they went apart`, [...shared, entry, more], [...shared, entry])
  }
  expect(counts.unported).toBe(0)
})

it('counts places as the reference does where a log is longer than what is kept', { timeout: 300_000 }, () => {
  const quick = { rename: 6, nudge: 6, add: 0.3, connect: 0.2, takeBack: 0.2, redo: 0.1 }
  for (const [seed, [f, g]] of ([[2, 24], [24, 2], [24, 24], [3, 4]] as const).entries()) {
    const random = streamOf(seed + 77)
    const long = work(new Side('s'), random, 6, { add: 3, connect: 1 })
    while (long.history.log.length < MAX_LOG - 6) work(long, random, 1, quick)
    const [first, second] = [work(new Side('f', long.entries), random, f, quick), work(new Side('g', long.entries), random, g, { ...quick, undo: 0.5 })]
    const both = compare(`${f} and ${g}`, first.entries, second.entries)
    if (both) compare(`${f} and ${g}, again`, both.entries, second.entries)
  }
})

describe('what is left out', () => {
  const change = (id: string, event: unknown): LogEntry => ({ id, type: 'change', at: AT, event }) as LogEntry
  const add = (name: string): unknown => ({ type: 'objectAdded', view: ROOT_VIEW_ID, kind: 'box', name })
  const rename = (object: string, name: string): unknown => ({ type: 'objectRenamed', object, name })
  const remove = (object: string): unknown => ({ type: 'objectsRemoved', objects: [object] })

  it('is told with its effect, though it is older than the changes a log keeps', { timeout: 300_000 }, () => {
    const shared = [change('a', add('Shop')), change('b', add('Till'))]
    const later = Array.from({ length: MAX_LOG + 2 }, (_, i) => change(`r${i}`, rename('Shop', `Shop ${i}`)))
    const both = compare('an old one', [...shared, change('gone', remove('Till'))], [...shared, change('old', rename('Till', 'Counter')), ...later])
    expect(both!.leftOut.map(({ entry, noEffect }) => [entry, noEffect])).toEqual([['old', undefined]])
  })

  it('takes no comment along: a card with one goes after it as on its own side', () => {
    const shared = [change('a', add('Till'))]
    const said = { type: 'started', thread: 't', comment: 'c', view: ROOT_VIEW_ID, at: { x: 0, y: 0 }, card: { object: 'Shop', offset: { x: 1, y: 1 } }, author: 'Ada', text: 'Whose?' }
    const second = [change('s', add('Shop')), { id: 'c', type: 'comment', at: AT, event: said } as LogEntry, change('till', rename('Till', 'Counter')), change('d', remove('Shop'))]
    const both = compare('a card with a comment', [...shared, change('f', add('Shop')), change('g', remove('Till'))], [...shared, ...second])
    expect(both!.leftOut.map(({ entry }) => entry)).toEqual(['till'])
  })

  it('is said on one line, cut at the same letter as in the reference', () => {
    const shared = [change('a', add('Till'))]
    for (let length = 60; length < 90; length++) {
      const name = `${'x'.repeat(length - 2)}  \n😀`
      compare(`${length} letters`, [...shared, change('g', remove('Till'))], [...shared, change('till', rename('Till', name))])
    }
  })
})
