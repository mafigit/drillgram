// The history and the log in the core against the reference (`history.ts`, `log.ts`,
// `comments.ts`): logs of entries, as the server keeps them, replayed in both, and saved histories
// read in both. The changes come from chains of the corpus: the cases of a test file where each
// starts from the workspace the one before left. Between them, seeded: moves along the timeline,
// restores, comments with awkward text, clears, a label typed right after a line was drawn, and
// entries no version wrote. Every state of the history is compared, not only the last: `replay` and
// `parseHistory` answer the one at the cursor, the others are asked of a history the core keeps.
import { applyEvent, changeEntry, commentEntry, emptyWorkspace, moveEntry, parseHistory, replay, restoreEntry, serializeHistory, startHistory, undoFloor } from '@drillgram/model'
import type { CommentEvent, History, Workspace, WorkspaceEvent } from '@drillgram/model'
import { beforeAll, describe, expect, it } from 'vitest'
import { canonical, firstDifference } from '../canonical'
import type { CoreHistory, HistoryOperation, SmallCore } from '../index'
import { loadBuild } from './builds'
import { chains } from './corpus'
import type { Chain } from './corpus'
import { drawnFor, fewOf } from './byName'

let core: SmallCore
beforeAll(async () => {
  core = await loadBuild()
})

const AWKWARD = ['', ' ', 'Why?', '  two   words  ', ' x ', '😀'.repeat(3), 'é'.repeat(4001), ' ﻿ ', 'a'.repeat(41)]
const AUTHORS: unknown[] = ['Ann', '  Ann   Lee  ', '', ' ', undefined, 5, 'x'.repeat(50), '\t😀\t']

/** One comment event, now and then with anything in it. */
function commentEvent(random: () => number, threads: string[]): object {
  const pick = <T>(list: readonly T[]): T => list[Math.floor(random() * list.length)]!
  const thread = random() < 0.7 && threads.length > 0 ? pick(threads) : pick(['t1', 't2', '', 'x'.repeat(101), 'y'.repeat(100)])
  const text = pick(AWKWARD)
  const author = pick(AUTHORS)
  switch (Math.floor(random() * 6)) {
    case 0:
    case 1: {
      // Half of them well formed, so that logs keep comments to compare at their end.
      if (random() < 0.5) return { type: 'started', thread: `s${threads.length}`, comment: 'c1', view: 'landscape', at: { x: 10, y: 20.5 }, author: 'Ann', text: 'Why?' }
      const card = random() < 0.3 ? { object: pick(['Shop', '', 7]), offset: pick([{ x: 1, y: -2 }, { x: 'a', y: 0 }, null]) } : undefined
      const at = pick<unknown>([{ x: 10, y: 20.5 }, { x: -0, y: 1e21 }, { x: '1', y: 2 }, [1, 2], null])
      return { type: 'started', thread, comment: pick(['c1', 'c2', '', 'z'.repeat(101)]), view: pick<unknown>(['landscape', 'other', 3]), at, ...(card && { card }), author, text }
    }
    case 2:
      return { type: 'replied', thread, comment: pick(['c1', 'c2', 'c3', '']), author, text }
    case 3:
      return { type: 'resolved', thread, author }
    case 4:
      return { type: 'reopened', thread }
    default:
      return random() < 0.8 ? { type: 'deleted', thread } : { type: pick(['other', 5, undefined]), thread }
  }
}

/**
 * A log of entries made from a chain, and the reference's history after each: the next entry may
 * depend on it (a label for the line just drawn).
 */
