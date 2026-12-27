// `WorkspaceLog` of apps/web (lib/workspaceLog.ts) on the core's log (#120, `core.logs`): the same
// interface, so that the web app can take it in place of its own. What to do and when is the
// core's (src/workspace_log.rs); this carries it out: it asks the server, keeps the outbox, waits,
// and makes a `History` of what the core shows. The protocol is in docs/agents/core.md.
import type { ChangeAuthor, CommentEvent, CommentThread, History, LogEntry, LoggedEvent, View, Workspace, WorkspaceEvent } from '@drillgram/model'
import { CoreError } from './index'
import { reused } from './reused'
import type { CanvasCore, CanvasLogs, ChangeWords, CoreLogs, LogAnswer, LogInput, LogLimits, LogOutput, LogProblem, LogShown, SmallCore, Splice, WorkspaceChange } from './index'

export type { LogProblem } from './index'

/** An entry as the server gives it back, with its number in the log. */
export interface ServerEntry {
  seq: number
  entry: LogEntry
}

/** The log of one workspace on the server. A request that fails throws; `{ status }` when the server refused it. */
export interface LogServer {
  read(after: number): Promise<{ head: number; entries: ServerEntry[] }>
  append(after: number, entries: LogEntry[]): Promise<{ ok: boolean; head: number }>
  clear(): Promise<{ head: number }>
}

/** Where entries wait that the server does not have yet. */
export interface Outbox {
  load(): { after: number; entries: LogEntry[] } | undefined
  save(after: number, entries: LogEntry[]): void
}

export interface LogDeps {
  server: LogServer
  outbox: Outbox
  who?: string
  onHistory: (history: History) => void
  onProblem: (problem: LogProblem) => void
  newId: () => string
  wait: (milliseconds: number) => Promise<void>
  /** What changes and requests are held to, where a test is to do with less. */
  limits?: LogLimits
  /**
   * The server's log holds what the core cannot apply: it takes and writes nothing any more, and
   * what waits stays in the outbox. Without this, the input that met it throws.
   */
  onUnported?: (why: string) => void
  /**
   * The core broke: it is asked nothing more, nobody hears of this log again, and what waits stays
   * in the outbox. Without this, the call that met it throws.
   */
  onBroken?: (failure: CoreBroken) => void
  /** The log may go on in another core (`moveTo`): until it does, all it was given is kept for that. */
  mayMove?: boolean
}

/**
 * How a log moves while the page goes on: in stretches of `most` milliseconds by `now`, each after a
 * `pause`, which resolves when the page has nothing else to do.
 */
export interface Pace {
  pause: () => Promise<void>
  now: () => number
  most: number
}

/** A core that has the log: where in it, and how many of the inputs it was given. */
interface Place {
  logs: CoreLogs
  log: number
  had: number
  /** Hears no more whether that core breaks. */
  unheard?: () => void
}

/** The first stretch of the server's log a core is given that takes over: so many entries. */
const FIRST = 20

/** The server's log holds what the core cannot apply: it was not opened, and nothing was written. */
export class LogUnreadable extends CoreError {}

/** The core did not make a change; the log and the history are as they were. */
export class ChangeRefused extends CoreError {}

/**
 * The core broke (`cause`: a trap, or an error of its own): what it holds in memory is not to be
 * relied on after it, by no log of the page. Another one is there once the module is loaded anew.
 */
export class CoreBroken extends CoreError {
  constructor(cause: unknown) {
    super(`the core broke: ${String(cause)}`)
    this.cause = cause
  }
}

/** Lets go of a log in every core that has it. */
function letGo(places: Place[]): void {
  for (const { logs, log, unheard } of places.splice(0)) {
    unheard?.()
    try {
      logs.free(log)
    } catch {
      // A core that broke: nothing of it is used any more.
    }
  }
}

/** A log that nobody holds any more, nor its history, nor an answer on its way to it, goes in the cores too. */
const forgotten = new FinalizationRegistry<Place[]>(letGo)

/**
 * A state of a history: held once it was shown or asked for, else in the core. `words`: what the
 * change after it did, held once they were asked for.
 */
type Cell = { workspace?: Workspace; words?: ChangeWords }

/** What a change is called that the core has no words for: one that no version of the app writes. */
const UNSAID = 'Made a change'

