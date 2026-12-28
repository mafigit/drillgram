import { IDBFactory } from 'fake-indexeddb'
import { readFile } from 'node:fs/promises'
import { expect } from 'vitest'
import { loadTogether } from '@drillgram/core/together'
import type { LogEntry } from '@drillgram/model'
import { Side } from '../../../../../../packages/model/src/diagram/testing/twoSides'
import { GIT_COPIES, openBoth } from '../../browserDatabase'
import type { Databases, GitRow, NoticeRow } from '../../browserDatabase'
import { browserServer } from '../../browserServer'
import { noticesOf, prepare, rowOf, within } from '../kept'
import { sync } from '../sync'
import type { SyncDeps } from '../sync'
import { olderBuild } from './olderBuild'
import type { StandIn } from './standIns'

// A browser that keeps a workspace, for the specs of git sync without a server (J200): its database, somebody
// who works in it, and a clock that goes on when it is told to.

export const FILE = 'diagrams/shop.drillgram.json'
export const core = await loadTogether(await readFile(new URL('../../../../../../packages/core/pkg/drillgram_together.wasm', import.meta.url)))

let sides = 0

export class Browser {
  storage = new IDBFactory()
  ask = browserServer(this.storage, () => {})
  workspace = ''
  now = Date.parse('2026-01-01T09:00:00Z')
  online = true

  constructor(
    readonly there: StandIn,
    readonly who = 'ada',
  ) {}

  /** A browser with a workspace that has these boxes, and what it is to be kept in. */
  static async with(there: StandIn, { who = 'ada', boxes = [] as string[], token = 'the-token' } = {}): Promise<Browser> {
    const browser = new Browser(there, who)
    const { data } = await browser.ask('GET', '/workspaces')
    browser.workspace = (data as { id: string }[])[0]!.id
    if (boxes.length > 0) await browser.work((side) => boxes.forEach((name) => side.do(box(side, name))))
    await prepare(await openBoth(browser.storage), browser.workspace, { repository: there.address, branch: 'main', file: FILE }, token, browser.now)
    return browser
  }

  /** Its log as a tab reads it that is opened now, or one that read up to `after`. */
  async log(after = 0): Promise<{ head: number; entries: { seq: number; entry: LogEntry; git?: true }[] }> {
    const { status, data } = await this.ask('GET', `/workspaces/${this.workspace}/log?after=${after}`)
    expect(status).toBe(200)
    return data as Awaited<ReturnType<Browser['log']>>
  }

  /** What its log says, and the workspace it adds up to. */
  async side(): Promise<Side> {
    return new Side(`${this.who}-${++sides}-`, (await this.log()).entries.map(({ entry }) => entry))
  }

  /** The names of its boxes. */
  async boxes(): Promise<string[]> {
    return (await this.side()).ws.model.objects.map(({ name }) => name).sort()
  }

  /** Somebody changes the workspace. */
  async work(does: (side: Side) => void): Promise<void> {
    const side = await this.side()
    const before = side.entries.length
    does(side)
    const { head } = await this.log()
    const { status } = await this.ask('POST', `/workspaces/${this.workspace}/log`, { after: head, entries: side.entries.slice(before) })
    expect(status).toBe(200)
  }

  deps = async (over: Partial<SyncDeps> = {}): Promise<SyncDeps> => ({
    kept: await openBoth(this.storage),
    core: async () => core,
    fetch: this.there.fetch,
    signal: new AbortController().signal,
    now: () => this.now,
    online: () => this.online,
    ...over,
  })

  async sync(over: Partial<SyncDeps> = {}) {
    return sync(await this.deps(over), this.workspace)
  }

  async row(): Promise<GitRow | undefined> {
    return within((await openBoth(this.storage)).git, 'readonly', ['git'], (transaction) => rowOf(transaction, this.workspace))
  }