function logOf(chain: Chain, what = 'log'): { entries: unknown[]; reference: History; joined: number } {
  const random = drawnFor(`${what} ${chain.name}`)
  const pick = <T>(list: readonly T[]): T => list[Math.floor(random() * list.length)]!
  let reference = startHistory(chain.base)
  const entries: unknown[] = []
  const threads: string[] = []
  let time = Date.UTC(2026, 11, 20)
  const take = (entry: unknown) => {
    entries.push(entry)
    reference = replay([entry], reference)
  }
  const change = (event: object) => {
    time += Math.floor(random() * 60_000)
    const by = random() < 0.15 ? pick<unknown>(['agent', 'person', 1]) : undefined
    const who = random() < 0.3 ? pick<unknown>(['Ann', '', 3]) : undefined
    take({ id: `e${entries.length}`, type: 'change', at: new Date(time).toISOString(), event, ...(by !== undefined && { by }), ...(who !== undefined && { who }) })
  }
  let joined = 0
  let next = 0
  while (next < chain.events.length) {
    const roll = random()
    if (roll < 0.62) change(chain.events[next++]!)
    else if (roll < 0.7) take({ id: 'w', type: 'wentTo', position: pick([-1, 0, 0.5, 1.5, 2.49, reference.log.length - 1, reference.log.length, reference.log.length + 3]) })
    else if (roll < 0.74) take({ id: 'r', type: 'restored', position: pick([0, 1, 2.5, reference.cursor, reference.log.length, -3]) })
    else if (roll < 0.86) {
      const event = commentEvent(random, threads) as { thread?: unknown }
      if (typeof event.thread === 'string') threads.push(event.thread)
      take({ id: 'c', type: 'comment', at: new Date(time).toISOString(), event })
    } else if (roll < 0.87) take({ type: 'cleared' })
    else if (roll < 0.9) {
      take(
        pick<unknown>([
          null,
          5,
          ['change'],
          { type: 'later' },
          { type: 'change', event: { type: 'objectRenamed' } },
          { type: 'change', at: 't', event: { object: 'x' } },
          { type: 'change', at: 't', event: [] },
          { type: 'wentTo', position: '1' },
          { type: 'comment', at: 5, event: { type: 'deleted', thread: 't1' } },
        ]),
      )
    } else {
      // A line drawn and then labelled, as the editor sends them: the label joins the line's change.
      const ws = reference.states[reference.cursor]!
      const view = pick(ws.views)
      const ids = Object.keys(view.positions)
      if (ids.length === 0) continue
      const label = random() < 0.2 ? { label: 'Uses' } : {}
      const drawnWith = random() < 0.15 ? { technology: 'JSON' } : {}
      change({ type: 'connected', view: view.id, from: pick(ids), to: pick(ids), ...label, ...drawnWith })
      const newest = reference.states[reference.cursor]!.model.connections.at(-1)?.id
      if (newest === undefined) continue
      const technology = random() < 0.3 ? { technology: pick<unknown>(['HTTPS', null]) } : {}
      const said = random() < 0.85 ? { label: pick(['Pays', ' ', '']) } : {}
      const length = reference.log.length
      change({ type: 'connectionLabelled', connection: random() < 0.9 ? newest : 'other', ...said, ...technology })
      if (reference.log.length === length && reference.log.at(-1)?.event.type === 'connected') joined++
    }
  }
  return { entries, reference, joined }
}

/**
 * The first place the core's history differs from the reference's; none: alike. `kept`: the same
 * history kept in the core, which is let go of here.
 */
function differs(reference: History, ours: CoreHistory, kept: number): string | undefined {
  try {
    return differsAlone(reference, ours) ?? differsBetween(reference, kept)
  } finally {
    core.histories.free(kept)
  }
}

/** Where one of its states is another one, each asked for by going there. */
function differsBetween(reference: History, kept: number): string | undefined {
  const { length, cursor } = core.histories.view(kept)
  if (reference.states.length !== length + 1) return `states: ${reference.states.length} ≠ ${length + 1}`
  if (reference.cursor !== cursor) return `cursor of the one kept: ${reference.cursor} ≠ ${cursor}`
  for (const [i, state] of reference.states.entries()) {
    core.histories.apply(kept, { op: 'move', position: i, id: 'w' })
    const { workspace } = core.histories.view(kept, length)
    if (canonical(state) !== canonical(workspace)) return `states[${i}]: ${firstDifference(state, workspace)}`
  }
  return undefined
}

/** A history kept in the core that the entries were replayed on. */
function replayed(entries: readonly unknown[], base?: Workspace): number {
  const it = core.histories.open(base)
  expect(core.histories.apply(it, { op: 'replay', entries })).toEqual({})
  return it
}