const spliced = <T>(list: T[], splice: Splice<T> | undefined): T[] =>
  splice ? [...list.slice(0, splice.from), ...reused(list.slice(splice.from, splice.to), splice.put), ...list.slice(splice.to)] : list

/**
 * The workspace after a change of the one before; what did not change is the same object in both,
 * down to a card's place. The workspace itself is another one, though the change was none: by that
 * the web app tells a change that is in the log from one that was not taken.
 */
function changed(was: Workspace, { objects, connections, views, set, unset }: WorkspaceChange): Workspace {
  const model = objects || connections ? { ...was.model, objects: spliced(was.model.objects, objects), connections: spliced(was.model.connections, connections) } : was.model
  const now: Workspace = { ...was, model, views: spliced(was.views, views) }
  for (const [field, value] of Object.entries(set ?? {}) as [keyof Workspace, never][]) now[field] = reused(was[field], value)
  for (const field of unset ?? []) delete now[field]
  return now
}

export class WorkspaceLog {
  history!: History
  onHistory: (history: History) => void
  /**
   * The cores that have the log: the first answers. One it moved from comes after it, is given the
   * same inputs when the page is quiet, and answers again if the first breaks. The core's log is a
   * machine that does the same for the same inputs, down to the numbers of its requests: so an
   * answer still on its way is taken by whichever is first when it comes.
   */
  private places: Place[]
  /** What the log was opened with and given since (as text: nobody changes that later), while it may move. */
  private began?: Parameters<CoreLogs['open']>[0]
  /** The inputs a place may not have had yet; `past`: how many came before them. */
  private inputs: string[] = []
  private past = 0
  private keeping = false
  /** Once it has moved: how those after the first are kept up, and who hears where it is. */
  private pace?: Pace
  private there?: (log: number | undefined) => void
  private following = false
  /** The states of `history`, in order; `undefined` in one that nobody asked for yet. */
  private cells: Cell[] = []
  private shown: Workspace = { model: { objects: [], connections: [] }, views: [] }
  /** What the outbox holds: the entries the server does not have yet. */
  private pending: LogEntry[] = []
  private writing: boolean
  private looking: boolean
  private waiting: (() => void)[] = []
  private pulls: (() => void)[] = []
  private clears: { resolve: () => void; reject: (failure: unknown) => void }[] = []
  private confirmations = new Map<string, (saved: boolean) => void>()
  /** Outputs not carried out yet, and whether that is being done: a callback may give an input. */
  private left: LogOutput[] = []
  private carrying = false
  private freed = false
  private broken?: CoreBroken

  private constructor(
    core: SmallCore,
    private deps: LogDeps,
    opened: { log: number; shown: LogShown; writing: boolean; looking: boolean },
    waiting: LogEntry[],
  ) {
    this.places = [{ logs: core.logs, log: opened.log, had: 0 }]
    this.writing = opened.writing
    this.looking = opened.looking
    this.pending = waiting
    this.onHistory = deps.onHistory
    this.show(opened.shown)
  }

  /** Reads the server's log and takes up what a reload left unwritten. */
  static async open(core: SmallCore, deps: LogDeps): Promise<WorkspaceLog> {
    const { head, entries } = await deps.server.read(0)
    const waiting = deps.outbox.load()
    const start = { ...(deps.who !== undefined && { who: deps.who }), head, entries, ...(waiting && { waiting }), ...(deps.limits && { limits: deps.limits }) }
    let opened: ReturnType<CoreLogs['open']>
    try {
      opened = core.logs.open(start)
    } catch (failure) {
      throw new CoreBroken(failure)
    }
    if (!('log' in opened)) throw new LogUnreadable(`the log cannot be opened: ${opened.unported}`)
    const log = new WorkspaceLog(core, deps, opened, waiting?.entries ?? [])
    if (deps.mayMove) {
      log.began = start
      log.keeping = true
    }
    forgotten.register(log, log.places, log)
    log.carryOut(opened)
    return log
  }

  /** Lets go of the log in the core: what is still answered is not taken, and nothing may be asked of it any more. */
  free(): void {
    if (this.freed) return
    this.freed = true
    forgotten.unregister(this)
    letGo(this.places)
    this.stay()
  }

  /** The log stays where it is: nothing is kept for another core any more. */
  stay(): void {
    this.began = undefined
    this.keeping = false
    this.past += this.inputs.length
    this.inputs = []
  }

