import { shallowRef } from 'vue'
import { readWorkspaceData, readWorkspaceFile, workspaceFileName, writeWorkspaceFile } from '@drillgram/model'
import type { LogEntry } from '@drillgram/model'
import { ApiError, api } from '../lib/api'
import type { WorkspaceInfo } from '../lib/api'
import { recent } from '../lib/homeLists'
import { HOLDS_TOO_LARGE, weightOf } from '../lib/largeChange'
import { unread } from '../lib/folder'
import { showError } from './useErrors'
import { onSignedOut } from './useSession'

// The workspaces of the signed-in user: one list for the whole app (the menu, Home).
const workspaces = shallowRef<WorkspaceInfo[]>([])
// The next one to sign in in this browser has their own.
onSignedOut(() => (workspaces.value = []))

/**
 * Marks on their way to the server (opened, starred): the list is read after them, so that it
 * says what the user did a moment ago (back to Home right after opening a workspace).
 */
const marking = new Set<Promise<unknown>>()
/** The workspaces whose star is on its way: their buttons are busy. */
const starring = shallowRef<ReadonlySet<string>>(new Set())
/** Workspaces deleted a moment ago, to be deleted for good when their undo has passed (J165). */
const leaving = new Map<string, { flush: () => Promise<void> }>()

/** The files of the folder (J71) that were named last, in words, and what closes their card. */
let named = ''
let closeNamed = () => {}
/** Names the files of the folder that are no workspace of the list, once, until others are or they can be read. */
function nameUnread(): void {
  const [first, ...more] = unread.value
  const words = !first
    ? ''
    : more.length === 0
      ? `"${first.file}" in the folder is not shown. ${first.why}`
      : `${unread.value.length} files of the folder are not shown:\n${unread.value.map(({ file, why }) => `• ${file}: ${why}`).join('\n')}`
  if (words === named) return
  closeNamed()
  named = words
  closeNamed = words === '' ? () => {} : showError(words, undefined, true)
}

async function load(): Promise<WorkspaceInfo[]> {
  await Promise.allSettled([...marking])
  const all = await api.get<WorkspaceInfo[]>('/workspaces')
  nameUnread()
  // One deleted a moment ago is gone from the list, though the server has it until its undo has passed (J165).
  workspaces.value = all.filter((known) => !leaving.has(known.id))
  return workspaces.value
}

/** One workspace of the list, changed as given. */
function changeKnown(id: string, change: Partial<WorkspaceInfo>): void {
  workspaces.value = workspaces.value.map((known) => (known.id === id ? { ...known, ...change } : known))
}

/** Waits for a mark on its way, for `load`. */
function marked<T>(sent: Promise<T>): Promise<T> {
  marking.add(sent)
  void sent.finally(() => marking.delete(sent)).catch(() => {})
  return sent
}

/** A new workspace, in a space (J133, with a server) or in none. */
async function create(name: string, space?: string): Promise<WorkspaceInfo> {
  const made = await api.post<WorkspaceInfo>('/workspaces', space ? { name, space } : { name })
  workspaces.value = [...workspaces.value, made]
  return made
}

/** Its owner puts a workspace into a space, or into none (J133, with a server). */
async function move(id: string, space: string | null): Promise<void> {
  const moved = await api.put<WorkspaceInfo>(`/workspaces/${id}/space`, { space })
  changeKnown(id, { space: moved.space ?? null })
}

async function rename(id: string, name: string): Promise<void> {
  const renamed = await api.patch<WorkspaceInfo>(`/workspaces/${id}`, { name })
  workspaces.value = workspaces.value.map((known) => (known.id === id ? { ...known, name: renamed.name } : known))
}

async function remove(id: string): Promise<void> {
  await api.delete(`/workspaces/${id}`)
  workspaces.value = workspaces.value.filter((known) => known.id !== id)
}

/** How long a deleted workspace can be brought back: as long as its note stands (J165). */
export const UNDO_STAYS = 8000


