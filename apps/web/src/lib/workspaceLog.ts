import { changeEntry, changeWords, commentEntry, describeEvent, emptyWorkspace, moveEntry, replay, restoreEntry, startHistory } from '@drillgram/model'
import type { ChangeAuthor, ChangeWords, CommentEvent, History, LogEntry, Workspace, WorkspaceEvent } from '@drillgram/model'
import { LOG_LIMITS, weightOf } from './largeChange'
import type { LogLimits } from './largeChange'
import { openedOn, triedOn } from './tried'
import type { Brought } from './localWorkspace'
import type { OnCanvas } from './onCanvas'
import type { Tried } from './tried'
import { withoutChange } from './withoutChange'

/** An entry as the server gives it back, with its number in the log. */
export interface ServerEntry {
  seq: number
  entry: LogEntry
}

/**
 * An entry as the server sends it: with a server, also the name of the user who wrote it (#87);
 * empty when that user is gone. The browser's database and a folder name nobody.
 */
export interface SentEntry extends ServerEntry {
  name?: string
  /** It came from the git file the workspace is kept in as well (J199): nobody's here. */
  git?: boolean
}

/** Who made a change that came from git, in the history: no account's name, as the server's database takes none with this sign. */
export const FROM_GIT = '\u0000git'

/**
 * The entry with the server's word on who wrote a change: its name for the writer counts, not
 * what the entry says of itself. Without that word, the entry as it is.
 */
export function vouched({ seq, name, git, entry }: SentEntry): ServerEntry {
  if (git === true && entry.type === 'change') return { seq, entry: { ...entry, who: FROM_GIT } }
  if (name === undefined || entry.type !== 'change') return { seq, entry }
  const named: Extract<LogEntry, { type: 'change' }> = { ...entry }
  if (name) named.who = name
  else delete named.who
  return { seq, entry: named }
}

/** The log of one workspace on the server. A request that fails throws; `{ status }` when the server refused it. */
export interface LogServer {
  /** The entries after the one numbered `after`, and the number of the newest. */
  read(after: number): Promise<{ head: number; entries: ServerEntry[] }>
  /** Appends after the entry numbered `after`; not ok when the log has newer entries. */
  append(after: number, entries: LogEntry[]): Promise<{ ok: boolean; head: number }>
  /** Deletes every entry; the log goes on after an entry that says so. */
  clear(): Promise<{ head: number }>
}

/** Where entries wait that the server does not have yet: somewhere a reload finds them. */
export interface Outbox {
  load(): { after: number; entries: LogEntry[] } | undefined
  /** `after`: the newest entry of the server these come after. No entries: nothing waits. */
  save(after: number, entries: LogEntry[]): void
}

/**
 * What the editor has to tell its user about the log:
 * - `offline`: the server does not answer; it is tried again. `online`: it answers again.
 *   Said once, and anew when it becomes `signInEnded`, or that becomes this.
 * - `signInEnded`: a proxy in front that signs people in sent the request to its sign-in, which
 *   ran out (J138); it is tried again, and what is not written waits for a page load to sign in.
 * - `conflict`: somebody else changed the workspace first; the editor shows theirs, and the
 *   changes of this browser that were not written are gone.
 * - `signedOut`: the session is over; what is not written waits for the next sign-in.
 * - `readOnly`: this user may not change the workspace; the change was taken back.
 * - `gone`: the workspace is not there any more.
 * - `tooLarge`: a change weighs more than one may (largeChange.ts, J197); it was not made.
 * - `takenBack`: the server, or a proxy in front, does not take a change for its size: it was taken
 *   back, and what the user did after it stays. `takenBackWithMore`: some of that needed it, and went too.
 */
export type LogProblem = 'offline' | 'signInEnded' | 'online' | 'conflict' | 'signedOut' | 'readOnly' | 'gone' | 'tooLarge' | 'takenBack' | 'takenBackWithMore'
/**
 * Where the log is the core's (coreLog.ts), also:
 * - `refused`: the core did not make a change of this browser; all is as it was before it.
 * - `unreadable`: somebody else wrote what this version of the app cannot read; `broken`: the core
 *   broke. The log takes and writes nothing any more; what is not written waits for a page load.
 */
export type Problem = LogProblem | 'refused' | 'unreadable' | 'broken'