  /**
   * Has the log go on in another core, which answers from then on: a page's canvas build, so that one
   * core has the log, and draws and edits what it shows. That core is given all this one was, a stretch
   * at a time, and takes over between two inputs, so nothing is lost and nothing done twice. `true`: it
   * has the log; `false`: this log was let go of meanwhile, or does not move any more. Throws `CoreBroken`
   * where the other core does not take it: the log stays where it is. `there` hears at once where the
   * log is in the other core as it takes over, and with nothing that that core broke later: the log
   * goes on in the one it came from, by the time it hears of it.
   */
  async moveTo(core: Pick<CanvasCore, 'logs' | 'onBroken'>, pace: Pace, there: (log: number | undefined) => void): Promise<boolean> {
    const start = this.began
    if (!start || this.freed) return false
    // Once: what is kept from here on is for this core.
    this.began = undefined
    const next: Place[] = []
    try {
      const place = await this.filled(core.logs, start, pace, next)
      while (!this.freed && !this.caughtUp(place, pace)) await pace.pause()
    } catch (failure) {
      letGo(next)
      this.stay()
      throw new CoreBroken(failure)
    }
    if (this.freed) {
      letGo(next)
      return false
    }
    this.places.unshift(...next)
    this.trim()
    this.pace = pace
    this.there = there
    // Not held by the core: a log that nobody holds is let go of.
    const log = new WeakRef(this)
    this.places[0]!.unheard = core.onBroken(() => log.deref()?.leave())
    there(this.places[0]!.log)
    return true
  }

  /** The log as this one was opened, in another core, whose place is put in `next` as soon as there is one. */
  private async filled(logs: CanvasLogs, { who, head, entries, waiting, limits }: NonNullable<typeof this.began>, pace: Pace, next: Place[]): Promise<Place> {
    const opened = logs.open({ ...(who !== undefined && { who }), head: 0, entries: [], ...(limits && { limits }) })
    if (!('log' in opened)) throw new CoreError(opened.unported)
    const place: Place = { logs, log: opened.log, had: 0 }
    next.push(place)
    const all = entries as readonly ServerEntry[]
    // What came after the waiting entries were written goes with them.
    const last = waiting ? all.findIndex(({ seq }) => seq > waiting.after) : -1
    const alone = last < 0 ? all.length : last
    let size = FIRST
    for (let at = 0; ; ) {
      await pace.pause()
      if (this.freed) return place
      const to = at + size >= alone ? all.length : at + size
      const began = pace.now()
      const said = logs.fill(place.log, { head: to === all.length ? head : all[to - 1]!.seq, entries: all.slice(at, to), ...(to === all.length && waiting && { waiting }) })
      if (!('outputs' in said)) throw new CoreError(said.unported)
      if (to === all.length) return place
      at = to
      size = Math.max(1, Math.min(size * 4, Math.floor((size * pace.most) / Math.max(pace.now() - began, 0.1))))
    }
  }

  /** Gives a place the inputs it has not had, at least one and for as long as a stretch may take; whether it has had all. */
  private caughtUp(place: Place, pace?: Pace): boolean {
    const until = pace ? pace.now() + pace.most : Infinity
    while (place.had < this.past + this.inputs.length) {
      place.logs.give(place.log, JSON.parse(this.inputs[place.had - this.past]!) as LogInput)
      place.had++
      if (pace && pace.now() >= until) break
    }
    return place.had === this.past + this.inputs.length
  }

  /** Forgets the inputs every place has had. */
  private trim(): void {
    const had = Math.min(...this.places.map((place) => place.had)) - this.past
    this.inputs.splice(0, had)
    this.past += had
  }

  /** The core the log came from has the new inputs too, once the page is quiet. */
  private async follow(pace: Pace): Promise<void> {
    if (this.following) return
    this.following = true
    const [, behind] = this.places
    try {
      for (let even = !behind; !even; ) {
        await pace.pause()
        if (this.places[1] !== behind) break
        even = this.caughtUp(behind!, pace)
        this.trim()
      }
    } catch {
      // It broke: the log goes on where it is, and nobody comes after it.
      this.places.splice(1)
      this.stay()
    }
    this.following = false
  }

