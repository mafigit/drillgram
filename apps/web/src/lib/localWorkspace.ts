import { parseHistory, parseWorkspace, serializeWorkspace, startHistory } from '@drillgram/model'
import type { History, Workspace } from '@drillgram/model'
import { coreModule } from './core'
import { loadSmallCore } from '@/lib/coreFile'

// Before the app had a server it kept its one workspace in the browser, under these keys. A
// browser that ran it then still has it: it can be brought into a workspace of the server
// (the editor offers that on an empty one). The app writes nothing here any more.
export const STORAGE_KEY = 'drillgram.workspace.v1'
export const HISTORY_KEY = 'drillgram.history.v1'
/** Set once the browser's workspace was brought into one of the server: the offer was taken. */
export const BROUGHT_KEY = 'drillgram.workspace.brought'

/** What is brought of a history: where it starts, its changes and how many of them are applied. */
export type Brought = Pick<History, 'base' | 'log' | 'cursor'>

/** Nothing in it, and nothing was ever done in it: not worth bringing. */
const untouched = ({ model }: Workspace, log: History['log']) => model.objects.length === 0 && model.connections.length === 0 && log.length === 0

/**
 * The workspace this browser kept, with its change log where the log leads to it; none when
 * there is nothing worth bringing (nothing kept, nothing readable, or an empty workspace that
 * was never changed).
 */
export function localHistory(storage: Storage = window.localStorage): History | undefined {
  const saved = storage.getItem(STORAGE_KEY)
  if (saved === null) return undefined
  let history: History
  try {
    const workspace = parseWorkspace(saved)
    history = startHistory(workspace)
    const log = storage.getItem(HISTORY_KEY)
    if (log !== null) {
      try {
        const logged = parseHistory(log)
        // Another version of the app, or another tab, may have written a different workspace.
        if (serializeWorkspace(logged.states[logged.cursor]!) === serializeWorkspace(workspace)) history = logged
      } catch {
        // A broken log: the workspace alone.
      }
    }
  } catch {
    return undefined
  }
  return untouched(history.states[history.cursor]!, history.log) ? undefined : history
}

/**
 * The same read by the core in Rust (#119), on one of its own: what breaks it there breaks no
 * workspace that is open. A log that it does not take is as good as a broken one.
 */
export async function localHistoryOnCore(storage: Storage = window.localStorage): Promise<Brought | undefined> {
  const saved = storage.getItem(STORAGE_KEY)
  if (saved === null) return undefined
  const core = await loadSmallCore(await coreModule())
  /** A saved workspace as this version has it; an earlier one may have written it. */
  const read = (workspace: string): Workspace | undefined => {
    const answer = core.parseHistory(`{"base":${workspace},"log":[],"cursor":0}`)
    return 'history' in answer ? answer.history.base : undefined
  }
  const workspace = read(saved)
  if (!workspace) return undefined
  const logged = (): Brought | undefined => {
    const { base: start, log, cursor } = JSON.parse(storage.getItem(HISTORY_KEY) ?? '{}') as Partial<History>
    const base = start && read(JSON.stringify(start))
    // The core asks less of an entry than `parseHistory` does.
    if (!base || !Array.isArray(log) || !log.every((entry) => typeof entry?.at === 'string' && typeof entry.event?.type === 'string')) return undefined
    // By its handle: a history with all of its states would be a workspace for each change.
    const handle = core.histories.adopt({ base, log, cursor: cursor!, comments: [] })
    if (typeof handle !== 'number') return undefined
    const now = core.histories.view(handle, log.length)
    // Another version of the app, or another tab, may have written a different workspace.
    return now.cursor === cursor && JSON.stringify(now.workspace) === JSON.stringify(workspace) ? { base, log, cursor } : undefined
  }
  let history: Brought = { base: workspace, log: [], cursor: 0 }
  try {
    history = logged() ?? history
  } catch {
    // A broken log: the workspace alone.
  }
  return untouched(workspace, history.log) ? undefined : history
}