export interface LogDeps<Told = LogProblem> {
  server: LogServer
  outbox: Outbox
  /** With a server, the name of the signed-in user: their changes say so at once (#87). */
  who?: string
  onHistory: (history: History) => void
  onProblem: (problem: Told) => void
  /** An id for a new entry, one of a kind. */
  newId: () => string
  /** Waits before a request is tried again. */
  wait: (milliseconds: number) => Promise<void>
  /** What changes and requests are held to, where a test is to do with less. */
  limits?: LogLimits
}

/** An open log, as the editor's store uses it (useWorkspaceStore.ts): this file's, or the core's (coreLog.ts). */
export type OpenLog = Pick<
  WorkspaceLog,
  'dispatch' | 'dispatchSaved' | 'comment' | 'goTo' | 'goToSaved' | 'restore' | 'bring' | 'clear' | 'pull' | 'received' | 'tentative' | 'words' | 'tried' | 'wouldSay' | 'opened' | 'unwritten'
> & { readonly history: History; readonly canvas?: OnCanvas }

/** The server takes this many entries in one request. */
const MAX_BATCH = 500
/**
 * How long a change of this browser waits for the server's word on changes of others that it
 * shows already, and that it was made after (J134): the server passes on what it kept within
 * moments. Past this, it is written all the same; a 409 then says what happened.
 */
const THEIRS_WAIT = 1500

/**
 * The change log of the open workspace: the server's is the truth, and the editor works on a
 * history made from it. A change shows at once and is then written to the server, in order,
 * one request at a time. What is not written yet waits in the outbox, so a reload loses nothing.
 */
export class WorkspaceLog {
  history: History
  onHistory: (history: History) => void
  /** The number of the newest entry the server is known to have. */
  private head: number
  /** Entries the server does not have yet, in order. */
  private pending: LogEntry[] = []
  private busy = false
  /** No more writing: the session is over or the workspace is gone. */
  private stopped = false
  private waiting: (() => void)[] = []
  private confirmations = new Map<string, (saved: boolean) => void>()
  /** Looking what somebody else wrote; told to look again meanwhile. */
  private pulling = false
  private pullAgain = false
  /** The server's log as far as this browser knows it: `history` without what is not written yet. */
  private base: History
  /**
   * Changes of other browsers that came from them directly (J134), each batch with the entry
   * it was written after: shown at once, after the server's log and before this browser's own,
   * until the server's log is past that entry (then it holds them, or it did not keep them).
   */
  private theirs: { after: number; entries: LogEntry[] }[] = []
  /** The server said it has entries up to this one, while a change of this browser was on its way. */
  private behind = 0
  /** A request to append is on its way. */
  private sending = false
  /** What was sent last: the log may hold it, though the answer got lost. */
  private sent = new Set<LogEntry>()
  /** Requests that failed one after the other: the user was told, and is told when one is answered. */
  private failures = 0
  /** What the user was told keeps this from writing, until a request is answered. */
  private kept?: 'offline' | 'signInEnded'
  /** Requests to clear the log on their way, and who waits for an answer to one. */
  private clears = 0
  private whenCleared: (() => void)[] = []
  /** Who waits for the changes of others shown here to be settled by the server. */
  private whenTheirsSettled: (() => void)[] = []
  private limits: LogLimits
  /** The most that is sent in one request: less once a request was refused for its size. */
  private room: number

  private constructor(
    private deps: LogDeps,
    head: number,
    history: History,
  ) {
    this.head = head
    this.history = history
    this.base = history
    this.onHistory = deps.onHistory
    this.limits = deps.limits ?? LOG_LIMITS
    this.room = this.limits.largest
  }

  /** Reads the server's log and takes up what a reload left unwritten. */
  static async open(deps: LogDeps): Promise<WorkspaceLog> {
    const { head, entries } = await deps.server.read(0)
    const log = new WorkspaceLog(deps, head, replay(entries.map((kept) => kept.entry)))
    const left = deps.outbox.load()
    if (left) {
      const mine = new Set(left.entries.map((entry) => entry.id))
      const since = entries.filter((kept) => kept.seq > left.after)
      if (since.some((kept) => !mine.has(kept.entry.id))) {
        // Somebody else went on from where these entries began: they do not fit any more.
        deps.outbox.save(head, [])
        deps.onProblem('conflict')
      } else {
        const arrived = new Set(since.map((kept) => kept.entry.id))
        log.pending = left.entries.filter((entry) => !arrived.has(entry.id))
        log.history = replay(log.pending, log.history)
        log.keep()
        void log.flush()
      }
    }
    return log
  }