  /** The log goes back from the first core, which broke, to the one it came from, which is given what it lacks at once. `false`: there is none. */
  private leave(): boolean {
    const [, back] = this.places
    if (!back) return false
    try {
      this.caughtUp(back)
    } catch {
      return false
    }
    letGo(this.places.splice(0, 1))
    this.stay()
    this.there?.(undefined)
    return true
  }

  /**
   * Asks the core. One that breaks is asked nothing more: the one the log came from answers in its
   * place, or who waits for this log hears that it is over.
   */
  private asked<T>(ask: (logs: CoreLogs, log: number) => T): T {
    if (this.broken) throw this.broken
    const [here] = this.places as [Place]
    try {
      return ask(here.logs, here.log)
    } catch (failure) {
      // Told of it meanwhile (`onBroken`), it has left already.
      if (this.places[0] !== here || this.leave()) return this.asked(ask)
      const broken = (this.broken = new CoreBroken(failure))
      this.freed = true
      forgotten.unregister(this)
      this.places.splice(0)
      this.stay()
      this.left = []
      for (const told of this.confirmations.values()) told(false)
      this.confirmations.clear()
      for (const clear of this.clears.splice(0)) clear.reject(broken)
      for (const resolve of [...this.waiting.splice(0), ...this.pulls.splice(0)]) resolve()
      this.writing = this.looking = false
      this.deps.onBroken?.(broken)
      throw broken
    }
  }

  dispatch(event: WorkspaceEvent, at: string, by?: ChangeAuthor): void {
    this.give({ do: 'change', event, at, id: this.deps.newId(), ...(by !== undefined && { by }) })
  }

  dispatchSaved(event: WorkspaceEvent, at: string, by?: ChangeAuthor): Promise<boolean> {
    const id = this.deps.newId()
    return this.confirmed(id, { do: 'change', event, at, id, ...(by !== undefined && { by }), confirm: true })
  }

  comment(event: CommentEvent, at: string): void {
    this.give({ do: 'comment', event, at, id: this.deps.newId() })
  }

  goTo(position: number): void {
    this.give({ do: 'move', position, id: this.deps.newId() })
  }

  goToSaved(position: number): Promise<boolean> {
    const id = this.deps.newId()
    return this.confirmed(id, { do: 'move', position, id, confirm: true })
  }

  restore(): void {
    this.give({ do: 'restore', id: this.deps.newId() })
  }

  bring(from: Pick<History, 'base' | 'log' | 'cursor'>): void {
    const { base, log, cursor } = from
    const begins = base.model.objects.length > 0 || base.model.connections.length > 0
    const ids = Array.from({ length: log.length + (begins ? 2 : 1) }, () => this.deps.newId())
    this.give({ do: 'bring', base, log, cursor, now: new Date().toISOString(), ids })
  }

  clear(): Promise<void> {
    if (this.broken) return Promise.reject(this.broken)
    return new Promise((resolve, reject) => {
      this.clears.push({ resolve, reject })
      this.give({ do: 'clear' })
    })
  }

  pull(): Promise<void> {
    if (this.freed) return Promise.resolve()
    if (this.looking) {
      this.give({ do: 'pull' })
      return Promise.resolve()
    }
    return new Promise((resolve) => {
      this.pulls.push(resolve)
      this.give({ do: 'pull' })
    })
  }

  received(head: number, entries: ServerEntry[]): void {
    this.give({ do: 'received', head, entries })
  }

  tentative(after: number, entries: LogEntry[]): void {
    this.give({ do: 'tentative', after, entries })
  }

  /**
   * What the changes of the history did, in words, from the one at `from` up to `to`. The core is
   * asked once for each change, for those not asked for before in one go: it says a stretch along
   * the log, from the state it begins with.
   */
  words(from: number, to: number): ChangeWords[] {
    const cells = this.cells.slice(from, Math.min(to, this.history.log.length))
    const first = cells.findIndex((cell) => !cell.words)
    if (first >= 0) {
      let end = cells.length
      while (cells[end - 1]!.words) end--
      const said = this.asked((logs, log) => logs.words(log, from + first, from + end)).map((one) => ('says' in one ? one : { says: UNSAID }))
      for (const [at, words] of said.entries()) cells[first + at]!.words = words
    }
    return cells.map(({ words }) => words!)
  }

