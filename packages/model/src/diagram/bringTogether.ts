import { applyEvent } from './events'
import type { WorkspaceEvent } from './events'
import { MAX_LOG, record, startHistory } from './history'
import type { History } from './history'
import { replay } from './log'
import type { LogEntry } from './log'
import { Missing, Overwriting, keyOfThing, misfitOf } from './together/effect'
import type { EffectMisfit, EffectReason } from './together/effect'
import { canonical, cutFrom, factsOf, keyOf as thingKey, originsAfter, thingOf, withoutWho } from './together/facts'
import type { Origins, Shot, Thing } from './together/facts'
import { idIn, isKnownChange, isKnownComment, placedBy, renamed } from './together/ids'
import type { Lost } from './together/ids'
import { landed, withoutPlaces } from './together/places'
import type { Moved } from './together/places'
import { emptyWorkspace } from './workspace'
import type { Point, Workspace } from './workspace'

export type { Thing, ThingKind } from './together/facts'

// Two logs of one workspace that went apart, a server's and a file's or a device's, brought together.
// A pure function of the two: no git, no network, no words for people (the answer carries data).
//
// The rule. What the two have alike from the beginning is shared. Where one side alone went on, its
// log is the answer. Where both did, the answer is the first side's log as it is, and after it what
// only the second has, in its order. An entry of the second *fits* if it does the same to the
// workspace there as it did on its own side. A card it put where the first has another one since goes
// to the free place nearest, and that is told.
//
// One that does not fit is left out, and so is what needs it: the rest comes in without them. Each is
// told, with the reason and both values, and nothing is ever left out silently. In its place the log
// says so (`leftOut`), so that it never comes back: not from its own side, nor from a third that has
// it, nor when what was in its way is gone. The caller keeps the second log as it was beside the
// workspace, where what was left out is looked up.
//
// Two workspaces they stay where there is no rest that says anything: nothing in common, started
// over, an entry that says two things or cannot be read.

export type MisfitReason =
  | EffectReason
  /** The two logs have no first entry in common: they are not one workspace's. */
  | 'noSharedStart'
  /** One side deleted everything, and the other changed since they were synced last (or nobody said what was synced). */
  | 'startedOver'
  /** An entry both have says two different things. */
  | 'otherContent'
  /** This version cannot read an entry. */
  | 'unreadable'
  /** Undo or a restored version reaches back past what the second side did itself. */
  | 'undoesShared'
  /** It does again what was undone, which the first side's changes put out of reach. */
  | 'redoesDropped'

export interface Misfit {
  reason: MisfitReason
  /** The id of the entry that does not fit; none where the whole does not, or for an entry without one. */
  entry?: string
  /** What it is, as its event's `type`, or the entry's. */
  change?: string
  /** What it is about, as a person knows it. */
  thing?: Thing
  /** Which of its fields, as the workspace names it; of a card `place`, `size` or `stuckOn`; `order` for its place in a list. */
  field?: string
  /** What the first side has there, and what the second says. */
  first?: unknown
  second?: unknown
}

/** An entry of the second side that is not in the log of both. */
export interface LeftOut extends Misfit {
  entry: string
  /** The entry it needs, which was left out too: now, or when these were brought together before. */
  needs?: string
  /** Nobody misses it: its own side had undone it since, or it had changed nothing there. */
  noEffect?: true
}

/** Something both sides changed: the second side's counts. The first side's stays in the log. */
export interface Overwritten {
  /** The entry of the second side that says it. */
  entry?: string
  thing: Thing
  field: string
  /** The two values; one that is absent is an empty field, or a card taken off. */
  first?: unknown
  second?: unknown
}

/** A card the second side put where the first has another one since: it is at the free place nearest. */
export interface Landed {
  /** The entry of the second side that put it there; in `entries` it says the new place. */
  entry?: string
  thing: Thing
  /** Where its own side put it, and where it is. */
  wanted: Point
  place: Point
}

