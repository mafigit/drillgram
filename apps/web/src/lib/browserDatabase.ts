// The database a browser keeps its workspaces in, for the app without a server (browserServer.ts), and beside
// them what it knows of their repositories (lib/git/, J200). A worker opens it too.

/** A workspace as the browser keeps it. */
export interface Kept {
  id: string
  name: string
  /** The number of the newest entry of its log. */
  head: number
  /** Workspaces are listed in the order they were made. */
  made: number
  /** When it was made; none for a workspace made before Home (J132). */
  created?: string
  /** When it was opened last; none while it never was (Home, J132). */
  opened?: string
  /** A favourite (Home, J132). */
  starred?: boolean
}

/** An entry of a log. */
export interface LogRow {
  workspace: string
  seq: number
  entry: unknown
  /** It came from the file in a repository. */
  git?: true
  /**
   * No entry of the log: the log was written anew from here on, as what came from a repository goes before
   * what was here. Whoever reads on from before it is told to start again, by a `cleared`.
   */
  anew?: true
}

/** How a workspace stands with its repository. The token is in a store of its own, and in nothing that is given out. */
export interface GitRow {
  workspace: string
  repository: string
  branch: string
  file: string
  /** When it was asked for; all times are in ms since 1970. */
  asked: number
  /** Of the last sync that came through; none before the first, which connects it. */
  syncedAt?: number
  /** What both sides had then: the commit, the file's version and what to ask the host by, the newest entry and the name. */
  commit?: string
  version?: string
  etag?: string
  head?: number
  name?: string
  /** A change waits to go out, since then. */
  waitingSince?: number
  /** When the next sync is due; none where a person has to do something first. */
  nextAt?: number
  /** How often it failed in a row, why and since when. */
  tries: number
  error?: { code: string; words: string; since: number }
  /** The host asked not to be asked before that. */
  until?: number
  /** The sync under way: one that finds another here ends. */
  run?: string
}

/** A notice of what was left out or written over; `n` counts them. */
export interface NoticeRow {
  workspace: string
  n: number
  id: string
  at: number
  notice: unknown
  /** The size of the copy that was kept with it, where something is missing here. */
  bytes?: number
}

export const DATABASE = 'drillgram'
export const WORKSPACES = 'workspaces'
/** The entries of every log, under `[workspace, seq]`. */
export const LOG = 'log'
export const GIT = 'git'
/** `{workspace, token}` */
export const GIT_TOKENS = 'gitTokens'
/** `{workspace, text}`: the file as it was in the last sync that came through. */
export const GIT_FILES = 'gitFiles'
export const GIT_NOTICES = 'gitNotices'
/** `{workspace, n, text}`: the workspace as it was, of a notice. */
export const GIT_COPIES = 'gitCopies'
const GIT_STORES = [GIT, GIT_TOKENS, GIT_FILES, GIT_NOTICES, GIT_COPIES]

/**
 * The version with the stores for git. A browser gets it when a workspace is first connected with a
 * repository, not before: a tab that still runs an app from before it cannot open the database any more.
 */
const WITH_GIT = 2

/** A new browser starts with this workspace, as a new user of the server does. */
const FIRST_WORKSPACE = 'My workspace'

export function got<T>(request: IDBRequest<T>): Promise<T> {
  return new Promise((resolve, reject) => {
    request.onsuccess = () => resolve(request.result)
    request.onerror = () => reject(request.error)
  })
}

/** The end of a transaction: whole, or not at all. */
export const ended = (transaction: IDBTransaction): Promise<void> =>
  new Promise((resolve, reject) => {
    transaction.oncomplete = () => resolve()
    transaction.onabort = () => reject(transaction.error ?? new Error('The browser did not keep the change.'))
  })

