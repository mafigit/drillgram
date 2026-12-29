import { ALL_OF_GIT, ended, forget, forgetIn, got, GIT, GIT_COPIES, GIT_FILES, GIT_NOTICES, GIT_TOKENS, LOG, rowsAfter, WORKSPACES } from '../browserDatabase'
import type { Databases, GitRow, Kept, LogRow, NoticeRow } from '../browserDatabase'
import { parseRepository } from './address'
import type { Place } from './address'
import { GitFailure } from './failure'

// What the browser keeps of a workspace's repository, and each step of a sync that writes there. The server's is
// apps/server/internal/store/git.go.
//
// The log and what is kept of git are in two databases, and no transaction has both. So each step writes to one,
// whole or not at all, and what is in the other is read so that a page closed between two steps leaves nothing half
// done: a notice counts by what its workspace's row says (`bring`), a change that is to go out is known by the log's
// head (`note`), and what is kept of a workspace that is gone goes too (`sweep`).

/** A change goes out this long after the last one, and at the latest that long after the first that waits; the branch is asked that often too. */
export const QUIET = 30_000
export const LONGEST = 5 * 60_000

/** After a failure: `RETRY`, and twice as long after each further one, up to `LONGEST_RETRY`. */
const RETRY = 60_000
export const LONGEST_RETRY = 60 * RETRY
/** The notices kept of a workspace: how many, and the bytes of their copies together. */
const NOTICES = 10
export const COPIES = 64 * 2 ** 20

/** The sync is not this one's any more: the workspace was disconnected or is gone, or another one took it up. Nothing was written. */
export class Ended extends Error {}
/** Somebody wrote to the workspace meanwhile. Nothing was written. */
export class Stale extends Error {}

/** How a workspace stands with its repository, and the workspace. */
export interface Stands {
  row: GitRow
  there: Kept
}

/** The workspace is connected with another repository, branch or file already. */
export class Connected extends Error {}
/** No token is there for this host. */
export class NoToken extends Error {}

/**
 * Work on what one database keeps: whole, or not at all. `full` where the browser has no room for it. `strict`: on
 * the disk before the next step, which counts on it, even where the power goes.
 */
