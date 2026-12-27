// What stays of a user's work when the server refuses one change of it for its size (J197): the
// core's (src/without_change.rs) against the reference, apps/web's lib/withoutChange.ts, on the
// changes the model's own tests make, which name everything a workspace can hold: flows, tags,
// decisions, interactions, UML and SysML. What it has to do is held by the reference's own spec, on
// boxes and lines; the schedules of workspaceLog.spec.ts take changes back at any moment.
import { MAX_LOG, commentEntry, moveEntry, replay, restoreEntry } from '@drillgram/model'
import type { LogEntry } from '@drillgram/model'
import { beforeAll, expect, it } from 'vitest'
import { withoutChange } from '../../../../apps/web/src/lib/withoutChange'
import type { SmallCore } from '../index'
import { loadBuild } from './builds'
import { drawnFor } from './byName'
import { chains } from './corpus'
import type { Chain } from './corpus'

let core: SmallCore
beforeAll(async () => {
  core = await loadBuild()
})

const AT = '2026-01-01T09:00:00.000Z'

/** A chain as a user's work: its changes, one of them made twice now and then, among steps back and forth and what is said. */
function workOf({ name, base, events }: Chain, round: number): LogEntry[] {
  const random = drawnFor(`${name} ${round}`)
  const entries: LogEntry[] = [{ id: 'base', type: 'change', at: AT, event: { type: 'workspaceBrought', workspace: base } }]
  let history = replay(entries)
  const took = (made: { entry?: LogEntry }) => {
    if (!made.entry) return
    entries.push(made.entry)
    history = replay([made.entry], history)
  }
  for (const [n, event] of events.entries()) {
    const change = (id: string) => took({ entry: { id, type: 'change', at: AT, event } })
    change(`e${n}`)
    const roll = random()
    if (roll < 0.12) change(`again${n}`)
    else if (roll < 0.3) took(moveEntry(history, Math.floor(random() * (history.log.length + 1)), `went${n}`))
    else if (roll < 0.33) took(restoreEntry(history, `restored${n}`))
    else if (roll < 0.45) {
      const { objects } = history.states[history.cursor]!.model
      const object = objects[Math.floor(random() * objects.length)]?.id
      took(commentEntry(history, { type: 'started', thread: `t${n}`, comment: 'c', view: 'landscape', at: { x: 1, y: 2 }, ...(object !== undefined && { card: { object, offset: { x: 0, y: 0 } } }), author: 'Ann', text: 'Why?' }, AT, `said${n}`))
    } else if (roll < 0.5 && history.comments.length > 0) took(commentEntry(history, { type: 'replied', thread: history.comments.at(-1)!.id, comment: `c${n}`, author: 'Bob', text: 'So.' }, AT, `answered${n}`))
  }
  return entries
}

/** What waits in a page on the core once its server refused, for its size, the first of what waited. */
function takenBack(before: LogEntry[], waiting: LogEntry[]): { entries: LogEntry[]; told: string[] } | { unported: string } {
  const opened = core.logs.open({ head: before.length, entries: before.map((entry, at) => ({ seq: at + 1, entry })), waiting: { after: before.length, entries: waiting }, limits: { largest: 1e9, least: 0 } })
  if (!('log' in opened)) return { unported: opened.unported }
  const { log } = opened
  try {
    const told: string[] = []
    let left = waiting
    let answer: ReturnType<SmallCore['logs']['give']> = opened
    for (;;) {
      if (answer.unported !== undefined) return { unported: answer.unported }
      let next: ReturnType<SmallCore['logs']['give']> | undefined
      for (const output of answer.outputs) {
        if (output.do === 'tell') told.push(output.problem)
        if (output.do === 'save') left = [...left.slice(0, output.keep), ...(output.put as LogEntry[])]
        // Halved until the first goes alone; what is sent after that is let be.
        if (output.do === 'append' && told.length === 0) next = core.logs.give(log, { do: 'failed', request: output.request, status: 413 })
        if (output.do === 'goOn') next = core.logs.give(log, { do: 'goOn' })
      }
      if (!next) return { entries: left, told }
      answer = next
    }
  } finally {
    core.logs.free(log)
  }
}

it('stays as in the reference, whatever was changed', { timeout: 600_000 }, () => {
  const counts = { taken: 0, stayed: 0, gone: 0, unported: 0 }
  const kinds: Record<string, [stayed: number, gone: number]> = {}
  for (const chain of chains()) {
    for (let round = 0; round < 2; round++) {
      const entries = workOf(chain, round)
      const random = drawnFor(`${chain.name} ${round} refused`)
      // The first, on which most is built, and one of the first half: then there is something after it.
      const changes = entries.flatMap((entry, at) => (entry.type === 'change' && at > 0 && at < entries.length - 1 ? [at] : []))
      const at = round === 0 ? changes[0] : changes[Math.floor((random() * changes.length) / 2)]
      if (at === undefined || entries.length > MAX_LOG) continue
      const [before, refused, later] = [entries.slice(0, at), entries[at]!, entries.slice(at + 1)]
      const wanted = withoutChange(replay(before), refused, later)
      const found = takenBack(before, [refused, ...later])
      if ('unported' in found) {
        counts.unported++
        continue
      }
      const where = `${chain.name}, round ${round}, without ${refused.id}`
      expect(found.entries, where).toEqual(wanted.entries)
      expect(found.told, where).toEqual([wanted.more ? 'takenBackWithMore' : 'takenBack'])
      counts.taken++
      const stay = new Set(wanted.entries.map(({ id }) => id))
      for (const entry of later) {
        if (entry.type !== 'change') continue
        const stays = stay.has(entry.id)
        counts[stays ? 'stayed' : 'gone']++
        ;(kinds[entry.event.type] ??= [0, 0])[stays ? 0 : 1]++
      }
    }
  }
  // Half of what these came to; the kinds of change that went with what they needed.
  expect(counts).toMatchObject({ taken: expect.toSatisfy((n: number) => n > 2000), stayed: expect.toSatisfy((n: number) => n > 17_000), gone: expect.toSatisfy((n: number) => n > 850), unported: 0 })
  expect(Object.values(kinds).filter(([, gone]) => gone > 0).length).toBeGreaterThan(30)
})
