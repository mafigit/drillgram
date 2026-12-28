// The two databases of a browser, for the app without a server: the one it keeps its workspaces in
// (browserServer.ts), and the one with what it knows of their repositories (lib/git/, J200). A worker opens them too.
//
// The first stays at version 1, with its two stores, for good. Tabs run an app from before for weeks, and a site may
// go back to one: a database of a later version opens in none of those, and what waited there would be lost. They keep
// the fields of a row that they do not know. What needs another store goes into a database of its own.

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
  /** The notice (its `id`) that came with what a sync wrote into the log last. */
  brought?: string
  /** The one that was dropped last as its log was not written: that is not written any more. */
  dropped?: string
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
  /** Kept before the log was written: it counts once its workspace names it (`brought`), and else never happened. */
  waits?: true
}

const DATABASE = 'drillgram'
export const WORKSPACES = 'workspaces'
/** The entries of every log, under `[workspace, seq]`. */
export const LOG = 'log'
const GIT_DATABASE = 'drillgram-git'
export const GIT = 'git'
/** `{workspace, token}` */
export const GIT_TOKENS = 'gitTokens'
/** `{workspace, text}`: the file as it was in the last sync that came through. */
export const GIT_FILES = 'gitFiles'
export const GIT_NOTICES = 'gitNotices'
/** `{workspace, n, text}`: the workspace as it was, of a notice. */
export const GIT_COPIES = 'gitCopies'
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

/** A database, at version 1; `make`: what is in a new one. */
function opened(storage: IDBFactory, name: string, make: (database: IDBDatabase, transaction: IDBTransaction) => void): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const request = storage.open(name, 1)
    request.onupgradeneeded = () => make(request.result, request.transaction!)
    request.onsuccess = () => {
      const database = request.result
      // Another tab is about to change it: this one lets go, and opens it again when it is next needed.
      database.onversionchange = () => database.close()
      resolve(database)
    }
    request.onerror = () => reject(request.error)
  })
}

/** The database with the workspaces as it is, or a new one. */
export const openDatabase = (storage: IDBFactory): Promise<IDBDatabase> =>
  opened(storage, DATABASE, (database) => {
    const first: Kept = { id: crypto.randomUUID(), name: FIRST_WORKSPACE, head: 0, made: 1, created: new Date().toISOString() }
    database.createObjectStore(WORKSPACES, { keyPath: 'id' }).add(first)
    database.createObjectStore(LOG, { keyPath: ['workspace', 'seq'] })
  })

/** Both databases. */
export interface Databases {
  workspaces: IDBDatabase
  git: IDBDatabase
}

/** Both, for git's part: the second is made where there is none yet. */
export async function openBoth(storage: IDBFactory): Promise<Databases> {
  const workspaces = await openDatabase(storage)
  const git = await opened(storage, GIT_DATABASE, (database) => {
    for (const name of [GIT, GIT_TOKENS, GIT_FILES]) database.createObjectStore(name, { keyPath: 'workspace' })
    for (const name of [GIT_NOTICES, GIT_COPIES]) database.createObjectStore(name, { keyPath: ['workspace', 'n'] })
  })
  return { workspaces, git }
}

/** Something done with git's database where there is one; to look for it makes none. */
async function whereGit<T>(storage: IDBFactory, work: (database: IDBDatabase) => Promise<T>): Promise<T | undefined> {
  let database: IDBDatabase
  try {
    database = await opened(storage, GIT_DATABASE, (_, transaction) => transaction.abort())
  } catch (failure) {
    if ((failure as { name?: string } | null)?.name === 'AbortError') return undefined
    throw failure
  }
  try {
    return await work(database)
  } finally {
    database.close()
  }
}

/** Whether any workspace has a repository, or is about to. */
export const anyInGit = async (storage: IDBFactory): Promise<boolean> => ((await whereGit(storage, (database) => got(database.transaction(GIT).objectStore(GIT).count()))) ?? 0) > 0

/** Everything of one workspace in a store whose keys begin with it, after the one numbered `after`. */
export const rowsAfter = (workspace: string, after: number) => IDBKeyRange.bound([workspace, after], [workspace, Infinity], true)

/** The stores of git's database. */
export const ALL_OF_GIT = [GIT, GIT_TOKENS, GIT_FILES, GIT_NOTICES, GIT_COPIES]

/** Takes away all that is kept of a workspace's repository, with a transaction of all its stores: the token, the notices and their copies too. */
export function forgetIn(transaction: IDBTransaction, workspace: string): void {
  for (const name of [GIT, GIT_TOKENS, GIT_FILES]) transaction.objectStore(name).delete(workspace)
  for (const name of [GIT_NOTICES, GIT_COPIES]) transaction.objectStore(name).delete(rowsAfter(workspace, -1))
}
export async function forget(database: IDBDatabase, workspace: string): Promise<void> {
  const transaction = database.transaction(ALL_OF_GIT, 'readwrite')
  const over = ended(transaction)
  forgetIn(transaction, workspace)
  await over
}

/** The same, for a workspace that was deleted. */
export const forgetGit = (storage: IDBFactory, workspace: string) => whereGit(storage, (database) => forget(database, workspace))

/** What the tabs of a browser and its workers tell each other of workspaces in git. */
export type GitNews =
  /** It was changed here, and what was changed is to go out. */
  | { workspace: string; changed: true }
  /** How it stands with the repository changed: the times are to be read again. `ends`: a sync under way ends now. */
  | { workspace: string; stands: true; ends?: true }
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
