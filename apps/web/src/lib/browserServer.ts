// The server, in the browser: for the app built to run without one (`build:browser`). It
// answers what the app asks of `/api` (lib/api.ts) from the browser's own database, in the
// server's words, so everything above it works as with a server: several workspaces, each with
// a change log that is the truth about it (apps/server, internal/store/workspaces.go). There
// is one user, who is whoever has the browser. What it keeps is laid out in browserDatabase.ts; a
// workspace's repository (`/git`, J200) is answered by lib/git/, which comes when it is asked for.
import { ended, forgetGit, gitWaits, got, hasGit, LOG, openDatabase, rowsAfter, storesOf, tellGit, WORKSPACES } from './browserDatabase'
import type { Kept, LogRow } from './browserDatabase'

/** An answer as the server gives it: its HTTP status and what it says. */
export interface Answer {
  status: number
  data: unknown
  /** Beside the list of a folder (folderServer.ts): the workspace files that are not in it, as they cannot be read, and why. */
  unread?: { file: string; why: string }[]
}

const MAX_NAME_LENGTH = 200

/** Who is signed in: always somebody, never an admin (there are no users to manage). */
const USER = { id: 'browser', email: '', name: 'This browser', role: 'user', disabled: false }

const NOT_THERE: Answer = { status: 404, data: { error: 'There is no such workspace.' } }
const NO_NAME: Answer = { status: 400, data: { error: 'A workspace has a name of 1 to 200 characters.' } }
export const NO_STAR: Answer = { status: 400, data: { error: 'starred is true or false.' } }
/** When a workspace made before Home (J132) was made, for all the browser knows: before any other. */
export const LONG_AGO = new Date(0).toISOString()

/** A workspace as the server lists it: there is no owner to name, the browser is the user. */
const view = (kept: Kept) => ({
  id: kept.id,
  name: kept.name,
  role: 'owner',
  head: kept.head,
  createdAt: kept.created ?? LONG_AGO,
  openedAt: kept.opened ?? null,
  starred: kept.starred === true,
})

/**
 * The time a workspace is opened at: now, and after every other opening. The clock can stand
 * still between two of them (in the same millisecond); the later is still the later one.
 */
export function openedNow(others: readonly (string | undefined)[], now = Date.now()): string {
  const last = Math.max(-Infinity, ...others.map((at) => (at === undefined ? -Infinity : Date.parse(at))))
  return new Date(Math.max(now, last + 1)).toISOString()
}

/** What a star is set to: true or false, else nothing. */
export function starOf(body: unknown): boolean | undefined {
  const starred = (body as { starred?: unknown } | undefined)?.starred
  return typeof starred === 'boolean' ? starred : undefined
}

const idOf = (entry: unknown) => {
  const id = typeof entry === 'object' && entry !== null ? (entry as { id?: unknown }).id : undefined
  return typeof id === 'string' ? id : undefined
}

/**
 * How many of the entries the log holds already: sent again, because the answer to them got
 * lost (a reload), maybe with more that waited behind them. `held` are the ids of the log's
 * entries right after the one the sender named, in order: all of them, or as many as were
 * sent. They must be the first of the entries, by their ids; then the log holds nothing beyond
 * the ones it shares with the sender, or holds them all. 0: none, or not those. An entry
 * without an id is never sent again: nobody can tell it is the same. The server says the same
 * (internal/store/workspaces.go).
 */
export function heldAlready(held: readonly (string | undefined)[], entries: readonly unknown[]): number {
  const same = held.length <= entries.length && held.every((id, at) => id !== undefined && idOf(entries[at]) === id)
  return same ? held.length : 0
}

function nameOf(body: unknown): string | undefined {
  const sent = (body as { name?: unknown } | undefined)?.name
  const name = typeof sent === 'string' ? sent.trim() : ''
  return name === '' || [...name].length > MAX_NAME_LENGTH ? undefined : name
}

/** Answers what is asked under `/workspaces/:id/git` (lib/git/page.ts): `rest` is what comes after that. */
export type GitAnswers = (method: string, workspace: string, rest: string[], body?: unknown) => Promise<Answer>

/**
 * The server of one browser: what it is asked comes as a request to the server would, and it
 * answers as the server would. Tabs of the browser share the database; each asks through its own.
 * `keep` asks the browser not to throw the database away when its disk runs full. `git` loads what
 * answers for the repositories of workspaces; without it nothing is known of any.
 */
