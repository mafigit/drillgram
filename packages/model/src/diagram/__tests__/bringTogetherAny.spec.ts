import { describe, expect, it } from 'vitest'
import { bringTogether } from '../bringTogether'
import type { Together } from '../bringTogether'
import { MAX_LOG, record } from '../history'
import type { History } from '../history'
import { replay } from '../log'
import type { LogEntry } from '../log'
import { ANYTHING, AN_HOUR, Side, streamOf, twoSides, work } from '../testing/twoSides'
import type { Random } from '../testing/twoSides'
import type { Workspace } from '../workspace'

// What holds for any two logs of one workspace that went apart (../bringTogether.ts), on two sides
// drawn at random. A seed that fails fails again: run it alone with `SEED=<n>`.

const only = process.env.SEED === undefined ? undefined : Number(process.env.SEED)
function each(seeds: number, check: (random: Random, seed: number) => void) {
  for (const seed of only === undefined ? Array.from({ length: seeds }, (_, i) => i) : [only]) {
    try {
      check(streamOf(seed * 7919 + 1), seed)
    } catch (error) {
      throw new Error(`seed ${seed}: ${error instanceof Error ? error.message : String(error)}`, { cause: error })
    }
  }
}
const shown = (history: History): Workspace => history.states[history.cursor]!
const idsOf = (entries: readonly LogEntry[]) => entries.map((e) => e.id)
const drawn = (random: Random, seed: number) =>
  twoSides(random, { start: Math.floor(random() * 12), first: 1 + Math.floor(random() * 6), second: 1 + Math.floor(random() * 6), habits: seed % 2 ? AN_HOUR : ANYTHING })