export interface Together {
  fits: true
  /**
   * The log both sides have from now on; the first side's is the beginning of it, but where the
   * second alone went on or started over. Where an entry was left out, a `leftOut` stands for it.
   */
  entries: LogEntry[]
  /** Which side lacks something of the other's, or has what was left out, and is to be written. Both `false`: write nothing, whatever the order the two have it in. */
  write: { first: boolean; second: boolean }
  /**
   * Only where each has every entry of the other: whether the two workspaces are the same. `false`:
   * their order made two of them. The caller says so and still writes nothing.
   */
  same?: boolean
  /** The side whose "Start over" was taken: its log replaces the other's, which does not go on from there. */
  startedOver?: 'first' | 'second'
  /** What did not fit, in the second side's order; what was left out before is not told again. */
  leftOut: LeftOut[]
  overwritten: Overwritten[]
  /** The cards that are near the place the second side put them at, as it was taken. */
  landed: Landed[]
  /** The changes the first side undid and can no longer redo, as the second changed something after. */
  redoGone: string[]
}

export interface Apart {
  fits: false
  misfit: Misfit
}

const isObject = (value: unknown): value is Record<string, unknown> => typeof value === 'object' && value !== null && !Array.isArray(value)

/** An entry known again: by its id, or by what it says where it has none (`cleared`). */
const keyOf = (entry: LogEntry): string => (typeof entry.id === 'string' ? `id ${entry.id}` : canonical(withoutWho(entry)))
const sameEntry = (a: LogEntry, b: LogEntry): boolean => a === b || canonical(withoutWho(a)) === canonical(withoutWho(b))

/**
 * Brings two logs of one workspace together.
 *
 * What the caller hands in:
 * - `first`: the log that stays as it is and goes on. A server gives its own, which only grows, and
 *   writes the answer as the file; a device gives the one that came from outside, and takes the
 *   answer in place of its own. The same two logs are the same answer, whoever asks and whenever;
 *   the other way round they are another one, as the first's order counts and the second's entries
 *   are left out. So a file has one server at most.
 * - `second`: the other log, whole.
 * - `synced`: the log as both sides had it when they were synced last. Needed for "Start over"
 *   alone, and always to be given where it is known: a log that was started over begins anew, and
 *   without this it cannot be told from one that is only older. Without it a `cleared` on one side is
 *   two workspaces, or, where the workspace had been started over before, not seen at all.
 *
 * What the caller does with the answer: `write` says which side lacks something. Writing by it alone
 * never loops: a party writes a file only when it has an entry the file lacks, so with N parties and
 * no new changes there are at most N writes, all in the first round, and after the second round
 * nothing changes any more. With `startedOver` the other side's log is cleared and written anew, not
 * appended to. Where something was left out, and where the two stay two, the caller keeps the second
 * whole, as a workspace of its own.
 */