export function browserServer(
  storage: IDBFactory = indexedDB,
  keep: () => void = () => void navigator.storage?.persist?.(),
  git?: () => Promise<GitAnswers>,
): (method: string, path: string, body?: unknown) => Promise<Answer> {
  let opening: Promise<IDBDatabase> | undefined
  let kept = false

  function database(): Promise<IDBDatabase> {
    opening ??= openDatabase(storage).then(
      (opened) => {
        // Another tab wants to change the database: this one must let go of it.
        opened.onversionchange = () => {
          opened.close()
          opening = undefined
        }
        return opened
      },
      (failure) => {
        // Asked again, it is tried again.
        opening = undefined
        throw failure
      },
    )
    return opening
  }

  /**
   * One piece of work on the database, whole or not at all, and one after the other for all
   * tabs: what the row lock of a workspace is on the server.
   */
  async function within(mode: IDBTransactionMode, work: (workspaces: IDBObjectStore, log: IDBObjectStore, transaction: IDBTransaction) => Promise<Answer>): Promise<Answer> {
    const opened = await database()
    const transaction = opened.transaction(mode === 'readwrite' ? storesOf(opened) : [WORKSPACES, LOG], mode)
    const [answer] = await Promise.all([work(transaction.objectStore(WORKSPACES), transaction.objectStore(LOG), transaction), ended(transaction)])
    return answer
  }

  /** Whether what is asked of a workspace's repository can be anything but nothing. */
  const knowsGit = async () => hasGit(await database())

  /** Work on one workspace; for one that is not kept it is not there. */
  const withWorkspace = (mode: IDBTransactionMode, id: string, work: (workspace: Kept, workspaces: IDBObjectStore, log: IDBObjectStore, transaction: IDBTransaction) => Promise<Answer> | Answer) =>
    within(mode, async (workspaces, log, transaction) => {
      const workspace = (await got(workspaces.get(id))) as Kept | undefined
      return workspace ? work(workspace, workspaces, log, transaction) : NOT_THERE
    })

  /** The same for a change that is to go to the workspace's repository too, where it has one. */
  async function changing(id: string, work: (workspace: Kept, workspaces: IDBObjectStore, log: IDBObjectStore) => Promise<Answer> | Answer): Promise<Answer> {
    let waits = false
    const answer = await withWorkspace('readwrite', id, async (workspace, workspaces, log, transaction) => {
      const answer = await work(workspace, workspaces, log)
      if (answer.status < 400 && hasGit(transaction.db)) waits = await gitWaits(transaction, id, Date.now())
      return answer
    })
    if (waits) tellGit({ workspace: id, stands: true })
    return answer
  }

  const list = () =>
    within('readonly', async (workspaces) => {
      const all = (await got(workspaces.getAll())) as Kept[]
      return { status: 200, data: all.sort((a, b) => a.made - b.made).map(view) }
    })

  const create = (body: unknown) =>
    within('readwrite', async (workspaces) => {
      const name = nameOf(body)
      if (name === undefined) return NO_NAME
      const all = (await got(workspaces.getAll())) as Kept[]
      const made: Kept = { id: crypto.randomUUID(), name, head: 0, made: Math.max(0, ...all.map((known) => known.made)) + 1, created: new Date().toISOString() }
      workspaces.add(made)
      return { status: 201, data: view(made) }
    })

  const rename = (id: string, body: unknown) =>
    changing(id, (workspace, workspaces) => {
      const name = nameOf(body)
      if (name === undefined) return NO_NAME
      workspaces.put({ ...workspace, name })
      return { status: 200, data: view({ ...workspace, name }) }
    })

  const remove = (id: string) =>
    withWorkspace('readwrite', id, (_, workspaces, log, transaction) => {
      workspaces.delete(id)
      log.delete(rowsAfter(id, 0))
      if (hasGit(transaction.db)) forgetGit(transaction, id)
      return { status: 204, data: undefined }
    })

  /** The user opened it now (Home, J132). */
  const markOpened = (id: string) =>
    withWorkspace('readwrite', id, async (workspace, workspaces) => {
      const all = (await got(workspaces.getAll())) as Kept[]
      const opened = openedNow(all.map((known) => known.opened))
      workspaces.put({ ...workspace, opened })
      return { status: 200, data: { openedAt: opened } }
    })

  /** A favourite, or no longer one (Home, J132). */
  const star = (id: string, body: unknown) =>
    withWorkspace('readwrite', id, (workspace, workspaces) => {
      const starred = starOf(body)
      if (starred === undefined) return NO_STAR
      workspaces.put({ ...workspace, starred })
      return { status: 200, data: { starred } }
    })

  const read = (id: string, after: number) =>
    withWorkspace('readonly', id, async (workspace, _, log) => {
      const entries = (await got(log.getAll(rowsAfter(id, after)))) as LogRow[]
      return { status: 200, data: { head: workspace.head, entries: entries.map(({ seq, entry, git }) => ({ seq, entry, ...(git && { git }) })) } }
    })

  async function append(id: string, body: unknown): Promise<Answer> {
    const { after, entries } = body as { after: number; entries: unknown[] }
    const answer = await changing(id, async (workspace, workspaces, log) => {
      let rest = entries
      if (workspace.head !== after) {
        // Sent again: what the log holds is taken, the rest appended, and the answer is as the
        // first time. The sender learns of what came since as ever.
        const next = (await got(log.getAll(rowsAfter(id, after), entries.length))) as LogRow[]
        const held = heldAlready(next.map(({ seq, entry }, at) => (seq === after + 1 + at ? idOf(entry) : undefined)), entries)
        // The sender reads what it missed and decides what to do with its own.
        if (held === 0) return { status: 409, data: { error: 'The log has entries you have not seen.', head: workspace.head } }
        rest = entries.slice(held)
      }
      // After the head: with entries sent again, the log holds nothing beyond the ones it has.
      rest.forEach((entry, i) => log.add({ workspace: id, seq: workspace.head + i + 1, entry }))
      const head = after + entries.length
      if (rest.length > 0) workspaces.put({ ...workspace, head })
      return { status: 200, data: { head } }
    })
    if (answer.status === 200 && !kept) {
      kept = true
      keep()
    }
    return answer
  }

  /** Every entry goes and one in their place says so. The numbers go on: nobody appends after an entry that is gone. */
  const clear = (id: string) =>
    changing(id, (workspace, workspaces, log) => {
      const head = workspace.head + 1
      log.delete(rowsAfter(id, 0))
      log.add({ workspace: id, seq: head, entry: { type: 'cleared' } })
      workspaces.put({ ...workspace, head })
      return { status: 200, data: { head } }
    })

  return async (method, path, body) => {
    const [route = '', query = ''] = path.split('?')
    const [, top, id, part, ...more] = route.split('/')
    const asked = `${method} ${top}${id === undefined ? '' : '/:id'}${part === undefined ? '' : `/${part}`}`
    if (part === 'git' && top === 'workspaces' && git) {
      if (method === 'GET' && !(await knowsGit())) {
        const there = await withWorkspace('readonly', id!, () => ({ status: 200, data: more[0] === 'notices' ? [] : { available: true, with: 'token', git: null } }))
        if (more.length === 0 || (more.length === 1 && more[0] === 'notices') || there.status !== 200) return there
      }
      let answers: GitAnswers
      try {
        answers = await git()
      } catch (failure) {
        return { status: 503, data: { error: failure instanceof Error ? failure.message : String(failure) } }
      }
      return answers(method, id!, more, body)
    }
    if (more.length === 0) {
      if (asked === 'GET session') return { status: 200, data: { user: USER } }
      if (asked === 'GET workspaces') return list()
      if (asked === 'POST workspaces') return create(body)
      if (asked === 'PATCH workspaces/:id') return rename(id!, body)
      if (asked === 'DELETE workspaces/:id') return remove(id!)
      if (asked === 'POST workspaces/:id/opened') return markOpened(id!)
      if (asked === 'PUT workspaces/:id/starred') return star(id!, body)
      if (asked === 'GET workspaces/:id/log') return read(id!, Number(new URLSearchParams(query).get('after') ?? 0))
      if (asked === 'POST workspaces/:id/log') return append(id!, body)
      if (asked === 'DELETE workspaces/:id/log') return clear(id!)
    }
    // Sign-in, users, members: what only a server has.
    return { status: 404, data: { error: 'This app runs without a server: there is nothing here.' } }
  }
}