describe('two logs that went apart', { timeout: 60_000 }, () => {
  it('come together with every entry of both, or it is said which does not fit', () => {
    const counts = { fit: 0, not: 0 }
    each(3000, (random, seed) => {
      const { shared, first, second } = drawn(random, seed)
      const [before, beforeToo] = [structuredClone(first.entries), structuredClone(second.entries)]
      const answer = bringTogether(first.entries, second.entries)
      expect([first.entries, second.entries]).toEqual([before, beforeToo])
      if (!answer.fits) {
        counts.not++
        // Two that do not start alike have no entry to blame.
        if (shared.entries.length > 0) expect(idsOf(second.entries)).toContain(answer.misfit.entry)
        return
      }
      counts.fit++
      expect(answer.entries.slice(0, first.entries.length)).toEqual(first.entries)
      expect(idsOf(answer.entries)).toEqual([...idsOf(first.entries), ...idsOf(second.entries.slice(shared.entries.length))])
    })
    if (only === undefined) expect(Math.min(counts.fit, counts.not)).toBeGreaterThan(200)
  })

  it('come to a log no change of which is refused, but one both made', () => {
    each(1500, (random, seed) => {
      const { shared, first, second } = drawn(random, seed)
      const answer = bringTogether(first.entries, second.entries)
      if (!answer.fits) return
      let history = replay(first.entries)
      for (const entry of answer.entries.slice(first.entries.length)) {
        if (entry.type === 'change') expect(() => record(history, entry.event, entry.at)).not.toThrow()
        history = replay([entry], history)
      }
      // Every box and line the second has beside what both had is there, but what the first deleted.
      const had = new Set(shown(shared.history).model.objects.map((o) => o.id))
      const made = shown(second.history).model.objects.filter((o) => !had.has(o.id)).map((o) => o.name)
      const names = shown(history).model.objects.map((o) => o.name)
      for (const name of made) expect(names).toContain(name)
      // And everything the first has, but what the second deleted of what both had; where it deleted, an id may be another thing's by now.
      if (second.entries.slice(shared.entries.length).some((e) => e.type === 'change' && /Removed/.test(e.event.type))) return
      const [mine, now] = [shown(first.history).model, shown(history).model]
      const theirs = shown(second.history).model
      for (const kind of ['objects', 'connections'] as const) {
        const both = new Set(shown(shared.history).model[kind].map((one) => one.id))
        for (const { id } of mine[kind]) if (!both.has(id) || theirs[kind].some((one) => one.id === id)) expect(now[kind].map((one) => one.id)).toContain(id)
      }
    })
  })

  it("show the second's changes, or it changed the same as the first, and that is told", () => {
    let told = 0
    const naming = { add: 2, rename: 6, edit: 2, nudge: 2, connect: 1, label: 1 }
    each(2000, (random, seed) => {
      const { shared, first, second } = seed % 2 ? drawn(random, seed) : twoSides(random, { habits: naming })
      const answer = bringTogether(first.entries, second.entries)
      if (!answer.fits) return
      const [was, one, other, now] = [shared.history, first.history, second.history, replay(answer.entries)].map(shown) as [Workspace, Workspace, Workspace, Workspace]
      const named = (ws: Workspace, id: string) => ws.model.objects.find((o) => o.id === id)
      for (const before of was.model.objects) {
        const [f, g, r] = [one, other, now].map((ws) => named(ws, before.id))
        if (!f || !g || !r) continue
        for (const field of ['name', 'description', 'technology', 'external'] as const) {
          const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b)
          const changed = [!same(f[field], before[field]), !same(g[field], before[field])]
          // Boxes of the same id that are other boxes by now are the hand cases' (bringTogether.spec.ts).
          if (second.entries.concat(first.entries).slice(shared.entries.length).some((e) => e.type === 'change' && /Removed|Loaded|Brought/.test(e.event.type))) continue
          if (changed[1]) expect(r[field]).toEqual(g[field])
          else if (changed[0] && !answer.overwritten.some((o) => o.field === field)) expect(r[field]).toEqual(f[field])
          if (changed[0] && changed[1] && !same(f[field], g[field])) {
            told++
            expect(answer.overwritten).toContainEqual(expect.objectContaining({ thing: expect.objectContaining({ kind: 'object', id: before.id }), field, ...(f[field] !== undefined && { first: f[field] }), ...(g[field] !== undefined && { second: g[field] }) }))
          }
        }
      }
    })
    if (only === undefined) expect(told).toBeGreaterThan(10)
  })

  it('put each card where its own side did, or near, and that is told', () => {
    const counts = { there: 0, near: 0 }
    const moving = { add: 3, nudge: 4, move: 4, resize: 2, arrange: 1, rename: 1 }
    each(2500, (random, seed) => {
      const { shared, first, second } = seed % 2 ? drawn(random, seed) : twoSides(random, { habits: moving })
      const answer = bringTogether(first.entries, second.entries)
      if (!answer.fits) return
      const now = shown(replay(answer.entries))
      for (const { thing, wanted, place } of answer.landed) {
        counts.near++
        const view = now.views.find((v) => v.id === thing.view!.id)!
        expect(view.positions[thing.id]).toEqual(place)
        expect(place).not.toEqual(wanted)
      }
      // Of moves alone, each card moved last by the second is where it says, or it is told.
      if (seed % 2) return
      const [was, own] = [shown(shared.history), shown(second.history)]
      for (const view of was.views) {
        const [mine, there] = [own, now].map((ws) => ws.views.find((v) => v.id === view.id))
        for (const id of Object.keys(view.positions)) {
          if (!mine || !there || JSON.stringify(mine.positions[id]) === JSON.stringify(view.positions[id])) continue
          if (answer.landed.some((one) => one.thing.id === id)) continue
          counts.there++
          expect(there.positions[id]).toEqual(mine.positions[id])
        }
      }
    })
    if (only === undefined) expect(Math.min(counts.there, counts.near)).toBeGreaterThan(100)
  })

  it('change nothing more when brought together with either side again', () => {
    each(2000, (random, seed) => {
      const { first, second } = drawn(random, seed)
      const answer = bringTogether(first.entries, second.entries)
      if (!answer.fits) return
      const again = (one: readonly LogEntry[]) => {
        const { fits, entries, write } = bringTogether(answer.entries, one) as Together
        expect({ fits, entries, write: write?.first }).toEqual({ fits: true, entries: answer.entries, write: false })
      }
      again(first.entries)
      again(second.entries)
      again(answer.entries)
    })
  })
})

