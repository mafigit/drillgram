// The check somebody runs over their own workspaces (bin/check-logs, js/logCheck.ts): it finds what
// they saved in the forms it is saved in, finds where the core does not do as the model does, and
// says nothing of what is in them.
import { execFile } from 'node:child_process'
import { mkdir, mkdtemp, readFile, readdir, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { ROOT_VIEW_ID, applyEvent, emptyWorkspace, serializeHistory, record, startHistory, writeDiagramFile, writeWorkspaceFile } from '@drillgram/model'
import type { LogEntry, WorkspaceEvent } from '@drillgram/model'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import type { SmallCore } from '../index'
import { checked, savedIn } from '../logCheck'
import { loadBuild } from './builds'

let core: SmallCore
let folder: string
beforeAll(async () => {
  core = await loadBuild()
  folder = await mkdtemp(join(tmpdir(), 'drillgram-check-'))
})
afterAll(() => rm(folder, { recursive: true }))

const AT = '2026-12-23T08:00:00.000Z'
const add = (name: string): WorkspaceEvent => ({ type: 'objectAdded', view: ROOT_VIEW_ID, kind: 'softwareSystem', name })
const change = (id: string, event: unknown) => ({ id, type: 'change', at: AT, event }) as LogEntry
const LOG = [change('1', add('Secret plan')), change('2', add('Hidden bank')), { id: '3', type: 'wentTo', position: 1 } as LogEntry]
/** The model takes this change of an empty workspace; the core says it does not know it. */
const STRANGE = change('4', { type: 'exampleLoaded', edition: 'Secret edition' })
const workspace = applyEvent(emptyWorkspace(), add('Secret plan'))
const rows = (...logs: LogEntry[][]) => logs.flatMap((log, id) => log.map((entry, at) => ({ workspace_id: `w${id}`, seq: at + 1, at: AT, user_id: null, entry })))
const lines = (list: unknown[]) => list.map((one) => JSON.stringify(one)).join('\n')

describe('what is saved in a file', () => {
  it('is found in every form the app and the server save it in', () => {
    expect(savedIn(writeWorkspaceFile('Team', LOG, AT))).toEqual([{ log: LOG }])
    expect(savedIn(writeDiagramFile({ name: 'Team', view: ROOT_VIEW_ID, workspace }, AT))).toEqual([{ workspace: JSON.stringify(workspace) }])
    const dump = rows(LOG, [STRANGE])
    // Rows of a table come in any order.
    for (const text of [lines(dump), JSON.stringify(dump), lines([...dump].reverse())]) expect(savedIn(text)).toEqual(expect.arrayContaining([{ log: LOG }, { log: [STRANGE] }]))
    expect(savedIn(lines(rows([STRANGE])))).toEqual([{ log: [STRANGE] }])
    // An answer of the server's API, and what a browser kept before there was one.
    expect(savedIn(JSON.stringify({ head: 3, entries: LOG.map((entry, at) => ({ seq: at + 1, entry })) }))).toEqual([{ log: LOG }])
    const history = serializeHistory(record(startHistory(emptyWorkspace()), add('Shop'), AT))
    expect(savedIn(history)).toEqual([{ history }])
    expect(savedIn(JSON.stringify(workspace))).toEqual([{ workspace: JSON.stringify(workspace) }])
    for (const other of ['', 'Secret plan', '{"a":1}', '[]', '[1]', '5', 'null']) expect(savedIn(other), other).toEqual([])
  })
})

describe('the core against the model', () => {
  it('is alike over what both read, and over what both refuse', () => {
    expect(checked(core, { log: LOG })).toBe('alike')
    expect(checked(core, { log: [] })).toBe('alike')
    expect(checked(core, { workspace: JSON.stringify(workspace) })).toBe('alike')
    expect(checked(core, { workspace: '{"model":{}}' })).toBe('refused')
  })

  it('names the kind of thing that differs, and nothing of what is in it', () => {
    const wrong = (change: Partial<SmallCore['logs']>): SmallCore => ({ ...core, logs: { ...core.logs, ...change } })
    const state = core.logs.state
    const said = [
      checked(core, { log: [STRANGE, ...LOG] }),
      checked(wrong({ open: () => ({ unported: 'the box "Secret plan"' }) }), { log: LOG }),
      checked(wrong({ state: (log, at) => (at === 2 ? applyEvent(state(log, at), add('Secret third')) : state(log, at)) }), { log: LOG }),
      checked(wrong({ state: (log, at) => (at === 0 ? workspace : state(log, at)) }), { log: LOG }),
      checked(wrong({ words: (log, from, to) => core.logs.words(log, from, to).map(() => ({ says: 'Secret words' })) }), { log: LOG }),
      checked({ ...core, parseHistory: () => ({ refused: 'Secret' }) }, { workspace: JSON.stringify(workspace) }),
      checked({ ...core, parseHistory: () => ({ unported: 'Secret "plan"' }) }, { workspace: JSON.stringify(workspace) }),
    ]
    expect(said).toEqual([
      { differs: 'the core does not open it: an edition that is no number' },
      { differs: 'the core does not open it: for a reason that names something in it' },
      { differs: 'objects after a change objectAdded' },
      { differs: 'what its history begins with' },
      { differs: 'the words for a change objectAdded' },
      { differs: 'the core refuses it' },
      { differs: 'the core does not read it: for a reason that names something in it' },
    ])
    // Each log is let go of again.
    expect(core.logs.kept()).toBe(0)
  })
})

describe('bin/check-logs', () => {
  const run = (...paths: string[]) =>
    new Promise<{ code: number; out: string }>((resolve) =>
      execFile(fileURLToPath(new URL('../../bin/check-logs', import.meta.url)), paths, (failure, out, err) => resolve({ code: failure ? Number(failure.code) : 0, out: out + err })),
    )

  it('goes through a folder, leaves it as it is, and prints counts and the names of the files that differ alone', async () => {
    const kept = join(folder, 'kept')
    await mkdir(join(kept, 'more'), { recursive: true })
    await writeFile(join(kept, 'team.drillgram.json'), writeWorkspaceFile('Secret team', LOG, AT))
    await writeFile(join(kept, 'more', 'dump.jsonl'), lines(rows(LOG, LOG)))
    await writeFile(join(kept, 'notes.txt'), 'Secret plan')
    const before = await readdir(kept, { recursive: true })
    const alike = await run(kept)
    expect(alike.out.split('\n').map((line) => line.trim())).toEqual(['3 files', '1 not read by this check', '3 logs', '0 saved workspaces', '9 changes', '3 alike', '0 refused by both', '0 different', ''])
    expect(alike.code).toBe(0)

    await writeFile(join(kept, 'more', 'dump.jsonl'), lines(rows(LOG, [STRANGE, ...LOG])))
    const differs = await run(kept)
    expect(differs.out).toContain(`${join(kept, 'more', 'dump.jsonl')} (2 of 2): the core does not open it: an edition that is no number\n`)
    expect(differs.out).toMatch(/ 1 different\n$/)
    expect(differs.out).not.toMatch(/secret|hidden/i)
    expect(differs.code).toBe(1)
    expect(await readdir(kept, { recursive: true })).toEqual(before)
    expect(await readFile(join(kept, 'notes.txt'), 'utf8')).toBe('Secret plan')
  })

  it('says so when it was given nothing it reads', async () => {
    await writeFile(join(folder, 'none.txt'), 'nothing')
    expect((await run(join(folder, 'none.txt'))).code).toBe(1)
    expect((await run()).code).toBe(2)
  })
})
