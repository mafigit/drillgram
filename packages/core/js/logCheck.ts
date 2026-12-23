// Whether the core in Rust makes of what somebody saved what the model makes of it: a workspace's
// log, a saved workspace, a saved history. It says what kind of thing differs and never what is in
// it, so that it can be run over real workspaces and its answer passed on (bin/check-logs).
import { parseHistory } from '../../model/src/diagram/history'
import type { History } from '../../model/src/diagram/history'
import { deletedText, describeEvent } from '../../model/src/diagram/events'
import { replay } from '../../model/src/diagram/log'
import { canonical } from './canonical'
import { EVENT_KINDS } from './eventKinds'
import type { SmallCore } from './index'

/** What was found in a file: entries of a log in their order, or a history or a workspace as text. */
export type Saved = { log: readonly unknown[] } | { history: string } | { workspace: string }

/** What came of one: alike; refused by both; or what differs. */
export type Checked = 'alike' | 'refused' | { differs: string }

const isObject = (value: unknown): value is Record<string, unknown> => typeof value === 'object' && value !== null && !Array.isArray(value)

/** The kind of a change, where this version knows it: any other name is the file's. */
const kindOf = (entry: unknown): string => {
  const type = isObject(entry) && isObject(entry.event) ? entry.event.type : undefined
  return typeof type === 'string' && Object.hasOwn(EVENT_KINDS, type) ? type : 'of a kind this version does not know'
}

/** The part of a workspace that differs: `objects`, `views`, `key`. */
function partOf(a: Record<string, unknown>, b: Record<string, unknown>): string {
  const flat = ({ model, ...more }: Record<string, unknown>): Record<string, unknown> => ({ ...(isObject(model) && { objects: model.objects, connections: model.connections }), ...more })
  const [was, is] = [flat(a), flat(b)]
  const parts = ['objects', 'connections', 'views', 'hints', 'key', 'tags', 'decisions', 'lastDecision', 'interactions', 'sysmlSources', 'iconSets']
  return parts.find((part) => canonical(was[part] ?? null) !== canonical(is[part] ?? null)) ?? 'the order of its parts'
}

/** A log opened on the core as the web app opens it, against the history the model makes of it. */
function logChecked(core: SmallCore, entries: readonly unknown[]): Checked {
  const theirs = replay(entries)
  const numbered = entries.map((entry, at) => ({ seq: at + 1, entry }))
  const opened = core.logs.open({ head: entries.length, entries: numbered })
  if (!('log' in opened)) return { differs: `the core does not open it: ${why(opened.unported)}` }
  try {
    const { shown } = opened
    if (shown.cursor !== theirs.cursor) return { differs: 'the place in its history' }
    if (shown.log.put.length !== theirs.log.length) return { differs: 'how many changes its history holds' }
    if (canonical(shown.log.put) !== canonical(theirs.log)) return { differs: 'the entries of its history' }
    if (canonical(shown.comments ?? []) !== canonical(theirs.comments)) return { differs: 'its comments' }
    const said = core.logs.words(opened.log, 0, theirs.log.length)
    for (let at = 0; at <= theirs.log.length; at++) {
      const [is, was] = [core.logs.state(opened.log, at), theirs.states[at]!]
      if (canonical(is) !== canonical(was)) return { differs: at === 0 ? 'what its history begins with' : `${partOf({ ...was }, { ...is })} after a change ${kindOf(theirs.log[at - 1])}` }
      if (at < theirs.log.length && canonical(said[at]) !== canonical(wordsOf(theirs, at))) return { differs: `the words for a change ${kindOf(theirs.log[at])}` }
    }
    return 'alike'
  } finally {
    core.logs.free(opened.log)
  }
}

/** What a change of a history did, in words; none where the model has none either. */
function wordsOf({ states, log }: History, at: number): unknown {
  try {
    const [before, { event }] = [states[at]!, log[at]!]
    const deleted = deletedText(before, event)
    return { says: describeEvent(before, event), ...(deleted !== undefined && { deleted }) }
  } catch {
    return { unported: 'no words' }
  }
}

