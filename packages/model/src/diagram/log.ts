import { applyComment } from './comments'
import type { CommentEvent } from './comments'
import type { WorkspaceEvent } from './events'
import { goTo, record, restore, startHistory } from './history'
import type { ChangeAuthor, History } from './history'
import { emptyWorkspace } from './workspace'

/**
 * One entry of a workspace's log as the server keeps it: the truth about the workspace. The
 * editor's history (the changes, and where in them the editor is) is what the entries add up
 * to, in order (`replay`).
 *
 * `id` is made by whoever writes the entry: by it the writer knows its own entry again when the
 * server gives it back, also after a request whose answer got lost.
 */
export type LogEntry =
  /**
   * A change, with the time it was made at; `by`: an agent made it (J7); `who`: the account whose
   * browser made it (#87), as that browser says. The server's name for its writer counts over it.
   */
  | { id: string; type: 'change'; at: string; event: WorkspaceEvent; by?: ChangeAuthor; who?: string }
  /** Somebody said something about a diagram (J17): no change of it, out of reach of undo. */
  | { id: string; type: 'comment'; at: string; event: CommentEvent }
  /** The editor went to the workspace as it was after `position` changes: undo, redo, the timeline. */
  | { id: string; type: 'wentTo'; position: number }
  /** A version was restored (J149): the editor is after `position` changes, and the changes after it are dropped. */
  | { id: string; type: 'restored'; position: number }
  /**
   * The entry of the id `entry` was left out where this log was brought together with another one
   * (`bringTogether`), as it does not fit here. It does nothing: whoever still has that entry in
   * their log knows by this one not to bring it again.
   */
  | { id: string; type: 'leftOut'; entry: string }
  /** Everything before was deleted: the workspace starts again, empty. Written by the server. */
  | { id?: string; type: 'cleared' }

/**
 * A change applied to a history, and the entry that says it. No entry for a change that changes
 * nothing: the history is the one given.
 */
export function changeEntry(history: History, event: WorkspaceEvent, at: string, id: string, by?: ChangeAuthor, who?: string): { history: History; entry?: LogEntry } {
  const next = record(history, event, at, by, who)
  return next === history ? { history } : { history: next, entry: { id, type: 'change', at, event, ...(by && { by }), ...(who && { who }) } }
}

/** A comment applied to a history, and the entry that says it. No entry for one that changes nothing. */
export function commentEntry(history: History, event: CommentEvent, at: string, id: string): { history: History; entry?: LogEntry } {
  const comments = applyComment(history.comments, event, at)
  return comments === history.comments ? { history } : { history: { ...history, comments }, entry: { id, type: 'comment', at, event } }
}

/** A history at another place of its log, and the entry that says where. No entry when it is there already. */
export function moveEntry(history: History, position: number, id: string): { history: History; entry?: LogEntry } {
  const next = goTo(history, position)
  return next === history ? { history } : { history: next, entry: { id, type: 'wentTo', position: next.cursor } }
}

/**
 * The history with the changes after the place it is at dropped (J149), and the entry that says
 * so. No entry when nothing comes after.
 */
export function restoreEntry(history: History, id: string): { history: History; entry?: LogEntry } {
  if (history.cursor === history.log.length) return { history }
  return { history: restore(history, history.cursor), entry: { id, type: 'restored', position: history.cursor } }
}

/**
 * The history that entries add up to, from an empty workspace or from the history given. What
 * is no entry this version knows is passed over, and so is a change that cannot be applied: a
 * log that a later version wrote, or that holds one broken entry, still opens.
 */
export function replay(entries: readonly unknown[], from: History = startHistory(emptyWorkspace())): History {
  let history = from
  for (const entry of entries) {
    if (!isObject(entry)) continue
    if (entry.type === 'cleared') history = startHistory(emptyWorkspace())
    else if (entry.type === 'wentTo' && typeof entry.position === 'number') history = goTo(history, entry.position)
    else if (entry.type === 'restored' && typeof entry.position === 'number') history = restore(history, entry.position)
    else if (entry.type === 'comment' && typeof entry.at === 'string' && isObject(entry.event)) {
      history = commentEntry(history, entry.event as CommentEvent, entry.at, '').history
    } else if (entry.type === 'change' && typeof entry.at === 'string' && isObject(entry.event) && typeof entry.event.type === 'string') {
      try {
        const who = typeof entry.who === 'string' ? entry.who : undefined
        history = record(history, entry.event as WorkspaceEvent, entry.at, entry.by === 'agent' ? 'agent' : undefined, who)
      } catch {
        // An event this version cannot apply.
      }
    }
  }
  return history
}

function isObject(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}
