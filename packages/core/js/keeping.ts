// `browserServer`, `folderServer` and `storedOutbox` of apps/web (lib/browserServer.ts,
// lib/folderServer.ts, lib/outbox.ts) and the lists of Home (lib/homeLists.ts) on the core (#120,
// `core.keeping`): the same interfaces, so that the web app can take them in place of its own. The
// rules are the core's (src/keeping); here are the database, the files, the locks and the clock.
// The protocol is in docs/agents/core.md.
import type { LogEntry } from '@drillgram/model'
import type { Core, WorkStep } from './index'
import { through, throughNow } from './works'
import type { Outbox } from './workspaceLog'

/** An answer as the server gives it: its HTTP status and what it says. */
export interface Answer {
  status: number
  data: unknown
  /** Beside a folder's list: the workspace files that cannot be read, and why (a later version, a number beyond a double). */
  unread?: { file: string; why: string }[]
}

export type Ask = (method: string, path: string, body?: unknown) => Promise<Answer>

function got<T>(request: IDBRequest<T>): Promise<T> {
  return new Promise((resolve, reject) => {
    request.onsuccess = () => resolve(request.result)
    request.onerror = () => reject(request.error)
  })
}

const request = (place: 'database' | 'folder', method: string, path: string, body: unknown) => ({
  in: place,
  method,
  path,
  ...(body !== undefined && { body }),
  id: crypto.randomUUID(),
})

const said = (answer: WorkStep): Answer => ({ status: answer.status as number, data: answer.data, ...(answer.unread !== undefined && { unread: answer.unread as Answer['unread'] }) })
const unknownStep = (step: WorkStep) => new Error(`The core asks for what this client does not know: ${step.do}.`)

const DATABASE = 'drillgram'
const WORKSPACES = 'workspaces'
const LOG = 'log'

/** Every entry of one workspace's log after the one numbered `after`. */
const entriesAfter = (workspace: string, after: number) => IDBKeyRange.bound([workspace, after], [workspace, Infinity], true)

/** `browserServer`: `storage` and `keep` as there. */
export function browserServer(core: Core, storage: IDBFactory = indexedDB, keep: () => void = () => void navigator.storage?.persist?.()): Ask {
  let opening: Promise<IDBDatabase> | undefined
  let kept = false

  function database(): Promise<IDBDatabase> {
    opening ??= new Promise<IDBDatabase>((resolve, reject) => {
      const asked = storage.open(DATABASE, 1)
      asked.onupgradeneeded = () => {
        asked.result.createObjectStore(WORKSPACES, { keyPath: 'id' }).add(core.keeping.first({ now: Date.now(), id: crypto.randomUUID() }))
        asked.result.createObjectStore(LOG, { keyPath: ['workspace', 'seq'] })
      }
      asked.onsuccess = () => resolve(asked.result)
      asked.onerror = () => reject(asked.error)
    }).then(
      (opened) => {
        // A later version of the app wants to change the database: this tab must let go of it.
        opened.onversionchange = () => {
          opened.close()
          opening = undefined
        }
        return opened
      },
      (failure) => {
        opening = undefined
        throw failure
      },
    )
    return opening
  }

  return async (method, path, body) => {
    let done: Promise<void> | undefined
    let workspaces!: IDBObjectStore
    let log!: IDBObjectStore
    let workspace = ''
    /** One step inside the transaction of the request. What only writes is not waited for: the end of the transaction is. */
    async function act(step: WorkStep): Promise<unknown> {
      if (step.do === 'begin') {
        const transaction = (await database()).transaction([WORKSPACES, LOG], step.writes ? 'readwrite' : 'readonly')
        done = new Promise<void>((resolve, reject) => {
          transaction.oncomplete = () => resolve()
          transaction.onabort = () => reject(transaction.error ?? new Error('The browser did not keep the change.'))
        })
        done.catch(() => {})
        workspaces = transaction.objectStore(WORKSPACES)
        log = transaction.objectStore(LOG)
        return { now: Date.now() }
      }
      const id = step.id as string
      switch (step.do) {
        case 'workspaces':
          return got(workspaces.getAll())
        case 'workspace':
          workspace = id
          return (await got(workspaces.get(id))) ?? null
        case 'entries':
          return got(log.getAll(entriesAfter(id, step.after as number), step.most as number))
        case 'add':
          return void workspaces.add(step.workspace)
        case 'put':
          return void workspaces.put(step.workspace)
        case 'remove':
          return void workspaces.delete(id)
        case 'removeEntries':
          return void log.delete(entriesAfter(id, 0))
        case 'addEntry':
          return void log.add({ workspace: id, seq: step.seq, entry: step.entry })
        case 'append':
          for (const [i, entry] of (body as { entries: unknown[] }).entries.slice(step.from as number).entries()) log.add({ workspace: id, seq: (step.after as number) + i + 1, entry })
          return null
      }
      throw unknownStep(step)
    }
    const answer = await through(core, core.keeping.ask(request('database', method, path, body)), act)
    const { status, data } = said(answer)
    if (answer.entriesAfter !== undefined) {
      const rows = (await got(log.getAll(entriesAfter(workspace, answer.entriesAfter as number)))) as { seq: number; entry: unknown }[]
      ;(data as { entries: unknown }).entries = rows.map(({ seq, entry }) => ({ seq, entry }))
    }
    await done
    if (answer.worthKeeping && !kept) {
      kept = true
      keep()
    }
    return { status, data }
  }
}