export function bringTogether(first: readonly LogEntry[], second: readonly LogEntry[], synced?: readonly LogEntry[]): Together | Apart {
  const [has, hasToo] = [new Set(first.map(keyOf)), new Set(second.map(keyOf))]
  const over = synced && startOver(first, second, has, hasToo, synced)
  if (over) return over

  let shared = 0
  while (shared < first.length && shared < second.length && sameEntry(first[shared]!, second[shared]!)) shared++
  const alone = (entries: readonly LogEntry[], write: Together['write']): Together => ({ fits: true, entries: [...entries], write, ...(!write.first && !write.second && { same: true }), leftOut: [], overwritten: [], landed: [], redoGone: [] })
  if (shared === second.length) return alone(first, { first: false, second: first.length > shared })
  /** What was left out before: it does not come in again. */
  const gone = new Set(first.flatMap((entry) => (entry?.type === 'leftOut' && typeof entry.entry === 'string' ? [`id ${entry.entry}`] : [])))
  if (shared === first.length && !second.slice(shared).some((entry) => gone.has(keyOf(entry)))) return alone([...first, ...second.slice(shared)], { first: true, second: false })
  const cleared = [...first.slice(shared), ...second.slice(shared)].find((entry) => entry?.type === 'cleared')
  if (cleared) return apart('startedOver', second[shared]!)
  if (shared === 0) return apart('noSharedStart')

  const own = new Side()
  for (const entry of first.slice(0, shared)) if (!own.play(entry)) return apart('unreadable', entry)
  let joint = own.copy()
  const theirs = new Overwriting()
  const start = joint.shot
  /** The first side's own entries: the workspace each was made in, and what was applied after it. */
  const played = new Map<string, { entry: LogEntry; before: Shot; applied: ReadonlySet<string> }>()
  for (const entry of first.slice(shared)) {
    const before = joint.shot
    if (!joint.play(entry)) return apart('unreadable', entry)
    played.set(keyOf(entry), { entry, before, applied: entry.type === 'wentTo' || entry.type === 'restored' ? joint.applied() : NONE })
    theirs.played(before, joint.shot, hasToo.has(keyOf(entry)))
  }
  theirs.settle(start)
  const end = joint.shot

  const added: LogEntry[] = []
  const leftOut: LeftOut[] = []
  const missing = new Missing()
  /** The entries of the second side that are not in the log of both, those left out before too. */
  const without = new Set<string>()
  /** Leaves an entry out, which its own side made in the workspace `before`; `joint` is as if it had never been. */
  const leave = (entry: LogEntry, before: Shot, { about, ...misfit }: Why): Apart | undefined => {
    const id = entry.id
    // Without an id nothing can say that it was left out.
    if (typeof id !== 'string') return { fits: false, misfit: { ...named(entry), ...misfit } }
    const needs = about === undefined ? undefined : missing.needed(misfit.reason, about)
    without.add(keyOf(entry))
    joint.forget(keyOf(entry))
    missing.left(before, own.shot, id)
    if (gone.has(keyOf(entry))) return undefined
    leftOut.push({ ...named(entry), entry: id, ...misfit, ...(needs !== undefined && { needs }) })
    added.push({ id: `left ${id}`, type: 'leftOut', entry: id })
    return undefined
  }
  const redoGone: string[] = []
  /** The cards that went elsewhere, by view and box as their origins: by which entry, and where they were to be. */
  const elsewhere = new Map<string, { view: string; object: string; entry: LogEntry; wanted: Point }>()
  /** Steps back and forth in a row count for what they come to: undo and redo again is nothing. */
  let run: { own: ReadonlySet<string>; joint: ReadonlySet<string>; held?: { entry: LogEntry; applied: ReadonlySet<string> }; wrong?: { entry: LogEntry; reason: MisfitReason } } | undefined
  /** What was wrong with the steps before this entry, now that they are over. */
  const ended = (): Apart | undefined => {
    const over = run
    run = undefined
    // Those from the first wrong one on went nowhere in `joint`: a mark in the place of each.
    if (over?.wrong) {
      const { entry: from, reason } = over.wrong
      for (const step of cutFrom(added, from.id)) {
        const wrong = step.type === 'leftOut' ? void added.push(step) : leave(step, own.shot, { reason })
        if (wrong) return wrong
      }
    }
    if (over?.held && !steppedAlike(over.own, own.applied(), over.held.applied, without)) return apart('otherContent', over.held.entry)
    return undefined
  }
  for (const entry of second.slice(shared)) {
    const key = keyOf(entry)
    const there = played.get(key)
    if (has.has(key) && !there) return apart('otherContent', entry)
    if (entry.type === 'leftOut') {
      if (!own.play(entry)) return apart('unreadable', entry)
      if (there && !sameEntry(entry, there.entry)) return apart('otherContent', entry)
      if (!there) added.push(entry)
      continue
    }
    const moves = entry.type === 'wentTo' || entry.type === 'restored'
    // A row ends with another entry, and where what the first has of it already ends.
    if (!moves || (run?.held && !there)) {
      const wrong = ended()
      if (wrong) return wrong
    }
    const before = own.shot
    if (moves) run ??= { own: own.applied(), joint: joint.applied() }
    const cut = own.play(entry)
    if (!cut) return apart('unreadable', entry)

    if (there) {
      if (entry.type !== there.entry.type || (!moves && !heldAlike(entry, before, there))) return apart('otherContent', entry)
      if (run) run.held = { entry, applied: there.applied }
      continue
    }
    if (gone.has(key)) {
      const wrong = ended() ?? leave(entry, before, { reason: 'otherEffect' })
      if (wrong) return wrong
      continue
    }
    let now: LogEntry
    const lost: Lost[] = []
    const moved: Moved[] = []
    if (moves) {
      const target = joint.placeOf(run!, own.applied())
      if (typeof target === 'number') run!.wrong = undefined
      else if (entry.type === 'restored') {
        const reason = run!.wrong?.reason ?? target
        const wrong = ended() ?? leave(entry, before, { reason })
        if (wrong) return wrong
        continue
      } else run!.wrong ??= { entry, reason: target }
      now = { ...entry, position: typeof target === 'number' ? target : joint.cursor }
    } else if (entry.type === 'change') now = { ...entry, event: renamedChange(entry.event, { before, after: own.shot, there: joint.shot }, lost, moved) }
    else if (entry.type === 'comment') now = { ...entry, event: renamed(entry.event, before, joint.shot, lost) }
    else return apart('startedOver', entry)

    const jointBefore = joint.shot
    const back = moves ? joint : joint.copy()
    const dropped = joint.play(now)
    const gives = placed(entry, own.shot)
    const elsewhereHere: [string, { view: string; object: string; entry: LogEntry; wanted: Point }][] = []
    for (const { view, object, wanted } of moved) {
      const [on, box] = [own.shot.origins.get(thingKey('view', view)), own.shot.origins.get(thingKey('object', object))]
      if (on === undefined || box === undefined) continue
      gives.delete(box)
      elsewhereHere.push([`${on}\n\n${box}`, { view: on, object: box, entry, wanted }])
    }
    const misfit: Why | undefined = !dropped
      ? { reason: 'otherEffect', ...(lost[0] && { about: keyOfThing(lost[0].origin) }) }
      : moves ? undefined : misfitOf({ before, after: own.shot }, { before: jointBefore, after: joint.shot }, { lost, placed: gives, theirs })
    if (!dropped || misfit) {
      joint = back
      const wrong = leave(entry, before, misfit!)
      if (wrong) return wrong
      continue
    }
    added.push(now)
    for (const one of dropped) if (!cut.includes(one) && one.startsWith('id ')) redoGone.push(one.slice(3))
    theirs.wrote(jointBefore, joint.shot, named(entry).entry)
    for (const [key, one] of elsewhereHere) elsewhere.set(key, one)
  }
  const wrong = ended()
  if (wrong) return wrong

  const lacks = without.size > 0 || first.some((entry) => !hasToo.has(keyOf(entry)))
  const inEffect = own.applied()
  const changes = new Set(second.flatMap((entry) => (entry.type === 'change' ? [entry.id] : [])))
  const idle = ({ entry }: LeftOut) => changes.has(entry) && !inEffect.has(`id ${entry}`) && !own.isOld(`id ${entry}`)
  return {
    fits: true,
    entries: [...first, ...added],
    write: { first: added.length > 0, second: lacks },
    ...(added.length === 0 && !lacks && { same: alike(own.shot, joint.shot) }),
    leftOut: leftOut.map((one) => (idle(one) ? { ...one, noEffect: true } : one)),
    overwritten: theirs.told(end, joint.shot),
    landed: [...elsewhere.values()].flatMap((one) => landing(one, own.shot, joint.shot)),
    redoGone,
  }
}