  /** Makes a change: shown at once, then written. */
  dispatch(event: WorkspaceEvent, at: string, by?: ChangeAuthor): void {
    this.took(this.held(event, changeEntry(this.history, event, at, this.deps.newId(), by, this.deps.who)))
  }

  /** Makes a change and reports whether its specific entry reached storage. */
  dispatchSaved(event: WorkspaceEvent, at: string, by?: ChangeAuthor): Promise<boolean> {
    return this.takeConfirmed(this.held(event, changeEntry(this.history, event, at, this.deps.newId(), by, this.deps.who)))
  }

  /** The change, unless it weighs more than one may: then the user is told, and nothing is made. */
  private held(event: WorkspaceEvent, change: { history: History; entry?: LogEntry }): { history: History; entry?: LogEntry } {
    if (!change.entry || weightOf(event) <= this.limits.largest) return change
    this.deps.onProblem('tooLarge')
    return { history: this.history }
  }

  /** Says something about a diagram (J17): shown at once, then written; no step to undo. */
  comment(event: CommentEvent, at: string): void {
    this.took(commentEntry(this.history, event, at, this.deps.newId()))
  }

  /** Goes to the workspace as it was after `position` changes. */
  goTo(position: number): void {
    const { history, entry } = moveEntry(this.history, position, this.deps.newId())
    // A walk along the timeline: only where it ends is worth writing. A place that was sent to
    // the server may be in the log: forgotten here, it would be taken for somebody else's. A tool
    // waiting for its own acknowledgement must also get there.
    const last = this.pending.at(-1)
    if (entry && last?.type === 'wentTo' && !this.sent.has(last) && !this.confirmations.has(last.id)) this.pending.pop()
    this.took({ history, entry })
  }

  /** Restores the version the editor is at (J149): the changes after it are dropped, for good. */
  restore(): void {
    this.took(restoreEntry(this.history, this.deps.newId()))
  }

  goToSaved(position: number): Promise<boolean> {
    return this.takeConfirmed(moveEntry(this.history, position, this.deps.newId()))
  }

  private takeConfirmed(change: { history: History; entry?: LogEntry }): Promise<boolean> {
    const id = change.entry?.id
    if (this.stopped || id === undefined) return Promise.resolve(false)
    return new Promise((resolve) => {
      this.confirmations.set(id, resolve)
      this.took(change)
    })
  }

  /**
   * Brings a history from elsewhere into this workspace, which is empty: where it began, every
   * change with the time it was made at, and the place the editor was at. What is there already is
   * not held to what a change made now may weigh.
   */
  bring(from: Brought): void {
    const make = (event: WorkspaceEvent, at: string, by?: ChangeAuthor) => this.took(changeEntry(this.history, event, at, this.deps.newId(), by, this.deps.who))
    const { model } = from.base
    if (model.objects.length > 0 || model.connections.length > 0) {
      make({ type: 'workspaceBrought', workspace: from.base }, from.log[0]?.at ?? new Date().toISOString())
    }
    for (const logged of from.log) make(logged.event, logged.at, logged.by)
    this.goTo(this.history.log.length - (from.log.length - from.cursor))
  }

  private took({ history, entry }: { history: History; entry?: LogEntry }): void {
    if (!entry) return
    this.history = history
    this.pending.push(entry)
    this.keep()
    this.onHistory(history)
    void this.flush()
  }

  /**
   * Deletes the workspace's log on the server: an empty workspace, nothing to undo. What waits by
   * now goes with it, once the server did it; what is made while it is asked is written after it.
   */
  async clear(): Promise<void> {
    // By their ids: a place in the timeline can be counted anew meanwhile (`takeBack`).
    const before = new Set(this.pending.map((entry) => entry.id))
    this.clears++
    try {
      const { head } = await this.deps.server.clear()
      // Else the room said so first, and this browser has the cleared log and what followed.
      if (head > this.head) {
        this.head = head
        this.base = startHistory(emptyWorkspace())
      }
      this.confirm(this.pending.filter((entry) => before.has(entry.id)), false)
      this.pending = this.pending.filter((entry) => !before.has(entry.id))
      this.keep()
      this.show()
    } finally {
      this.clears--
      for (const answered of this.whenCleared.splice(0)) answered()
    }
  }

