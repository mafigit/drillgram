import { MAX_LOG, replay } from '@drillgram/model'
import type { History, LogEntry, Workspace } from '@drillgram/model'

// A change that the server does not take is taken back (J197), and what the user did after it stays
// where it does not need it. Reference of packages/core/src/without_change.rs, which must do the same.
//
// A change names what it is about by ids, and an id is made of what is there: the next line is `c4`
// because there are three, the second "Shop" is `Shop2` because there is one. Without the change
// that is taken back the same deed can make another id, and what was done to `Shop2` later would find
// nothing, or something else. So a change stays only when what it makes has the same ids without the
// one taken back, and when it names nothing that is another thing now. It never lands on
// what it was not meant for; what cannot stay is said to be gone.

/** Where a state of the history with the change is in the one without it. */
interface Mark {
  /** The place there of what this state is without the change. */
  at: number
  /** The ids that stand for something here that is not there, as `idsOf` names them. */
  lost: ReadonlySet<string>
}

const NONE: ReadonlySet<string> = new Set()

/**
 * The entries that stay of `later`, which were made after `refused`, when that one is taken back.
 * Places in the timeline are counted without what is gone. `more`: something the user changed or
 * said went too. `before`: the history that `refused` was made on, as it is shown now.
 */
export function withoutChange(before: History, refused: LogEntry, later: readonly LogEntry[]): { entries: LogEntry[]; more: boolean } {
  let all = before
  let left = before
  let marks: Mark[] = Array.from({ length: before.log.length + 1 }, (_, at) => ({ at, lost: NONE }))

  /** A change goes into the history with the refused one, and into the other if it can stay. */
  const change = (entry: LogEntry & { type: 'change' }, may: boolean): boolean => {
    const next = replay([entry], all)
    // It does nothing any more (somebody else's change came before it), or this version cannot
    // read it: it goes on as it is, if it does nothing without the other either.
    if (next === all) return may && replay([entry], left) === left
    const { lost } = marks[all.cursor]!
    const there = idsOf(now(next))
    const made = missing(there, idsOf(now(all)))
    let stays = false
    if (may && !names(entry.event, others(lost, idsOf(now(left))))) {
      const tried = replay([entry], left)
      // A label that would only now go into the change that drew its line is no step of its own any
      // more: undone on its own, it would still be there.
      const steps = joined(entry, tried) === joined(entry, next)
      if (tried !== left && steps && same(made, missing(idsOf(now(tried)), idsOf(now(left))))) {
        // The oldest change of a full log went into its base.
        if (!joined(entry, tried) && left.cursor === MAX_LOG) marks = marks.map(({ at, lost }) => ({ at: Math.max(at - 1, 0), lost }))
        left = tried
        stays = true
      }
    }
    const kept = joined(entry, next) ? all.cursor - 1 : all.cursor
    marks = [...marks.slice(0, kept + 1), { at: left.cursor, lost: new Set([...(stays ? missing(lost, made) : [...lost, ...made])].filter((id) => there.has(id))) }]
    if (kept === MAX_LOG) marks.shift()
    all = next
    return stays
  }

  if (refused.type === 'change') change(refused, false)
  else all = replay([refused], all)
  const entries: LogEntry[] = []
  let more = false
  for (const entry of later) {
    if (entry.type === 'wentTo' || entry.type === 'restored') {
      all = replay([entry], all)
      marks = marks.slice(0, all.log.length + 1)
      const there = { ...entry, position: marks[all.cursor]!.at }
      const next = replay([there], left)
      if (next !== left) entries.push(there)
      left = next
    } else if (entry.type === 'change') {
      if (change(entry, true)) entries.push(entry)
      else more = true
    } else {
      // What somebody said stays, also about what is gone, as when that is deleted: but not on a
      // card it was not put on, nor as an answer to nothing.
      const [here, there] = [replay([entry], all), replay([entry], left)]
      const elsewhere = entry.type === 'comment' && 'card' in entry.event && names(entry.event.card?.object, others(marks[all.cursor]!.lost, idsOf(now(left))))
      if (elsewhere || (here !== all && there === left)) more = true
      else {
        entries.push(entry)
        left = there
      }
      all = here
    }
  }
  return { entries, more }
}

const now = (history: History): Workspace => history.states[history.cursor]!

/** Whether a label went into the change that drew its line (`record`). */
const joined = (entry: LogEntry & { type: 'change' }, after: History) => entry.event.type === 'connectionLabelled' && after.log.at(-1)?.event.type === 'connected'

/** Everything in a workspace that a change can name, each by its kind and its id, which is the last word. */
function idsOf(ws: Workspace): Set<string> {
  const ids = new Set<string>()
  for (const { id } of ws.model.objects) ids.add(`object ${id}`)
  for (const { id } of ws.model.connections) ids.add(`connection ${id}`)
  for (const view of ws.views) {
    // The view inside a box is there once it was opened, always under the same id.
    if (!view.id.startsWith(INSIDE)) ids.add(`view ${view.id}`)
    for (const { id } of view.groups ?? []) ids.add(`group ${view.id} ${id}`)
    for (const { id } of view.flow?.steps ?? []) ids.add(`step ${view.id} ${id}`)
  }
  for (const group of ws.tags ?? []) {
    ids.add(`tags ${group.id}`)
    for (const { id } of group.tags) ids.add(`tag ${id}`)
  }
  for (const { number } of ws.decisions ?? []) ids.add(`decision ${number}`)
  for (const [id, interaction] of Object.entries(ws.interactions ?? {})) {
    ids.add(`interaction ${id}`)
    within(interaction, `part ${id}`, ids)
  }
  for (const { id } of ws.sysmlSources ?? []) ids.add(`source ${id}`)
  return ids
}
const INSIDE = 'inside-'

/** The ids of the messages and fragments of an interaction, and of what a timing diagram says of it. */
function within(value: unknown, under: string, ids: Set<string>): void {
  if (Array.isArray(value)) return value.forEach((one) => within(one, under, ids))
  if (typeof value !== 'object' || value === null) return
  for (const [key, one] of Object.entries(value)) {
    if (key === 'id' && typeof one === 'string') ids.add(`${under} ${one}`)
    else within(one, under, ids)
  }
}

const missing = (from: ReadonlySet<string>, there: ReadonlySet<string>) => new Set([...from].filter((id) => !there.has(id)))
const same = (a: ReadonlySet<string>, b: ReadonlySet<string>) => a.size === b.size && [...a].every((id) => b.has(id))

/** The ids, as a change writes them, that are there and stand for something else than was meant. */
function others(lost: ReadonlySet<string>, there: ReadonlySet<string>): Set<string> {
  const found = new Set<string>()
  for (const id of lost) {
    if (!there.has(id)) continue
    const last = id.slice(id.lastIndexOf(' ') + 1)
    found.add(last)
    if (id.startsWith('object ')) found.add(INSIDE + last)
  }
  return found
}

/**
 * Whether something of a change is one of these ids, or a text of it has one as a word (a hint is
 * named by the ids it is about). A name that reads like one counts too: rather too much goes than
 * something wrong stays.
 */
function names(value: unknown, ids: ReadonlySet<string>): boolean {
  if (ids.size === 0) return false
  if (typeof value === 'string') return ids.has(value) || value.split(/[^A-Za-z0-9_-]+/).some((word) => ids.has(word))
  if (typeof value === 'number') return ids.has(String(value))
  if (Array.isArray(value)) return value.some((one) => names(one, ids))
  return typeof value === 'object' && value !== null && Object.entries(value).some(([key, one]) => names(key, ids) || names(one, ids))
}