/** The boxes an entry gives a place itself, by origin. */
const placed = (entry: LogEntry, { origins }: Shot): Set<string> => new Set(entry.type === 'change' ? placedBy(entry.event).flatMap((id) => origins.get(thingKey('object', id)) ?? []) : [])

/** What is to be told of a card that went elsewhere: nothing where its own side did not leave it at that place, or it is there after all. */
function landing({ view, object, entry, wanted }: { view: string; object: string; entry: LogEntry; wanted: Point }, own: Shot, joint: Shot): Landed[] {
  const at = (shot: Shot) => {
    const [on, box] = [idIn(shot, 'view', view), idIn(shot, 'object', object)]
    const place = on === undefined || box === undefined ? undefined : shot.ws.views.find((v) => v.id === on)?.positions[box]
    return place && { place, thing: thingOf({ about: { kind: 'object', id: box!, within: '' }, view: on! }, shot) }
  }
  const [mine, now] = [at(own), at(joint)]
  const same = (a: Point, b: Point) => a.x === b.x && a.y === b.y
  if (!mine || !now || !same(mine.place, wanted) || same(now.place, wanted)) return []
  return [{ ...(typeof entry.id === 'string' && { entry: entry.id }), thing: now.thing, wanted, place: { x: now.place.x, y: now.place.y } }]
}

