import { emptyWorkspace, startHistory } from '@drillgram/model'
import type { ChangeAuthor, CommentEvent, History, LogEntry, WorkspaceEvent } from '@drillgram/model'
// The model's functions of the log, compared with the core's where it runs beside them (#111).
import { changeEntry, commentEntry, moveEntry, replay, restoreEntry } from './coreBeside'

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
}

/**
 * The entry with the server's word on who wrote a change: its name for the writer counts, not
 * what the entry says of itself. Without that word, the entry as it is.
 */
export function vouched({ seq, name, entry }: SentEntry): ServerEntry {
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
 * - `signInEnded`: a proxy in front that signs people in sent the request to its sign-in, which
 *   ran out (J138); it is tried again, and what is not written waits for a page load to sign in.
 * - `conflict`: somebody else changed the workspace first; the editor shows theirs, and the
 *   changes of this browser that were not written are gone.
 * - `signedOut`: the session is over; what is not written waits for the next sign-in.
 * - `readOnly`: this user may not change the workspace; the change was taken back.
 * - `gone`: the workspace is not there any more.
 */
export type Problem = 'offline' | 'signInEnded' | 'online' | 'conflict' | 'signedOut' | 'readOnly' | 'gone'

export interface LogDeps {
  server: LogServer
  outbox: Outbox
  /** With a server, the name of the signed-in user: their changes say so at once (#87). */
  who?: string
  onHistory: (history: History) => void
  onProblem: (problem: Problem) => void
  /** An id for a new entry, one of a kind. */
  newId: () => string
  /** Waits before a request is tried again. */
  wait: (milliseconds: number) => Promise<void>
}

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
  /** Who waits for the changes of others shown here to be settled by the server. */
  private whenTheirsSettled: (() => void)[] = []

  private constructor(
    private deps: LogDeps,
    head: number,
    history: History,
  ) {
    this.head = head
    this.history = history
    this.base = history
    this.onHistory = deps.onHistory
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
    this.took(changeEntry(this.history, event, at, this.deps.newId(), by, this.deps.who))
  }

  /** Makes a change and reports whether its specific entry reached storage. */
  dispatchSaved(event: WorkspaceEvent, at: string, by?: ChangeAuthor): Promise<boolean> {
    return this.takeConfirmed(changeEntry(this.history, event, at, this.deps.newId(), by, this.deps.who))
  }

  /** Says something about a diagram (J17): shown at once, then written; no step to undo. */
  comment(event: CommentEvent, at: string): void {
    this.took(commentEntry(this.history, event, at, this.deps.newId()))
  }

  /** Goes to the workspace as it was after `position` changes. */
  goTo(position: number): void {
    const { history, entry } = moveEntry(this.history, position, this.deps.newId())
    // A walk along the timeline: only where it ends is worth writing. A place that is on its
    // way to the server gets there all the same. A tool waiting for its own acknowledgement
    // must also get there.
    const last = this.pending.at(-1)
    if (entry && last?.type === 'wentTo' && !this.confirmations.has(last.id)) this.pending.pop()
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
   * change with the time it was made at, and the place the editor was at.
   */
  bring(from: History): void {
    const { model } = from.base
    if (model.objects.length > 0 || model.connections.length > 0) {
      this.dispatch({ type: 'workspaceBrought', workspace: from.base }, from.log[0]?.at ?? new Date().toISOString())
    }
    for (const logged of from.log) this.dispatch(logged.event, logged.at, logged.by)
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

  /** Deletes the workspace's log on the server: an empty workspace, nothing to undo. */
  async clear(): Promise<void> {
    this.declinePending()
    this.pending = []
    this.keep()
    const { head } = await this.deps.server.clear()
    // What was on its way when the log was cleared is refused or gone with it.
    this.declinePending()
    this.pending = []
    this.theirs = []
    for (const settled of this.whenTheirsSettled.splice(0)) settled()
    this.head = head
    this.keep()
    this.history = startHistory(emptyWorkspace())
    this.base = this.history
    this.onHistory(this.history)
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
    try {
      do {
        this.pullAgain = false
        if (this.busy || this.stopped || this.pending.length > 0) break
        const { head, entries } = await this.deps.server.read(this.head)
        // A change was made while the server was asked: it is on its way after the old entry.
        if (this.busy || this.pending.length > 0 || head <= this.head) continue
        this.head = head
        this.keep()
        this.base = replay(entries.map((kept) => kept.entry), this.base)
        this.show()
      } while (this.pullAgain)
    } catch {
      // Not answered: the next word of the server brings it, or the next change of this browser.
    } finally {
      this.pulling = false
    }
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
    let failures = 0
    while (this.pending.length > 0 && !this.stopped) {
      // Changes of others shown already, that this browser's own were made after: written once
      // the server has them, so that these go after them at the first go (J134).
      if (this.theirs.length > 0) {
        await Promise.race([new Promise<void>((resolve) => this.whenTheirsSettled.push(resolve)), this.deps.wait(THEIRS_WAIT)])
        // The server's word is late: the log is read, so that what it holds already of them is
        // taken, and this browser's own go after it without a refusal.
        if (this.theirs.length > 0) await this.lookAhead()
      }
      const batch = this.pending.slice(0, MAX_BATCH)
      try {
        this.sending = true
        const answer = await this.deps.server.append(this.head, batch).finally(() => (this.sending = false))
        if (failures > 0) this.deps.onProblem('online')
        failures = 0
        if (answer.ok) this.wrote(batch, answer.head)
        else await this.catchUp()
      } catch (failure) {
        const status = statusOf(failure)
        if (status === 401) this.stop('signedOut')
        else if (status === 404) this.stop('gone')
        else if (status === 403) await this.takeBack()
        else {
          // The server did not answer, or not as a server that is well: once more, later.
          if (failures++ === 0) this.deps.onProblem(signInEnded(failure) ? 'signInEnded' : 'offline')
          await this.deps.wait(Math.min(1000 * 2 ** (failures - 1), 15_000))
        }
      }
    }
    this.busy = false
    for (const resolve of this.waiting.splice(0)) resolve()
    // What the server said it kept meanwhile, beyond what came back to this browser.
    if (this.behind > this.head) void this.pull()
  }

  /** The entries of a request are in the server's log; `clear` may have emptied the list meanwhile. */
  private wrote(batch: LogEntry[], head: number): void {
    const written = new Set(batch.map((entry) => entry.id))
    this.pending = this.pending.filter((entry) => !written.has(entry.id))
    this.head = Math.max(this.head, head)
    this.keep()
    this.base = replay(batch, this.base)
    // Changes of others shown before these: the server has the last word on them now.
    if (this.theirs.length > 0) this.show()
    if (this.confirmations.size === 0) return
    for (const { id } of batch) {
      if (id === undefined) continue
      this.confirmations.get(id)?.(true)
      this.confirmations.delete(id)
    }
  }

  /** Reads what the log holds beyond this browser's head; takes it when it is all of what this browser shows or wrote. */
  private async lookAhead(): Promise<void> {
    try {
      const { head, entries } = await this.deps.server.read(this.head)
      if (head <= this.head) return
      const mine = new Set(this.pending.map((entry) => entry.id))
      const shown = new Set(this.theirs.flatMap((batch) => batch.entries.map((entry) => entry.id)))
      if (entries.every((kept) => mine.has(kept.entry.id) || shown.has(kept.entry.id))) this.wrote(entries.map((kept) => kept.entry), head)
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
    const { head, entries } = await this.deps.server.read(this.head)
    const mine = new Set(this.pending.map((entry) => entry.id))
    const shown = new Set(this.theirs.flatMap((batch) => batch.entries.map((entry) => entry.id)))
    if (entries.every((kept) => mine.has(kept.entry.id) || shown.has(kept.entry.id))) {
      this.wrote(entries.map((kept) => kept.entry), head)
      this.head = head
      this.keep()
      return
    }
    // Somebody else was first: theirs is the workspace now.
    await this.reload()
    this.deps.onProblem('conflict')
  }

  private async takeBack(): Promise<void> {
    await this.reload()
    this.deps.onProblem('readOnly')
  }

  /** The workspace as the server has it; what was not written is dropped. */
  private async reload(): Promise<void> {
    const { head, entries } = await this.deps.server.read(0)
    this.declinePending()
    this.pending = []
    this.head = head
    this.keep()
    this.base = replay(entries.map((kept) => kept.entry))
    this.show()
  }

  private declinePending(): void {
    for (const confirm of this.confirmations.values()) confirm(false)
    this.confirmations.clear()
  }

  private stop(problem: Problem): void {
    this.stopped = true
    this.declinePending()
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
