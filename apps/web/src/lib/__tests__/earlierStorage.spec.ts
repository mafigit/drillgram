import 'fake-indexeddb/auto'
import { IDBFactory } from 'fake-indexeddb'
import { describe, expect, it } from 'vitest'
import type { LogEntry } from '@drillgram/model'
import { openBoth } from '../browserDatabase'
import { browserServer } from '../browserServer'
import { begin, bring, done, failed, logOf as gitLogOf, prepare, settle } from '../git/kept'
import { GitFailure } from '../git/failure'
import { folderServer, localLocks } from '../folderServer'
import { browserLibrary } from '../iconLibrary'
import { outboxKey, storedOutbox } from '../outbox'
import { memoryFolder } from './memoryFolder'

// What a browser keeps goes from any release to any later one, as nobody can ask when it was here last: each
// shape there has been, as the releases wrote it, is opened by the app of today. The last test holds what the app
// of today writes against them: a new shape fails it until it is put here, above the ones before, which stay.

type Stores = Record<string, { keyPath: string | string[] | null; rows: Record<string, unknown>[]; /** Of a store without a keyPath. */ keys?: string[] }>
type Kept = Record<string, { version: number; stores: Stores }>

const added = (id: string, name: string) => ({ id, type: 'change', at: '2026-11-25T09:00:00.000Z', event: { type: 'objectAdded', view: 'landscape', kind: 'person', name } }) as unknown as LogEntry
const LOG = [added('one', 'Größe'), { id: 'two', type: 'wentTo', position: 0 }, { id: 'three', type: 'comment', at: '2026-11-25T09:01:00.000Z', event: { type: 'a kind of a later version', more: [1, null] } }] as unknown as LogEntry[]
/** A log after "Start over": its numbers go on. */
const OVER = [{ type: 'cleared' } as LogEntry, added('six', 'Afterwards')]
const log = {
  keyPath: ['workspace', 'seq'],
  rows: [...LOG.map((entry, i) => ({ workspace: 'a', seq: i + 1, entry })), ...OVER.map((entry, i) => ({ workspace: 'b', seq: i + 5, entry }))],
}
const counted = { keyPath: 'id', rows: [{ id: 'grosse', start: 0, ids: ['one', 'two', 'three'] }, { id: 'over', start: 5, ids: ['six'] }] }
const CREATED = '2026-12-10T08:00:00.000Z'
const OPENED = '2026-12-10T08:01:00.000Z'

const svg = (d: string) => `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24"><path d="${d}"/></svg>`

/** The notice of what a sync left out is the one its workspace names. */
const NOTICE = 'b7e23ec2-9af0-4b1e-8d7a-4c4d1b7d2a10'

const RELEASES: Record<string, Kept> = {
  // Beside the workspaces, whose database stays as it is for good: a tab may still run any app from before.
  'after 0.155.1, with Home and git': {
    drillgram: {
      version: 1,
      stores: {
        workspaces: {
          keyPath: 'id',
          rows: [
            { id: 'a', name: 'Größe', head: 3, made: 1, created: CREATED, opened: OPENED, starred: true, brought: NOTICE },
            { id: 'b', name: 'Over', head: 6, made: 2, created: CREATED },
          ],
        },
        log: { ...log, rows: log.rows.map((row) => (row.seq === 1 ? { ...row, git: true } : row)) },
      },
    },
    'drillgram-git': {
      version: 1,
      stores: {
        git: {
          keyPath: 'workspace',
          rows: [
            { workspace: 'a', repository: 'https://github.com/team/diagrams', branch: 'main', file: 'a.json', asked: 1, syncedAt: 2, commit: 'c', version: 'v', etag: 'e', head: 3, name: 'Größe', tries: 0, nextAt: 3 },
            { workspace: 'b', repository: 'https://github.com/team/diagrams', branch: 'main', file: 'b.json', asked: 1, tries: 1, error: { code: 'gone', words: '', since: 2 } },
          ],
        },
        gitTokens: { keyPath: 'workspace', rows: [{ workspace: 'a', token: 'the-token' }, { workspace: 'b', token: 'the-token' }] },
        gitFiles: { keyPath: 'workspace', rows: [{ workspace: 'a', text: '{}' }] },
        gitNotices: { keyPath: ['workspace', 'n'], rows: [{ workspace: 'a', n: 1, id: NOTICE, at: 2, notice: { title: '1 change was left out' }, bytes: 2 }] },
        gitCopies: { keyPath: ['workspace', 'n'], rows: [{ workspace: 'a', n: 1, text: '{}' }] },
      },
    },
  },
  '0.62.0, with icons': {
    'drillgram-icons': {
      version: 1,
      stores: {
        sets: {
          keyPath: 'prefix',
          rows: [
            { prefix: 'acme', name: 'Acme symbols', licence: 'Own work', author: 'Acme Ltd', names: ['billing'], bytes: 5 },
            { prefix: 'others', name: 'Others', licence: 'MIT', names: ['shipping'], bytes: 5 },
          ],
        },
        icons: { keyPath: ['prefix', 'name'], rows: [{ prefix: 'acme', name: 'billing', svg: svg('M0 0h24v24H0z') }, { prefix: 'others', name: 'shipping', svg: svg('M1 1h9') }] },
      },
    },
  },
  '0.47.0, with Home': {
    drillgram: {
      version: 1,
      stores: {
        workspaces: {
          keyPath: 'id',
          rows: [
            { id: 'a', name: 'Größe', head: 3, made: 1, created: CREATED, opened: OPENED, starred: true },
            { id: 'b', name: 'Over', head: 6, made: 2, created: CREATED },
          ],
        },
        log,
      },
    },
    'drillgram-folder': {
      version: 1,
      stores: { place: { keyPath: null, keys: ['marks'], rows: [{ grosse: { created: CREATED, opened: OPENED, starred: true }, over: { created: CREATED } }] }, logs: counted },
    },
  },
  '0.6.0, with a folder': {
    'drillgram-folder': { version: 1, stores: { place: { keyPath: null, keys: [], rows: [] }, logs: counted } },
  },
  '0.1.0': {
    drillgram: { version: 1, stores: { workspaces: { keyPath: 'id', rows: [{ id: 'a', name: 'Größe', head: 3, made: 1 }, { id: 'b', name: 'Over', head: 6, made: 2 }] }, log } },
  },
}