/** The part of a file and of a folder that is used, as the browser's file system gives them. */
export interface FileHandle {
  getFile(): Promise<{ text(): Promise<string> }>
  createWritable(): Promise<{ write(data: string): Promise<void>; close(): Promise<void> }>
}
export interface FolderHandle {
  readonly name: string
  keys(): AsyncIterable<string>
  getFileHandle(name: string, options?: { create?: boolean }): Promise<FileHandle>
  removeEntry(name: string): Promise<void>
}
/** Work that one tab does at a time, of all tabs: `navigator.locks`. */
export type Locks = <T>(work: () => Promise<T>) => Promise<T>

const FOLDER_DATABASE = 'drillgram-folder'
const PLACE = 'place'
const MARKS = 'marks'
const LOGS = 'logs'

const named = (failure: unknown, ...names: string[]) => failure instanceof DOMException && names.includes(failure.name)

/** `folderServer`: `storage` holds the browser's notes about the folder, `locks` keeps two tabs from writing a file at once. */
export function folderServer(core: Core, folder: FolderHandle, storage: IDBFactory, locks: Locks): Ask {
  let opening: Promise<IDBDatabase> | undefined
  const database = () =>
    (opening ??= new Promise<IDBDatabase>((resolve, reject) => {
      const asked = storage.open(FOLDER_DATABASE, 1)
      asked.onupgradeneeded = () => {
        asked.result.createObjectStore(PLACE)
        asked.result.createObjectStore(LOGS, { keyPath: 'id' })
      }
      asked.onsuccess = () => resolve(asked.result)
      asked.onerror = () => reject(asked.error)
    }).catch((failure) => {
      opening = undefined
      throw failure
    }))
  const notes = async (store: string, mode: IDBTransactionMode = 'readonly') => (await database()).transaction(store, mode).objectStore(store)

  /** What came of the last file that did not read: thrown when the core gives up on it. */
  let unread: unknown
  /** One look at a file. What Chromium says when a file is written anew while it is read is "busy"; only the folder itself says that a file is not there. */
  async function look(file: string): Promise<unknown> {
    let handle: FileHandle
    try {
      handle = await folder.getFileHandle(file)
    } catch (failure) {
      if (named(failure, 'NotFoundError', 'TypeMismatchError') || failure instanceof TypeError) return 'missing'
      throw failure
    }
    try {
      return { text: await (await handle.getFile()).text() }
    } catch (failure) {
      if (!named(failure, 'NotReadableError', 'NotFoundError')) throw failure
      unread = failure
      return 'busy'
    }
  }

  async function act(step: WorkStep): Promise<unknown> {
    const file = step.file as string
    switch (step.do) {
      case 'begin':
        return { now: Date.now() }
      case 'files': {
        const files: string[] = []
        for await (const key of folder.keys()) files.push(key)
        return files
      }
      case 'readFile':
        return look(file)
      case 'writeFile': {
        const writing = await (await folder.getFileHandle(file, { create: step.create as boolean })).createWritable()
        await writing.write(step.text as string)
        return writing.close()
      }
      case 'removeFile':
        return folder.removeEntry(file)
      case 'counted':
        return (await got((await notes(LOGS)).get(step.id as string))) ?? null
      case 'count': {
        const store = await notes(LOGS, 'readwrite')
        await got((step.counted ? store.put(step.counted) : store.delete(step.id as string)) as IDBRequest<unknown>)
        return null
      }
      case 'marks':
        return (await got((await notes(PLACE)).get(MARKS))) ?? null
      case 'keepMarks':
        await got((await notes(PLACE, 'readwrite')).put(step.marks, MARKS))
        return null
      case 'rank':
        return ranks(step)
    }
    throw unknownStep(step)
  }

  return async (method, path, body) => {
    const first = core.keeping.ask(request('folder', method, path, body))
    // What needs nothing of the folder does not wait for it.
    const answer = first.work === undefined ? await through(core, first, act) : await locks(() => through(core, first, act))
    if (answer.do === 'fail') throw unread
    return said(answer)
  }
}