  /**
   * Somebody else wrote to the log, and the server said so (a shared session, collab/): takes
   * what is new, at once and without a word. With a change of this browser on its way nothing
   * is taken: the answer to that change says what happened, as ever between two writers.
   */
  async pull(): Promise<void> {
    if (this.pulling) {
      this.pullAgain = true
      return
    }
    this.pulling = true
    do {
      this.pullAgain = false
      if (this.busy || this.stopped || this.pending.length > 0) break
      const after = this.head
      try {
        const { head, entries } = await this.deps.server.read(after)
        // A change was made while the server was asked: it is on its way after the old entry.
        if (this.busy || this.pending.length > 0) continue
        // What came of a change or a clear meanwhile is newer than this: asked again, from there.
        if (this.head !== after) this.pullAgain = true
        else if (head > after) {
          this.head = head
          this.keep()
          this.base = replay(entries.map((kept) => kept.entry), this.base)
          this.show()
        }
      } catch {
        // Not answered: the next word of the server brings it (one that came meanwhile, at once),
        // or the next change of this browser.
      }
    } while (this.pullAgain)
    this.pulling = false
  }

  /**
   * What the log kept, as the server passed it on to everybody who has the workspace open
   * (J134). Taken at once when it follows what this browser has; else read, once nothing of
   * this browser's is on its way (the answer to that says what happened).
   */
  received(head: number, entries: ServerEntry[]): void {
    if (this.stopped || head <= this.head) return
    const follows = entries.length > 0 && entries[0]!.seq === this.head + 1 && entries.at(-1)!.seq === head
    // With changes of this browser waiting, only what it shows already: its own were made after that.
    const shown = new Set(this.theirs.flatMap((batch) => batch.entries.map((entry) => entry.id)))
    const seen = this.pending.length === 0 || entries.every((kept) => shown.has(kept.entry.id))
    if (follows && !this.sending && !this.pulling && seen) {
      this.head = head
      this.keep()
      this.base = replay(entries.map((kept) => kept.entry), this.base)
      this.show()
      return
    }
    this.behind = Math.max(this.behind, head)
    void this.pull()
  }

  /**
   * Changes another browser wrote after the entry numbered `after`, which came from it
   * directly (J134): shown at once. The server's log has the last word: once it is past that
   * entry, it holds them or it did not keep them, and the workspace is shown as it has it.
   */
  tentative(after: number, entries: LogEntry[]): void {
    if (this.stopped || after < this.head || entries.length === 0) return
    // The same changes sent again, after the log moved on: the later word counts.
    const ids = new Set(entries.map((entry) => entry.id))
    this.theirs = [...this.theirs.filter((batch) => !batch.entries.some((entry) => ids.has(entry.id))), { after, entries }]
    this.show()
  }

  /** The history the editor shows: the server's log, then what others said directly, then this browser's own. */
  private show(): void {
    this.theirs = this.theirs.filter((batch) => batch.after >= this.head)
    if (this.theirs.length === 0) for (const settled of this.whenTheirsSettled.splice(0)) settled()
    this.history =
      this.theirs.length === 0 && this.pending.length === 0
        ? this.base
        : replay(this.pending, replay(this.theirs.flatMap((batch) => batch.entries), this.base))
    this.onHistory(this.history)
  }

  /** What the changes of the history did, in words, from the one at `from` up to `to`. */
  words(from: number, to: number): ChangeWords[] {
    return changeWords(this.history, from, to)
  }

  /** What a change would do if it were made now, seen on a view: nothing is made. */
  tried(event: WorkspaceEvent, view: string): Tried {
    return triedOn(this.history.states[this.history.cursor]!, event, view)
  }

  /** What a change would be called if it were made now. */
  wouldSay(event: WorkspaceEvent): string {
    return describeEvent(this.history.states[this.history.cursor]!, event)
  }

