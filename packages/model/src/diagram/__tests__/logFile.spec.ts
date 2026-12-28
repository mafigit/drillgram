import { describe, expect, it } from 'vitest'
import fc from 'fast-check'
import { bringTogether } from '../bringTogether'
import { readFolderFile, readLogFile, writeFolderFile, writeLogFile } from '../logFile'
import type { LogEntry } from '../log'
import { AN_HOUR, AT, Side, streamOf, twoSides, work } from '../testing/twoSides'
import { ROOT_VIEW_ID } from '../workspace'
import { WorkspaceFileError, readWorkspaceFile, writeWorkspaceFile } from '../workspaceFile'

// A workspace's whole log as a file (../logFile.ts), the one that is kept in step with others.

const change = (id: string, name: string): LogEntry => ({ id, type: 'change', at: AT, event: { type: 'objectAdded', view: ROOT_VIEW_ID, kind: 'box', name } })
const LOG: LogEntry[] = [{ type: 'cleared' }, change('a', 'Shop'), change('b', 'Bank'), { id: 'c', type: 'wentTo', position: 1 }]
/** Entries this version does not know: of a kind to come, with a field to come, and none it could play. */
const LATER = [{ id: 'l', type: 'setAside', entries: ['x', 'y'] }, { id: 'p', type: 'pinned', deep: [{ b: 1, a: null }] }, { ...change('q', 'Mail'), later: true }, { id: 'w', type: 'wentTo', position: -1 }, {}] as unknown as LogEntry[]
/** What says that an entry was left out where logs were brought together. */
const LEFT: LogEntry = { id: 'left x', type: 'leftOut', entry: 'x' }
const file = (more: object) => JSON.stringify({ format: 'drillgram-workspace', version: 2, name: 'W', entries: [], ...more })

/** The same value with the fields of every object the other way round, as a database may give them back. */
const turned = (value: unknown): unknown =>
  Array.isArray(value) ? value.map(turned) : typeof value === 'object' && value !== null ? Object.fromEntries(Object.entries(value).reverse().map(([key, one]) => [key, turned(one)])) : value

