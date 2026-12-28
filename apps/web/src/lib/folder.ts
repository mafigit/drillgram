import { shallowRef } from 'vue'
import type { LogEntry } from '@drillgram/model'
import { afterFirstLoad } from './afterFirstLoad'
import { anyInGit } from './browserDatabase'
import { browserServer } from './browserServer'
import type { Answer } from './browserServer'
import { folderServer, got, openFolderDatabase, PLACE } from './folderServer'
import type { FolderHandle } from './folderServer'
import type { GitPage } from './git/page'
import { part } from './partArriving'

// Where the app without a server keeps its workspaces (J71): the browser's own database, or a
// folder of the device that its user chose. The browser remembers the folder; it may ask its
// user again before the app opens it.

type Server = (method: string, path: string, body?: unknown) => Promise<Answer>

/** A folder as `showDirectoryPicker` gives it, with what is asked before it is opened. */
type Folder = FolderHandle & {
  queryPermission?(options: { mode: 'readwrite' }): Promise<PermissionState>
  requestPermission?(options: { mode: 'readwrite' }): Promise<PermissionState>
}

const READWRITE = { mode: 'readwrite' } as const
const KEY = 'folder'

/** The folder the workspaces are kept in; none while the browser keeps them. */
export const keptIn = shallowRef<{ name: string }>()
/** The folder the browser must be allowed to open again before anything is read. */
export const askingFor = shallowRef<{ name: string }>()

/** The files of the folder that are not among its workspaces, as it was listed last, and why. */
export const unread = shallowRef<NonNullable<Answer['unread']>>([])
function serverOf(folder: Folder): Server {
  const ask = folderServer(folder)
  return async (method, path, body) => {
    const answer = await ask(method, path, body)
    if (method === 'GET' && path === '/workspaces') unread.value = answer.unread ?? []
    return answer
  }
}

/** Only Chromium's browsers let a page keep files in a folder. */
export const canKeepInFolder = () => typeof window !== 'undefined' && typeof (window as { showDirectoryPicker?: unknown }).showDirectoryPicker === 'function'

async function stored(): Promise<Folder | undefined> {
  const database = await openFolderDatabase(indexedDB)
  return (await got(database.transaction(PLACE).objectStore(PLACE).get(KEY))) as Folder | undefined
}

async function store(folder: Folder | undefined): Promise<void> {
  const database = await openFolderDatabase(indexedDB)
  const place = database.transaction(PLACE, 'readwrite').objectStore(PLACE)
  if (folder) await got(place.put(folder, KEY))
  else await got(place.delete(KEY))
}

/** What syncs the browser's workspaces with their repositories (J200): loaded once one has any, or somebody asks. A build for a server has none of it. */
const gitPart = part(async () => {
  if (import.meta.env.VITE_BROWSER_ONLY !== '1') throw new Error('A server syncs its workspaces itself.')
  return (git = (await import('./git/gitStart')).git)
})
let git: GitPage | undefined
/** Whether the browser's workspaces are those the app has open: they are in step with no repository while a folder's are. */
let syncs = false

/** Goes on syncing the browser's workspaces that are kept in a repository, where there is one, and sees to what is kept of them. Nothing waits for it. */
async function goOnWithGit(): Promise<void> {
  await afterFirstLoad()
  if (!(await anyInGit(indexedDB))) return
  try {
    const { start, tidy } = await gitPart()
    if (syncs) start()
    else await tidy()
  } catch {
    // It did not load. Whoever opens the dialog is told; else it comes with the next connection.
    window.addEventListener('online', () => void goOnWithGit().catch(() => {}), { once: true })
  }
}

let inBrowser: Server | undefined
const browser = () => (inBrowser ??= browserServer(indexedDB, undefined, async () => (await gitPart()).answer))
/** The browser's workspaces, as those the app has open from now on. */
function inTheBrowser(): Server {
  syncs = true
  void goOnWithGit().catch(() => {})
  return browser()
}

