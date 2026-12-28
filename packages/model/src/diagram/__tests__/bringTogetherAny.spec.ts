import { describe, expect, it } from 'vitest'
import { bringTogether } from '../bringTogether'
import type { Together } from '../bringTogether'
import { MAX_LOG, record } from '../history'
import type { History } from '../history'
import { replay } from '../log'
import type { LogEntry } from '../log'
import { readLogFile, writeLogFile } from '../logFile'
import { ANYTHING, AN_HOUR, Side, streamOf, twoSides, work } from '../testing/twoSides'
import type { Random } from '../testing/twoSides'
import { ROOT_VIEW_ID } from '../workspace'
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
/** The ids of what a log says was left out. */
const leftIn = (entries: readonly LogEntry[]) => entries.flatMap((e) => (e.type === 'leftOut' ? [e.entry] : []))
/** The ids of a log's entries, but for those that say so. */
const workIn = (entries: readonly LogEntry[]) => entries.flatMap((e) => (e.type === 'leftOut' ? [] : [e.id]))
const drawn = (random: Random, seed: number) =>
  twoSides(random, { start: Math.floor(random() * 12), first: 1 + Math.floor(random() * 6), second: 1 + Math.floor(random() * 6), habits: seed % 2 ? AN_HOUR : ANYTHING })

/** Where the first's log is not written nobody is told anything: so there is nothing to tell. Who keeps the notice relies on it (apps/server/internal/gitsync, `together`). */
const silent = ({ write, leftOut, overwritten, landed }: Together) => {
  if (!write.first) expect({ leftOut, overwritten, landed }).toEqual({ leftOut: [], overwritten: [], landed: [] })
}

describe('two logs that went apart', { timeout: 60_000 }, () => {
  it('come together with every entry of both, or it is said which was left out and why', () => {
    const counts = { whole: 0, left: 0, needing: 0, gone: 0 }
    each(4000, (random, seed) => {
      const { shared, first, second } = drawn(random, seed)
      const [before, beforeToo] = [structuredClone(first.entries), structuredClone(second.entries)]
      const answer = bringTogether(first.entries, second.entries)
      expect([first.entries, second.entries]).toEqual([before, beforeToo])
      if (!answer.fits) {
        // Two that do not start alike are not one workspace's: nothing else keeps these apart.
        expect([answer.misfit.reason, shared.entries.length]).toEqual(['noSharedStart', 0])
        return
      }
      expect(answer.entries.slice(0, first.entries.length)).toEqual(first.entries)
      const left = answer.leftOut.map((one) => one.entry)
      counts[left.length > 0 ? 'left' : 'whole']++
      expect(answer.write.second || left.length === 0).toBe(true)
      silent(answer)
      expect(leftIn(answer.entries)).toEqual(left)
      // In the second's order, each there or said to be left out where it stood.
      expect(answer.entries.slice(first.entries.length).map((e) => (e.type === 'leftOut' ? e.entry : e.id))).toEqual(idsOf(second.entries.slice(shared.entries.length)))
      for (const one of answer.leftOut) {
        if (one.needs !== undefined) {
          counts.needing++
          expect(left.slice(0, left.indexOf(one.entry))).toContain(one.needs)
        }
        if (one.noEffect) counts.gone++
      }
    })
    if (only === undefined) {
      expect(Math.min(counts.whole, counts.left)).toBeGreaterThan(200)
      expect(Math.min(counts.needing, counts.gone)).toBeGreaterThan(5)
    }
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
      const made = answer.leftOut.length > 0 ? [] : shown(second.history).model.objects.filter((o) => !had.has(o.id)).map((o) => o.name)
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
      if (!answer.fits || answer.leftOut.length > 0) return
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
      if (seed % 2 || answer.leftOut.length > 0) return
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
        const { fits, entries, write, leftOut } = bringTogether(answer.entries, one) as Together
        expect({ fits, entries, write: write?.first, leftOut }).toEqual({ fits: true, entries: answer.entries, write: false, leftOut: [] })
        silent(bringTogether(answer.entries, one) as Together)
      }
      again(first.entries)
      again(second.entries)
      again(answer.entries)
      // The same work in another order, as where both were the first.
      const other = bringTogether(second.entries, first.entries)
      if (!other.fits) return
      const crossed = bringTogether(answer.entries, other.entries)
      if (crossed.fits) silent(crossed)
    })
  })
})