describe('any number of parties and one file', { timeout: 60_000 }, () => {
  /** One turn of a party: what it writes to the file, and whether it did; it leaves where it does not fit. */
  interface Party {
    side: Side
    /** A server's own log only grows; a device takes the file's. */
    server: boolean
    left?: boolean
  }
  function turn(file: LogEntry[], party: Party): { file: LogEntry[]; wrote: boolean } {
    const joined = bringTogether(file, party.side.entries)
    if (!joined.fits) {
      party.left = true
      return { file, wrote: false }
    }
    if (party.server) {
      const own = bringTogether(party.side.entries, file)
      if (!own.fits) {
        party.left = true
        return { file, wrote: false }
      }
      party.side.take(own.entries)
    } else party.side.take(joined.entries)
    return { file: joined.entries, wrote: joined.write.first }
  }

  it('stop writing: each writes once at most, in the first round, and from the third on nothing changes', () => {
    let stayed = 0
    each(500, (random, seed) => {
      const habits = { ...AN_HOUR, deleteBox: 0.5, edit: 2 }
      const start = work(new Side('s'), random, 6, habits)
      let file: LogEntry[] = [...start.entries]
      const parties: Party[] = Array.from({ length: 2 + (seed % 4) }, (_, i) => ({ side: work(new Side('abcde'[i]!, start.entries), random, 1 + Math.floor(random() * 3), habits), server: random() < 0.5 }))
      const logs = () => JSON.stringify([file, parties.map((p) => [p.left, p.side.entries])])
      let before = ''
      for (let round = 1; round <= 4; round++) {
        before = logs()
        for (const party of parties) {
          if (party.left) continue
          const done = turn(file, party)
          file = done.file
          if (round > 1) expect(done.wrote).toBe(false)
        }
        if (round > 2) expect(logs()).toBe(before)
      }
      // Every device is where the file is; a server holds the same entries in its own order.
      for (const { side, server, left } of parties) {
        if (left) continue
        stayed++
        if (server) expect(new Set(idsOf(side.entries))).toEqual(new Set(idsOf(file)))
        else expect(side.entries).toEqual(file)
      }
    })
    if (only === undefined) expect(stayed).toBeGreaterThan(400)
  })

  it('go on working while they sync: the file ends with what every one of them did', () => {
    let entries = 0
    each(300, (random) => {
      const habits = { add: 4, connect: 3, label: 3, rename: 2, move: 2, addInside: 1, comment: 1, undo: 0.3 }
      const start = work(new Side('s'), random, 5, habits)
      let file: LogEntry[] = [...start.entries]
      const devices = ['a', 'b', 'c'].map((name) => ({ side: work(new Side(name, start.entries), random, 2, habits), left: false }))
      for (let round = 0; round < 6; round++) {
        for (const device of devices) {
          if (device.left) continue
          const answer = bringTogether(file, device.side.entries)
          if (!answer.fits) {
            device.left = true
            continue
          }
          file = answer.entries
          // While the sync ran somebody worked on: then the device keeps its own log for this time.
          if (round < 5 && random() < 0.5) work(device.side, random, 1, habits)
          else device.side.take(file)
        }
      }
      for (const { side, left } of devices) {
        if (left) continue
        for (const id of idsOf(side.entries)) expect(idsOf(file)).toContain(id)
        entries += side.entries.length
      }
    })
    if (only === undefined) expect(entries).toBeGreaterThan(5000)
  })
})

describe('logs longer than what is kept', () => {
  it('come together as short ones do, whichever side goes over the border, or do not', { timeout: 120_000 }, () => {
    const quick = { rename: 6, move: 6, add: 0.3, connect: 0.2, undo: 0.1, redo: 0.1 }
    const over = { first: 0, second: 0, both: 0, fit: 0 }
    each(24, (random, seed) => {
      const long = work(new Side('s'), random, 6, { add: 3, connect: 1 })
      while (long.history.log.length < MAX_LOG - 6) work(long, random, 1, quick)
      const [f, g] = [[2, 24], [24, 2], [24, 24], [3, 4]][seed % 4]!
      const first = work(new Side('f', long.entries), random, f!, AN_HOUR)
      const second = work(new Side('g', long.entries), random, g!, { ...quick, undo: 2 })
      const [a, b] = [first, second].map((s) => s.history.log.length === MAX_LOG)
      if (a && b) over.both++
      else if (a) over.first++
      else if (b) over.second++
      const answer = bringTogether(first.entries, second.entries)
      if (!answer.fits) return
      over.fit++
      expect(idsOf(answer.entries).slice(first.entries.length)).toEqual(idsOf(second.entries.slice(long.entries.length)))
      const [ws, own] = [shown(replay(answer.entries)), shown(second.history)]
      // What the second named last is named so.
      for (const { id, name } of own.model.objects) {
        const was = shown(long.history).model.objects.find((o) => o.id === id)
        if (was && was.name !== name) expect(ws.model.objects.find((o) => o.id === id)?.name ?? name).toBe(name)
      }
      expect(bringTogether(answer.entries, second.entries)).toMatchObject({ fits: true, write: { first: false } })
    })
    if (only === undefined) for (const often of Object.values(over)) expect(often).toBeGreaterThan(0)
  })
})
