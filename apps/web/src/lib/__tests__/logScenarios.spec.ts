// @vitest-environment node
import 'fake-indexeddb/auto'
import { readFileSync } from 'node:fs'
import { IDBFactory } from 'fake-indexeddb'
import { describe, expect, it } from 'vitest'
import { browserServer } from '../browserServer'
import type { Answer } from '../browserServer'
import { folderServer, localLocks } from '../folderServer'
import type { FolderHandle } from '../folderServer'

// The log of a workspace is the server's (apps/server), the browser database's
// (browserServer.ts) or a folder's (folderServer.ts): one app works with all three, so all
// three must answer alike. The scenarios are the ones the server's tests play through HTTP
// (apps/server/internal/api/testdata/log.json); here they are played on the two in the browser.

type Step =
  | { append: string[]; after: number; status: number; head: number }
  | { clear: { head: number } }
  | { read: { head: number; ids: (string | null)[] } }
type Scenarios = { scenarios: { name: string; steps: Step[] }[] }
type Ask = (method: string, path: string, body?: unknown) => Promise<Answer>

const file = JSON.parse(readFileSync(new URL('../../../../server/internal/api/testdata/log.json', import.meta.url), 'utf8')) as Scenarios

/** A folder in memory, as the browser hands one out. */
function folder(): FolderHandle {
  const files = new Map<string, string>()
  return {
    name: 'diagrams',
    async *keys() {
      yield* [...files.keys()]
    },
    async getFileHandle(name, options) {
      if (!files.has(name)) {
        if (!options?.create) throw new DOMException('A requested file or directory could not be found.', 'NotFoundError')
        files.set(name, '')
      }
      return {
        getFile: async () => ({ text: async () => files.get(name) ?? '' }),
        async createWritable() {
          let text = ''
          return { write: async (data: string) => void (text += data), close: async () => void files.set(name, text) }
        },
      }
    },
    async removeEntry(name) {
      files.delete(name)
    },
  }
}

/** Each of the two, with a workspace that is empty, and the path of its log. */
const SERVERS: { name: string; start: () => Promise<{ ask: Ask; path: string }> }[] = [
  {
    name: 'browserServer',
    async start() {
      const ask = browserServer(new IDBFactory(), () => {})
      const [first] = (await ask('GET', '/workspaces')).data as { id: string }[]
      return { ask, path: `/workspaces/${first!.id}/log` }
    },
  },
  {
    name: 'folderServer',
    async start() {
      const ask = folderServer(folder(), new IDBFactory(), localLocks())
      const made = (await ask('POST', '/workspaces', { name: 'Shop' })).data as { id: string }
      return { ask, path: `/workspaces/${made.id}/log` }
    },
  },
]

const change = (id: string) => ({ id, type: 'change', at: '2026-01-01T09:00:00.000Z', event: { type: 'objectAdded', name: id } })

describe.each(SERVERS)('the log of $name', ({ start }) => {
  it.each(file.scenarios)('$name', async ({ steps }) => {
    const { ask, path } = await start()
    for (const [at, step] of steps.entries()) {
      if ('append' in step) {
        const answer = await ask('POST', path, { after: step.after, entries: step.append.map(change) })
        expect({ at, status: answer.status, head: (answer.data as { head: number }).head }).toEqual({ at, status: step.status, head: step.head })
      } else if ('clear' in step) {
        expect({ at, answer: await ask('DELETE', path) }).toEqual({ at, answer: { status: 200, data: { head: step.clear.head } } })
      } else {
        const { head, entries } = (await ask('GET', path)).data as { head: number; entries: { entry: { id?: string } }[] }
        expect({ at, head, ids: entries.map(({ entry }) => entry.id ?? null) }).toEqual({ at, ...step.read })
      }
    }
  })
})