  /**
   * What a change would do if it were made now: whether it changes anything, and the view as it
   * would be, where there is one then. Nothing is made. Throws `ChangeRefused` as `dispatch` would.
   */
  tried(event: WorkspaceEvent, view: string): { changed: boolean; view?: View } {
    const answer = this.question((logs, log) => logs.tried(log, { event, view }))
    if (!answer) return { changed: false }
    refusedIn(answer)
    return { changed: answer.changed!, ...(answer.view && { view: answer.view }) }
  }

  /** What a change would be called if it were made now. */
  wouldSay(event: WorkspaceEvent): string {
    const answer = this.question((logs, log) => logs.tried(log, { event, words: true }))
    return answer ? (answer.says ?? UNSAID) : ''
  }

  /**
   * The workspace with these views opened, one after the other, as the editor shows them: made the
   * first time and brought up to date with the model. What opening leaves as it is, is the object it
   * is, the workspace too. Nothing of it is in the log. Throws `ChangeRefused` for a view the core
   * cannot open.
   */
  opened(...views: string[]): Workspace {
    const answer = this.question((logs, log) => logs.opened(log, views))
    if (answer) refusedIn(answer)
    return answer?.views ? changed(this.shown, { views: answer.views }) : this.shown
  }

  /** Asks the core what changes nothing; no answer once it is asked nothing more. */
  private question<T>(ask: (logs: CoreLogs, log: number) => T): T | undefined {
    if (this.freed) return undefined
    try {
      return this.asked(ask)
    } catch (failure) {
      if (this.deps.onBroken) return undefined
      throw failure
    }
  }

  /** The entries the server does not have yet, in order. */
  unwritten(): LogEntry[] {
    return [...this.pending]
  }

  /** Resolves when nothing waits to be written, or writing has stopped. */
  settled(): Promise<void> {
    if (!this.writing) return Promise.resolve()
    return new Promise((resolve) => this.waiting.push(resolve))
  }

  private confirmed(id: string, input: LogInput): Promise<boolean> {
    if (this.freed) return Promise.resolve(false)
    let told!: (saved: boolean) => void
    const saved = new Promise<boolean>((resolve) => (told = resolve))
    this.confirmations.set(id, told)
    try {
      this.give(input)
    } catch (refused) {
      this.confirmations.delete(id)
      throw refused
    }
    return saved
  }

  private give(input: LogInput): void {
    if (this.freed) return
    let answer: LogAnswer
    try {
      answer = this.asked((logs, log) => logs.give(log, input))
    } catch (failure) {
      if (this.deps.onBroken) return
      throw failure
    }
    this.keeps(input)
    this.carryOut(answer)
    refusedIn(answer)
  }

  /** An input the core has had: kept for the one that takes over, or that comes after. */
  private keeps(input: LogInput): void {
    const [here, behind] = this.places as [Place, Place?]
    here.had = this.past + this.inputs.length + 1
    if (!this.keeping) return void (this.past = here.had)
    this.inputs.push(JSON.stringify(input))
    if (behind) void this.follow(this.pace!)
  }

  /**
   * Carries out what the core said, in order. An input from a callback on the way has its outputs
   * carried out after those before it. What a callback throws is thrown on once all is done.
   */
  private carryOut({ outputs, writing, looking }: LogAnswer): void {
    this.writing = writing
    this.looking = looking
    this.left.push(...outputs)
    if (this.carrying) return
    this.carrying = true
    const thrown: unknown[] = []
    for (let output = this.left.shift(); output; output = this.left.shift()) {
      try {
        this.do(output)
      } catch (failure) {
        thrown.push(failure)
      }
    }
    this.carrying = false
    if (thrown.length > 0) throw thrown[0]
  }

