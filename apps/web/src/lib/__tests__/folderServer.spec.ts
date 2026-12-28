import 'fake-indexeddb/auto'
import { IDBFactory } from 'fake-indexeddb'
import { describe, it, expect } from 'vitest'
import { readWorkspaceFile, writeLogFile } from '@drillgram/model'
import type { LogEntry } from '@drillgram/model'
import { folderServer, localLocks } from '../folderServer'
import type { FolderHandle } from '../folderServer'

// The folder stands in for the server as the browser's database does (browserServer.spec.ts),
// and its files are the truth: what another program writes there is what is answered.

type Kept = { id: string; name: string; role: string; head: number }
type Log = { head: number; entries: { seq: number; entry: unknown }[] }

/** A folder in memory, as the browser hands one out. */
function folder(name = 'diagrams') {
  const files = new Map<string, string>()
  /**
   * Reads that find the file being written anew, as Chromium answers them: its text cannot be
   * read (`reads`), or is not found (`replaced`), though the folder still has the file. A probe
   * that wrote a file 400 times as the app does and read it meanwhile got both, from `text()`
   * alone, never from `getFileHandle` (2026-12-03). `removed`: another program deletes the file
   * while it is read. `lookups` counts the times a file was looked up in the folder.
   */
  const busy = { reads: 0, replaced: 0, removed: false, lookups: 0 }
  const handle: FolderHandle = {
    name,
    async *keys() {
      yield* [...files.keys()]
    },
    async getFileHandle(file, options) {
      busy.lookups++
      if (file.includes('/')) throw new TypeError('Name is not allowed.')
      if (!files.has(file)) {
        if (!options?.create) throw new DOMException('A requested file or directory could not be found.', 'NotFoundError')
        files.set(file, '')
      }
      return {
        getFile: async () => ({
          async text() {
            if (busy.reads > 0 && busy.reads--) throw new DOMException('The requested file could not be read.', 'NotReadableError')
            if (busy.replaced > 0 && busy.replaced--) throw new DOMException('A requested file or directory could not be found.', 'NotFoundError')
            if (busy.removed && files.delete(file)) throw new DOMException('A requested file or directory could not be found.', 'NotFoundError')
            return files.get(file) ?? ''
          },
        }),
        async createWritable() {
          let text = ''
          return {
            write: async (data: string) => void (text += data),
            close: async () => void files.set(file, text),
          }
        },
      }
    },
    async removeEntry(file) {
      if (!files.delete(file)) throw new DOMException('A requested file or directory could not be found.', 'NotFoundError')
    },
  }
  return { handle, files, busy }
}

/** A folder, a browser with it, and a tab of that browser. */
function setUp() {
  const { handle, files, busy } = folder()
  const storage = new IDBFactory()
  // The tabs of a browser share its locks (navigator.locks).
  const locks = localLocks()
  const tab = () => folderServer(handle, storage, locks)
  return { files, busy, tab, ask: tab() }
}

const change = (name: string) => ({ id: name, type: 'change', at: '2026-01-01T09:00:00.000Z', event: { type: 'objectAdded', name } })

const fileOf = (name: string, entries: unknown[]) => JSON.stringify({ format: 'drillgram-workspace', version: 1, name, entries })

async function workspaces(ask: ReturnType<typeof folderServer>): Promise<Kept[]> {
  const answer = await ask('GET', '/workspaces')
  expect(answer.status).toBe(200)
  return answer.data as Kept[]
}

