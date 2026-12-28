import { readFolderFile, tableOf, WorkspaceFileError, workspaceFileName, writeFolderFile } from '@drillgram/model'
import type { LogEntry } from '@drillgram/model'
import { heldAlready, LONG_AGO, NO_STAR, openedNow, starOf } from './browserServer'
import type { Answer } from './browserServer'

// The server, in a folder of the device (J71): the app built without a server keeps its
// workspaces there instead of the browser's database. Each workspace is a file of J64's
// format, `<id>.drillgram.json`, and the files are the truth: what another program writes
// there (git, a sync tool) is what is answered.
//
// The app counts entries by number and only goes forward. A file that grows is its log going
// on. A file written anew from outside (shorter, or with other entries) is a log that starts
// again, as after "Start over": a "cleared" entry, then the file's entries, numbered after
// what was there. One of version 2, which a git repository keeps in step with others, stays
// whole, with every entry of it (`readFolderFile`). The browser remembers how far each file was counted (`logs`), so every tab
// and every reload counts the same.
//
// What the user marks on a workspace for Home (J132), when it was made, opened last and whether
// it is a favourite, is the browser's note too (`marks`), not the file's: another program that
// keeps the folder in step keeps the diagrams, not who looked at them.

/** The part of a file the server needs, as the browser's file system gives it. */
export interface FileHandle {
  getFile(): Promise<{ text(): Promise<string> }>
  createWritable(): Promise<{ write(data: string): Promise<void>; close(): Promise<void> }>
}

/** The part of a folder the server needs, as `showDirectoryPicker` gives it. */
export interface FolderHandle {
  readonly name: string
  keys(): AsyncIterable<string>
  getFileHandle(name: string, options?: { create?: boolean }): Promise<FileHandle>
  removeEntry(name: string): Promise<void>
}

/** Work that one tab does at a time, of all tabs: `navigator.locks`. */
export type Locks = <T>(work: () => Promise<T>) => Promise<T>

/** What the browser notes of a workspace for Home (J132), under its id. */
interface Mark {
  created?: string
  opened?: string
  starred?: boolean
}

type FolderFile = ReturnType<typeof readFolderFile>

/** How far a file was counted: the number of its "cleared" entry (0: none) and the ids after it. */
interface Counted {
  id: string
  start: number
  ids: string[]
}

export const FOLDER_DATABASE = 'drillgram-folder'
/** The chosen folder, under the key `folder`, and the marks of its workspaces, under `marks`. */
export const PLACE = 'place'
const MARKS = 'marks'
const LOGS = 'logs'
const SUFFIX = '.drillgram.json'
const MAX_NAME_LENGTH = 200

const USER = { id: 'browser', email: '', name: 'This browser', role: 'user', disabled: false }
const NOT_THERE: Answer = { status: 404, data: { error: 'There is no such workspace.' } }
const NO_NAME: Answer = { status: 400, data: { error: 'A workspace has a name of 1 to 200 characters.' } }

export function got<T>(request: IDBRequest<T>): Promise<T> {
  return new Promise((resolve, reject) => {
    request.onsuccess = () => resolve(request.result)
    request.onerror = () => reject(request.error)
  })
}

/** The browser's notes about the folder: which one it is, and how far its files were counted. */
export function openFolderDatabase(storage: IDBFactory): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const request = storage.open(FOLDER_DATABASE, 1)
    request.onupgradeneeded = () => {
      request.result.createObjectStore(PLACE)
      request.result.createObjectStore(LOGS, { keyPath: 'id' })
    }
    request.onsuccess = () => resolve(request.result)
    request.onerror = () => reject(request.error)
  })
}

/** One piece of work at a time, in this tab alone. */
export function localLocks(): Locks {
  let last: Promise<unknown> = Promise.resolve()
  return (work) => {
    const next = last.then(work, work)
    last = next.catch(() => {})
    return next
  }
}

/** One piece of work at a time, of all tabs of the browser: `navigator.locks` where there is one. */
export function browserLocks(): Locks {
  const locks = typeof navigator === 'undefined' ? undefined : navigator.locks
  return locks ? (work) => locks.request(FOLDER_DATABASE, work) : localLocks()
}

function nameOf(body: unknown): string | undefined {
  const sent = (body as { name?: unknown } | undefined)?.name
  const name = typeof sent === 'string' ? sent.trim() : ''
  return name === '' || [...name].length > MAX_NAME_LENGTH ? undefined : name
}

const isMissing = (failure: unknown) => failure instanceof DOMException && (failure.name === 'NotFoundError' || failure.name === 'TypeMismatchError')

/**
 * Reads of a file that is being written anew. A probe that wrote a file 400 times as the app
 * does (`createWritable`, `close`) and read it meanwhile, from the same tab and from another,
 * at 2 KB, 200 KB and 2 MB, failed at most twice in a row (2026-12-03).
 */
const READ_TRIES = 5

/** What Chromium says when a file is written anew while its text is read. */
const isWrittenAnew = (failure: unknown) => failure instanceof DOMException && (failure.name === 'NotReadableError' || failure.name === 'NotFoundError')