/** Where each text comes in the order of the reader's language, those alike at the same place. */
export function ranks(step: WorkStep): number[] {
  const texts = step.texts as string[]
  const compare = step.like === 'names' ? (a: string, b: string) => a.localeCompare(b, undefined, { sensitivity: 'base', numeric: true }) : (a: string, b: string) => a.localeCompare(b)
  const sorted = [...new Set(texts)].sort(compare)
  const places = new Map<string, number>()
  let place = 0
  sorted.forEach((text, at) => {
    if (at > 0 && compare(sorted[at - 1]!, text) !== 0) place = at
    places.set(text, place)
  })
  return texts.map((text) => places.get(text)!)
}

/** Copies the workspaces of the browser's database into a folder (the asking part of `chooseFolder`); the id `open` has there. */
export async function copyInto(core: Core, database: Ask, folder: Ask, open?: string): Promise<string | undefined> {
  const copied = await through(core, core.keeping.copy(open === undefined ? {} : { open }), (step) => (step.in === 'folder' ? folder : database)(step.method as string, step.path as string, step.body))
  if (copied.do === 'refused') throw new Error(copied.why as string)
  return (copied.open as string | null) ?? undefined
}

/** `storedOutbox`: what waits, in the browser's storage. */
export function storedOutbox(core: Core, workspaceId: string, storage: Storage = window.localStorage): Outbox {
  const key = `drillgram.outbox.${workspaceId}`
  return {
    load() {
      const kept = storage.getItem(key)
      return kept === null ? undefined : (core.keeping.outbox(kept) as { after: number; entries: LogEntry[] } | undefined)
    },
    save(after, entries) {
      if (entries.length === 0) return storage.removeItem(key)
      try {
        storage.setItem(key, JSON.stringify({ after, entries }))
      } catch {
        // The storage is full: the entries are still on their way, only a reload would lose them.
      }
    },
  }
}

/** The functions of lib/homeLists.ts, on the core. */
export function homeLists<Listed>(core: Core) {
  type List = readonly Listed[]
  const asked = (request: { op: string } & Record<string, unknown>) =>
    throughNow(core, core.keeping.home(request), (step) => (step.do === 'rank' ? ranks(step) : -new Date(step.at as number).getTimezoneOffset()))
  const listed = (workspaces: List, op: string, more: Record<string, unknown> = {}) => (asked({ op, workspaces, ...more }).places as number[]).map((at) => workspaces[at]!)
  return {
    recent: (workspaces: List) => listed(workspaces, 'sorted', { by: 'opened' }),
    sorted: (workspaces: List, by: 'opened' | 'name' | 'created') => listed(workspaces, 'sorted', { by }),
    favourites: (workspaces: List) => listed(workspaces, 'favourites'),
    matching: (workspaces: List, typed: string) => listed(workspaces, 'matching', { typed }),
    ownedBy: (workspaces: List, filter: object) => listed(workspaces, 'ownedBy', { filter }),
    inSpace: (workspaces: List, filter: object) => listed(workspaces, 'inSpace', { filter }),
    otherOwners: (workspaces: List) => asked({ op: 'owners', workspaces }).owners as string[],
    spacesOf: (workspaces: List) => asked({ op: 'spaces', workspaces }).spaces as { id: string; name: string }[],
    openedSaid: (openedAt: string | null, now: number) => asked({ op: 'openedSaid', openedAt, now }).said as string,
  }
}
