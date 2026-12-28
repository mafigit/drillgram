// A workspace's whole log as a file (src/together/file.rs): the core's against the reference's
// (packages/model, logFile.ts), byte for byte as written and word for word as read or refused. What
// the file has to hold is said by the reference's own spec.
import { WorkspaceFileError, readLogFile, readWorkspaceFile, writeLogFile, writeWorkspaceFile } from '@drillgram/model'
import type { LogEntry } from '@drillgram/model'
import { beforeAll, describe, expect, it } from 'vitest'
import { AN_HOUR, AT, streamOf, twoSides } from '../../../model/src/diagram/testing/twoSides'
import { loadCore } from '../index'
import type { Core } from '../index'
import { moduleOf } from './builds'

let core: Core
beforeAll(async () => {
  core = await loadCore(await moduleOf('full'))
})

/** What the reference reads, or the words it refuses it in. */
function byModel(text: string): unknown {
  try {
    return readLogFile(text)
  } catch (error) {
    if (error instanceof WorkspaceFileError) return { refused: error.message }
    throw error
  }
}
const file = (more: object) => JSON.stringify({ format: 'drillgram-workspace', version: 2, name: 'W', entries: [], ...more })
const written = (name: string, entries: readonly unknown[]) => writeLogFile(name, entries as LogEntry[])

describe('a log as a file', () => {
  it('is the reference’s, byte for byte, and read as it does, for what people do', () => {
    let entries = 0
    for (let seed = 0; seed < 300; seed++) {
      const { first } = twoSides(streamOf(seed * 7907 + 11), { start: 10, habits: AN_HOUR })
      const text = written(`Workspace ${seed}`, first.entries)
      expect(core.logFile.write(`Workspace ${seed}`, first.entries)).toEqual({ text })
      expect(core.logFile.read(text)).toEqual({ name: `Workspace ${seed}`, entries: first.entries })
      entries += first.entries.length
    }
    expect(entries).toBeGreaterThan(2000)
  })

  it('is the reference’s for any JSON: fields in any order and of any name, every form of a number', () => {
    const random = streamOf(5)
    const pick = <T>(list: readonly T[]) => list[Math.floor(random() * list.length)]!
    const PIECES = ['Shop', ' ', 'É', 'ﬁ', '🙂', '\uffee', '\u2028', '"', '\\', '\u0007', '\u007f', '\ufeff', '\u0085', 'x'.repeat(60)]
    const text = () => Array.from({ length: Math.floor(random() * 6) }, () => pick(PIECES)).join('')
    const value = (deep: number): unknown => {
      const roll = random()
      if (roll < 0.2) return text()
      if (roll < 0.5) return pick([0, -0, 1.5, 1e21, 1e-7, 123456789012, -2.5e-9, 0.1 + 0.2, 5e-324, 1.7976931348623157e308, 2 ** 53, random() * 10 ** Math.floor(random() * 40 - 20)])
      if (roll < 0.6) return pick([true, false, null])
      if (deep > 3) return {}
      return roll < 0.75 ? Array.from({ length: Math.floor(random() * 4) }, () => value(deep + 1)) : fields(deep)
    }
    const fields = (deep: number): object => Object.fromEntries(Array.from({ length: Math.floor(random() * 6) }, () => [pick([text(), String(Math.floor(random() * 30)), '01', 'who', '-1', '4294967295', '🙂', '\uffee']), value(deep + 1)]))
    for (let n = 0; n < 3000; n++) {
      const name = text()
      const entries = Array.from({ length: Math.floor(random() * 5) }, () => (random() < 0.5 ? { type: pick(['cleared', 'leftOut', 'change']), ...fields(0) } : fields(0)))
      const one = written(name, entries)
      const answer = core.logFile.write(name, entries as LogEntry[])
      if (!('text' in answer) || answer.text !== one) expect(answer).toEqual({ text: one })
      expect(core.logFile.read(one)).toEqual(JSON.parse(JSON.stringify(readLogFile(one))))
    }
  })

  it.each([
    ['nothing', ''],
    ['a merge left open', written('W', [{ type: 'cleared' }]).replace('{"type"', '<<<<<<< ours\n{"type"')],
    ['a list', '[]'],
    ['an object', '{}'],
    ['another format', file({ format: 'other' })],
    ['no list of entries', file({ entries: {} })],
    ['an entry that is none', file({ entries: [{ type: 'cleared' }, null] })],
    ['a list for an entry', file({ entries: [[]] })],
    ['a later version', file({ version: 3 })],
    ['a version that is no number', file({ version: '2' })],
    ['no version', file({ version: undefined })],
    ['half a version', file({ version: 1.5 })],
    ['a version as a decimal', '{"format":"drillgram-workspace","version":2.0,"entries":[]}'],
    ['a member of a later one', file({ later: 1 })],
    ['a member of a later one and an entry that is none', file({ later: 1, entries: [7] })],
    ['no name', file({ name: 7 })],
    ['an endless name', file({ name: `${'x'.repeat(199)} y` })],
    ['an exported one', writeWorkspaceFile('Shop', [{ type: 'cleared' }, { id: 'a', type: 'wentTo', position: 0 }], AT)],
    ['the names of accounts', file({ entries: [{ id: 'a', type: 'change', who: 'Ann', event: { who: 'x' } }, { type: 'cleared', who: 7 }] })],
    ['the first version with a clear', file({ version: 1, entries: [{ id: 'a', type: 'later' }, { type: 'cleared' }, {}] })],
  ])('with %s is read or refused as the reference does', (_what, text) => {
    expect(core.logFile.read(text)).toEqual(byModel(text))
  })

  it.each([
    ['the whole log of one kept in step', written('W', [{ id: 'o', type: 'wentTo', position: 0 }, { type: 'cleared' }, { id: 'a', type: 'wentTo', position: 0 }, { id: 'l', type: 'leftOut', entry: 'x' }, { id: 'l', type: 'leftOut' }, { id: 'p', type: 'pinned' }])],
    ['one exported with what was left out', writeWorkspaceFile('Shop', [{ id: 'l', type: 'leftOut', entry: 'x' }], AT)],
    ['a later version', file({ version: 3 })],
    ['half a version', file({ version: 1.5 })],
    ['a member of a later one', file({ later: 1 })],
    ['a member nobody knows, in version 1', file({ version: 1, later: 1 })],
    ['what is no entry', file({ entries: [null, 7] })],
  ])('opens as an exported one does, or is refused, as in the reference: %s', (_what, text) => {
    const byModel = () => {
      try {
        return readWorkspaceFile(text)
      } catch (error) {
        return { refused: (error as Error).message }
      }
    }
    expect(core.readWorkspaceFile(text)).toEqual(byModel())
  })

  it('is not written with what is no entry, and says what the core cannot hold', () => {
    expect(core.logFile.write('W', [null] as unknown as LogEntry[])).toEqual({ refused: 'This is not a workspace of Drillgram.' })
    expect(core.logFile.write('W', [{ type: '\ud800' }] as unknown as LogEntry[])).toHaveProperty('unported')
    expect(core.logFile.read(file({ name: '\ud800' }))).toHaveProperty('unported')
  })
})