/**
 * Deletes a workspace with a moment to take it back (J165): gone from the list at once, from the
 * server once `UNDO_STAYS` has passed, or as the page is left. `undo` brings it back where it was;
 * `gone` settles when it was deleted for good or brought back, and rejects when the delete failed.
 */
function removeSoon(id: string): { undo: () => void; gone: Promise<void> } {
  const before = workspaces.value
  const at = before.findIndex((known) => known.id === id)
  const info = before[at]
  workspaces.value = before.filter((known) => known.id !== id)
  let settle!: () => void
  let fail!: (failure: unknown) => void
  const gone = new Promise<void>((resolve, reject) => ([settle, fail] = [resolve, reject]))
  const flush = async () => {
    clearTimeout(timer)
    if (!leaving.delete(id)) return
    try {
      await api.delete(`/workspaces/${id}`)
      settle()
    } catch (failure) {
      if (info) workspaces.value = [...workspaces.value.slice(0, at), info, ...workspaces.value.slice(at)]
      fail(failure)
    }
  }
  const timer = setTimeout(() => void flush(), UNDO_STAYS)
  leaving.set(id, { flush })
  const undo = () => {
    if (!leaving.delete(id)) return
    clearTimeout(timer)
    if (info && !workspaces.value.some((known) => known.id === id)) workspaces.value = [...workspaces.value.slice(0, at), info, ...workspaces.value.slice(at)]
    settle()
  }
  return { undo, gone }
}
// Left before the undo has passed, the page deletes what was deleted, as far as it still can.
if (typeof window !== 'undefined') window.addEventListener('pagehide', () => [...leaving.values()].forEach(({ flush }) => void flush()))

/** The server takes this many entries in one request; and so many bytes a common proxy in front takes when nothing is set. */
const MAX_BATCH = 500
const MAX_BATCH_SIZE = 1_000_000
const MAX_NAME = 200

/** Entries in the pieces the server takes, in their order. */
export function batches(entries: readonly LogEntry[]): LogEntry[][] {
  const made: LogEntry[][] = []
  let size = 0
  for (const entry of entries) {
    const length = weightOf(entry)
    const last = made.at(-1)
    if (!last || last.length >= MAX_BATCH || size + length > MAX_BATCH_SIZE) {
      made.push([entry])
      size = length
    } else {
      last.push(entry)
      size += length
    }
  }
  return made
}

/**
 * A workspace as a file (J64): its name and its change log, to keep or to take elsewhere. Gives
 * the file's text and the name to save it under. The log is the server's and, after it,
 * `unwritten`: the open workspace's changes the server does not have yet, which the editor
 * shows already and a reload would send (workspaceLog.ts): asked for while a change is on its
 * way, the file has it too. One that arrives while the server is read is in its log, and kept once.
 */
async function fileOf(id: string, unwritten: readonly LogEntry[] = []): Promise<{ text: string; name: string }> {
  const waiting = [...unwritten]
  const { entries } = await api.get<{ entries: { entry: LogEntry }[] }>(`/workspaces/${id}/log?after=0`)
  const written = new Set(entries.map((kept) => kept.entry.id))
  const log = [...entries.map((kept) => kept.entry), ...waiting.filter((entry) => entry.id === undefined || !written.has(entry.id))]
  const name = workspaces.value.find((known) => known.id === id)?.name ?? 'Workspace'
  return { text: writeWorkspaceFile(name, log, new Date().toISOString()), name: workspaceFileName(name) }
}

/** A name for a workspace from a file that no workspace here has yet. */
function freeName(wanted: string): string {
  const taken = new Set(workspaces.value.map((known) => known.name))
  if (!taken.has(wanted)) return wanted
  for (let n = 1; ; n++) {
    const mark = n === 1 ? ' (imported)' : ` (imported ${n})`
    const name = [...wanted].slice(0, MAX_NAME - mark.length).join('') + mark
    if (!taken.has(name)) return name
  }
}