describe('any number of parties and one file', { timeout: 60_000 }, () => {
  interface Party {
    side: Side
    /** A server's own log only grows, and the file becomes it; a device takes the file's. One server a file at most. */
    server: boolean
  }
  /** One turn of a party: what it writes to the file, and whether it did. */
  function turn(file: LogEntry[], { side, server }: Party): { file: LogEntry[]; wrote: boolean; left: string[] } {
    const joined = server ? bringTogether(side.entries, file) : bringTogether(file, side.entries)
    if (!joined.fits) throw new Error(joined.misfit.reason)
    side.take(joined.entries)
    return { file: joined.entries, wrote: server ? joined.write.second : joined.write.first, left: joined.leftOut.map((one) => one.entry) }
  }

  it('stop writing: each writes once at most, in the first round, all come to the same bytes, and nothing comes back', () => {
    const counts = { left: 0, takenBack: 0 }
    each(1500, (random, seed) => {
      const habits = { ...AN_HOUR, deleteBox: 4, edit: 12 }
      const start = work(new Side('s').do({ type: 'objectAdded', view: ROOT_VIEW_ID, kind: 'box', name: 'Shop' }), random, 6, habits)
      let file: LogEntry[] = [...start.entries]
      const parties: Party[] = Array.from({ length: 2 + (seed % 4) }, (_, i) => ({ side: work(new Side('abcde'[i]!, start.entries), random, 2 + Math.floor(random() * 4), habits), server: false }))
      if (seed % 3 > 0) parties[Math.floor(random() * parties.length)]!.server = true
      const work0 = new Set([start, ...parties.map((p) => p.side)].flatMap((side) => idsOf(side.entries)))
      const left = new Set<string>()
      const bytes = () => [file, ...parties.map((p) => p.side.entries)].map((entries) => writeLogFile('W', entries))
      for (let round = 1; round <= 4; round++) {
        const before = bytes()
        for (const party of parties) {
          const done = turn(file, party)
          file = done.file
          for (const entry of done.left) {
            // What was left out once is told once.
            expect(left.has(entry)).toBe(false)
            left.add(entry)
          }
          if (round > 1) expect([done.wrote, done.left]).toEqual([false, []])
        }
        if (round > 2) expect(bytes()).toEqual(before)
      }
      counts.left += left.size
      // One log for all, byte for byte, which has everything that anybody did, or says that it was left out.
      expect(new Set(bytes()).size).toBe(1)
      expect(new Set(leftIn(file))).toEqual(left)
      expect(new Set([...workIn(file), ...left])).toEqual(work0)
      expect(workIn(file).filter((id) => left.has(id!))).toEqual([])
      // Nor does it come back where a party still has its old log, and what was in the way is taken back.
      const undone = new Side('u', file).undo(3).entries
      for (const { side } of parties) {
        const old = new Side('o', [...start.entries, ...side.entries.filter((e) => work0.has(e.id) && !start.entries.includes(e))])
        const late = bringTogether(undone, old.entries)
        if (!late.fits) continue
        counts.takenBack++
        for (const id of workIn(late.entries)) expect(left.has(id!)).toBe(false)
      }
    })
    if (only === undefined) expect(Math.min(counts.left, counts.takenBack)).toBeGreaterThan(300)
  })

  it('come to the same bytes from the same two logs, whoever starts the sync and however often, and however a store writes them down', () => {
    each(1000, (random, seed) => {
      const { first: server, second: device } = drawn(random, seed)
      const stored = (entries: readonly LogEntry[]) => entries.map((entry) => Object.fromEntries(Object.entries({ ...entry, who: 'Ann' }).reverse()) as unknown as LogEntry)
      const one = bringTogether(server.entries, device.entries)
      if (!one.fits) return
      const bytes = writeLogFile('W', one.entries)
      // Started from the file that changed, or from the server that did; read from a database, or from the file.
      for (const [a, b] of [[stored(server.entries), device.entries], [server.entries, stored(device.entries)], [readLogFile(writeLogFile('W', server.entries)).entries, readLogFile(writeLogFile('W', device.entries)).entries]] as const) {
        const other = bringTogether(a, b) as Together
        expect(writeLogFile('W', other.entries)).toBe(bytes)
        expect(other.leftOut).toEqual(one.leftOut)
      }
      // The device takes it first or the server does, and once more: nothing moves.
      for (const [a, b] of [[one.entries, device.entries], [one.entries, server.entries], [server.entries, one.entries], [one.entries, one.entries]] as const) {
        expect(writeLogFile('W', (bringTogether(a, b) as Together).entries)).toBe(bytes)
      }
    })
  })

  it('go on working while they sync: the file ends with what every one of them did, or says what was left out', () => {
    let entries = 0
    each(300, (random) => {
      const habits = { add: 4, connect: 3, label: 3, rename: 2, move: 2, addInside: 1, comment: 1, undo: 0.3 }
      const start = work(new Side('s').do({ type: 'objectAdded', view: ROOT_VIEW_ID, kind: 'box', name: 'Shop' }), random, 5, habits)
      let file: LogEntry[] = [...start.entries]
      const devices = ['a', 'b', 'c'].map((name) => ({ side: work(new Side(name, start.entries), random, 2, habits) }))
      const did = new Set<string | undefined>()
      for (let round = 0; round < 6; round++) {
        for (const device of devices) {
          const answer = bringTogether(file, device.side.entries)
          if (!answer.fits) throw new Error(answer.misfit.reason)
          for (const id of idsOf(device.side.entries)) did.add(id)
          file = answer.entries
          // While the sync ran somebody worked on: then the device keeps its own log for this time.
          if (round < 5 && random() < 0.5) work(device.side, random, 1, habits)
          else device.side.take(file)
        }
      }
      const there = new Set([...idsOf(file), ...leftIn(file)])
      for (const id of did) expect(there.has(id!)).toBe(true)
      entries += file.length
    })
    if (only === undefined) expect(entries).toBeGreaterThan(3000)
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
      expect(answer.entries.slice(first.entries.length).map((e) => (e.type === 'leftOut' ? e.entry : e.id))).toEqual(idsOf(second.entries.slice(long.entries.length)))
      if (answer.leftOut.length > 0) return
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
