import { ended, forgetGit, got, GIT, GIT_COPIES, GIT_FILES, GIT_NOTICES, GIT_TOKENS, LOG, LONGEST, QUIET, rowsAfter, WORKSPACES } from '../browserDatabase'
import type { GitRow, Kept, LogRow, NoticeRow } from '../browserDatabase'
import { parseRepository } from './address'
import type { Place } from './address'
import { GitFailure } from './failure'

// What the browser keeps of a workspace's repository, and each step of a sync that writes there: whole, or
// not at all, so that a page closed in between leaves nothing half done. The server's is
// apps/server/internal/store/git.go.

/** After a failure: `RETRY`, and twice as long after each further one, up to `LONGEST_RETRY`. */
const RETRY = 60_000
export const LONGEST_RETRY = 60 * RETRY
/** The notices kept of a workspace: how many, and the bytes of their copies together. */
const NOTICES = 10
export const COPIES = 64 * 2 ** 20

/** The sync is not this one's any more: the workspace was disconnected or is gone, or another one took it up. Nothing was written. */
export class Ended extends Error {}
/** Another workspace of this browser is kept in the file. */
export class Taken extends Error {}
/** Somebody wrote to the workspace meanwhile. Nothing was written. */
export class Stale extends Error {}

/** The workspace is connected with another repository, branch or file already. */
export class Connected extends Error {}
/** No token is there for this host. */
export class NoToken extends Error {}

/** Work on what is kept: whole, or not at all. `full` where the browser has no room for it. */
export async function within<T>(database: IDBDatabase, mode: IDBTransactionMode, stores: string[], work: (transaction: IDBTransaction) => Promise<T>): Promise<T> {
  const transaction = database.transaction(stores, mode)
  const [worked, over] = await Promise.allSettled([
    work(transaction).catch((failure: unknown) => {
      try {
        transaction.abort()
      } catch {
        // It is over already.
      }
      throw failure
    }),
    ended(transaction),
  ])
  // Why the browser gave it up counts before what a request in it met of that.
  if (over.status === 'rejected' && (over.reason as { name?: string } | null)?.name === 'QuotaExceededError') throw new GitFailure('full')
  if (worked.status === 'rejected') throw worked.reason
  if (over.status === 'rejected') throw over.reason
  return worked.value
}

export const rowOf = async (transaction: IDBTransaction, workspace: string) => (await got(transaction.objectStore(GIT).get(workspace))) as GitRow | undefined
export const keptOf = async (transaction: IDBTransaction, workspace: string) => (await got(transaction.objectStore(WORKSPACES).get(workspace))) as Kept | undefined
export const tokenOf = async (transaction: IDBTransaction, workspace: string) => ((await got(transaction.objectStore(GIT_TOKENS).get(workspace))) as { token: string } | undefined)?.token

/** Where the row says the file is; the address was checked before it was kept. */
export function placeOf({ repository, branch, file }: Pick<GitRow, 'repository' | 'branch' | 'file'>): Place {
  const read = parseRepository(repository)
  if (!read) throw new GitFailure('failed')
  return { repository: read, branch, file }
}

/** A sync that is one's own until another one begins (`run`), and the token it goes with. */
export interface Job {
  workspace: string
  run: string
  row: GitRow
  token: string
}

const samePlace = (a: Pick<GitRow, 'repository' | 'branch' | 'file'>, b: Pick<GitRow, 'repository' | 'branch' | 'file'>) => a.repository.toLowerCase() === b.repository.toLowerCase() && a.branch === b.branch && a.file === b.file

/**
 * Keeps where a workspace is to be, with a token; none given: the one there stays, for the same host alone.
 * One that is connected takes a new token only, and is synced with it next.
 */
export const prepare = (database: IDBDatabase, workspace: string, place: Pick<GitRow, 'repository' | 'branch' | 'file'>, token: string | undefined, now: number): Promise<void> =>
  within(database, 'readwrite', [WORKSPACES, GIT, GIT_TOKENS], async (transaction) => {
    if (!(await keptOf(transaction, workspace))) throw new Ended()
    const [was, had] = [await rowOf(transaction, workspace), await tokenOf(transaction, workspace)]
    const connected = was?.syncedAt !== undefined
    if (connected && !samePlace(was, place)) throw new Connected()
    if (token === undefined && !(was && had !== undefined && placeOf(was).repository.host === placeOf(place).repository.host)) throw new NoToken()
    if (token !== undefined) transaction.objectStore(GIT_TOKENS).put({ workspace, token })
    if (!connected) transaction.objectStore(GIT).put({ workspace, ...place, asked: now, tries: 0 } satisfies GitRow)
    else if (token !== undefined) {
      const { run: _, error: __, ...row } = was
      transaction.objectStore(GIT).put({ ...row, tries: 0, nextAt: Math.max(now, row.until ?? 0) } satisfies GitRow)
    }
  })