/**
 * Makes a workspace from a file: a new one beside those that are there, with the file's log,
 * so it opens as it was left and with its history. Throws `WorkspaceFileError` for a file
 * that is no workspace; nothing is made then, nor when the server does not take all of it.
 */
const fromFile = async (text: string): Promise<WorkspaceInfo> => fromWorkspace(readWorkspaceFile(text))
/** The same from what a file holds, read as JSON already: the copy of a git file (J199). */
const fromData = async (data: unknown): Promise<WorkspaceInfo> => fromWorkspace(readWorkspaceData(data))

async function fromWorkspace(file: ReturnType<typeof readWorkspaceFile>): Promise<WorkspaceInfo> {
  // Entries of a log are told apart by their ids: in a log of their own they get their own.
  return withLog(freeName(file.name), file.entries.map((entry) => ({ ...entry, id: crypto.randomUUID() })))
}

/**
 * A copy of a workspace beside it (J161), "Name (copy)": its diagrams and its history, as a file
 * of it would bring them, under ids of its own. Not opened: Home lists it.
 */
async function duplicate(id: string): Promise<WorkspaceInfo> {
  const file = readWorkspaceFile((await fileOf(id)).text)
  const taken = new Set(workspaces.value.map((known) => known.name))
  let name = ''
  for (let n = 1; ; n++) {
    const mark = n === 1 ? ' (copy)' : ` (copy ${n})`
    name = [...file.name].slice(0, MAX_NAME - mark.length).join('') + mark
    if (!taken.has(name)) break
  }
  return withLog(name, file.entries.map((entry) => ({ ...entry, id: crypto.randomUUID() })))
}

/** A new workspace with a log: all of it, or nothing is made. A tutorial's course opens in one (Tutorial 1/11). */
export async function withLog(name: string, entries: LogEntry[]): Promise<WorkspaceInfo> {
  const made = await create(name)
  try {
    let head = 0
    for (const batch of batches(entries)) head = (await api.post<{ head: number }>(`/workspaces/${made.id}/log`, { after: head, entries: batch })).head
    // The list knows it has something in it: Home lists one never opened that is not empty (J164).
    changeKnown(made.id, { head })
    return { ...made, head }
  } catch (failure) {
    // Half a workspace is none.
    await remove(made.id).catch(() => {})
    // Written where there was no server, or before the app held a change to what one takes (J197).
    throw failure instanceof ApiError && failure.status === 413 ? new ApiError(413, HOLDS_TOO_LARGE) : failure
  }
}

/**
 * The user opened a workspace (Home, J132): first in "Recent" at once, and on the server
 * soon. A mark that did not arrive is not worth a card: the workspace is open all the same.
 */
function opened(id: string): void {
  changeKnown(id, { openedAt: new Date().toISOString() })
  void marked(api.post<{ openedAt: string }>(`/workspaces/${id}/opened`)).then(
    ({ openedAt }) => changeKnown(id, { openedAt }),
    () => {},
  )
}

/**
 * A star on a workspace, or none (Home, J132): shown at once, busy until the server has it, and
 * taken back when it did not. Throws then, for the press to say so.
 */
async function star(id: string, starred: boolean): Promise<void> {
  if (starring.value.has(id)) return
  const before = workspaces.value.find((known) => known.id === id)?.starred ?? !starred
  changeKnown(id, { starred })
  starring.value = new Set([...starring.value, id])
  try {
    await marked(api.put(`/workspaces/${id}/starred`, { starred }))
  } catch (failure) {
    changeKnown(id, { starred: before })
    throw failure
  } finally {
    starring.value = new Set([...starring.value].filter((busy) => busy !== id))
  }
}

/** The workspace the user opened last, else the newest: where the app goes on after leaving a folder (J71). */
function first(): WorkspaceInfo | undefined {
  return recent(workspaces.value)[0]
}

export function useWorkspaces() {
  return { workspaces, starring, load, create, move, rename, remove, removeSoon, opened, star, first, fileOf, fromFile, fromData, duplicate }
}
