// @vitest-environment node
import 'fake-indexeddb/auto'
import { readFileSync } from 'node:fs'
import { IDBFactory } from 'fake-indexeddb'
import { describe, expect, it } from 'vitest'
import { browserServer } from '../browserServer'
import type { Answer } from '../browserServer'
import { folderServer, localLocks } from '../folderServer'
import { memoryFolder } from './memoryFolder'

// What a user marks on their workspaces for Home (J132), opened and starred, is the server's
// (apps/server), the browser database's (browserServer.ts) or a folder's notes (folderServer.ts):
// one app works with all three, so all three answer alike. The scenarios are the ones the
// server's tests play through HTTP (apps/server/internal/api/testdata/home.json).

type Step =
  | { make: string }
  | { open: string; status?: number }
  | { star: string; starred?: unknown; status?: number }
  | { rename: string; to: string }
  | { delete: string }
  | { list: { opened: string[]; starred: string[] } }
type Scenarios = { scenarios: { name: string; steps: Step[] }[] }
type Ask = (method: string, path: string, body?: unknown) => Promise<Answer>
type Listed = { id: string; name: string; createdAt: string; openedAt: string | null; starred: boolean; owner?: string }

const file = JSON.parse(readFileSync(new URL('../../../../server/internal/api/testdata/home.json', import.meta.url), 'utf8')) as Scenarios

const SERVERS: { name: string; start: () => Ask }[] = [
  { name: 'browserServer', start: () => browserServer(new IDBFactory(), () => {}) },
  { name: 'folderServer', start: () => folderServer(memoryFolder(), new IDBFactory(), localLocks()) },
]

describe.each(SERVERS)('the marks of Home in $name', ({ start }) => {
  it.each(file.scenarios)('$name', async ({ steps }) => {
    const ask = start()
    const ids = new Map<string, string>([['missing', 'not-a-workspace']])
    const made = new Set<string>()
    for (const [at, step] of steps.entries()) {
      const want = 'status' in step && step.status !== undefined ? step.status : 200
      if ('make' in step) {
        const answer = await ask('POST', '/workspaces', { name: step.make })
        const view = answer.data as Listed
        expect({ at, status: answer.status, openedAt: view.openedAt, starred: view.starred, made: typeof view.createdAt }).toEqual({
          at,
          status: 201,
          openedAt: null,
          starred: false,
          made: 'string',
        })
        // Nobody but the browser: no owner to name.
        expect(view.owner).toBeUndefined()
        ids.set(step.make, view.id)
        made.add(view.id)
      } else if ('open' in step) {
        const answer = await ask('POST', `/workspaces/${ids.get(step.open)}/opened`, {})
        expect({ at, status: answer.status }).toEqual({ at, status: want })
        if (want === 200) expect(typeof (answer.data as { openedAt: unknown }).openedAt).toBe('string')
      } else if ('star' in step) {
        const answer = await ask('PUT', `/workspaces/${ids.get(step.star)}/starred`, 'starred' in step ? { starred: step.starred } : {})
        expect({ at, status: answer.status }).toEqual({ at, status: want })
        if (want === 200) expect(answer.data).toEqual({ starred: step.starred })
      } else if ('rename' in step) {
        expect((await ask('PATCH', `/workspaces/${ids.get(step.rename)}`, { name: step.to })).status).toBe(200)
        ids.set(step.to, ids.get(step.rename)!)
      } else if ('delete' in step) {
        expect((await ask('DELETE', `/workspaces/${ids.get(step.delete)}`)).status).toBe(204)
      } else {
        const listed = ((await ask('GET', '/workspaces')).data as Listed[]).filter((view) => made.has(view.id))
        for (const view of listed) expect(Number.isNaN(Date.parse(view.createdAt)), `${view.name} was made at a time`).toBe(false)
        const opened = listed.filter((view) => view.openedAt !== null).sort((a, b) => Date.parse(b.openedAt!) - Date.parse(a.openedAt!))
        expect({ at, opened: opened.map((view) => view.name), starred: listed.filter((view) => view.starred).map((view) => view.name).sort() }).toEqual({ at, ...step.list })
      }
    }
  })
})