/** Why an entry is left out; `about`: the fact that differs, where it is one. */
type Why = Omit<EffectMisfit, 'reason' | 'about'> & { reason: MisfitReason; about?: string }

const NONE: ReadonlySet<string> = new Set()
const named = (entry: LogEntry): Pick<Misfit, 'entry' | 'change'> => ({
  ...(typeof entry?.id === 'string' && { entry: entry.id }),
  ...((entry?.type === 'change' || entry?.type === 'comment') && isObject(entry.event) && typeof entry.event.type === 'string' && { change: entry.event.type }),
})
const apart = (reason: MisfitReason, entry?: LogEntry): Apart => ({ fits: false, misfit: { reason, ...(entry && named(entry)) } })

/** One side started over since the two were synced: taken where the other is as it was then. */
function startOver(first: readonly LogEntry[], second: readonly LogEntry[], has: ReadonlySet<string>, hasToo: ReadonlySet<string>, synced: readonly LogEntry[]): Together | Apart | undefined {
  const knew = synced.map(keyOf)
  const anew = (entries: readonly LogEntry[], keys: ReadonlySet<string>) => entries.some((entry) => entry?.type === 'cleared') && knew.some((key) => !keys.has(key))
  // Each entry as it was, too: one that says something else since under the same id would be gone without a word.
  const was = new Map(synced.map((entry, i) => [knew[i]!, entry]))
  const unchanged = (entries: readonly LogEntry[], keys: ReadonlySet<string>) => keys.size === was.size && entries.every((entry) => was.has(keyOf(entry)) && sameEntry(entry, was.get(keyOf(entry))!))
  const [one, other] = [anew(first, has), anew(second, hasToo)]
  if (one && unchanged(second, hasToo)) return { fits: true, entries: [...first], write: { first: false, second: true }, startedOver: 'first', leftOut: [], overwritten: [], landed: [], redoGone: [] }
  if (other && unchanged(first, has)) return { fits: true, entries: [...second], write: { first: true, second: false }, startedOver: 'second', leftOut: [], overwritten: [], landed: [], redoGone: [] }
  // Both on the same log that was started over: as any two.
  const together = first.length > 0 && second.length > 0 && sameEntry(first[0]!, second[0]!) && one && other
  return (one || other) && !together ? apart('startedOver', second[0]) : undefined
}

/** Whether a change or a comment both have says the same on both sides, each with the ids of its own workspace. */
function heldAlike(entry: LogEntry, before: Shot, there: { entry: LogEntry; before: Shot }): boolean {
  if (entry.type === 'change') {
    if (there.entry.type !== 'change') return false
    const now = renamedChange(entry.event, { before, there: there.before }, [])
    return sameEntry({ ...entry, event: withoutPlaces(now) }, { ...there.entry, event: withoutPlaces(there.entry.event) })
  }
  return entry.type === 'comment' && sameEntry({ ...entry, event: renamed(entry.event, before, there.before, []) }, there.entry)
}

/**
 * A change with its ids said as those of another workspace (`there`), and its places as the free ones
 * there where its own side did it (`after`; `moved` is told of those). Of several in one, each may
 * name what those before it made.
 */