  /** The notices a person is shown, and the copy of each. */
  async notices(): Promise<(NoticeRow & { copy?: string })[]> {
    const kept = await openBoth(this.storage)
    const copies = (await all(kept.git, GIT_COPIES)) as { n: number; text: string }[]
    return (await noticesOf(kept, this.workspace)).map((row) => ({ ...row, copy: copies.find(({ n }) => n === row.n)?.text }))
  }

  /** Everything both databases hold, as text, by store. */
  async everything(): Promise<Record<string, string>> {
    const found: Record<string, string> = {}
    for (const database of Object.values(await openBoth(this.storage))) for (const name of database.objectStoreNames) found[name] = JSON.stringify(await all(database, name))
    return found
  }

  /** A tab that still runs the app of before there was git. */
  older = () => olderBuild(this.storage)
}

const all = (database: IDBDatabase, name: string) =>
  new Promise<unknown[]>((resolve) => (database.transaction(name).objectStore(name).getAll().onsuccess = ({ target }) => resolve((target as IDBRequest<unknown[]>).result)))

/**
 * What a sync asks for, one step after the other: each transaction of a database, and each request before the host
 * has it and after. `last`: the step that goes wrong. `closed`: the page is gone from then on, nothing it asks for is
 * done and nothing answers it; `failed`: the browser gives up that one transaction. A function is waited for there, once
 * the transaction is over, and it goes on.
 */
export function broken(deps: SyncDeps, last: number, how: 'closed' | 'failed' | (() => Promise<void>)) {
  let step = 0
  let close = () => {}
  const gone = new Promise<'closed'>((resolve) => (close = () => resolve('closed')))
  const nothing = { objectStore: () => ({ get: () => ({}), getAll: () => ({}), getAllKeys: () => ({}), put: () => ({}), delete: () => ({}) }) }
  const stepwise = (database: IDBDatabase) =>
    ({
      close: () => database.close(),
      transaction: (...asked: Parameters<IDBDatabase['transaction']>) => {
        const now = step++
        if (how === 'closed' && now >= last) return (close(), nothing)
        const transaction = database.transaction(...asked)
        if (how === 'failed' && now === last) queueMicrotask(() => transaction.abort())
        if (typeof how === 'function' && now === last) {
          Object.defineProperty(transaction, 'oncomplete', { set: (then: () => void) => transaction.addEventListener('complete', () => void how().then(then)) })
        }
        return transaction
      },
    }) as unknown as IDBDatabase
  const reached = async () => {
    const now = step++
    if (how === 'closed' && now >= last) return (close(), new Promise<never>(() => {}))
    if (typeof how === 'function' && now === last) await how()
  }
  const kept: Databases = { workspaces: stepwise(deps.kept.workspaces), git: stepwise(deps.kept.git) }
  const send: SyncDeps['fetch'] = async (...asked) => {
    await reached()
    const answer = await deps.fetch(...asked)
    await reached()
    return answer
  }
  return { deps: { ...deps, kept, fetch: send }, gone, steps: () => step }
}

export const box = (side: Side, name: string) => ({ type: 'objectAdded', view: side.ws.views[0]!.id, kind: 'box', name, details: {} }) as const
export const objectOf = (side: Side, name: string) => side.ws.model.objects.find((object) => object.name === name)!.id

/** The file of a repository as somebody else wrote it, who had it and went on. */
export function goOn(there: StandIn, does: (side: Side) => void, name = 'My workspace', message = 'By hand'): void {
  const was = there.read(FILE)
  const read = was === undefined ? { entries: [] } : core.logFile.read(was)
  const side = new Side(`ben-${++sides}-`, (read as { entries: LogEntry[] }).entries)
  does(side)
  there.commit(FILE, (core.logFile.write(name, side.entries) as { text: string }).text, { message })
}

/** The names of the boxes in the repository's file. */
export function boxesIn(there: StandIn): string[] {
  const read = core.logFile.read(there.read(FILE)!) as { entries: LogEntry[] }
  return new Side('reader', read.entries).ws.model.objects.map(({ name }) => name).sort()
}