  private do(output: LogOutput): void {
    switch (output.do) {
      case 'save':
        this.pending = [...this.pending.slice(0, output.keep), ...(output.put as LogEntry[])]
        return this.deps.outbox.save(output.after, this.pending)
      case 'show':
        this.show(output)
        return this.onHistory(this.history)
      case 'append':
        // The request's own `finally` before the answer is taken, as in the reference: the answer
        // comes as many small tasks later as there.
        return void this.ask(output.request, () => this.deps.server.append(output.after, output.entries as LogEntry[]).finally(() => {}), ({ ok, head }) => ({ do: 'appended', ok, head }))
      case 'read':
        return void this.ask(output.request, () => this.deps.server.read(output.after), ({ head, entries }) => ({ do: 'read', head, entries }))
      case 'clear': {
        const asked = this.clears.shift()!
        return void this.ask(output.request, () => this.deps.server.clear(), ({ head }) => ({ do: 'cleared', head }), asked)
      }
      case 'wait':
        return void this.deps.wait(output.milliseconds).then(() => this.give({ do: 'waited', wait: output.wait }))
      case 'tell':
        return this.deps.onProblem(output.problem)
      case 'saved':
      case 'declined': {
        const told = this.confirmations.get(output.id)
        this.confirmations.delete(output.id)
        return told?.(output.do === 'saved')
      }
      case 'settled':
        for (const resolve of this.waiting.splice(0)) resolve()
        return
      case 'pulled':
        for (const resolve of this.pulls.splice(0)) resolve()
        return
      case 'goOn': {
        const go = (turns: number): void => {
          if (turns === 0) this.give({ do: 'goOn' })
          else void Promise.resolve().then(() => go(turns - 1))
        }
        return go(output.turns)
      }
      case 'unported':
        if (!this.deps.onUnported) throw new CoreError(`the core cannot apply the server's log: ${output.why}`)
        return this.deps.onUnported(output.why)
    }
  }

  /** Asks the server and gives the core its answer, or that there was none. */
  private async ask<T>(request: number, send: () => Promise<T>, said: (answer: T) => Omit<Extract<LogInput, { request: number }>, 'request'>, asked?: { resolve: () => void; reject: (failure: unknown) => void }): Promise<void> {
    let input: LogInput
    let refused: { failure: unknown } | undefined
    try {
      input = { ...said(await send()), request } as LogInput
    } catch (failure) {
      refused = { failure }
      input = { do: 'failed', request, ...refusalOf(failure) }
    }
    this.give(input)
    if (refused) asked?.reject(refused.failure)
    else asked?.resolve()
  }

  /** Makes the history shown of the one before and what changed. */
  private show({ cursor, log, anew, comments, workspace }: LogShown): void {
    const before = this.cells
    const kept = anew ? [] : before.slice(log.drop, log.drop + log.keep + 1)
    // The change after the last state kept is another one now, or gone.
    delete kept[log.keep]?.words
    const put = Array.from({ length: log.put.length + (kept.length === 0 ? 1 : 0) }, (): Cell => ({}))
    const cells = [...kept, ...put]
    this.cells = cells
    const here = cells[cursor]!
    here.workspace ??= changed(this.shown, workspace)
    this.shown = here.workspace
    const states = new Proxy(cells as unknown as Workspace[], {
      get: (list, key) => (typeof key === 'string' && /^\d+$/.test(key) && Number(key) < cells.length ? this.stateOf(cells[Number(key)]!) : Reflect.get(list, key)),
    })
    this.history = {
      get base() {
        return states[0]!
      },
      log: [...(this.history?.log.slice(log.drop, log.drop + log.keep) ?? []), ...(log.put as LoggedEvent[])],
      cursor,
      states,
      comments: comments ? reused(this.history?.comments, comments as CommentThread[]) : this.history.comments,
    }
  }

  /** The workspace of a state: the core is asked for one that was never shown, while its log has it. */
  private stateOf(cell: Cell): Workspace {
    if (!cell.workspace) {
      const at = this.cells.indexOf(cell)
      if (at < 0) throw new CoreError('a state of an older history that nobody asked for while it was there')
      cell.workspace = { ...reused(this.shown, this.asked((logs, log) => logs.state(log, at))) }
    }
    return cell.workspace
  }
}

/** Throws what the core said against a change. */
function refusedIn({ odd, unported }: { odd?: string; unported?: string }): void {
  if (odd !== undefined) throw new ChangeRefused(`the change cannot be applied: ${odd}`)
  if (unported !== undefined) throw new ChangeRefused(`the core does not take the change yet: ${unported}`)
}

/** What the core is told of a failure: the status the server refused with, and whether a proxy's sign-in ran out. */
function refusalOf(failure: unknown): { status?: number; signInEnded?: boolean } {
  if (typeof failure !== 'object' || failure === null) return {}
  const { status, signInEnded } = failure as { status?: unknown; signInEnded?: unknown }
  return { ...(typeof status === 'number' && { status }), ...(signInEnded === true && { signInEnded }) }
}