export async function within<T>(database: IDBDatabase, mode: IDBTransactionMode, stores: string[], work: (transaction: IDBTransaction) => Promise<T>, durability: IDBTransactionDurability = 'default'): Promise<T> {
  const transaction = database.transaction(stores, mode, { durability })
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
const keptOf = async (transaction: IDBTransaction, workspace: string) => (await got(transaction.objectStore(WORKSPACES).get(workspace))) as Kept | undefined
export const tokenOf = async (transaction: IDBTransaction, workspace: string) => ((await got(transaction.objectStore(GIT_TOKENS).get(workspace))) as { token: string } | undefined)?.token

/** The workspace's row; none where it is gone. */
export const workspaceOf = ({ workspaces }: Databases, workspace: string) => within(workspaces, 'readonly', [WORKSPACES], (transaction) => keptOf(transaction, workspace))
async function thereOf(kept: Databases, workspace: string): Promise<Kept> {
  const there = await workspaceOf(kept, workspace)
  if (!there) throw new Ended()
  return there
}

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
export async function prepare(kept: Databases, workspace: string, place: Pick<GitRow, 'repository' | 'branch' | 'file'>, token: string | undefined, now: number): Promise<void> {
  await thereOf(kept, workspace)
  await within(kept.git, 'readwrite', [GIT, GIT_TOKENS], async (transaction) => {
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
}

/**
 * Takes away what is kept of workspaces that are gone: deleted by an app of before there was git, or by a page that
 * was closed in the middle. Gives the rows of the others, each with its workspace.
 */
export async function sweep(kept: Databases): Promise<Stands[]> {
  // In this order: a workspace is there before git knows of it, and never comes back.
  const rows = (await within(kept.git, 'readonly', [GIT], (transaction) => got(transaction.objectStore(GIT).getAll()))) as GitRow[]
  if (rows.length === 0) return []
  const all = (await within(kept.workspaces, 'readonly', [WORKSPACES], (transaction) => got(transaction.objectStore(WORKSPACES).getAll()))) as Kept[]
  const still = new Map(all.map((there) => [there.id, there]))
  for (const { workspace } of rows) if (!still.has(workspace)) await forget(kept.git, workspace)
  return rows.flatMap((row) => (still.has(row.workspace) ? [{ row, there: still.get(row.workspace)! }] : []))
}

/** Takes a workspace's sync. Whoever had it before ends: the page sees to it that nobody has (Web Locks). */
export async function begin(kept: Databases, workspace: string): Promise<Job> {
  await sweep(kept)
  return within(kept.git, 'readwrite', [GIT, GIT_TOKENS], async (transaction) => {
    const [row, token] = [await rowOf(transaction, workspace), await tokenOf(transaction, workspace)]
    if (!row) throw new Ended()
    if (token === undefined) throw new GitFailure('notLetIn', '', { stops: true })
    if (row.syncedAt === undefined) {
      const all = (await got(transaction.objectStore(GIT).getAll())) as GitRow[]
      if (all.some((other) => other.workspace !== workspace && other.syncedAt !== undefined && samePlace(other, row))) throw new GitFailure('taken')
    }
    const run = crypto.randomUUID()
    transaction.objectStore(GIT).put({ ...row, run } satisfies GitRow)
    return { workspace, run, row, token }
  })
}

/** The row of a sync that is still one's own. */
async function own(transaction: IDBTransaction, { workspace, run }: Job): Promise<GitRow> {
  const row = await rowOf(transaction, workspace)
  if (row?.run !== run) throw new Ended()
  return row
}

export const stillOwn = ({ git }: Databases, job: Job): Promise<unknown> => within(git, 'readonly', [GIT], (transaction) => own(transaction, job))

/** The workspace's name and how far its log is. */
export const headOf = (kept: Databases, { workspace }: Job): Promise<Kept> => thereOf(kept, workspace)

export interface OwnLog {
  name: string
  head: number
  rows: LogRow[]
}

/** The whole log, as it goes to a file: without what only tells the tabs that it was written anew. */
export const logOf = ({ workspaces }: Databases, { workspace }: Job): Promise<OwnLog> =>
  within(workspaces, 'readonly', [WORKSPACES, LOG], async (transaction) => {
    const kept = await keptOf(transaction, workspace)
    if (!kept) throw new Ended()
    const rows = (await got(transaction.objectStore(LOG).getAll(rowsAfter(workspace, 0)))) as LogRow[]
    return { name: kept.name, head: kept.head, rows: rows.filter((row) => !row.anew) }
  })

/** The file as it was in the last sync that came through; none before the first. */
export const syncedFile = ({ git }: Databases, { workspace }: Job): Promise<string | undefined> =>
  within(git, 'readonly', [GIT_FILES], async (transaction) => ((await got(transaction.objectStore(GIT_FILES).get(workspace))) as { text: string } | undefined)?.text)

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
 *
 * The notice first, as one that waits; then the log, and in the same transaction, on the workspace's row, which
 * notice came with it. That is the moment it counts from: `noticesOf` goes by it at once, and `settle` clears up.
 */
export async function bring(kept: Databases, job: Job, was: OwnLog, { entries, notice }: Brought, now: number): Promise<OwnLog> {
  const { workspace } = job
  let brought: string | undefined
  if (notice) {
    await settle(kept, workspace)
    brought = await keepNotice(kept, job, notice, now)
  } else await stillOwn(kept, job)
  const log = await within(kept.workspaces, 'readwrite', [WORKSPACES, LOG], async (transaction) => {
    const there = await keptOf(transaction, workspace)
    if (!there || (brought !== undefined && there.dropped === brought)) throw new Ended()
    if (there.head !== was.head) throw new Stale()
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
    transaction.objectStore(WORKSPACES).put({ ...there, head, ...(brought !== undefined && { brought }) } satisfies Kept)
    return { name: was.name, head, rows: goesOn ? [...was.rows, ...added] : added }
  }, 'strict')
  // The log has it: without room for this, or closed here, the next sync does it.
  if (notice) await settle(kept, workspace).catch(() => {})
  return log
}

/** Keeps a notice that waits for its log to be written; gives its id. */
const keepNotice = (kept: Databases, job: Job, { says, copy }: NonNullable<Brought['notice']>, now: number): Promise<string> =>
  within(kept.git, 'readwrite', [GIT, GIT_NOTICES, GIT_COPIES], async (transaction) => {
    await own(transaction, job)
    const { workspace } = job
    const notices = transaction.objectStore(GIT_NOTICES)
    const all = (await got(notices.getAll(rowsAfter(workspace, -1)))) as NoticeRow[]
    const [n, id] = [(all.at(-1)?.n ?? 0) + 1, crypto.randomUUID()]
    notices.add({ workspace, n, id, at: now, notice: says, ...(copy !== undefined && { bytes: new TextEncoder().encode(copy).length }), waits: true } satisfies NoticeRow)
    if (copy !== undefined) transaction.objectStore(GIT_COPIES).add({ workspace, n, text: copy })
    return id
  }, 'strict')

const allNotices = ({ git }: Databases, workspace: string) => within(git, 'readonly', [GIT_NOTICES], (transaction) => got(transaction.objectStore(GIT_NOTICES).getAll(rowsAfter(workspace, -1)))) as Promise<NoticeRow[]>

/** The notices of a workspace, the oldest first: of those that wait the one whose log was written. */
export async function noticesOf(kept: Databases, workspace: string): Promise<NoticeRow[]> {
  const all = await allNotices(kept, workspace)
  if (!all.some(({ waits }) => waits)) return all
  const there = await workspaceOf(kept, workspace)
  return all.filter(({ waits, id }) => !waits || id === there?.brought)
}

/**
 * Finishes what a sync that broke off left: a notice whose log was written stays, any other goes; and of all of them
 * the newest are kept, with as many of their copies as fit. Gives how far the log is where one was finished. For
 * whoever has the workspace's lock: a sync under way has one that waits.
 *
 * One that goes is named on its workspace's row first (`dropped`): a sync that was ended, and is not quite gone yet,
 * would write its log else, and nobody would be told.
 */
export async function settle(kept: Databases, workspace: string): Promise<number | undefined> {
  const waiting = (await allNotices(kept, workspace)).filter(({ waits }) => waits)
  if (waiting.length === 0) return undefined
  const [there, gone] = await within(kept.workspaces, 'readwrite', [WORKSPACES], async (transaction) => {
    const there = await keptOf(transaction, workspace)
    const gone = waiting.map(({ id }) => id).filter((id) => id !== there?.brought)
    if (there && gone.length > 0) transaction.objectStore(WORKSPACES).put({ ...there, dropped: gone.at(-1)! } satisfies Kept)
    return [there, gone] as const
  })
  return within(kept.git, 'readwrite', [GIT_NOTICES, GIT_COPIES], async (transaction) => {
    const [notices, copies] = [transaction.objectStore(GIT_NOTICES), transaction.objectStore(GIT_COPIES)]
    const all = (await got(notices.getAll(rowsAfter(workspace, -1)))) as NoticeRow[]
    const real = (row: NoticeRow) => !gone.includes(row.id)
    for (const { n } of all.filter((row) => !real(row))) {
      notices.delete([workspace, n])
      copies.delete([workspace, n])
    }
    let together = 0
    for (const [at, { waits, ...row }] of all.filter(real).reverse().entries()) {
      together += row.bytes ?? 0
      if (at >= NOTICES) notices.delete([workspace, row.n])
      else if (waits && row.id === there?.brought) notices.put(row satisfies NoticeRow)
      if (at >= NOTICES || together > COPIES) copies.delete([workspace, row.n])
    }
    return waiting.some(real) ? there?.head : undefined
  })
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
export async function done(kept: Databases, job: Job, { head, place, text, name }: Synced, now: number): Promise<void> {
  const { workspace } = job
  await within(kept.workspaces, 'readwrite', [WORKSPACES], async (transaction) => {
    const there = await keptOf(transaction, workspace)
    if (!there) throw new Ended()
    // Written once more where the log went on, for `strict`: a log that a power cut took back behind what is noted here as synced would pass for one that was started over.
    if (there.head !== job.row.head) transaction.objectStore(WORKSPACES).put(there)
  }, 'strict')
  const row = await within(kept.git, 'readwrite', [GIT, GIT_FILES], async (transaction) => {
    const { run: _, error: __, until: ___, waitingSince: ____, commit, version, etag, ...was } = await own(transaction, job)
    const synced = name ?? was.name
    const row = { ...was, ...(place ?? { commit, version, etag }), ...(synced !== undefined && { name: synced }), syncedAt: now, head, tries: 0, nextAt: now + LONGEST } satisfies GitRow
    transaction.objectStore(GIT).put(row)
    if (text !== undefined) transaction.objectStore(GIT_FILES).put({ workspace, text })
    return row
  })
  // Read after that is written: a change from now on finds the row as it is. The sync came through whatever becomes of this.
  try {
    await note(kept, { row, there: await thereOf(kept, workspace) }, now)
  } catch {
    // The next look at the workspace finds the change all the same.
  }
}

/** Notes that a workspace was changed, and is to go to its repository soon. While syncs fail the next try stays when it is. */
export const waits = ({ git }: Databases, workspace: string, now: number, atLatest = Infinity): Promise<void> =>
  within(git, 'readwrite', [GIT], async (transaction) => {
    const row = await rowOf(transaction, workspace)
    if (row?.syncedAt === undefined || row.tries > 0) return
    const waitingSince = row.waitingSince ?? now
    transaction.objectStore(GIT).put({ ...row, waitingSince, nextAt: Math.min(now + QUIET, waitingSince + LONGEST, atLatest) } satisfies GitRow)
  })

/** The same for one that has something the last sync did not, where nobody noted it: an app of before there was git changed it, or a page that was closed then. */
export async function note(kept: Databases, { row, there }: Stands, now: number): Promise<boolean> {
  const unnoted = row.syncedAt !== undefined && row.waitingSince === undefined && row.tries === 0 && (row.head !== there.head || row.name !== there.name)
  if (unnoted) await waits(kept, row.workspace, now, row.nextAt)
  return unnoted
}

/**
 * Notes why a sync did not come through, and when it is tried again. Before the first that did, and where a
 * person has to do something, it is not. `run`: only where the sync is still that one.
 */
export const failed = ({ git }: Databases, workspace: string, failure: GitFailure, now: number, run?: string): Promise<void> =>
  within(git, 'readwrite', [GIT], async (transaction) => {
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

/**
 * Takes away all that is kept of a workspace's repository, unless there is a notice that was not `seen` (their ids):
 * then nothing, as what was left out is told nowhere else. One that still waits counts as well: its log may be
 * written a moment later. Whoever has the workspace's lock settles that first. `inTime`: whether whoever asked still
 * waits, asked last of all; nothing goes where not.
 */
export const disconnect = ({ git }: Databases, workspace: string, seen: readonly unknown[] = [], inTime = () => true): Promise<'done' | 'none' | 'unseen' | 'late'> =>
  within(git, 'readwrite', ALL_OF_GIT, async (transaction) => {
    const there = await rowOf(transaction, workspace)
    const notices = (await got(transaction.objectStore(GIT_NOTICES).getAll(rowsAfter(workspace, -1)))) as NoticeRow[]
    if (notices.some(({ id }) => !seen.includes(id))) return 'unseen'
    if (!inTime()) return 'late'
    forgetIn(transaction, workspace)
    return there ? 'done' : 'none'
  })
