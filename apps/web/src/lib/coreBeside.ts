import { changeEntry as modelChange, commentEntry as modelComment, moveEntry as modelMove, replay as modelReplay, restoreEntry as modelRestore, startHistory, emptyWorkspace, undoFloor } from '@drillgram/model'
import type { ChangeAuthor, CommentEvent, History, LogEntry, WorkspaceEvent } from '@drillgram/model'
import type { HistoryOperation, HistoryView, SmallCore } from '@drillgram/core'
import type { canonical as Canonical, firstDifference as FirstDifference } from '@drillgram/core/canonical'

// The core in Rust beside the TypeScript code (#111, stage 3 of #105): every history the editor's
// log makes is made in the core too, by the same operation, and the two are compared. A
// difference is an error on the console that starts with `DIFFERS`; the journeys fail on one
// (e2e/fixtures.ts). On where the build says so (`VITE_CORE_BESIDE`): the journeys' and
// development's. Until the core is loaded, and without it, these are the model's functions alone.

/** How an error of the comparison begins. */
export const DIFFERS = 'drillgram core differs:'

/**
 * The core, with how its answers are compared. Both come in with it (`lib/coreLoad.ts`), so that
 * a build without the core, the one that is shipped, holds nothing of it.
 */
export type CoreToCompare = SmallCore & { canonical: typeof Canonical; firstDifference: typeof FirstDifference }

let core: CoreToCompare | undefined
/** Only while a core is beside the model. */
const canonical = (value: unknown) => core!.canonical(value)
const firstDifference = (a: unknown, b: unknown) => core!.firstDifference(a, b)

/** The core's history of each history it was compared on, the newest last: a few are kept, the rest freed. */
const handles = new Map<History, number>()
/** How many histories keep their copy in the core. One let go of and needed again is adopted anew. */
const KEPT = 16

/** Compares from now on, with this core. */
export function besideCore(loaded: CoreToCompare | undefined): void {
  if (core) for (const handle of handles.values()) core.histories.free(handle)
  handles.clear()
  core = loaded
}

/** Whether a core is beside the model. */
export function coreBeside(): boolean {
  return core !== undefined
}

function differs(what: string): void {
  console.error(`${DIFFERS} ${what}`)
}

function remember(history: History, handle: number): void {
  const had = handles.get(history)
  if (had !== undefined && had !== handle) core!.histories.free(had)
  handles.delete(history)
  handles.set(history, handle)
  while (handles.size > KEPT) {
    const [oldest, gone] = handles.entries().next().value!
    handles.delete(oldest)
    core!.histories.free(gone)
  }
}

/** The core's copy of a history: one it made, or the history taken over, its log applied again. */
function handleOf(history: History): number | undefined {
  const known = handles.get(history)
  if (known !== undefined) {
    remember(history, known)
    return known
  }
  const adopted = core!.histories.adopt({ base: history.base, log: history.log, cursor: history.cursor, comments: history.comments })
  if (typeof adopted !== 'number') {
    differs(`a history of ${history.log.length} changes the core does not take: ${JSON.stringify(adopted)}`)
    return undefined
  }
  remember(history, adopted)
  return adopted
}

/** The same operation on the core's copy of `from`, and what it made compared with what the model made. */
function beside<T extends { history: History; entry?: LogEntry }>(from: History, made: T, operation: HistoryOperation): T {
  if (!core) return made
  const handle = handleOf(from)
  if (handle === undefined) return made
  const copy = core.histories.fork(handle)
  const answer = core.histories.apply(copy, operation)
  const name = operation.op === 'change' ? `change ${String((operation.event as { type?: unknown }).type)}` : operation.op
  if ('unported' in answer || 'odd' in answer) {
    core.histories.free(copy)
    differs(`${name}: the core said ${JSON.stringify(answer)}, the model made a history of ${made.history.log.length} changes`)
    return made
  }
  const changed = made.history !== from
  if (operation.op !== 'replay' && changed !== 'entry' in answer) {
    core.histories.free(copy)
    const event = operation.op === 'change' ? ` (${JSON.stringify(operation.event).slice(0, 400)})` : ''
    differs(`${name}: the model ${changed ? 'changed' : 'kept'} the history, the core did not${event}`)
    return made
  }
  if (canonical(answer.entry) !== canonical(made.entry)) differs(`${name}: the entry: ${firstDifference(made.entry, answer.entry)}`)
  if (!changed) {
    core.histories.free(copy)
    return made
  }
  remember(made.history, copy)
  const history = made.history
  // One operation changes the log at its end at most: what comes before is the history it was
  // made on, compared already. A replay may change all of it.
  const first = operation.op === 'replay' ? 0 : Math.max(0, history.log.length - 1)
  const view = core.histories.view(copy, first)
  const found = differenceOf(history, view, first)
  if (found) differs(`${name}: ${found}`)
  return made
}

/** Where the core's history differs from the model's, its log from the entry `from` on; none: alike. */
function differenceOf(history: History, view: HistoryView, from: number): string | undefined {
  if (view.cursor !== history.cursor) return `where the editor is: ${history.cursor} ≠ ${view.cursor}`
  if (view.undoFloor !== undoFloor(history)) return `the floor of undo: ${undoFloor(history)} ≠ ${view.undoFloor}`
  if (view.length !== history.log.length) return `the log's length: ${history.log.length} ≠ ${view.length}`
  const tail = history.log.slice(from)
  if (canonical(view.log) !== canonical(tail)) return `the log: ${firstDifference(tail, view.log)}`
  if (canonical(view.comments) !== canonical(history.comments)) return `the comments: ${firstDifference(history.comments, view.comments)}`
  const shown = history.states[history.cursor]
  if (canonical(view.workspace) !== canonical(shown)) return `the workspace: ${firstDifference(shown, view.workspace)}`
  return undefined
}

/** `changeEntry`, compared with the core's. */
export function changeEntry(history: History, event: WorkspaceEvent, at: string, id: string, by?: ChangeAuthor, who?: string): { history: History; entry?: LogEntry } {
  const made = modelChange(history, event, at, id, by, who)
  return beside(history, made, { op: 'change', event, at, id, ...(by !== undefined && { by }), ...(who !== undefined && { who }) })
}

/** `commentEntry`, compared with the core's. */
export function commentEntry(history: History, event: CommentEvent, at: string, id: string): { history: History; entry?: LogEntry } {
  return beside(history, modelComment(history, event, at, id), { op: 'comment', event, at, id })
}

/** `moveEntry`, compared with the core's. */
export function moveEntry(history: History, position: number, id: string): { history: History; entry?: LogEntry } {
  return beside(history, modelMove(history, position, id), { op: 'move', position, id })
}

/** `restoreEntry`, compared with the core's. */
export function restoreEntry(history: History, id: string): { history: History; entry?: LogEntry } {
  return beside(history, modelRestore(history, id), { op: 'restore', id })
}

/** `replay`, compared with the core's. */
export function replay(entries: readonly unknown[], from: History = startHistory(emptyWorkspace())): History {
  return beside(from, { history: modelReplay(entries, from) }, { op: 'replay', entries }).history
}