describe('a log as a file', () => {
  it('leaves the names of the accounts to the server, which has them in its own log', () => {
    const { first, second } = twoSides(streamOf(3), { habits: { add: 1 } })
    const server = first.entries.map((entry) => ({ ...entry, who: 'Ann' })) as LogEntry[]
    const answer = bringTogether(server, readLogFile(writeLogFile('W', [...server, ...second.entries.slice(-2)])).entries)
    expect(answer).toMatchObject({ fits: true, write: { first: true, second: false } })
    expect((answer as { entries: LogEntry[] }).entries).toEqual([...server, ...second.entries.slice(-2)])
  })

  it('holds every entry: what says that all before was deleted, and what this version does not know', () => {
    const entries = [change('old', 'Old'), ...LOG, ...LATER]
    expect(readLogFile(writeLogFile('Bookshop', entries))).toEqual({ name: 'Bookshop', entries })
  })

  it('says what it is, an entry a line, and not when it was written', () => {
    expect(writeLogFile('Bookshop', LOG)).toBe(
      [
        '{"format":"drillgram-workspace","version":2,"name":"Bookshop","entries":[',
        '{"type":"cleared"},',
        `{"at":"${AT}","event":{"kind":"box","name":"Shop","type":"objectAdded","view":"${ROOT_VIEW_ID}"},"id":"a","type":"change"},`,
        `{"at":"${AT}","event":{"kind":"box","name":"Bank","type":"objectAdded","view":"${ROOT_VIEW_ID}"},"id":"b","type":"change"},`,
        '{"id":"c","position":1,"type":"wentTo"}',
        ']}',
        '',
      ].join('\n'),
    )
    expect(writeLogFile('Empty', [])).toBe('{"format":"drillgram-workspace","version":2,"name":"Empty","entries":[]}\n')
  })

  it('is the same bytes for the same log, in whatever order a store gives the fields back', () => {
    const entries = [...LOG, ...LATER]
    expect(writeLogFile('W', turned(entries) as LogEntry[])).toBe(writeLogFile('W', entries))
  })

  it('names no account: neither says it who made a change, nor is a file believed that does', () => {
    const named = LOG.map((entry) => (entry.type === 'change' ? { ...entry, who: 'ann@example.org' } : entry))
    expect(writeLogFile('W', named)).toBe(writeLogFile('W', LOG))
    // One written by hand, and one somebody exported.
    for (const version of [1, 2]) expect(readLogFile(file({ version, entries: named })).entries).toEqual(LOG)
    // What the change itself says stays.
    const said = [{ id: 's', type: 'comment', at: AT, event: { type: 'started', author: 'Ann', who: 'x' } }] as unknown as LogEntry[]
    expect(readLogFile(writeLogFile('W', said)).entries).toEqual(said)
  })

  it('goes on where it ended: what was there stays, line for line', () => {
    const [before, after] = [LOG, [...LOG, change('d', 'Mail')]].map((entries) => writeLogFile('W', entries).split('\n')) as [string[], string[]]
    expect(after.slice(0, before.length - 3)).toEqual(before.slice(0, -3))
    expect(after[before.length - 3]).toBe(`${before.at(-3)},`)
  })

  it('opens as a file somebody exported does: what makes the workspace of today', () => {
    // An app from before version 2 refuses it in words, as this one refuses version 3.
    expect(readWorkspaceFile(writeLogFile('W', [change('old', 'Old'), ...LOG, LEFT, ...LATER]))).toEqual({ name: 'W', entries: [...LOG.slice(1), LEFT, { ...change('q', 'Mail'), later: true }] })
  })

  it('is kept whole in a folder, where an exported one stays one until something is left out', () => {
    const entries = [change('old', 'Old'), ...LOG, LEFT, ...LATER]
    const whole = readFolderFile(writeLogFile('W', entries))
    expect(whole).toEqual({ name: 'W', entries, whole: true })
    expect(writeFolderFile('W', [...entries, change('n', 'New')], { whole: true, at: AT })).toBe(writeLogFile('W', [...entries, change('n', 'New')]))
    // It stays so with nothing in it.
    expect(readFolderFile(writeFolderFile('W', [], { whole: true, at: AT }))).toMatchObject({ whole: true })
    const exported = writeWorkspaceFile('W', LOG, AT)
    expect(readFolderFile(exported)).toEqual({ name: 'W', entries: LOG.slice(1), whole: false })
    expect(writeFolderFile('W', LOG, { whole: false, at: AT })).toBe(exported)
    expect(readFolderFile(writeFolderFile('W', [...LOG.slice(1), LEFT], { whole: false, at: AT }))).toEqual({ name: 'W', entries: [...LOG.slice(1), LEFT], whole: true })
    for (const text of ['{', file({ version: 3 }), file({ later: 1 }), file({ entries: [null] })]) expect(() => readFolderFile(text), text).toThrow(WorkspaceFileError)
  })

  it('may be a file somebody exported, its log whole', () => {
    const exported = writeWorkspaceFile('Bookshop', LOG, AT)
    expect(readLogFile(exported)).toEqual({ name: 'Bookshop', entries: LOG.slice(1) })
    expect(readLogFile(file({ version: 1, entries: LATER })).entries).toEqual(LATER)
  })

  it('is refused where it is of a later version, or says more than this version could keep', () => {
    for (const more of [{ version: 3 }, { version: '2' }, { version: undefined }, { later: 1 }]) {
      expect(() => readLogFile(file(more)), JSON.stringify(more)).toThrow(WorkspaceFileError)
      expect(() => readLogFile(file(more)), JSON.stringify(more)).toThrow(/newer version/)
    }
  })

  it('is refused where it is no workspace, or broken', () => {
    const merged = writeLogFile('W', LOG).replace('{"id":"c"', '<<<<<<< ours\n{"id":"c"')
    for (const text of ['', merged, '[]', '{}', file({ format: 'other' }), file({ entries: {} }), file({ entries: [LOG[0], null] }), file({ entries: ['text'] }), file({ entries: [[]] })]) {
      expect(() => readLogFile(text), text).toThrow(WorkspaceFileError)
      expect(() => readLogFile(text), text).toThrow(/not a workspace of Drillgram/)
    }
    // Nor is such a one written.
    expect(() => writeLogFile('W', [null] as unknown as LogEntry[])).toThrow(WorkspaceFileError)
  })

  it('is written as it was read, whatever it holds and however it is called (property)', () => {
    const entry = fc.dictionary(fc.string(), fc.jsonValue()) as fc.Arbitrary<unknown> as fc.Arbitrary<LogEntry>
    fc.assert(
      fc.property(fc.oneof(fc.string(), fc.string({ minLength: 195, maxLength: 205 }), fc.constant(`${'x'.repeat(199)} y`)), fc.array(entry, { maxLength: 8 }), (name, entries) => {
        const text = writeLogFile(name, entries)
        const read = readLogFile(text)
        expect(read.entries).toEqual(JSON.parse(JSON.stringify(entries.map((one) => Object.fromEntries(Object.entries(one).filter(([key]) => key !== 'who'))))))
        expect(writeLogFile(read.name, read.entries)).toBe(text)
        expect(writeLogFile(name, turned(entries) as LogEntry[])).toBe(text)
      }),
    )
  })

  it('brings two sides together as their logs would be', () => {
    for (let seed = 0; seed < 100; seed++) {
      const { first, second } = twoSides(streamOf(seed * 31 + 7), { habits: AN_HOUR })
      const answer = bringTogether(first.entries, second.entries)
      expect(bringTogether(readLogFile(writeLogFile('W', first.entries)).entries, readLogFile(writeLogFile('W', second.entries)).entries)).toEqual(answer)
      if (answer.fits) expect(bringTogether(readLogFile(writeLogFile('W', answer.entries)).entries, answer.entries)).toMatchObject({ write: { first: false, second: false }, same: true })
    }
    const over = work(new Side('o', new Side('s').startOver().entries), streamOf(1), 5, AN_HOUR).entries
    expect(readLogFile(writeLogFile('W', over)).entries[0]).toEqual({ type: 'cleared' })
  })
})