function renamedChange(event: WorkspaceEvent, { before, after, there }: { before: Shot; after?: Shot; there: Shot }, lost: Lost[], moved: Moved[] = [], maker = ''): WorkspaceEvent {
  if (event.type !== 'changesApplied') {
    const now = renamed(event, before, there, lost)
    return after ? landed(event, now, before.ws, after.ws, there.ws, moved) : now
  }
  let [own, other] = [before, there]
  const events = event.events.map((one, i) => {
    const made = `${maker}${i}.`
    const done = changed(own, one, made)
    const now = renamedChange(one, { before: own, ...(after && { after: done }), there: other }, lost, moved, made)
    ;[own, other] = [done, changed(other, now, made)]
    return now
  })
  return { ...event, events }
}

/** A workspace after one change of several; as it was where that cannot be applied. */
function changed(shot: Shot, event: WorkspaceEvent, maker: string): Shot {
  try {
    const ws = applyEvent(shot.ws, event)
    return ws === shot.ws ? shot : { ...shot, ws, origins: originsAfter(shot.origins, ws, shot.threads, `within ${maker}`) }
  } catch {
    return shot
  }
}

/** Whether steps back and forth both have come to the same: their places are each log's own, what they undid and did again is what counts, but for those that are not there (`without`). */
const steppedAlike = (from: ReadonlySet<string>, to: ReadonlySet<string>, there: ReadonlySet<string>, without: ReadonlySet<string>): boolean =>
  [...from].every((key) => to.has(key) || !there.has(key)) && [...to].every((key) => from.has(key) || there.has(key) || without.has(key))

/** Whether two workspaces say the same, their steps, messages and lifelines in the same order. */
function alike(a: Shot, b: Shot): boolean {
  const [one, other] = [factsOf(a), factsOf(b)]
  if (one.all.size !== other.all.size) return false
  for (const [key, { value }] of one.all) if (other.all.get(key)?.value !== value) return false
  for (const [list, order] of one.orders) if (/^(steps|fragments|lifelines)\n/.test(list) && order.join('\n\n') !== other.orders.get(list)?.join('\n\n')) return false
  return true
}

/** Changes that put another workspace in place of the one there is: nothing in it is what was there. */
const replaces = (event: unknown): boolean =>
  isObject(event) && (event.type === 'exampleLoaded' || event.type === 'checkpointLoaded' || event.type === 'workspaceBrought' || (event.type === 'changesApplied' && Array.isArray(event.events) && event.events.some(replaces)))

/** One side as its log is played: its history, which entries each of its changes comes from, and what made what. */
class Side {
  private history: History = startHistory(emptyWorkspace())
  /** The entries of each change of the history: a line and the label typed right after are one. */
  private steps: { keys: readonly string[]; maker: string }[] = []
  /** The origins in each state of the history. */
  private origins: Origins[] = [originsAfter(new Map(), this.history.states[0]!, [], '')]
  /** The origins of the threads: no undo reaches them. */
  private threads: Origins = new Map()
  /** The changes that did nothing or are not here, and those older than the log keeps. */
  private readonly idle = new Set<string>()
  private readonly old = new Set<string>()
  private seen: { ws: Workspace; threads: History['comments']; origins: Origins; known: Origins; shot: Shot } | undefined

  copy(): Side {
    const other = new Side()
    other.history = this.history
    other.steps = [...this.steps]
    other.origins = [...this.origins]
    other.threads = this.threads
    for (const key of this.idle) other.idle.add(key)
    for (const key of this.old) other.old.add(key)
    other.seen = this.seen
    return other
  }

  get cursor(): number {
    return this.history.cursor
  }

  /** An entry that is not here: steps back and forth pass over it. */
  forget(key: string): void {
    this.idle.add(key)
  }

  /** Whether a change is older than the log keeps. */
  isOld(key: string): boolean {
    return this.old.has(key)
  }

  /** What it is now. The same one while nothing changes. */
  get shot(): Shot {
    const ws = this.history.states[this.cursor]!
    const { comments: threads } = this.history
    const origins = this.origins[this.cursor]!
    const seen = this.seen
    if (seen && seen.ws === ws && seen.threads === threads && seen.origins === origins && seen.known === this.threads) return seen.shot
    const shot: Shot = { ws, threads, origins: this.threads.size === 0 ? origins : new Map([...origins, ...this.threads]) }
    this.seen = { ws, threads, origins, known: this.threads, shot }
    return shot
  }