describe('folderServer', () => {
  it('has somebody signed in, who is no admin', async () => {
    const { ask } = setUp()
    expect(((await ask('GET', '/session')).data as { user: { role: string } }).user.role).toBe('user')
  })

  it('makes a workspace a file named after it, and lists the files by name', async () => {
    const { ask, files } = setUp()
    expect(await workspaces(ask)).toEqual([])
    const made = await ask('POST', '/workspaces', { name: ' My workspace ' })
    expect(made).toEqual({ status: 201, data: { id: 'my-workspace', name: 'My workspace', role: 'owner', head: 0, createdAt: expect.any(String), openedAt: null, starred: false } })
    expect(readWorkspaceFile(files.get('my-workspace.drillgram.json')!)).toEqual({ name: 'My workspace', entries: [] })

    // A name taken: the next file.
    expect(((await ask('POST', '/workspaces', { name: 'My Workspace' })).data as Kept).id).toBe('my-workspace-2')
    files.set('billing.drillgram.json', fileOf('Billing', [change('Invoices')]))
    files.set('notes.txt', 'not a workspace')
    files.set('broken.drillgram.json', '{')
    expect((await workspaces(ask)).map(({ id, name, head }) => [id, name, head])).toEqual([
      ['billing', 'Billing', 1],
      ['my-workspace', 'My workspace', 0],
      ['my-workspace-2', 'My Workspace', 0],
    ])
  })

  it('refuses a workspace without a name, in the server\'s words', async () => {
    const { ask } = setUp()
    expect(await ask('POST', '/workspaces', { name: '  ' })).toEqual({ status: 400, data: { error: 'A workspace has a name of 1 to 200 characters.' } })
  })

  it('renames a workspace in its file, and the file keeps its name and its log', async () => {
    const { ask, files } = setUp()
    await ask('POST', '/workspaces', { name: 'Shop' })
    await ask('POST', '/workspaces/shop/log', { after: 0, entries: [change('Customer')] })
    expect(await ask('PATCH', '/workspaces/shop', { name: 'Bookshop' })).toEqual({ status: 200, data: { id: 'shop', name: 'Bookshop', role: 'owner', head: 1, createdAt: expect.any(String), openedAt: null, starred: false } })
    expect(readWorkspaceFile(files.get('shop.drillgram.json')!)).toEqual({ name: 'Bookshop', entries: [change('Customer')] })
  })

  it('keeps when a file named as what every object has was made and opened, and that it is a favourite', async () => {
    const { tab, files } = setUp()
    for (const id of ['constructor', '__proto__', 'toString']) {
      files.set(`${id}.drillgram.json`, fileOf(id, []))
      expect(await tab()('PUT', `/workspaces/${id}/starred`, { starred: true })).toEqual({ status: 200, data: { starred: true } })
    }
    const [first, again] = [await workspaces(tab()), await workspaces(tab())]
    expect(first.map((one) => (one as unknown as { starred: boolean }).starred)).toEqual([true, true, true])
    expect(again).toEqual(first)
  })

  it('deletes a workspace with its file', async () => {
    const { ask, files } = setUp()
    await ask('POST', '/workspaces', { name: 'Shop' })
    expect(await ask('DELETE', '/workspaces/shop')).toEqual({ status: 204, data: undefined })
    expect([...files.keys()]).toEqual([])
    expect((await ask('GET', '/workspaces/shop/log?after=0')).status).toBe(404)
  })

  it('says that a workspace without a file is not there', async () => {
    const { ask } = setUp()
    for (const [method, at, body] of [
      ['PATCH', '/workspaces/none', { name: 'Other' }],
      ['DELETE', '/workspaces/none', undefined],
      ['GET', '/workspaces/none/log?after=0', undefined],
      ['POST', '/workspaces/none/log', { after: 0, entries: [change('Shop')] }],
      ['DELETE', '/workspaces/none/log', undefined],
      ['GET', '/workspaces/a%2Fb/log?after=0', undefined],
    ] as const) {
      expect((await ask(method, at, body)).status, `${method} ${at}`).toBe(404)
    }
  })

  it('appends to the file and reads the log in order', async () => {
    const { ask, tab, files } = setUp()
    await ask('POST', '/workspaces', { name: 'Shop' })
    const path = '/workspaces/shop/log'
    const back = { id: 'b', type: 'wentTo', position: 0 }
    expect(await ask('POST', path, { after: 0, entries: [change('Customer'), back] })).toEqual({ status: 200, data: { head: 2 } })
    expect(await ask('POST', path, { after: 2, entries: [change('Shop')] })).toEqual({ status: 200, data: { head: 3 } })

    expect((await tab()('GET', `${path}?after=0`)).data).toEqual({
      head: 3,
      entries: [
        { seq: 1, entry: change('Customer') },
        { seq: 2, entry: back },
        { seq: 3, entry: change('Shop') },
      ],
    })
    expect(((await ask('GET', `${path}?after=2`)).data as Log).entries).toEqual([{ seq: 3, entry: change('Shop') }])
    expect(readWorkspaceFile(files.get('shop.drillgram.json')!).entries).toHaveLength(3)
  })

  it('refuses an append that missed entries, also those written from outside', async () => {
    const { ask, files } = setUp()
    await ask('POST', '/workspaces', { name: 'Shop' })
    const path = '/workspaces/shop/log'
    await ask('POST', path, { after: 0, entries: [change('Customer')] })
    files.set('shop.drillgram.json', fileOf('Shop', [change('Customer'), change('Mail')]))

    expect(await ask('POST', path, { after: 1, entries: [change('Bank')] })).toEqual({ status: 409, data: { error: 'The log has entries you have not seen.', head: 2 } })
    expect((await ask('GET', `${path}?after=1`)).data).toEqual({ head: 2, entries: [{ seq: 2, entry: change('Mail') }] })
  })

  it('writes one of two appends that come at the same time from two tabs', async () => {
    const { ask, tab } = setUp()
    await ask('POST', '/workspaces', { name: 'Shop' })
    const path = '/workspaces/shop/log'
    const answers = await Promise.all([ask('POST', path, { after: 0, entries: [change('Shop')] }), tab()('POST', path, { after: 0, entries: [change('Bank')] })])
    expect(answers.map((answer) => answer.status).sort()).toEqual([200, 409])
    expect(((await ask('GET', `${path}?after=0`)).data as Log).head).toBe(1)
  })

  it('takes a file written anew from outside as a log that starts again, and the count goes on', async () => {
    const { ask, tab, files } = setUp()
    await ask('POST', '/workspaces', { name: 'Shop' })
    const path = '/workspaces/shop/log'
    await ask('POST', path, { after: 0, entries: [change('Customer'), change('Shop'), change('Mail')] })

    // Shorter: an older version of the file came back (git checkout).
    files.set('shop.drillgram.json', fileOf('Shop', [change('Customer')]))
    expect((await ask('GET', `${path}?after=3`)).data).toEqual({
      head: 5,
      entries: [
        { seq: 4, entry: { type: 'cleared' } },
        { seq: 5, entry: change('Customer') },
      ],
    })
    // Another tab of the same browser counts the same.
    expect(((await tab()('GET', `${path}?after=0`)).data as Log).entries.map((kept) => kept.seq)).toEqual([4, 5])
    expect(await ask('POST', path, { after: 3, entries: [change('Bank')] })).toMatchObject({ status: 409, data: { head: 5 } })
    expect(await ask('POST', path, { after: 5, entries: [change('Bank')] })).toEqual({ status: 200, data: { head: 6 } })
    expect(readWorkspaceFile(files.get('shop.drillgram.json')!).entries).toEqual([change('Customer'), change('Bank')])

    // Other changes in the place of the old ones, more of them.
    files.set('shop.drillgram.json', fileOf('Shop', [change('Other'), change('More'), change('Most')]))
    expect(((await ask('GET', `${path}?after=6`)).data as Log).entries).toEqual([
      { seq: 7, entry: { type: 'cleared' } },
      { seq: 8, entry: change('Other') },
      { seq: 9, entry: change('More') },
      { seq: 10, entry: change('Most') },
    ])
  })

  it('names the workspace files it cannot read beside the list, with why, and leaves them as they are', async () => {
    const { handle, files } = folder()
    const ask = folderServer(handle, new IDBFactory(), localLocks())
    files.set('notes.txt', 'not a workspace')
    files.set('later.drillgram.json', '{"format":"drillgram-workspace","version":99,"name":"Later","entries":[]}')
    files.set('broken.drillgram.json', '<<<<<<< HEAD')
    const was = [...files]
    expect(await ask('GET', '/workspaces')).toEqual({
      status: 200,
      data: [],
      unread: [
        { file: 'later.drillgram.json', why: 'This workspace was saved by a newer version of Drillgram. Reload the app to get the newest one, then try again.' },
        { file: 'broken.drillgram.json', why: 'This file is not a workspace of Drillgram: it cannot be read.' },
      ],
    })
    expect([...files]).toEqual(was)
    files.delete('later.drillgram.json')
    files.delete('broken.drillgram.json')
    expect(await ask('GET', '/workspaces')).toEqual({ status: 200, data: [] })
  })

  it('keeps a file that is kept in step with others whole: what was deleted, what nobody here knows and what was left out', async () => {
    const { ask, tab, files } = setUp()
    const path = '/workspaces/shop/log'
    const entries = [change('Old'), { type: 'cleared' }, change('Shop'), { id: 'p', type: 'pinned' }, { id: 'left x', type: 'leftOut', entry: 'x' }] as LogEntry[]
    files.set('shop.drillgram.json', writeLogFile('Shop', entries))
    expect((await ask('GET', `${path}?after=0`)).data).toEqual({ head: 5, entries: entries.map((entry, at) => ({ seq: at + 1, entry })) })
    expect(await ask('POST', path, { after: 5, entries: [change('Mail')] })).toEqual({ status: 200, data: { head: 6 } })
    expect((await ask('PATCH', '/workspaces/shop', { name: 'Store' })).status).toBe(200)
    expect(files.get('shop.drillgram.json')).toBe(writeLogFile('Store', [...entries, change('Mail') as LogEntry]))
    expect(((await tab()('GET', `${path}?after=5`)).data as Log).entries).toEqual([{ seq: 6, entry: change('Mail') }])
  })

  it('takes what was left out into a file that had none, and does not count it as written anew', async () => {
    const { ask, tab, files } = setUp()
    await ask('POST', '/workspaces', { name: 'Shop' })
    const path = '/workspaces/shop/log'
    const left = { id: 'left x', type: 'leftOut', entry: 'x' } as LogEntry
    expect(await ask('POST', path, { after: 0, entries: [change('Shop'), left] })).toEqual({ status: 200, data: { head: 2 } })
    // Of version 2: an older app refuses it in words, where it would drop what it does not know.
    expect(JSON.parse(files.get('shop.drillgram.json')!)).toMatchObject({ version: 2, entries: [change('Shop'), left] })
    expect((await tab()('GET', `${path}?after=0`)).data).toEqual({ head: 2, entries: [{ seq: 1, entry: change('Shop') }, { seq: 2, entry: left }] })
  })

  it('clears a log: the file has no entries, and the count goes on', async () => {
    const { ask, files } = setUp()
    await ask('POST', '/workspaces', { name: 'Shop' })
    const path = '/workspaces/shop/log'
    await ask('POST', path, { after: 0, entries: [change('Customer'), change('Shop')] })

    expect(await ask('DELETE', path)).toEqual({ status: 200, data: { head: 3 } })
    expect((await ask('GET', `${path}?after=0`)).data).toEqual({ head: 3, entries: [{ seq: 3, entry: { type: 'cleared' } }] })
    expect(readWorkspaceFile(files.get('shop.drillgram.json')!).entries).toEqual([])
    expect((await ask('POST', path, { after: 3, entries: [change('Mail')] })).data).toEqual({ head: 4 })
  })

  it('reads a file again that another program was writing at that moment', async () => {
    const { ask, files, busy } = setUp()
    files.set('shop.drillgram.json', fileOf('Shop', [change('Customer')]))
    busy.reads = 2
    expect(((await ask('GET', '/workspaces/shop/log?after=0')).data as Log).head).toBe(1)
  })

  it('reads a file again that is being written anew, though Chromium says it is not found', async () => {
    const { ask, files, busy } = setUp()
    files.set('shop.drillgram.json', fileOf('Shop', [change('Customer')]))
    busy.replaced = 2
    expect(((await ask('GET', '/workspaces/shop/log?after=0')).data as Log).head).toBe(1)
    // The list keeps it.
    busy.replaced = 1
    busy.reads = 1
    expect((await workspaces(ask)).map((kept) => kept.id)).toEqual(['shop'])
    // And it is renamed, not refused.
    busy.replaced = 1
    expect((await ask('PATCH', '/workspaces/shop', { name: 'Bookshop' })).status).toBe(200)
    expect(readWorkspaceFile(files.get('shop.drillgram.json')!).name).toBe('Bookshop')
  })

  it('says at once that a workspace is not there when the folder has no file of it', async () => {
    const { ask, busy } = setUp()
    expect((await ask('GET', '/workspaces/none/log?after=0')).status).toBe(404)
    expect(busy.lookups).toBe(1)
  })

  it('says that a workspace is not there whose file another program deletes while it is read', async () => {
    const { ask, files, busy } = setUp()
    files.set('shop.drillgram.json', fileOf('Shop', [change('Customer')]))
    busy.removed = true
    expect((await ask('GET', '/workspaces/shop/log?after=0')).status).toBe(404)
    // Looked up once more and not found: not read again and again.
    expect(busy.lookups).toBe(2)
  })

  it('stops reading again a file that never stops being written anew', async () => {
    const { ask, files, busy } = setUp()
    files.set('shop.drillgram.json', fileOf('Shop', [change('Customer')]))
    busy.replaced = 1000
    await expect(ask('GET', '/workspaces/shop/log?after=0')).rejects.toThrow(DOMException)
    expect(busy.lookups).toBeLessThanOrEqual(10)
  })

  it('answers for a file that is no workspace in words', async () => {
    const { ask, files } = setUp()
    files.set('broken.drillgram.json', '{')
    expect(await ask('GET', '/workspaces/broken/log?after=0')).toEqual({ status: 422, data: { error: 'This file is not a workspace of Drillgram: it cannot be read.' } })
  })
})