/** Takes a workspace's sync. Whoever had it before ends: the page sees to it that nobody has (Web Locks). */
export const begin = (database: IDBDatabase, workspace: string): Promise<Job> =>
  within(database, 'readwrite', [GIT, GIT_TOKENS], async (transaction) => {
    const [row, token] = [await rowOf(transaction, workspace), await tokenOf(transaction, workspace)]
    if (!row) throw new Ended()
    if (token === undefined) throw new GitFailure('notLetIn', '', { stops: true })
    if (row.syncedAt === undefined) {
      const all = (await got(transaction.objectStore(GIT).getAll())) as GitRow[]
      if (all.some((other) => other.workspace !== workspace && other.syncedAt !== undefined && samePlace(other, row))) throw new Taken()
    }
    const run = crypto.randomUUID()
    transaction.objectStore(GIT).put({ ...row, run } satisfies GitRow)
    return { workspace, run, row, token }
  })

/** The row of a sync that is still one's own. */
async function own(transaction: IDBTransaction, { workspace, run }: Job): Promise<GitRow> {
  const row = await rowOf(transaction, workspace)
  if (row?.run !== run) throw new Ended()
  return row
}

export const stillOwn = (database: IDBDatabase, job: Job): Promise<unknown> => within(database, 'readonly', [GIT], (transaction) => own(transaction, job))

/** The workspace's name and how far its log is. */
export const headOf = (database: IDBDatabase, { workspace }: Job): Promise<Kept> =>
  within(database, 'readonly', [WORKSPACES], async (transaction) => {
    const kept = await keptOf(transaction, workspace)
    if (!kept) throw new Ended()
    return kept
  })

export interface OwnLog {
  name: string
  head: number
  rows: LogRow[]
}

/** The whole log, as it goes to a file: without what only tells the tabs that it was written anew. */
export const logOf = (database: IDBDatabase, { workspace }: Job): Promise<OwnLog> =>
  within(database, 'readonly', [WORKSPACES, LOG], async (transaction) => {
    const kept = await keptOf(transaction, workspace)
    if (!kept) throw new Ended()
    const rows = (await got(transaction.objectStore(LOG).getAll(rowsAfter(workspace, 0)))) as LogRow[]
    return { name: kept.name, head: kept.head, rows: rows.filter((row) => !row.anew) }
  })

/** The file as it was in the last sync that came through; none before the first. */
export const syncedFile = (database: IDBDatabase, { workspace }: Job): Promise<string | undefined> =>
  within(database, 'readonly', [GIT_FILES], async (transaction) => ((await got(transaction.objectStore(GIT_FILES).get(workspace))) as { text: string } | undefined)?.text)

/** An entry known again: by its id, or by what it says where it has none (`cleared`). */
function keyOf(entry: unknown): string {
  const { id, type } = entry as { id?: unknown; type?: unknown }
  return typeof id === 'string' ? `${String(type)} ${id}` : JSON.stringify(entry)
}

/** What a sync brings into a workspace. */
export interface Brought {
  /** The whole log from now on. */
  entries: readonly unknown[]
  /** What was left out or written over, in words, and the workspace as it was where something is missing. */
  notice?: { says: unknown; copy?: string }
}

/**
 * Writes what a sync brought into the log, in the place of `was`, and keeps the notice with it: both or
 * neither, as what was left out is told once. Gives the log as it is then. `Stale` where the log has more.
 */
export const bring = (database: IDBDatabase, job: Job, was: OwnLog, { entries, notice }: Brought, now: number): Promise<OwnLog> =>
  within(database, 'readwrite', [WORKSPACES, LOG, GIT, GIT_NOTICES, GIT_COPIES], async (transaction) => {
    const { workspace } = job
    await own(transaction, job)
    const kept = await keptOf(transaction, workspace)
    if (!kept) throw new Ended()
    if (kept.head !== was.head) throw new Stale()
    const log = transaction.objectStore(LOG)
    let { head } = was
    let same = 0
    while (same < was.rows.length && same < entries.length && keyOf(was.rows[same]!.entry) === keyOf(entries[same])) same++
    const goesOn = same === was.rows.length
    const before = new Map(was.rows.map((row) => [keyOf(row.entry), row]))
    if (!goesOn) {
      // What came goes before what is here. Whoever read the log up to here is told to begin again.
      log.delete(rowsAfter(workspace, 0))
      log.add({ workspace, seq: ++head, entry: { type: 'cleared' }, anew: true } satisfies LogRow)
    }
    const added = entries.slice(goesOn ? same : 0).map((entry): LogRow => {
      const known = before.get(keyOf(entry))
      return { workspace, seq: ++head, entry, ...((!known || known.git) && { git: true }) }
    })
    for (const row of added) log.add(row)
    transaction.objectStore(WORKSPACES).put({ ...kept, head } satisfies Kept)
    if (notice) await keepNotice(transaction, workspace, notice, now)
    return { name: was.name, head, rows: goesOn ? [...was.rows, ...added] : added }
  })