/**
 * The text of a file: undefined when the folder has no such file. Chromium says NotFoundError
 * (or NotReadableError) when the text is read while the file is written anew, though the file
 * is never gone: then it is looked up and read again. Only the folder's own answer, from
 * `getFileHandle`, means the file is not there: in the probe above it never said so while a
 * file was written anew (the name stayed listed), so a file that is not there is not there at
 * the first look.
 */
async function textIn(folder: FolderHandle, file: string): Promise<string | undefined> {
  for (let tried = 1; ; tried++) {
    let handle: FileHandle
    try {
      handle = await folder.getFileHandle(file)
    } catch (failure) {
      if (isMissing(failure) || failure instanceof TypeError) return undefined
      throw failure
    }
    try {
      return await (await handle.getFile()).text()
    } catch (failure) {
      if (!isWrittenAnew(failure) || tried === READ_TRIES) throw failure
    }
  }
}

/** The ids of `known` begin `found`: the file only grew. */
const grew = (known: readonly string[], found: readonly string[]) => known.length <= found.length && known.every((id, at) => found[at] === id)

/**
 * The server of one folder. `storage` holds the browser's notes about it; `locks` keeps two
 * tabs from writing a file at once.
 */
export function folderServer(folder: FolderHandle, storage: IDBFactory = indexedDB, locks: Locks = browserLocks()): (method: string, path: string, body?: unknown) => Promise<Answer> {
  let opening: Promise<IDBDatabase> | undefined
  const database = () => (opening ??= openFolderDatabase(storage).catch((failure) => {
    opening = undefined
    throw failure
  }))

  async function counted(id: string): Promise<Counted | undefined> {
    return (await got((await database()).transaction(LOGS).objectStore(LOGS).get(id))) as Counted | undefined
  }
  async function count(kept: Counted | undefined, id: string): Promise<void> {
    const store = (await database()).transaction(LOGS, 'readwrite').objectStore(LOGS)
    if (kept) await got(store.put(kept))
    else await got(store.delete(id))
  }

  async function marks(): Promise<Record<string, Mark>> {
    const kept = (await got((await database()).transaction(PLACE).objectStore(PLACE).get(MARKS))) as Record<string, Mark> | undefined
    // By the files' names, which may be any: a file put into the folder may be named `constructor`.
    return tableOf(kept ?? {})
  }
  async function keepMarks(all: Record<string, Mark>): Promise<void> {
    await got((await database()).transaction(PLACE, 'readwrite').objectStore(PLACE).put(all, MARKS))
  }
  async function mark(id: string, change: Mark | undefined): Promise<void> {
    const all = await marks()
    if (change) all[id] = { ...all[id], ...change }
    else delete all[id]
    await keepMarks(all)
  }

  /** The file of a workspace: undefined when there is none. Throws `WorkspaceFileError`. */
  async function readFile(id: string): Promise<FolderFile | undefined> {
    const text = await textIn(folder, `${id}${SUFFIX}`)
    return text === undefined ? undefined : readFolderFile(text)
  }

  async function writeFile(id: string, { name, entries, whole }: FolderFile, create = false): Promise<void> {
    const handle = await folder.getFileHandle(`${id}${SUFFIX}`, { create })
    // The time of the last change, not of the writing: the same log is the same file.
    const at = [...entries].reverse().find((entry) => entry.type === 'change')
    const writing = await handle.createWritable()
    await writing.write(writeFolderFile(name, entries, { whole, at: at && 'at' in at ? at.at : '1970-01-01T00:00:00.000Z' }))
    await writing.close()
  }

  /** How far the file is counted now: on from before, or again after a "cleared". */
  async function countFile(id: string, entries: readonly LogEntry[]): Promise<Counted> {
    const known = await counted(id)
    const ids = entries.map((entry) => entry.id ?? '')
    if (known && grew(known.ids, ids)) {
      if (known.ids.length === ids.length) return known
      const next = { ...known, ids }
      await count(next, id)
      return next
    }
    const next = known ? { id, start: known.start + known.ids.length + 1, ids } : { id, start: 0, ids }
    await count(next, id)
    return next
  }

  const head = (kept: Counted) => kept.start + kept.ids.length
  const view = (id: string, name: string, kept: Counted, marked: Mark = {}) => ({
    id,
    name,
    role: 'owner',
    head: head(kept),
    createdAt: marked.created ?? LONG_AGO,
    openedAt: marked.opened ?? null,
    starred: marked.starred === true,
  })

  /** Work on the file of one workspace. */
  const withFile = (id: string, work: (file: FolderFile, kept: Counted) => Promise<Answer>) =>
    locks(async () => {
      let file
      try {
        file = await readFile(id)
      } catch (failure) {
        if (failure instanceof WorkspaceFileError) return { status: 422, data: { error: failure.message } }
        throw failure
      }
      return file ? work(file, await countFile(id, file.entries)) : NOT_THERE
    })

  const list = () =>
    locks(async () => {
      const all: ReturnType<typeof view>[] = []
      const unread: NonNullable<Answer['unread']> = []
      const marked = await marks()
      // A file put into the folder from outside was made, for all the browser knows, when it
      // first saw it.
      let seen = false
      for await (const key of folder.keys()) {
        if (!key.endsWith(SUFFIX)) continue
        const id = key.slice(0, -SUFFIX.length)
        try {
          const file = await readFile(id)
          if (!file) continue
          if (!marked[id]?.created) {
            marked[id] = { ...marked[id], created: new Date().toISOString() }
            seen = true
          }
          all.push(view(id, file.name, await countFile(id, file.entries), marked[id]))
        } catch (failure) {
          // One of a later version, or a damaged one: it stays as it is, and is named.
          if (!(failure instanceof WorkspaceFileError)) throw failure
          unread.push({ file: key, why: failure.message })
        }
      }
      if (seen) await keepMarks(marked)
      return { status: 200, data: all.sort((a, b) => a.name.localeCompare(b.name) || a.id.localeCompare(b.id)), ...(unread.length > 0 && { unread }) }
    })

  const create = (body: unknown) =>
    locks(async () => {
      const name = nameOf(body)
      if (name === undefined) return NO_NAME
      const stem = workspaceFileName(name).slice(0, -SUFFIX.length)
      let id = stem
      for (let n = 2; (await readFile(id).catch(() => ({}))) !== undefined; n++) id = `${stem}-${n}`
      await writeFile(id, { name, entries: [], whole: false }, true)
      const kept = { id, start: 0, ids: [] }
      await count(kept, id)
      // A file of that name gone from outside left its marks: the new one starts without them.
      const made = { created: new Date().toISOString() }
      await mark(id, undefined)
      await mark(id, made)
      return { status: 201, data: view(id, name, kept, made) }
    })

  const rename = (id: string, body: unknown) =>
    withFile(id, async (file, kept) => {
      const name = nameOf(body)
      if (name === undefined) return NO_NAME
      await writeFile(id, { ...file, name })
      return { status: 200, data: view(id, name, kept, (await marks())[id]) }
    })

  const remove = (id: string) =>
    withFile(id, async () => {
      await folder.removeEntry(`${id}${SUFFIX}`)
      await count(undefined, id)
      await mark(id, undefined)
      return { status: 204, data: undefined }
    })

  /** The user opened it now (Home, J132). */
  const markOpened = (id: string) =>
    withFile(id, async () => {
      const opened = openedNow(Object.values(await marks()).map((marked) => marked.opened))
      await mark(id, { opened })
      return { status: 200, data: { openedAt: opened } }
    })

  /** A favourite, or no longer one (Home, J132). */
  const star = (id: string, body: unknown) =>
    withFile(id, async () => {
      const starred = starOf(body)
      if (starred === undefined) return NO_STAR
      await mark(id, { starred })
      return { status: 200, data: { starred } }
    })

  const read = (id: string, after: number) =>
    withFile(id, async (file, kept) => {
      const entries: { seq: number; entry: unknown }[] = []
      if (kept.start > after) entries.push({ seq: kept.start, entry: { type: 'cleared' } })
      file.entries.forEach((entry, at) => {
        const seq = kept.start + 1 + at
        if (seq > after) entries.push({ seq, entry })
      })
      return { status: 200, data: { head: head(kept), entries } }
    })

  const append = (id: string, body: unknown) =>
    withFile(id, async (file, kept) => {
      const { after, entries } = body as { after: number; entries: LogEntry[] }
      let rest = entries
      if (head(kept) !== after) {
        // Sent again: what the file holds is taken, the rest appended, and the answer is as the
        // first time. The ids of the entries after `after`, up to as many as were sent; the
        // entry numbered `start` is the "cleared" one.
        const seqs = Array.from({ length: Math.max(0, Math.min(entries.length, head(kept) - after)) }, (_, at) => after + 1 + at)
        const held = heldAlready(seqs.map((seq) => (seq > kept.start ? kept.ids[seq - kept.start - 1] : undefined)), entries)
        if (held === 0) return { status: 409, data: { error: 'The log has entries you have not seen.', head: head(kept) } }
        rest = entries.slice(held)
      }
      if (rest.length > 0) {
        const all = [...file.entries, ...rest]
        await writeFile(id, { ...file, entries: all })
        await count({ ...kept, ids: all.map((entry) => entry.id ?? '') }, id)
      }
      return { status: 200, data: { head: after + entries.length } }
    })

  /** The file keeps its name and loses its entries; the count goes on after a "cleared". */
  const clear = (id: string) =>
    withFile(id, async (file, kept) => {
      await writeFile(id, { ...file, entries: [] })
      const next = { id, start: head(kept) + 1, ids: [] }
      await count(next, id)
      return { status: 200, data: { head: next.start } }
    })

  return async (method, path, body) => {
    const [route = '', query = ''] = path.split('?')
    const [, top, id, part, ...more] = route.split('/')
    const asked = `${method} ${top}${id === undefined ? '' : '/:id'}${part === undefined ? '' : `/${part}`}`
    // A folder is kept in git by git itself (J71).
    if (asked === 'GET workspaces/:id/git') return { status: 200, data: more.length === 0 ? { available: false } : [] }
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
    return { status: 404, data: { error: 'This app runs without a server: there is nothing here.' } }
  }
}