/** The database as it is, or a new one. `version`: at least that. */
export function openDatabase(storage: IDBFactory, version?: number): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const request = version === undefined ? storage.open(DATABASE) : storage.open(DATABASE, version)
    request.onupgradeneeded = ({ oldVersion }) => {
      const database = request.result
      if (oldVersion < 1) {
        const first: Kept = { id: crypto.randomUUID(), name: FIRST_WORKSPACE, head: 0, made: 1, created: new Date().toISOString() }
        database.createObjectStore(WORKSPACES, { keyPath: 'id' }).add(first)
        database.createObjectStore(LOG, { keyPath: ['workspace', 'seq'] })
      }
      if (database.version < WITH_GIT) return
      for (const name of [GIT, GIT_TOKENS, GIT_FILES]) database.createObjectStore(name, { keyPath: 'workspace' })
      for (const name of [GIT_NOTICES, GIT_COPIES]) database.createObjectStore(name, { keyPath: ['workspace', 'n'] })
    }
    request.onsuccess = () => {
      const database = request.result
      // Another tab is about to change it: this one lets go, and opens it again when it is next needed.
      database.onversionchange = () => database.close()
      resolve(database)
    }
    request.onerror = () => reject(request.error)
  })
}

export const hasGit = (database: IDBDatabase) => database.objectStoreNames.contains(GIT)

/** The database with the stores for git. */
export async function openWithGit(storage: IDBFactory): Promise<IDBDatabase> {
  const database = await openDatabase(storage)
  if (hasGit(database)) return database
  database.close()
  return openDatabase(storage, WITH_GIT)
}

/** Whether any workspace has a repository, or is about to. */
export async function anyInGit(storage: IDBFactory): Promise<boolean> {
  const database = await openDatabase(storage)
  try {
    return hasGit(database) && (await got(database.transaction(GIT).objectStore(GIT).count())) > 0
  } finally {
    database.close()
  }
}

/** Everything of one workspace in a store whose keys begin with it, after the one numbered `after`. */
export const rowsAfter = (workspace: string, after: number) => IDBKeyRange.bound([workspace, after], [workspace, Infinity], true)

/** The stores a change of a workspace may write to. */
export const storesOf = (database: IDBDatabase): string[] => [WORKSPACES, LOG, ...(hasGit(database) ? GIT_STORES : [])]

/** Takes away all that is kept of a workspace's repository: the token, the notices and their copies too. */
export function forgetGit(transaction: IDBTransaction, workspace: string): void {
  for (const name of [GIT, GIT_TOKENS, GIT_FILES]) transaction.objectStore(name).delete(workspace)
  for (const name of [GIT_NOTICES, GIT_COPIES]) transaction.objectStore(name).delete(rowsAfter(workspace, -1))
}

/** A change goes out this long after the last one, and at the latest that long after the first that waits; the branch is asked that often too. */
export const QUIET = 30_000
export const LONGEST = 5 * 60_000

/** Notes, with a change of a workspace, that it is to go to its repository soon; whether it is. While syncs fail the next try stays when it is. */
export async function gitWaits(transaction: IDBTransaction, workspace: string, now: number): Promise<boolean> {
  const rows = transaction.objectStore(GIT)
  const row = (await got(rows.get(workspace))) as GitRow | undefined
  if (row?.syncedAt === undefined || row.tries > 0) return false
  const waitingSince = row.waitingSince ?? now
  rows.put({ ...row, waitingSince, nextAt: Math.min(now + QUIET, waitingSince + LONGEST) } satisfies GitRow)
  return true
}

/** What the tabs of a browser and its workers tell each other of workspaces in git. */
export type GitNews =
  /** A change waits, or how it stands with the repository changed: the times are to be read again. */
  | { workspace: string; stands: true }
  /** Its log has more, up to `head`. */
  | { workspace: string; brought: number }

const CHANNEL = 'drillgram-git'

/** Tells every tab, this one too. */
export function tellGit(news: GitNews): void {
  if (typeof BroadcastChannel === 'undefined') return
  const channel = new BroadcastChannel(CHANNEL)
  channel.postMessage(news)
  channel.close()
}

/** Hears it, until the function it gives is called. */
export function hearGit(hear: (news: GitNews) => void): () => void {
  if (typeof BroadcastChannel === 'undefined') return () => {}
  const channel = new BroadcastChannel(CHANNEL)
  channel.onmessage = ({ data }: MessageEvent<GitNews>) => hear(data)
  return () => channel.close()
}