/** Why the core did not take something: in words of its own, of which none holds what is in a file. */
const why = (reason: string) => (/^[a-z ,'-]{1,90}$/i.test(reason) ? reason : 'for a reason that names something in it')

/** A history as a browser kept it before the app had a server, read. */
function historyChecked(core: SmallCore, text: string): Checked {
  let theirs: History | undefined
  try {
    theirs = parseHistory(text)
  } catch {
    theirs = undefined
  }
  const ours = core.parseHistory(text)
  if ('unported' in ours) return theirs ? { differs: `the core does not read it: ${why(ours.unported)}` } : 'refused'
  if ('refused' in ours) return theirs ? { differs: 'the core refuses it' } : 'refused'
  if (!theirs) return { differs: 'the core reads it, the model does not' }
  const { base, log, cursor } = ours.history
  if (cursor !== theirs.cursor || canonical(log) !== canonical(theirs.log)) return { differs: 'the entries of its history' }
  if (canonical(base) !== canonical(theirs.base)) return { differs: `${partOf({ ...theirs.base }, { ...base })} of what its history begins with` }
  // Every state between the changes: the history is kept in the core, and gone through.
  const kept = core.histories.adopt(ours.history)
  if (typeof kept !== 'number') return { differs: 'a change of its history, which the core does not make' }
  try {
    for (let at = 0; at <= theirs.log.length; at++) {
      core.histories.apply(kept, { op: 'move', position: at, id: `check-${at}` })
      const [is, was] = [core.histories.view(kept, log.length).workspace, theirs.states[at]!]
      if (canonical(is) !== canonical(was)) return { differs: `${partOf({ ...was }, { ...is })} after a change ${kindOf(theirs.log[at - 1])}` }
    }
    return 'alike'
  } finally {
    core.histories.free(kept)
  }
}

/** What the core makes of something saved, against what the model makes of it. A core that breaks is a difference; the next needs a new one. */
export function checked(core: SmallCore, saved: Saved): Checked {
  if ('log' in saved) return logChecked(core, saved.log)
  return historyChecked(core, 'history' in saved ? saved.history : `{"base":${saved.workspace},"log":[],"cursor":0}`)
}

/** The logs of rows of the server's table, or of answers of its API: each workspace's entries, in the order of their numbers. */
function ofRows(rows: readonly unknown[]): Saved[] {
  const logs = new Map<unknown, { seq: number; entry: unknown }[]>()
  for (const row of rows) {
    if (!isObject(row) || !('entry' in row)) continue
    const log = logs.get(row.workspace_id) ?? []
    log.push({ seq: Number(row.seq), entry: typeof row.entry === 'string' ? JSON.parse(row.entry) : row.entry })
    logs.set(row.workspace_id, log)
  }
  return [...logs.values()].map((log) => ({ log: log.sort((a, b) => a.seq - b.seq).map(({ entry }) => entry) }))
}

/**
 * What a file holds, by its form: a workspace's file, a diagram for the viewer, rows of the
 * server's `workspace_log` (one JSON object a line, or a list), entries, or what a browser kept
 * before the app had a server. Nothing for any other file.
 */
export function savedIn(text: string): Saved[] {
  let found: unknown
  try {
    found = JSON.parse(text)
  } catch {
    try {
      found = text.split('\n').filter((line) => line.trim() !== '').map((line) => JSON.parse(line) as unknown)
    } catch {
      return []
    }
  }
  if (Array.isArray(found)) return found.some((row) => isObject(row) && 'entry' in row) ? ofRows(found) : found.some((entry) => isObject(entry) && typeof entry.type === 'string') ? [{ log: found }] : []
  if (!isObject(found)) return []
  if ('entry' in found) return ofRows([found])
  if (Array.isArray(found.entries)) return savedIn(JSON.stringify(found.entries))
  if (isObject(found.workspace)) return [{ workspace: JSON.stringify(found.workspace) }]
  if (Array.isArray(found.log)) return [{ history: text }]
  return isObject(found.model) ? [{ workspace: text }] : []
}
