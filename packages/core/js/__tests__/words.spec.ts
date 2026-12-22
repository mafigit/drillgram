// What a change did, in words (`describeEvent`, and `deletedText` for the chip with its Undo), in the
// core against the reference: every change of the corpus on its workspace, and the entries of logs
// the core keeps, any stretch of them asked for at once.
import { deletedText, describeEvent } from '@drillgram/model'
import type { Workspace, WorkspaceEvent } from '@drillgram/model'
import { beforeAll, describe, expect, it } from 'vitest'
import type { ChangeWords, SmallCore } from '../index'
import { loadBuild } from './builds'
import { chains, corpusCases } from './corpus'
import { CRAFTED } from './crafted'
import { seeded } from './logWorld'

let core: SmallCore
beforeAll(async () => {
  core = await loadBuild()
})

/** What the reference says; nothing where it throws. */
function reference(before: Workspace, event: WorkspaceEvent): ChangeWords | undefined {
  try {
    const deleted = deletedText(before, event)
    return { says: describeEvent(before, event), ...(deleted !== undefined && { deleted }) }
  } catch {
    return undefined
  }
}

describe('what a change did, in words', () => {
  it('is said of every change of the corpus as the reference says it', () => {
    const cases = [
      ...corpusCases().map(({ file, line }) => ({ file, line })),
      ...CRAFTED.map(({ why, workspace, event }) => ({ file: `crafted: ${why}`, line: JSON.stringify({ workspace, event }) })),
    ]
    const counts = { said: 0, deleted: 0, along: 0, unported: 0 }
    const kinds = new Set<string>()
    const wrong: string[] = []
    for (const { file, line } of cases) {
      const { workspace, event } = JSON.parse(line) as { workspace: Workspace; event: WorkspaceEvent }
      const [ours, model] = [core.words(line), reference(workspace, event)]
      if ('unported' in ours) {
        counts.unported++
        continue
      }
      if (!model || ours.says !== model.says || ours.deleted !== model.deleted) {
        if (wrong.length < 5) wrong.push(`${file}: ${event.type}: ${JSON.stringify(ours)}, the reference ${JSON.stringify(model)}`)
        continue
      }
      counts.said++
      kinds.add(event.type)
      if (model.deleted !== undefined) counts.deleted++
      if (model.deleted?.includes(', and ')) counts.along++
    }
    console.info(`words: ${JSON.stringify({ ...counts, kinds: kinds.size })}`)
    expect(wrong).toEqual([])
    // A little under what it came to on 2026-12-22 (22,528 of 84 kinds, 1,639 deletes, 11 that took steps along; 244 not said).
    expect(counts.said).toBeGreaterThan(22_000)
    expect(kinds.size).toBeGreaterThanOrEqual(84)
    expect(counts.deleted).toBeGreaterThan(1_600)
    expect(counts.along).toBeGreaterThanOrEqual(11)
    expect(counts.unported).toBeLessThan(260)
  })

  it('is said of any stretch of a log the core keeps', () => {
    const random = seeded(4122)
    const counts = { logs: 0, said: 0, unported: 0 }
    for (const { file, base, events } of chains().filter((_, at) => at % 4 === 0)) {
      const entries = [{ type: 'workspaceBrought', workspace: base } as WorkspaceEvent, ...events].map((event, at) => ({ seq: at + 1, entry: { id: `e${at}`, type: 'change', at: '2026-01-01T00:00:00.000Z', event } }))
      const opened = core.logs.open({ head: entries.length, entries })
      if ('unported' in opened) continue
      // What the log made of them: a change that changed nothing is none of its entries, and labels join.
      const log = opened.shown.log.put as { event: WorkspaceEvent }[]
      const [a, b] = [Math.floor(random() * (log.length + 1)), Math.floor(random() * (log.length + 1))]
      const [from, to] = random() < 0.3 ? [0, log.length] : [Math.min(a, b), Math.max(a, b)]
      const said = core.logs.words(opened.log, from, to)
      expect(said.length, file).toBe(to - from)
      said.forEach((words, at) => {
        if ('unported' in words) return void counts.unported++
        counts.said++
        expect(words, `${file}, entry ${from + at}`).toEqual(reference(core.logs.state(opened.log, from + at), log[from + at]!.event))
      })
      expect(core.logs.words(opened.log, log.length, log.length + 5)).toEqual([])
      core.logs.free(opened.log)
      counts.logs++
    }
    console.info(`words of logs: ${JSON.stringify(counts)}`)
    expect(counts.logs).toBeGreaterThan(500)
    expect(counts.said).toBeGreaterThan(1_900)
    expect(counts.unported).toBeLessThan(10)
  })
})
