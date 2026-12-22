// The scenarios of the server's log (apps/server/internal/api/testdata/log.json) with the client
// of the log on top (#120), the core's and the reference's, on the two servers a browser has.
// apps/web's logScenarios.spec.ts plays them on the servers alone, with no `WorkspaceLog`; here
// each request a scenario makes is made by a page that would make it: one that knew the log up to
// `after` and finds the entries in its outbox. Then the page goes on by itself, to the end.
import { readFileSync } from 'node:fs'
import { readFile } from 'node:fs/promises'
import { createRequire } from 'node:module'
import { replay } from '@drillgram/model'
import type { LogEntry } from '@drillgram/model'
import { beforeAll, describe, expect, it } from 'vitest'
import { WorkspaceLog as Reference } from '../../../../apps/web/src/lib/workspaceLog'
import { browserServer } from '../../../../apps/web/src/lib/browserServer'
import type { Answer } from '../../../../apps/web/src/lib/browserServer'
import { folderServer, localLocks } from '../../../../apps/web/src/lib/folderServer'
import { memoryFolder } from '../../../../apps/web/src/lib/__tests__/memoryFolder'
import { loadCore } from '../index'
import type { Core } from '../index'
import { WorkspaceLog } from '../workspaceLog'
import type { LogDeps, ServerEntry } from '../workspaceLog'
import { shownOf } from './logWorld'
import type { Open } from './logWorld'

// The database of apps/web's own tests; it puts `IDBKeyRange` and its like where a browser has them.
const web = createRequire(new URL('../../../../apps/web/package.json', import.meta.url))
web('fake-indexeddb/auto')
const { IDBFactory: Databases } = web('fake-indexeddb') as { IDBFactory: new () => IDBFactory }

type Append = { append: string[]; after: number; status: number; head: number }
type Step = Append | { clear: { head: number } } | { read: { head: number; ids: (string | null)[] } }
type Ask = (method: string, path: string, body?: unknown) => Promise<Answer>
const { scenarios } = JSON.parse(readFileSync(new URL('../../../../apps/server/internal/api/testdata/log.json', import.meta.url), 'utf8')) as { scenarios: { name: string; steps: Step[] }[] }

let core: Core
beforeAll(async () => {
  core = await loadCore(await readFile(new URL('../../pkg/drillgram_core.wasm', import.meta.url)))
})
const CLIENTS: [string, Open][] = [
  ['the reference', (deps) => Reference.open(deps)],
  ['the core', (deps) => WorkspaceLog.open(core, deps)],
]
const SERVERS: [string, () => Promise<{ ask: Ask; path: string }>][] = [
  [
    'the browser database',
    async () => {
      const ask = browserServer(new Databases(), () => {})
      const [first] = (await ask('GET', '/workspaces')).data as { id: string }[]
      return { ask, path: `/workspaces/${first!.id}/log` }
    },
  ],
  [
    'a folder',
    async () => {
      const ask = folderServer(memoryFolder(), new Databases(), localLocks())
      const made = (await ask('POST', '/workspaces', { name: 'Shop' })).data as { id: string }
      return { ask, path: `/workspaces/${made.id}/log` }
    },
  ],
]

const change = (id: string): LogEntry => ({ id, type: 'change', at: '2026-01-01T09:00:00.000Z', event: { type: 'objectAdded', view: 'landscape', kind: 'person', name: id } })
type Read = { head: number; entries: ServerEntry[] }

/** How often a page met its own entries in another order. */
let reordered = 0
/** Plays a scenario up to a step on the server alone, that step by a page of the client, and says all that came of it. */
async function played(open: Open, start: () => Promise<{ ask: Ask; path: string }>, steps: Step[], at: number): Promise<{ told: string[]; answer?: { status: number; head: number } }> {
  const { ask, path } = await start()
  for (const step of steps.slice(0, at)) {
    if ('append' in step) await ask('POST', path, { after: step.after, entries: step.append.map(change) })
    else if ('clear' in step) await ask('DELETE', path)
  }
  const step = steps[at]!
  const told: string[] = []
  let answer: { status: number; head: number } | undefined
  let outbox = 'append' in step ? { after: step.after, entries: step.append.map(change) } : undefined
  // The page read the log before the others wrote on: up to where its entries begin.
  let before = 'append' in step ? step.after : undefined
  const deps: LogDeps = {
    server: {
      async read(after) {
        const { head, entries } = (await ask('GET', `${path}?after=${after}`)).data as Read
        const known = before === undefined ? { head, entries } : { head: before, entries: entries.filter(({ seq }) => seq <= before!) }
        before = undefined
        told.push(`read after ${after}: ${known.head}`)
        return known
      },
      async append(after, entries) {
        const { status, data } = await ask('POST', path, { after, entries })
        const { head } = data as { head: number }
        told.push(`append after ${after}, ${entries.map(({ id }) => id).join(' ')}: ${status}, ${head}`)
        answer ??= { status, head }
        if (status !== 200 && status !== 409) throw { status }
        return { ok: status === 200, head }
      },
      async clear() {
        const { status, data } = await ask('DELETE', path)
        answer = { status, head: (data as { head: number }).head }
        return data as { head: number }
      },
    },
    outbox: { load: () => outbox, save: (after, entries) => (told.push(`save after ${after}: ${entries.map(({ id }) => id).join(' ')}`), (outbox = entries.length > 0 ? { after, entries } : undefined)) },
    onHistory: (history) => told.push(`show ${shownOf(history)}`),
    onProblem: (problem) => told.push(problem),
    newId: () => 'new',
    wait: () => Promise.reject(new Error('nothing here is waited for')),
  }
  const log = await open(deps)
  if ('clear' in step) await log.clear()
  await log.settled()
  // What came after entries sent again it learns with its next look.
  await log.pull()
  // Whatever came of it, the page shows the server's log, and nothing waits any more. (Of its own
  // entries kept in another order it shows its own order until it is loaded again: the reference
  // takes them for written. No page of one writer meets that.)
  const { head, entries } = (await ask('GET', path)).data as Read
  expect(outbox).toBeUndefined()
  const ids = entries.map(({ entry }) => ('id' in entry && entry.id) || null)
  const places = 'append' in step ? step.append.map((id) => ids.indexOf(id)).filter((place) => place >= 0) : []
  if (places.every((place, i) => i === 0 || place > places[i - 1]!)) expect(shownOf(log.history)).toBe(shownOf(replay(entries.map(({ entry }) => entry))))
  else reordered++
  if ('read' in step) expect({ head, ids }).toEqual(step.read)
  return { told, ...(answer && { answer }) }
}

describe.each(SERVERS)('a page on the log of %s', (_, start) => {
  it.each(scenarios)('$name', async ({ steps }) => {
    for (const [at, step] of steps.entries()) {
      const [reference, ours] = [await played(CLIENTS[0]![1], start, steps, at), await played(CLIENTS[1]![1], start, steps, at)]
      if ('append' in step) expect({ at, ...ours.answer }).toEqual({ at, status: step.status, head: step.head })
      if ('clear' in step) expect({ at, ...ours.answer }).toEqual({ at, status: 200, head: step.clear.head })
      expect({ at, ...ours }).toEqual({ at, ...reference })
    }
  })
})

it('met its own entries in another order in two steps of the scenarios alone', () => {
  // Two steps, two clients, two servers.
  expect(reordered).toBe(8)
})