let current: Promise<Server> | undefined
/** Waits for the answer to "Open the folder". */
let answered: ((allowed: boolean) => void) | undefined
let waitingFolder: Folder | undefined

async function start(): Promise<Server> {
  const folder = canKeepInFolder() ? await stored().catch(() => undefined) : undefined
  if (!folder) return inTheBrowser()
  void goOnWithGit().catch(() => {})
  if ((await folder.queryPermission?.(READWRITE)) !== 'granted') {
    waitingFolder = folder
    askingFor.value = { name: folder.name }
    const allowed = await new Promise<boolean>((resolve) => (answered = resolve))
    askingFor.value = undefined
    waitingFolder = undefined
    if (!allowed) {
      await store(undefined)
      return inTheBrowser()
    }
  }
  keptIn.value = { name: folder.name }
  return serverOf(folder)
}

/** Where requests of the app without a server go: the folder, or the browser's database. */
export function storageServer(): Promise<Server> {
  current ??= start()
  return current
}

/** "Open the folder": the browser asks its user. False when it was refused. */
export async function allowFolder(): Promise<boolean> {
  const state = (await waitingFolder?.requestPermission?.(READWRITE)) ?? 'granted'
  if (state !== 'granted') return false
  answered?.(true)
  return true
}

/** "Keep in this browser instead": the browser's workspaces, as they were. The folder's files stay. */
export async function keepInBrowser(): Promise<void> {
  if (answered && askingFor.value) {
    answered(false)
    return
  }
  await store(undefined)
  keptIn.value = undefined
  unread.value = []
  current = Promise.resolve(inTheBrowser())
}

/** The entries that make a log today: after the last "cleared". */
function sinceCleared(entries: LogEntry[]): LogEntry[] {
  const from = entries.map((entry) => entry.type).lastIndexOf('cleared')
  return entries.slice(from + 1)
}

/**
 * "Keep in a folder": its user picks one, the browser's workspaces with changes are copied into
 * it, and the app keeps its workspaces there from now on. Gives the id the workspace `open` has there.
 * Throws an `AbortError` when the picker was closed without a folder.
 */
export async function chooseFolder(open?: string): Promise<string | undefined> {
  const folder = await (window as unknown as { showDirectoryPicker(options: object): Promise<Folder> }).showDirectoryPicker({ id: 'drillgram', mode: 'readwrite' })
  const into = serverOf(folder)
  const from = browser()
  let openThere: string | undefined
  const kept = (await from('GET', '/workspaces')).data as { id: string; name: string; head: number }[]
  for (const workspace of kept) {
    if (workspace.head === 0) continue
    const { entries } = (await from('GET', `/workspaces/${workspace.id}/log?after=0`)).data as { entries: { entry: LogEntry }[] }
    const made = await into('POST', '/workspaces', { name: workspace.name })
    if (made.status !== 201) throw new Error(`The folder did not take the workspace ${workspace.name}.`)
    const { id } = made.data as { id: string }
    const written = await into('POST', `/workspaces/${id}/log`, { after: 0, entries: sinceCleared(entries.map((kept) => kept.entry)) })
    if (written.status !== 200) throw new Error(`The folder did not take the workspace ${workspace.name}.`)
    if (workspace.id === open) openThere = id
  }
  // A folder with no workspace gets the open one, empty as it is: the editor stays open.
  const opened = kept.find((workspace) => workspace.id === open)
  if (!openThere && opened && ((await into('GET', '/workspaces')).data as unknown[]).length === 0) {
    const made = await into('POST', '/workspaces', { name: opened.name })
    if (made.status !== 201) throw new Error(`The folder did not take the workspace ${opened.name}.`)
    openThere = (made.data as { id: string }).id
  }
  await store(folder)
  // The browser's own stay as they are now, and in step with no repository: nobody works in them.
  syncs = false
  git?.stop()
  keptIn.value = { name: folder.name }
  current = Promise.resolve(into)
  return openThere
}