  /** The workspace with these views opened, one after the other: no change of it. */
  opened(...views: string[]): Workspace {
    return openedOn(this.history.states[this.history.cursor]!, views)
  }

  /** The entries the server does not have yet, in order: shown already, on their way or waiting (J64). */
  unwritten(): LogEntry[] {
    return [...this.pending]
  }

  /** Resolves when nothing waits to be written, or writing has stopped. */
  settled(): Promise<void> {
    if (!this.busy) return Promise.resolve()
    return new Promise((resolve) => this.waiting.push(resolve))
  }

  private keep(): void {
    this.deps.outbox.save(this.head, this.pending)
  }

  private async flush(): Promise<void> {
    if (this.busy || this.stopped) return
    this.busy = true
    while (this.pending.length > 0 && !this.stopped) {
      // Written now, the clear on its way could take it.
      if (this.clears > 0) {
        await new Promise<void>((resolve) => this.whenCleared.push(resolve))
        continue
      }
      // Changes of others shown already, that this browser's own were made after: written once
      // the server has them, so that these go after them at the first go (J134).
      if (this.theirs.length > 0) {
        await Promise.race([new Promise<void>((resolve) => this.whenTheirsSettled.push(resolve)), this.deps.wait(THEIRS_WAIT)])
        // The server's word is late: the log is read, so that what it holds already of them is
        // taken, and this browser's own go after it without a refusal.
        if (this.theirs.length > 0) await this.lookAhead()
        if (this.pending.length === 0 || this.clears > 0) continue
      }
      const batch = this.batch()
      const after = this.head
      this.sent = new Set(batch)
      let answered = false
      try {
        this.sending = true
        const answer = await this.deps.server.append(after, batch).finally(() => (this.sending = false))
        answered = true
        this.answered()
        // Else the log was cleared meanwhile, and this with it.
        if (this.head === after) {
          if (answer.ok) this.wrote(batch, answer.head)
          else await this.catchUp()
        }
      } catch (failure) {
        if (this.head === after) await this.met(failure, answered ? undefined : batch)
      }
    }
    if (!this.stopped) this.answered()
    this.busy = false
    for (const resolve of this.waiting.splice(0)) resolve()
    // What the server said it kept meanwhile, beyond what came back to this browser.
    if (this.behind > this.head) void this.pull()
  }

  /** The longest beginning of what waits that goes into one request: at least one entry, however heavy. */
  private batch(): LogEntry[] {
    let count = 0
    for (let weight = 0; count < Math.min(this.pending.length, MAX_BATCH); count++) {
      weight += weightOf(this.pending[count])
      if (count > 0 && weight > this.room) break
    }
    return this.pending.slice(0, count)
  }

  /** The server answered. */
  private answered(): void {
    if (this.failures > 0) this.deps.onProblem('online')
    this.failures = 0
    this.kept = undefined
  }

  /** A request of the writing failed; `batch`: what it sent, none for a read. */
  private async met(failure: unknown, batch?: LogEntry[]): Promise<void> {
    if (batch && statusOf(failure) === 413) {
      const weight = weightOf(batch)
      if (weight >= this.limits.least) {
        this.answered()
        // Less at once then. It ends: an entry alone is that entry's refusal.
        if (batch.length > 1) this.room = Math.floor(weight / 2)
        else this.deps.onProblem(await this.takeBack(batch[0]!))
        return
      }
      // Nobody means to refuse so little: a server that is not well.
    }
    if (statusOf(failure) === 403) {
      try {
        if (await this.reload()) this.deps.onProblem('readOnly')
        return
      } catch (another) {
        // The change is taken back once the log can be read: the next try is refused again.
        failure = another
      }
    }
    const status = statusOf(failure)
    if (status === 401) return this.stop('signedOut')
    if (status === 404) return this.stop('gone')
    // The server did not answer, or not as a server that is well: once more, later.
    this.failures++
    const kept = signInEnded(failure) ? 'signInEnded' : 'offline'
    if (this.kept !== kept) this.deps.onProblem(kept)
    this.kept = kept
    await this.deps.wait(Math.min(1000 * 2 ** (this.failures - 1), 15_000))
  }