/** One kept in the core with the log of another. */
function adopted(history: CoreHistory): number {
  const it = core.histories.adopt(history)
  if (typeof it !== 'number') throw new Error(JSON.stringify(it))
  return it
}

function differsAlone(reference: History, ours: CoreHistory): string | undefined {
  if (reference.cursor !== ours.cursor) return `cursor: ${reference.cursor} ≠ ${ours.cursor}`
  if (undoFloor(reference) !== ours.undoFloor) return `undoFloor: ${undoFloor(reference)} ≠ ${ours.undoFloor}`
  for (const [key, a, b] of [
    ['base', reference.base, ours.base],
    ['log', reference.log, ours.log],
    ['comments', reference.comments, ours.comments],
    ['workspace', reference.states[reference.cursor], ours.workspace],
  ] as const) {
    if (canonical(a) !== canonical(b)) return `${key}: ${firstDifference(a, b)}`
  }
  return undefined
}

describe('the history in the core against the reference', () => {
  const found = chains()

  it('has chains of the corpus to make logs of', () => {
    expect(found.length).toBeGreaterThan(300)
  })

  it('replays every log of entries as the reference does', () => {
    const counts = { compared: 0, unported: 0, joined: 0, changes: 0, comments: 0, cleared: 0 }
    const wrong: string[] = []
    found.forEach((chain, i) => {
      const { entries, reference, joined } = logOf(chain)
      const answer = core.replay({ base: chain.base, entries })
      if ('unported' in answer) {
        counts.unported++
        return
      }
      if (!('history' in answer)) throw new Error(`${chain.file}: ${JSON.stringify(answer)}`)
      counts.compared++
      counts.changes += reference.log.length
      counts.comments += reference.comments.length
      counts.joined += joined
      counts.cleared += entries.some((e) => (e as { type?: string })?.type === 'cleared') ? 1 : 0
      const found = differs(reference, answer.history, replayed(entries, chain.base))
      if (found && wrong.length < 5) wrong.push(`${chain.file} (log ${i}): ${found}`)
    })
    console.info(`history: ${JSON.stringify(counts)}`)
    expect(wrong).toEqual([])
    expect(counts.compared).toBeGreaterThan(300)
    expect(counts.unported).toBeLessThan(counts.compared / 20)
    expect(counts.joined).toBeGreaterThan(50)
    expect(counts.comments).toBeGreaterThan(300)
  })

  it('does each thing on a history it keeps as the reference does: a change by someone, a comment, a move, a restore', () => {
    const counts = { change: 0, comment: 0, move: 0, restore: 0, nothing: 0 }
    const wrong: string[] = []
    // One chain in ten: what each entry does to a workspace is compared above.
    for (const chain of found.filter((_, i) => i % 10 === 0)) {
      const random = drawnFor(`kept ${chain.name}`)
      let kept = core.histories.open(chain.base)
      let reference = startHistory(chain.base)
      const threads: string[] = []
      const events = chain.events.slice(0, 12)
      try {
        for (let step = 0; events.length > 0 && step < 40; step++) {
          const [roll, at, id] = [random(), `t${step}`, `e${step}`]
          let operation: HistoryOperation
          let made: { history: History; entry?: unknown }
          if (roll < 0.35) {
            const event = events.shift()!
            const by = random() < 0.3 ? ({ by: 'agent' } as const) : {}
            const who = random() < 0.5 ? { who: 'Ann' } : {}
            operation = { op: 'change', event, at, id, ...by, ...who }
            made = changeEntry(reference, event as WorkspaceEvent, at, id, by.by, who.who)
          } else if (roll < 0.65) {
            const event = commentEvent(random, threads) as { thread?: unknown }
            if (typeof event.thread === 'string') threads.push(event.thread)
            operation = { op: 'comment', event, at, id }
            made = commentEntry(reference, event as unknown as CommentEvent, at, id)
          } else if (roll < 0.85) {
            // Now and then where the log has no place: the entry says where that led.
            const position = [-1, 1.5, reference.log.length + 3][Math.floor(random() * 12)] ?? Math.floor(random() * (reference.log.length + 1))
            operation = { op: 'move', position, id }
            made = moveEntry(reference, position, id)
          } else {
            operation = { op: 'restore', id }
            made = restoreEntry(reference, id)
          }
          // Done on a copy: the one it came from stays as it was.
          const before = kept
          kept = core.histories.fork(before)
          const answer = core.histories.apply(kept, operation)
          const { cursor, length } = core.histories.view(before, reference.log.length)
          core.histories.free(before)
          if ('unported' in answer) break
          const stayed = cursor === reference.cursor && length === reference.log.length
          const wrote = 'odd' in answer ? answer : answer.entry
          reference = made.history
          counts[made.entry === undefined ? 'nothing' : (operation.op as 'change')]++
          const view = core.histories.view(kept)
          let difference = differsAlone(reference, { ...view, base: reference.base })
          if (view.length !== reference.log.length) difference = `length: ${reference.log.length} ≠ ${view.length}`
          if (canonical(wrote) !== canonical(made.entry)) difference = `the entry: ${firstDifference(made.entry, wrote)}`
          if (!stayed) difference = 'the history it was copied from changed too'
          if (difference) {
            if (wrong.length < 5) wrong.push(`${chain.file}, ${operation.op} at ${step}: ${difference}`)
            break
          }
        }
      } finally {
        core.histories.free(kept)
      }
    }
    console.info(`kept: ${JSON.stringify(counts)}`)
    expect(wrong).toEqual([])
    for (const [what, times] of Object.entries(counts)) expect(times, what).toBeGreaterThan(50)
  })

  it('keeps no more than the most changes a log keeps, the older ones in the base', () => {
    const added = { id: 'a', type: 'change', at: 't0', event: { type: 'objectAdded', view: 'landscape', kind: 'box', name: 'Box' } }
    const box = replay([added]).states[1]!.model.objects[0]!.id
    const renamed = (i: number) => ({ id: `r${i}`, type: 'change', at: `t${i}`, event: { type: 'objectRenamed', object: box, name: `Box ${i}` } })
    const full = [added, ...Array.from({ length: 1003 }, (_, i) => renamed(i + 1))]
    const logs = [
      full,
      // Back along the timeline and on to its end, then more: the log is cut again.
      [...full, { id: 'w', type: 'wentTo', position: 400 }, { id: 'w', type: 'wentTo', position: 2000 }, renamed(2001), renamed(2002)],
      // Back, then a change: what came after is dropped, nothing is cut.
      [...full, { id: 'w', type: 'wentTo', position: 400 }, renamed(3001)],
      // Restored at the start of a full log.
      [...full, { id: 'w', type: 'restored', position: 0 }, renamed(4001)],
    ]
    const lengths = logs.map((entries) => {
      const reference = replay(entries)
      const answer = core.replay({ entries })
      if (!('history' in answer)) throw new Error(JSON.stringify(answer))
      expect(differs(reference, answer.history, replayed(entries))).toBeUndefined()
      return reference.log.length
    })
    expect(lengths).toEqual([1000, 1000, 401, 1])
  })

  it('says what a long log of a large workspace adds up to', () => {
    // Every state of it, a gigabyte and more of JSON, once ran the module out of its memory.
    const ids = Array.from({ length: 3000 }, (_, i) => `b${i}`)
    const empty = emptyWorkspace()
    const base: Workspace = {
      ...empty,
      model: { ...empty.model, objects: ids.map((id, i) => ({ id, kind: 'box', name: `Box ${i}`, description: `What box ${i} is there for, in some words.` })) },
      views: empty.views.map((view, i) => (i === 0 ? { ...view, positions: Object.fromEntries(ids.map((id, at) => [id, { x: 240 * (at % 60), y: 160 * Math.floor(at / 60) }])) } : view)),
    }
    const entries = Array.from({ length: 4000 }, (_, i) => ({ id: `r${i}`, type: 'change', at: `t${i}`, event: { type: 'objectRenamed', object: ids[(i * 7) % ids.length]!, name: `Renamed ${i}` } }))
    const answer = core.replay({ base, entries })
    if (!('history' in answer)) throw new Error(JSON.stringify(answer))
    const last = entries.reduce((ws, { event }) => applyEvent(ws, event as WorkspaceEvent), base)
    expect(answer.history.cursor).toBe(1000)
    expect(firstDifference(answer.history.workspace, last)).toBeUndefined()
    const saved = core.parseHistory(JSON.stringify(answer.history))
    if (!('history' in saved)) throw new Error(JSON.stringify(saved))
    expect(firstDifference(saved.history, answer.history)).toBeUndefined()
  })

  it('leaves the first change applied where the workspace was made from an example, and only there', () => {
    const example = (start: unknown) => ({ id: 'x', type: 'change', at: 't0', event: { type: 'exampleLoaded', example: 'bookshop', ...(start !== undefined && { start }) } })
    const floors = [example(true), example('true'), example(1), example(undefined), example(false)].map((first) => {
      const entries = [first, { id: 'w', type: 'wentTo', position: 0 }]
      const reference = replay(entries)
      const answer = core.replay({ entries })
      if (!('history' in answer)) throw new Error(JSON.stringify(answer))
      expect(differs(reference, answer.history, replayed(entries))).toBeUndefined()
      return answer.history.undoFloor
    })
    expect(floors).toEqual([1, 0, 0, 0, 0])
  })

  it('reads a saved history as the reference does, and refuses what it refuses', () => {
    const saved = fewOf(found, 200, ({ name }) => name).map((chain) => serializeHistory(logOf(chain, 'saved').reference))
    const broken = (text: string, change: (value: Record<string, unknown>) => void) => {
      const value = JSON.parse(text) as Record<string, unknown>
      change(value)
      return JSON.stringify(value)
    }
    const first = saved[0]!
    const texts = [
      ...saved,
      '',
      'not json',
      '[]',
      'null',
      '{}',
      serializeHistory(startHistory(emptyWorkspace())),
      broken(first, (v) => (v.cursor = (v.log as unknown[]).length + 1)),
      broken(first, (v) => (v.cursor = 0.5)),
      broken(first, (v) => (v.cursor = -1)),
      broken(first, (v) => (v.cursor = String(v.cursor))),
      broken(first, (v) => delete v.base),
      broken(first, (v) => (v.base = { model: {}, views: [] })),
      broken(first, (v) => (v.log = {})),
      broken(first, (v) => (v.log = [...(v.log as unknown[]), { at: 5, event: { type: 'x' } }])),
      broken(first, (v) => (v.log = [...(v.log as unknown[]), { at: 't', event: { type: 7 } }])),
      broken(first, (v) => (v.log = [...(v.log as unknown[]), { at: 't', event: [] }])),
      // An event the reference throws on: a name that is no text.
      broken(first, (v) => (v.log = [...(v.log as unknown[]), { at: 't', event: { type: 'objectRenamed', object: 'x', name: 5 } }])),
      // An entry with more than the editor writes: kept as it is.
      broken(first, (v) => (v.log = [...(v.log as unknown[]), { more: true, event: { type: 'later' }, at: 't' }])),
    ]
    const counts = { read: 0, refused: 0, unported: 0 }
    const wrong: string[] = []
    texts.forEach((text, i) => {
      let reference: History | undefined
      try {
        reference = parseHistory(text)
      } catch {
        reference = undefined
      }
      const answer = core.parseHistory(text)
      if ('unported' in answer) {
        counts.unported++
        // A broken text the core must decide on: only a saved history may meet what it does not take.
        if (i >= saved.length && wrong.length < 5) wrong.push(`text ${i}: the core did not decide (${answer.unported})`)
        return
      }
      if ('refused' in answer) {
        counts.refused++
        if (reference && wrong.length < 5) wrong.push(`text ${i}: the core refused it (${answer.refused}), the reference read it`)
        return
      }
      counts.read++
      if (!reference) {
        if (wrong.length < 5) wrong.push(`text ${i}: the core read it, the reference refused it`)
        return
      }
      const found = differs(reference, answer.history, adopted(answer.history))
      if (found && wrong.length < 5) wrong.push(`text ${i}: ${found}`)
    })
    console.info(`saved histories: ${JSON.stringify(counts)}`)
    expect(wrong).toEqual([])
    expect(counts.read).toBeGreaterThan(150)
    expect(counts.refused).toBeGreaterThanOrEqual(15)
  })
})