/** Keeps a notice, and of those before it the newest, with as many of their copies as fit. */
async function keepNotice(transaction: IDBTransaction, workspace: string, { says, copy }: NonNullable<Brought['notice']>, now: number): Promise<void> {
  const [notices, copies] = [transaction.objectStore(GIT_NOTICES), transaction.objectStore(GIT_COPIES)]
  const all = (await got(notices.getAll(rowsAfter(workspace, -1)))) as NoticeRow[]
  const n = (all.at(-1)?.n ?? 0) + 1
  const row: NoticeRow = { workspace, n, id: crypto.randomUUID(), at: now, notice: says, ...(copy !== undefined && { bytes: new TextEncoder().encode(copy).length }) }
  notices.add(row)
  if (copy !== undefined) copies.add({ workspace, n, text: copy })
  let together = 0
  for (const [at, one] of [...all, row].reverse().entries()) {
    together += one.bytes ?? 0
    if (at >= NOTICES) notices.delete([workspace, one.n])
    if (at >= NOTICES || together > COPIES) copies.delete([workspace, one.n])
  }
}

/** What both sides had when a sync came through. */
export interface Synced {
  head: number
  /** What is not given stays as it was. */
  place?: { commit?: string; version?: string; etag?: string }
  text?: string
  name?: string
}

/** Notes that a sync came through, and when the next one is due: soon, where the workspace was changed meanwhile. */
export const done = (database: IDBDatabase, job: Job, { head, place, text, name }: Synced, now: number): Promise<void> =>
  within(database, 'readwrite', [WORKSPACES, GIT, GIT_FILES], async (transaction) => {
    const { workspace } = job
    const { run: _, error: __, until: ___, waitingSince: ____, commit, version, etag, ...row } = await own(transaction, job)
    const kept = await keptOf(transaction, workspace)
    if (!kept) throw new Ended()
    const synced = name ?? row.name
    const more = kept.head > head || kept.name !== synced
    transaction.objectStore(GIT).put({
      ...row,
      ...(place ?? { commit, version, etag }),
      ...(synced !== undefined && { name: synced }),
      syncedAt: now,
      head,
      tries: 0,
      nextAt: now + (more ? QUIET : LONGEST),
      ...(more && { waitingSince: now }),
    } satisfies GitRow)
    if (text !== undefined) transaction.objectStore(GIT_FILES).put({ workspace, text })
  })

/**
 * Notes why a sync did not come through, and when it is tried again. Before the first that did, and where a
 * person has to do something, it is not. `run`: only where the sync is still that one.
 */
export const failed = (database: IDBDatabase, workspace: string, failure: GitFailure, now: number, run?: string): Promise<void> =>
  within(database, 'readwrite', [GIT], async (transaction) => {
    const was = await rowOf(transaction, workspace)
    if (!was || (run !== undefined && was.run !== run)) throw new Ended()
    const { run: _, until: __, nextAt: ___, ...row } = was
    const { code, words, wait, stops } = failure
    const until = wait === undefined ? undefined : now + wait * 1000
    transaction.objectStore(GIT).put({
      ...row,
      tries: row.tries + 1,
      error: { code, words, since: row.error?.since ?? now },
      ...(until !== undefined && { until }),
      ...(row.syncedAt !== undefined && !stops && { nextAt: Math.max(now + Math.min(RETRY * 2 ** row.tries, LONGEST_RETRY), until ?? 0) }),
    } satisfies GitRow)
  })

/** Takes away all that is kept of a workspace's repository; whether there was any. A sync under way ends. */
export const disconnect = (database: IDBDatabase, workspace: string): Promise<boolean> =>
  within(database, 'readwrite', [GIT, GIT_TOKENS, GIT_FILES, GIT_NOTICES, GIT_COPIES], async (transaction) => {
    const there = (await rowOf(transaction, workspace)) !== undefined
    forgetGit(transaction, workspace)
    return there
  })