const got = <T>(request: IDBRequest<T>) =>
  new Promise<T>((resolve, reject) => {
    request.onsuccess = () => resolve(request.result)
    request.onerror = () => reject(request.error)
  })

/** A browser as a release left it. */
async function browserOf(kept: Kept): Promise<IDBFactory> {
  const storage = new IDBFactory()
  for (const [name, { version, stores }] of Object.entries(kept)) {
    const opening = storage.open(name, version)
    opening.onupgradeneeded = () => {
      for (const [store, { keyPath, keys, rows }] of Object.entries(stores)) {
        const made = opening.result.createObjectStore(store, keyPath === null ? {} : { keyPath })
        rows.forEach((row, i) => made.add(row, keys?.[i]))
      }
    }
    ;(await got(opening)).close()
  }
  return storage
}

const releasesWith = (database: string) => Object.entries(RELEASES).flatMap(([release, { [database]: kept }]) => (kept ? [{ release, kept: { [database]: kept }, home: release.includes('Home'), git: release.includes('git') }] : []))

type Ask = ReturnType<typeof browserServer>
const listed = async (ask: Ask) => (await ask('GET', '/workspaces')).data as { id: string }[]
const logOf = async (ask: Ask, id: string) => (await ask('GET', `/workspaces/${id}/log?after=0`)).data

/** People go on with a workspace: a change, a new name, a favourite, opened. */
async function goOn(ask: Ask, id: string, head: number) {
  expect(await ask('POST', `/workspaces/${id}/log`, { after: head, entries: [added('new', 'New')] })).toEqual({ status: 200, data: { head: head + 1 } })
  for (const [method, part, body] of [['PATCH', '', { name: 'Another name' }], ['PUT', '/starred', { starred: true }], ['POST', '/opened', {}]] as const) {
    expect((await ask(method, `/workspaces/${id}${part}`, body)).status).toBe(200)
  }
  expect((await listed(ask)).find((workspace) => workspace.id === id)).toMatchObject({ name: 'Another name', head: head + 1, starred: true, openedAt: expect.any(String) })
}