  /** The entries whose changes are applied, but for those older than the log keeps. */
  applied(): Set<string> {
    return new Set(this.steps.slice(0, this.cursor).flatMap(({ keys }) => keys))
  }

  /** Plays an entry, and gives the entries whose undone changes it dropped; nothing for one this version cannot read. */
  play(entry: LogEntry): string[] | undefined {
    if (!isObject(entry)) return undefined
    const key = keyOf(entry)
    const before = this.history
    switch (entry.type) {
      case 'cleared':
        this.history = startHistory(emptyWorkspace())
        this.steps = []
        this.origins = [originsAfter(new Map(), this.history.states[0]!, [], '')]
        this.threads = new Map()
        return []
      case 'leftOut':
        return typeof entry.entry === 'string' ? [] : undefined
      case 'wentTo':
      case 'restored':
        if (typeof entry.position !== 'number') return undefined
        this.history = replay([entry], before)
        return this.keep(this.history.log.length)
      case 'comment':
        if (typeof entry.at !== 'string' || !isKnownComment(entry.event)) return undefined
        this.history = replay([entry], before)
        if (this.history !== before) this.threads = originsAfter(this.threads, { model: { objects: [], connections: [] }, views: [] }, this.history.comments, key)
        return []
      case 'change': {
        if (typeof entry.at !== 'string' || !isKnownChange(entry.event)) return undefined
        try {
          this.history = record(before, entry.event, entry.at, entry.by === 'agent' ? 'agent' : undefined)
        } catch {
          // A log that is played passes over it (`replay`). Here nobody knows what it was to do.
          return undefined
        }
        if (this.history === before) {
          this.idle.add(key)
          return []
        }
        // The label typed right after a line was drawn is one change with it (`record`).
        const last = this.steps[before.cursor - 1]
        const joined = entry.event.type === 'connectionLabelled' && this.history.log.at(-1)!.event.type === 'connected'
        const kept = joined ? before.cursor - 1 : before.cursor
        const step = joined ? { keys: [...last!.keys, key], maker: last!.maker } : { keys: [key], maker: key }
        const dropped = this.keep(before.cursor)
        this.keep(kept)
        const from = replaces(entry.event) ? new Map<string, string>() : this.origins[kept]!
        this.steps.push(step)
        this.origins.push(originsAfter(from, this.history.states[this.cursor]!, [], step.maker))
        if (this.steps.length > MAX_LOG) {
          for (const gone of this.steps.shift()!.keys) this.old.add(gone)
          this.origins.shift()
        }
        return dropped
      }
      default:
        return undefined
    }
  }

  /** Keeps so many changes, and gives the entries of those dropped. */
  private keep(count: number): string[] {
    const dropped = this.steps.slice(count).flatMap(({ keys }) => keys)
    this.steps.length = count
    this.origins.length = count + 1
    return dropped
  }

  /**
   * Where a run of steps back and forth ends here: after the changes applied when it began (`joint`),
   * without those it undid on its own side (from `own` to `now`) and with those it did again. Said by
   * its reason where no place in this log is that.
   */
  placeOf({ own, joint }: { own: ReadonlySet<string>; joint: ReadonlySet<string> }, now: ReadonlySet<string>): number | 'undoesShared' | 'redoesDropped' {
    const undone = new Set([...own].filter((key) => !now.has(key)))
    const redone = [...now].filter((key) => !own.has(key))
    const here = new Set(this.steps.flatMap(({ keys }) => keys))
    if (redone.some((key) => !here.has(key) && !this.idle.has(key) && !this.old.has(key))) return 'redoesDropped'
    if ([...undone].some((key) => this.old.has(key))) return 'undoesShared'
    const wanted = (key: string) => redone.includes(key) || (joint.has(key) && !undone.has(key))
    let place = 0
    while (place < this.steps.length && this.steps[place]!.keys.every(wanted)) place++
    return this.steps.slice(place).some(({ keys }) => keys.some(wanted)) ? 'undoesShared' : place
  }
}
