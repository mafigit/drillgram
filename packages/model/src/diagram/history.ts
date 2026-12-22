import type { CommentThread } from './comments'
import { applyEvent, deletedText, describeEvent } from './events'
import type { WorkspaceEvent } from './events'
import { DiagramFormatError } from './model'
import { parseWorkspace } from './workspace'
import type { Workspace } from './workspace'

/** Who made a change other than the person at the editor: an agent over MCP (J7). */
export type ChangeAuthor = 'agent'

export interface LoggedEvent {
  /** When it happened, as an ISO 8601 time. */
  at: string
  event: WorkspaceEvent
  /** An agent made it; none: the person. */
  by?: ChangeAuthor
  /** With a server, the name of the account whose browser made it (#87); none without one. */
  who?: string
}

/**
 * The change log of a workspace, with a cursor for undo and redo. The log is one line: a new
 * change after an undo drops the undone changes.
 */
export interface History {
  /** The workspace before the first event of the log. */
  base: Workspace
  log: LoggedEvent[]
  /** How many events of the log are applied: 0 is the base, `log.length` the newest state. */
  cursor: number
  /** `states[i]` is the workspace after `i` events. Derived from base and log, never saved. */
  states: Workspace[]
  /**
   * What people said about the diagrams (J17). Kept in the same log, but no change of the
   * diagram: undo, redo and the timeline leave them alone. Derived from the log, never saved here.
   */
  comments: readonly CommentThread[]
}

/** What a change did, in words; `deleted`: of one that deletes something the person can see (`deletedText`). */
export interface ChangeWords {
  says: string
  deleted?: string
}

/** What the changes of a history did, in words, from the one at `from` up to `to`: no others are looked at. */
export function changeWords({ log, states }: History, from: number, to: number): ChangeWords[] {
  return log.slice(from, to).map(({ event }, at) => {
    const before = states[from + at]!
    const deleted = deletedText(before, event)
    return { says: describeEvent(before, event), ...(deleted !== undefined && { deleted }) }
  })
}

/**
 * The fewest changes undo leaves applied: 1 where the workspace was made from an example (J175),
 * its first change, which is where it starts; else 0, the empty workspace.
 */
export function undoFloor(history: Pick<History, 'log'>): number {
  const first = history.log[0]?.event
  return first?.type === 'exampleLoaded' && first.start === true ? 1 : 0
}

/** The log keeps this many changes; older ones become part of the base. */
export const MAX_LOG = 1000

export function startHistory(base: Workspace): History {
  return { base, log: [], cursor: 0, states: [base], comments: [] }
}

/** Apply a change and log it. A change that changes nothing is not logged. */
export function record(history: History, event: WorkspaceEvent, at: string, by?: ChangeAuthor, who?: string): History {
  const before = history.states[history.cursor]!
  const after = applyEvent(before, event)
  if (after === before) return history

  // The label typed right after drawing a connection belongs to that change.
  const last = history.log[history.cursor - 1]
  const drawn =
    event.type === 'connectionLabelled' &&
    last?.event.type === 'connected' &&
    last.event.label === undefined &&
    last.event.technology === undefined &&
    before.model.connections.at(-1)?.id === event.connection
      ? { ...last.event, label: event.label, ...(event.technology !== undefined && { technology: event.technology }) }
      : undefined
  const kept = drawn ? history.cursor - 1 : history.cursor
  const entry: LoggedEvent = drawn ? { ...last!, event: drawn } : { at, event, ...(by && { by }), ...(who && { who }) }

  let base = history.base
  let log = [...history.log.slice(0, kept), entry]
  let states = [...history.states.slice(0, kept + 1), drawn ? applyEvent(history.states[kept]!, drawn) : after]
  if (log.length > MAX_LOG) {
    log = log.slice(1)
    states = states.slice(1)
    base = states[0]!
  }
  return { base, log, cursor: log.length, states, comments: history.comments }
}

/**
 * Restore the workspace as it was after `position` events (J149): the history goes there and the
 * changes after it are dropped from the log for good. Nothing comes after the end: the history given.
 */
export function restore(history: History, position: number): History {
  const cursor = Math.min(Math.max(Math.round(position), 0), history.log.length)
  if (cursor === history.log.length) return cursor === history.cursor ? history : { ...history, cursor }
  return { ...history, log: history.log.slice(0, cursor), states: history.states.slice(0, cursor + 1), cursor }
}

/** Show the workspace as it was after `position` events. The log stays: redo leads forward. */
export function goTo(history: History, position: number): History {
  const cursor = Math.min(Math.max(Math.round(position), 0), history.log.length)
  return cursor === history.cursor ? history : { ...history, cursor }
}

export function undo(history: History): History {
  return goTo(history, history.cursor - 1)
}

export function redo(history: History): History {
  return goTo(history, history.cursor + 1)
}

export function serializeHistory(history: History): string {
  const { base, log, cursor } = history
  return JSON.stringify({ base, log, cursor })
}

/** Read a saved history and replay its log. Throws `DiagramFormatError` on anything else. */
export function parseHistory(text: string): History {
  let value: unknown
  try {
    value = JSON.parse(text)
  } catch {
    throw new DiagramFormatError('Not a history: invalid JSON')
  }
  const { base, log, cursor } = (isObject(value) ? value : {}) as Partial<History>
  const isShaped =
    Array.isArray(log) &&
    log.every((e) => isObject(e) && typeof e.at === 'string' && isObject(e.event) && typeof e.event.type === 'string') &&
    Number.isInteger(cursor) &&
    cursor! >= 0 &&
    cursor! <= log.length
  if (!isShaped) throw new DiagramFormatError('Not a history')
  const states = [parseWorkspace(JSON.stringify(base))]
  try {
    for (const entry of log) states.push(applyEvent(states.at(-1)!, entry.event))
  } catch {
    throw new DiagramFormatError('Not a history: an event cannot be applied')
  }
  return { base: states[0]!, log, cursor: cursor!, states, comments: [] }
}

function isObject(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}
