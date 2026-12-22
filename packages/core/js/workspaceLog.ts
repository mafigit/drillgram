// `WorkspaceLog` of apps/web (lib/workspaceLog.ts) on the core's log (#120, `core.logs`): the same
// interface, so that the web app can take it in place of its own. What to do and when is the
// core's (src/workspace_log.rs); this carries it out: it asks the server, keeps the outbox, waits,
// and makes a `History` of what the core shows. The protocol is in docs/agents/core.md.
import type { ChangeAuthor, CommentEvent, CommentThread, History, LogEntry, LoggedEvent, Workspace, WorkspaceEvent } from '@drillgram/model'
import { CoreError } from './index'
import { reused } from './reused'
import type { ChangeWords, CoreLogs, LogAnswer, LogInput, LogOutput, LogProblem, LogShown, SmallCore, Splice, WorkspaceChange } from './index'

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
  /**
   * The server's log holds what the core cannot apply: it takes and writes nothing any more, and
   * what waits stays in the outbox. Without this, the input that met it throws.
   */
  onUnported?: (why: string) => void
}

/**
 * A state of a history: held once it was shown or asked for, else in the core. `words`: what the
 * change after it did, held once they were asked for.
 */
type Cell = { workspace?: Workspace; words?: ChangeWords }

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
  private logs: CoreLogs
  private log: number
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

  private constructor(
    core: SmallCore,
    private deps: LogDeps,
    opened: { log: number; shown: LogShown; writing: boolean; looking: boolean },
    waiting: LogEntry[],
  ) {
    this.logs = core.logs
    this.log = opened.log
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
    const opened = core.logs.open({ ...(deps.who !== undefined && { who: deps.who }), head, entries, ...(waiting && { waiting }) })
    if (!('log' in opened)) throw new CoreError(`the log cannot be opened: ${opened.unported}`)
    const log = new WorkspaceLog(core, deps, opened, waiting?.entries ?? [])
    log.carryOut(opened)
    return log
  }

  /** Lets go of the log in the core: what is still answered is not taken, and nothing may be asked of it any more. */
  free(): void {
    this.freed = true
    this.logs.free(this.log)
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

  bring(from: History): void {
    const { base, log, cursor } = from
    const begins = base.model.objects.length > 0 || base.model.connections.length > 0
    const ids = Array.from({ length: log.length + (begins ? 2 : 1) }, () => this.deps.newId())
    this.give({ do: 'bring', base, log, cursor, now: new Date().toISOString(), ids })
  }

  clear(): Promise<void> {
    return new Promise((resolve, reject) => {
      this.clears.push({ resolve, reject })
      this.give({ do: 'clear' })
    })
  }

  pull(): Promise<void> {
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
      // An entry that no version of the app writes has none in the core.
      const said = this.logs.words(this.log, from + first, from + end).map((one) => ('says' in one ? one : { says: 'Made a change' }))
      for (const [at, words] of said.entries()) cells[first + at]!.words = words
    }
    return cells.map(({ words }) => words!)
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
    const answer = this.logs.give(this.log, input)
    this.carryOut(answer)
    if (answer.odd !== undefined) throw new CoreError(`the change cannot be applied: ${answer.odd}`)
    if (answer.unported !== undefined) throw new CoreError(`the core does not take the change yet: ${answer.unported}`)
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
      cell.workspace = { ...reused(this.shown, this.logs.state(this.log, at)) }
    }
    return cell.workspace
  }
}

/** What the core is told of a failure: the status the server refused with, and whether a proxy's sign-in ran out. */
function refusalOf(failure: unknown): { status?: number; signInEnded?: boolean } {
  if (typeof failure !== 'object' || failure === null) return {}
  const { status, signInEnded } = failure as { status?: unknown; signInEnded?: unknown }
  return { ...(typeof status === 'number' && { status }), ...(signInEnded === true && { signInEnded }) }
}