describe('what a browser kept with an earlier release', () => {
  it.for(releasesWith('drillgram'))('workspaces of $release are all there, and go on', async ({ kept, home, git }) => {
    const ask = browserServer(await browserOf(kept), () => {})
    expect(await listed(ask)).toMatchObject([
      { id: 'a', name: 'Größe', head: 3, starred: home, openedAt: home ? OPENED : null, ...(home && { createdAt: CREATED }) },
      { id: 'b', name: 'Over', head: 6, starred: false, openedAt: null, ...(home && { createdAt: CREATED }) },
    ])
    expect(await logOf(ask, 'a')).toEqual({ head: 3, entries: LOG.map((entry, i) => ({ seq: i + 1, entry, ...(i === 0 && git && { git }) })) })
    expect(await logOf(ask, 'b')).toEqual({ head: 6, entries: OVER.map((entry, i) => ({ seq: i + 5, entry })) })
    await goOn(ask, 'a', 3)
    await goOn(ask, 'b', 6)
  })

  it.for(releasesWith('drillgram-folder'))('a folder and the notes on it of $release are as they were, and go on', async ({ kept, home }) => {
    const folder = memoryFolder()
    // The files as they are since there are folders.
    for (const [id, name, entries] of [['grosse', 'Größe', LOG], ['over', 'Over', OVER.slice(1)]] as const) {
      const writing = await (await folder.getFileHandle(`${id}.drillgram.json`, { create: true })).createWritable()
      await writing.write(JSON.stringify({ format: 'drillgram-workspace', version: 1, name, exported: '2026-11-25T09:00:00.000Z', entries }))
      await writing.close()
    }
    const ask = folderServer(folder, await browserOf(kept), localLocks())
    expect(await listed(ask)).toMatchObject([
      { id: 'grosse', name: 'Größe', head: 3, starred: home, openedAt: home ? OPENED : null, ...(home && { createdAt: CREATED }) },
      { id: 'over', name: 'Over', head: 6, starred: false, openedAt: null, ...(home && { createdAt: CREATED }) },
    ])
    expect(await logOf(ask, 'grosse')).toEqual({ head: 3, entries: LOG.map((entry, i) => ({ seq: i + 1, entry })) })
    expect(await logOf(ask, 'over')).toEqual({ head: 6, entries: OVER.map((entry, i) => ({ seq: i + 5, entry })) })
    await goOn(ask, 'grosse', 3)
    await goOn(ask, 'over', 6)
  })

  it.for(releasesWith('drillgram-icons'))('the icons of $release are there, and more go beside them', async ({ kept }) => {
    const library = browserLibrary(await browserOf(kept))
    await library.add({ prefix: 'acme', name: 'Acme symbols', licence: 'Own work', author: 'Acme Ltd' }, { shipping: svg('M2 2h9') })
    expect(await library.sets()).toMatchObject([{ prefix: 'acme', names: ['billing', 'shipping'], author: 'Acme Ltd' }, { prefix: 'others', names: ['shipping'], licence: 'MIT' }])
    expect(await library.pictures('acme', ['billing'])).toEqual({ billing: svg('M0 0h24v24H0z') })
  })

  it.for([{ release: '0.151.0, with words', words: { words: { one: 'Größe added' } } }, { release: '0.1.0', words: {} }])('changes that waited since $release still wait', ({ words }) => {
    localStorage.setItem('drillgram.outbox.a', JSON.stringify({ after: 3, entries: LOG, ...words }))
    expect(outboxKey('a')).toBe('drillgram.outbox.a')
    expect(storedOutbox('a').load()).toEqual({ after: 3, entries: LOG, ...words })
    localStorage.clear()
  })

  it('every shape the app writes today is one of these', async () => {
    const storage = new IDBFactory()
    const inBrowser = browserServer(storage, () => {})
    await goOn(inBrowser, (await listed(inBrowser))[0]!.id, 0)
    const inFolder = folderServer(memoryFolder(), storage, localLocks())
    await goOn(inFolder, ((await inFolder('POST', '/workspaces', { name: 'New' })).data as { id: string }).id, 0)
    await browserLibrary(storage).add({ prefix: 'acme', name: 'Acme', licence: 'MIT', author: 'Acme Ltd' }, { a: svg('M3 3h9') })

    // Kept in a repository, with a notice of what a sync left out; another one that did not connect.
    const both = await openBoth(storage)
    const place = { repository: 'https://github.com/team/diagrams', branch: 'main', file: 'a.json' }
    const [{ id }] = (await listed(inBrowser)) as [{ id: string }]
    const second = ((await inBrowser('POST', '/workspaces', { name: 'Second' })).data as { id: string }).id
    for (const one of [id, second]) await prepare(both, one, place, 'the-token', 1)
    const job = await begin(both, id)
    const was = await gitLogOf(both, job)
    const now = await bring(both, job, was, { entries: [...was.rows.map(({ entry }) => entry), added('theirs', 'Theirs')], notice: { says: {}, copy: '{}' } }, 2)
    await settle(both, id)
    await done(both, job, { head: now.head, name: 'Another name', place: { commit: 'c', version: 'v', etag: 'e' }, text: '{}' }, 3)
    await failed(both, second, new GitFailure('gone'), 3)

    // By database, its version, store, key and the names in a row (for the notes on a folder those of each workspace).
    const shapes = (name: string, version: number, store: string, keyPath: unknown, rows: Record<string, unknown>[]) =>
      (keyPath === null ? rows.flatMap((row) => Object.values(row) as Record<string, unknown>[]) : rows).map((row) => `${name} ${version} ${store} ${JSON.stringify(keyPath)} ${Object.keys(row).sort().join()}`)
    const known = new Set(Object.values(RELEASES).flatMap((kept) => Object.entries(kept).flatMap(([name, { version, stores }]) => Object.entries(stores).flatMap(([store, { keyPath, rows }]) => shapes(name, version, store, keyPath, rows)))))
    const written: string[] = []
    for (const { name } of await storage.databases()) {
      const database = await got(storage.open(name!))
      for (const store of database.objectStoreNames) {
        const kept = database.transaction(store).objectStore(store)
        written.push(...shapes(name!, database.version, store, kept.keyPath, (await got(kept.getAll())) as Record<string, unknown>[]))
      }
      database.close()
    }
    expect(new Set(written.map((shape) => shape.split(' ').slice(0, 3).join(' '))).size, 'the app wrote into every store').toBe(11)
    expect(written.filter((shape) => !known.has(shape))).toEqual([])
  })
})