  /**
   * The server does not take a change for its size: it goes, and what the user did after it stays
   * where it does not need it. The user is to be told a turn after it is shown, as in `reload`.
   */
  private async takeBack(refused: LogEntry): Promise<LogProblem> {
    const before = this.theirs.length === 0 ? this.base : replay(this.theirs.flatMap((batch) => batch.entries), this.base)
    const { entries, more } = withoutChange(before, refused, this.pending.slice(1))
    const stay = new Set(entries.map((entry) => entry.id))
    this.confirm(this.pending.filter((entry) => !stay.has(entry.id)), false)
    this.pending = entries
    this.keep()
    this.show()
    return more ? 'takenBackWithMore' : 'takenBack'
  }

  /** The entries are in the server's log, right after what this browser has of it. */
  private wrote(batch: LogEntry[], head: number): void {
    const written = new Set(batch.map((entry) => entry.id))
    this.pending = this.pending.filter((entry) => !written.has(entry.id))
    this.head = head
    this.keep()
    this.base = replay(batch, this.base)
    // Changes of others shown before these: the server has the last word on them now.
    if (this.theirs.length > 0) this.show()
    this.confirm(batch, true)
  }

  /**
   * Whether the answer to a read counts no more, that was asked as the log refused a change, when
   * this browser knew the log up to `known`: it has learned what is newer since (its clear was
   * answered, the room's word taken), or is about to (a clear is on its way). The writing goes on
   * from there.
   */
  private late(known: number): boolean {
    return this.head !== known || this.clears > 0
  }

  /** Whether these are all entries this browser wrote, or shows already as others said them directly (J134). */
  private knows(entries: ServerEntry[]): boolean {
    const known = new Set([...this.pending, ...this.theirs.flatMap((batch) => batch.entries)].map((entry) => entry.id))
    return entries.every((kept) => known.has(kept.entry.id))
  }

  /** Reads what the log holds beyond this browser's head; takes it when it is all of what this browser shows or wrote. */
  private async lookAhead(): Promise<void> {
    const known = this.head
    try {
      const { head, entries } = await this.deps.server.read(known)
      if (head > known && this.knows(entries)) this.wrote(entries.map((kept) => kept.entry), head)
    } catch {
      // Not answered: the append says how things are.
    }
  }

  /**
   * The log has entries this browser has not seen. Its own, from a request whose answer got
   * lost, or changes of others it shows already (they came directly, J134)? Then on: its own
   * changes were made after those, and go after them.
   */
  private async catchUp(): Promise<void> {
    const known = this.head
    const { head, entries } = await this.deps.server.read(known)
    if (this.late(known)) return
    if (this.knows(entries)) return this.wrote(entries.map((kept) => kept.entry), head)
    // Somebody else was first: theirs is the workspace now.
    if (await this.reload()) this.deps.onProblem('conflict')
  }

  /**
   * The workspace as the server has it; what was not written is dropped. Then the user is to be
   * told why, a turn after it is shown: the page closes such cards when the workspace changes.
   */
  private async reload(): Promise<boolean> {
    const known = this.head
    const { head, entries } = await this.deps.server.read(0)
    if (this.late(known)) return false
    this.confirm(this.pending, false)
    this.pending = []
    this.head = head
    this.keep()
    this.base = replay(entries.map((kept) => kept.entry))
    this.show()
    this.answered()
    return true
  }

  /** Tells who waits to hear of these entries: they are in the log, or never will be. */
  private confirm(entries: Iterable<LogEntry>, saved: boolean): void {
    if (this.confirmations.size === 0) return
    for (const { id } of entries) {
      if (id === undefined) continue
      this.confirmations.get(id)?.(saved)
      this.confirmations.delete(id)
    }
  }

  private stop(problem: LogProblem): void {
    this.stopped = true
    this.confirm(this.pending, false)
    this.deps.onProblem(problem)
  }
}

/** The sign-in of a proxy in front ran out (`SignInEnded` of lib/api.ts). */
function signInEnded(failure: unknown): boolean {
  return typeof failure === 'object' && failure !== null && (failure as { signInEnded?: unknown }).signInEnded === true
}

function statusOf(failure: unknown): number | undefined {
  const status = typeof failure === 'object' && failure !== null ? (failure as { status?: unknown }).status : undefined
  return typeof status === 'number' ? status : undefined
}
