// A world for the client of a workspace's log (#120): a server, one to three writers with an
// outbox each, and the room that passes on what is said between them, all in memory and none of
// it moving by itself. Nothing is answered, no wait is over and no word arrives until a step says
// so, and a step says it by numbers alone. So two worlds, one of the reference's `WorkspaceLog`
// and one of the core's, go through the same steps, and all each writer does is written down in
// the order it does it (`told`).
import type { ChangeAuthor, CommentEvent, History, LogEntry, WorkspaceEvent } from '@drillgram/model'
import { canonical } from '../canonical'
import type { LogDeps, LogProblem, ServerEntry } from '../workspaceLog'

/** What the world uses of a log: the interface both have. */
export interface AnyLog {
  history: History
  onHistory: (history: History) => void
  dispatch(event: WorkspaceEvent, at: string, by?: ChangeAuthor): void
  dispatchSaved(event: WorkspaceEvent, at: string, by?: ChangeAuthor): Promise<boolean>
  comment(event: CommentEvent, at: string): void
  goTo(position: number): void
  goToSaved(position: number): Promise<boolean>
  restore(): void
  bring(from: History): void
  clear(): Promise<void>
  pull(): Promise<void>
  received(head: number, entries: ServerEntry[]): void
  tentative(after: number, entries: LogEntry[]): void
  unwritten(): LogEntry[]
  settled(): Promise<void>
}
export type Open = (deps: LogDeps) => Promise<AnyLog>

/** mulberry32: a seeded stream of numbers in [0, 1). */
export function seeded(seed: number): () => number {
  let a = seed >>> 0
  return () => {
    a = (a + 0x6d2b79f5) >>> 0
    let t = a
    t = Math.imul(t ^ (t >>> 15), t | 1)
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61)
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

/** Everything that waited to run has run: every small task (microtask) there was, and those they made. */
export const drained = () => new Promise<void>((resolve) => setImmediate(resolve))

const copy = <T>(value: T): T => JSON.parse(JSON.stringify(value)) as T

export interface Request {
  writer: Writer
  kind: 'append' | 'read' | 'clear'
  after: number
  entries: LogEntry[]
  /** What the server said, once the request reached it. */
  answer?: unknown
  refused?: unknown
  reached: boolean
  /** Answered, one way or the other. */
  over: boolean
  /** A read that belongs to the writing of the writer's own. */
  part?: Part
  /** The answer to a clear came while this append was on its way. */
  overtaken: boolean
  resolve(answer: unknown): void
  reject(failure: unknown): void
}
interface Wait {
  writer: Writer
  milliseconds: number
  over: boolean
  end(): void
}
/** After an append that was refused: what the log holds, then the whole log; or that at once, after a 403. */
type Part = 'catchUp' | 'reload' | 'takeBack'
/** Something on its way to a writer: what another browser said directly, or what the log kept, as the server passes it on. */
type Word = { tentative: true; after: number; entries: LogEntry[] } | { tentative: false; head: number; entries: ServerEntry[] }

/** What became of an entry a user made, as far as anybody told. */
export interface Made {
  id: string
  type: LogEntry['type']
  writer: number
  /** How often the writer had cleared the workspace by then, and how often that was answered. */
  clears: number
  answered: number
}

/**
 * What the reference does wrong, and the core as it does (docs/agents/core.md): seen here by what
 * the server and the writer did, not by what came of it. A page it happened to is right again
 * once it is loaded again.
 */
export type Fault =
  | 'the read after a 403 failed'
  | 'an append was answered after the clear'
  | 'a clear failed'
  | 'an answer was older than what the page had'
  | 'a pull was answered with what the page had written since'
  | 'told directly, never kept'

export interface Writer {
  index: number
  /** Which page of this writer it is: a reload makes the next. */
  page: number
  log?: AnyLog
  opening: boolean
  outbox: string | undefined
  words: Word[]
  /** A word of what the log kept went by it, or a read failed: only a later word tells it. */
  missed: boolean
  faults: Set<Fault>
  clears: number
  answered: number
  /** The newest entry of the log its page knew of. */
  known: number
  /** The entry the last change told directly was written after. */
  told: number
  /** A clear was answered in this task. */
  answeredNow: boolean
  /** What its next read is part of, by the answer it had last. */
  next?: Part
  /** Inputs to make a few small tasks after the next thing of a kind is told. */
  armed: { on: 'saved' | 'shown' | 'problem'; hops: number; roll: number }[]
  ids: number
}

/** One thing that happens in a step; `r`: numbers in [0, 1) that say to whom, which and what. */
export interface Move {
  do: MoveKind
  r: readonly number[]
}
export type MoveKind =
  | 'change' | 'saved' | 'comment' | 'goTo' | 'goToSaved' | 'restore' | 'clear' | 'pull' | 'bring' | 'settled' | 'refused'
  | 'arrive' | 'answer' | 'fail' | 'down' | 'lose' | 'waited'
  | 'word' | 'lostWord' | 'bareWord' | 'oldWord' | 'stranger' | 'reload' | 'arm'
/** What happens in one task: all of it before any small task runs. */
export type Step = readonly Move[]

const offline = () => new TypeError('Failed to fetch')
const FAILURES: readonly (() => unknown)[] = [
  offline,
  offline,
  offline,
  () => ({ status: 500 }),
  () => ({ status: 502 }),
  () => ({ status: 409 }),
  () => ({ signInEnded: true }),
  () => ({ signInEnded: true }),
  () => ({ status: 403 }),
  () => ({ status: 403 }),
  () => ({ status: 401 }),
  () => ({ status: 404 }),
]
const NAMES = ['Shop', 'Bank', 'Mail', 'Café', 'Order Service', ' ', '😀 Desk']

export class World {
  entries: ServerEntry[] = []
  head = 0
  requests: Request[] = []
  waits: Wait[] = []
  writers: Writer[] = []
  /** Everything told since `told` was last taken, in order, all writers. */
  private lines: string[] = []
  /** How often each kind of thing was told, and each problem. */
  counts: Record<string, number> = {}
  /** Every entry a user made that was shown, and every problem told, with the page it was told on. */
  made: Made[] = []
  problems: { writer: number; page: number; problem: LogProblem }[] = []
  /** How often each known fault came up. */
  faults: Partial<Record<Fault, number>> = {}
  /** Ids that were in the log when it was cleared. */
  cleared = new Set<string>()
  private clock = 0
  /** To look at once the task is over: in it the order of the answers is not the order they are taken in. */
  private checks: (() => void)[] = []

  constructor(
    private open: Open,
    writers: number,
  ) {
    for (let index = 0; index < writers; index++) {
      const writer: Writer = { index, page: 0, opening: false, outbox: undefined, words: [], missed: false, faults: new Set(), clears: 0, answered: 0, known: 0, told: -1, answeredNow: false, armed: [], ids: 0 }
      this.writers.push(writer)
      this.start(writer)
    }
  }

  /** What was told since this was last asked. */
  told(): string[] {
    return this.lines.splice(0)
  }

  tell(writer: Writer, what: string, more = ''): void {
    this.lines.push(`writer ${writer.index}: ${what}${more === '' ? '' : ` ${more}`}`)
    this.counts[what] = (this.counts[what] ?? 0) + 1
  }

  openRequests(): Request[] {
    return this.requests.filter((request) => !request.over)
  }
  openWaits(): Wait[] {
    return this.waits.filter((wait) => !wait.over)
  }

  // A page of a writer: it opens the log with the outbox of the page before.

  private start(writer: Writer): void {
    writer.page++
    const page = writer.page
    writer.log = undefined
    writer.opening = true
    writer.words = []
    writer.missed = false
    writer.faults = new Set()
    writer.next = undefined
    writer.known = 0
    writer.told = -1
    writer.armed = []
    // A page that is gone runs no further, though its promises here do.
    const alive = () => writer.page === page
    const ask = <T>(kind: Request['kind'], after: number, entries: LogEntry[]) =>
      new Promise<T>((resolve, reject) => {
        if (!alive()) return
        const request: Request = {
          writer,
          kind,
          after,
          entries,
          reached: false,
          over: false,
          // A pull may come between a catchUp and the next append; it reads after an entry.
          ...(kind === 'read' && (writer.next !== 'reload' || after === 0) && { part: writer.next }),
          overtaken: false,
          resolve: (answer) => {
            if (!alive()) return
            this.answered(request, answer as { ok?: boolean; head: number; entries?: ServerEntry[] })
            resolve(answer as T)
          },
          reject: (failure) => {
            if (!alive()) return
            this.failed(request, failure)
            reject(failure)
          },
        }
        if (kind !== 'clear') writer.next = undefined
        this.requests.push(request)
      })
    const deps: LogDeps = {
      server: {
        read: (after) => {
          if (alive()) this.tell(writer, 'read', `after ${after}`)
          return ask('read', after, [])
        },
        append: (after, entries) => {
          const sent = copy(entries)
          if (!alive()) return ask('append', after, sent)
          this.tell(writer, 'append', `after ${after}: ${JSON.stringify(sent)}`)
          // As `openLiveStore` tells the others in the room (collab/live.ts): before the request.
          for (const other of this.writers) if (other !== writer && other.log) other.words.push({ tentative: true, after, entries: copy(sent) })
          return ask('append', after, sent)
        },
        clear: () => {
          if (alive()) this.tell(writer, 'clear')
          return ask('clear', 0, [])
        },
      },
      outbox: {
        load: () => {
          if (!alive()) return undefined
          this.tell(writer, 'load')
          return writer.outbox === undefined ? undefined : (JSON.parse(writer.outbox) as { after: number; entries: LogEntry[] })
        },
        save: (after, entries) => {
          if (!alive()) return
          const text = JSON.stringify({ after, entries })
          writer.known = Math.max(writer.known, after)
          this.tell(writer, 'save', text)
          writer.outbox = entries.length > 0 ? text : undefined
        },
      },
      ...(writer.index === 1 && { who: 'Ada' }),
      onHistory: (history) => {
        if (!alive()) return
        this.tell(writer, 'show', shownOf(history))
        this.follow(writer, 'shown')
      },
      onProblem: (problem) => {
        if (!alive()) return
        this.tell(writer, `problem ${problem}`)
        this.problems.push({ writer: writer.index, page, problem })
        this.follow(writer, 'problem')
      },
      newId: () => `w${writer.index}-${++writer.ids}`,
      wait: (milliseconds) => {
        if (alive()) this.tell(writer, `wait ${milliseconds}`)
        return new Promise((resolve) => this.waits.push({ writer, milliseconds, over: false, end: () => alive() && resolve() }))
      },
    }
    void this.open(deps).then(
      (log) => {
        if (!alive()) return
        writer.log = log
        writer.opening = false
        this.tell(writer, 'opened', shownOf(log.history))
      },
      (failure) => {
        if (!alive()) return
        writer.opening = false
        this.tell(writer, 'not opened', JSON.stringify(failure))
      },
    )
  }

  // What the answers to a page say of it, for the faults known.

  private answered({ writer, kind, part, overtaken }: Request, answer: { ok?: boolean; head: number; entries?: ServerEntry[] }): void {
    if (part === 'catchUp') writer.next = 'reload'
    if (kind === 'append' && !answer.ok) writer.next = 'catchUp'
    if (kind === 'append' && answer.ok) this.checks.push(() => (overtaken || writer.answeredNow) && this.fault(writer, 'an append was answered after the clear'))
    if (kind === 'clear') {
      writer.known = Math.max(writer.known, answer.head)
      writer.answeredNow = true
      this.checks.push(() => (writer.answeredNow = false))
      for (const request of this.openRequests()) if (request.writer === writer && request.kind === 'append') request.overtaken = true
    }
    if (kind === 'read' && !part && writer.outbox === undefined && answer.head > writer.known && answer.entries!.some(({ seq }) => seq <= writer.known)) {
      this.fault(writer, 'a pull was answered with what the page had written since')
    }
    if (kind === 'clear' || part) this.checks.unshift(() => answer.head < writer.known && this.fault(writer, 'an answer was older than what the page had'))
  }

  /** Every small task has run; and what is known of the task that made them is looked at. */
  async drained(): Promise<void> {
    await drained()
    for (const check of this.checks.splice(0)) check()
  }

  /** What others told directly and the log never kept stays shown until the log goes on; so it does. */
  goOn(): boolean {
    const wrong = this.writers.filter((writer) => writer.told >= this.head)
    for (const writer of wrong) this.fault(writer, 'told directly, never kept')
    for (const writer of wrong) writer.faults.delete('told directly, never kept')
    return wrong.length > 0 && this.move({ do: 'stranger', r: [0, 0, 0, 0] })
  }

  private fault(writer: Writer, fault: Fault): void {
    writer.faults.add(fault)
    this.faults[fault] = (this.faults[fault] ?? 0) + 1
  }

  private failed({ writer, kind, part }: Request, failure: unknown): void {
    if (kind === 'clear') this.fault(writer, 'a clear failed')
    if (kind === 'read') writer.missed = true
    if (part === 'takeBack') this.fault(writer, 'the read after a 403 failed')
    else if ((kind === 'append' || part) && (failure as { status?: number }).status === 403) writer.next = 'takeBack'
  }

  /** The page is loaded again: nobody hears its answers any more; `lost`: nor does the server what is on its way. */
  reload(writer: Writer, lost = true): void {
    for (const request of this.requests) if (request.writer === writer && !request.over) request.over = request.reached || lost
    for (const wait of this.waits) if (wait.writer === writer) wait.over = true
    this.start(writer)
  }

  /** Makes the inputs armed on what was just told, each so many small tasks later. */
  private follow(writer: Writer, on: 'saved' | 'shown' | 'problem'): void {
    const now = writer.armed.filter((armed) => armed.on === on)
    if (now.length === 0) return
    writer.armed = writer.armed.filter((armed) => armed.on !== on)
    const { page } = writer
    for (const { hops, roll } of now) {
      const go = (left: number): void => {
        if (left > 0) return void Promise.resolve().then(() => go(left - 1))
        if (writer.page === page && writer.log) this.change(writer, [roll, roll, roll, roll], roll < 0.5)
      }
      void Promise.resolve().then(() => go(hops))
    }
  }

  answer(request: Request): void {
    if (!request.reached) this.reach(request)
    request.over = true
    if (request.refused !== undefined) request.reject(request.refused)
    else request.resolve(request.answer)
  }

  fail(request: Request, failure: unknown = offline()): void {
    request.over = true
    request.reject(failure)
  }

  // What the server does with a request: as apps/server/internal/store does (testdata/log.json).

  reach(request: Request): void {
    request.reached = true
    if (request.kind === 'read') {
      request.answer = { head: this.head, entries: copy(this.entries.filter((kept) => kept.seq > request.after)) }
      return
    }
    if (request.kind === 'clear') {
      for (const { entry } of this.entries) if (entry.id !== undefined) this.cleared.add(entry.id)
      this.entries = []
      const before = this.head
      this.write([{ type: 'cleared' }])
      request.answer = { head: this.head }
      return this.kept(before)
    }
    const { after, entries } = request
    if (entries.length === 0 || entries.length > 500) {
      request.refused = { status: 400 }
      return
    }
    let rest = entries
    if (after !== this.head) {
      const next = this.entries.filter((kept) => kept.seq > after).slice(0, entries.length)
      const held = next.length > 0 && next.every((kept, at) => kept.seq === after + 1 + at && kept.entry.id !== undefined && kept.entry.id === entries[at]!.id)
      if (!held) {
        request.answer = { ok: false, head: this.head }
        return
      }
      rest = entries.slice(next.length)
    }
    const before = this.head
    this.write(rest)
    request.answer = { ok: true, head: after + entries.length }
    if (rest.length > 0) this.kept(before)
  }

  private write(entries: LogEntry[]): void {
    for (const entry of entries) this.entries.push({ seq: ++this.head, entry: copy(entry) })
  }

  /** Everybody in the room is told what the log kept after an entry, the one who wrote it too (live.go). */
  private kept(after: number): void {
    const entries = this.entries.filter((kept) => kept.seq > after)
    for (const writer of this.writers) if (writer.log || writer.opening) writer.words.push({ tentative: false, head: this.head, entries: copy(entries) })
  }

  // What a user does.

  private at(): string {
    return new Date(Date.UTC(2026, 0, 1) + this.clock).toISOString()
  }

  private event(log: AnyLog, r: readonly number[]): WorkspaceEvent {
    const pick = <T>(list: readonly T[], roll: number): T => list[Math.floor(roll * list.length)]!
    const { objects, connections } = log.history.states[log.history.cursor]!.model
    const kind = Math.floor(r[2]! * 10)
    if (kind < 4 || objects.length === 0) return { type: 'objectAdded', view: 'landscape', kind: 'softwareSystem', name: pick(NAMES, r[3]!) }
    if (kind < 7) return { type: 'objectRenamed', object: pick(objects, r[1]!).id, name: pick(NAMES, r[3]!) }
    if (kind < 9 && objects.length > 1) {
      const newest = connections.at(-1)
      // A line labelled right after it was drawn: the label joins the line's change.
      if (newest && r[3]! < 0.5) return { type: 'connectionLabelled', connection: newest.id, label: pick(NAMES, r[1]!) }
      return { type: 'connected', view: 'landscape', from: objects[0]!.id, to: objects[1]!.id }
    }
    return { type: 'objectRenamed', object: 'nowhere', name: 'x' }
  }

  private change(writer: Writer, r: readonly number[], saved: boolean): void {
    const log = writer.log!
    const event = this.event(log, r)
    const by = r[1]! < 0.2 ? ('agent' as const) : undefined
    const last = writer.ids
    if (saved) this.confirm(writer, log.dispatchSaved(event, this.at(), by))
    else log.dispatch(event, this.at(), by)
    this.note(writer, last)
  }

  private confirm(writer: Writer, saved: Promise<boolean>): void {
    const { page } = writer
    const id = `w${writer.index}-${writer.ids}`
    void saved.then((ok) => {
      if (writer.page !== page) return
      this.tell(writer, ok ? 'saved' : 'declined', id)
      this.follow(writer, 'saved')
    })
  }

  /** Notes the entries a user made since: those that wait now with an id made since. */
  private note(writer: Writer, last: number): void {
    for (const entry of writer.log!.unwritten()) {
      const [, count] = (entry.id ?? '').split('-')
      if (Number(count) > last && entry.id!.startsWith(`w${writer.index}-`)) this.made.push({ id: entry.id!, type: entry.type, writer: writer.index, clears: writer.clears, answered: writer.answered })
    }
  }

  /** Does one thing; `false`: there is nothing to do it to. */
  move({ do: what, r }: Move): boolean {
    const pick = <T>(list: readonly T[], roll: number): T | undefined => list[Math.floor(roll * list.length)]
    this.clock += 1000
    switch (what) {
      case 'arrive': {
        const request = pick(this.openRequests().filter((open) => !open.reached), r[0]!)
        if (!request) return false
        this.reach(request)
        return true
      }
      case 'answer': {
        const request = pick(this.openRequests(), r[0]!)
        if (!request) return false
        this.answer(request)
        return true
      }
      // The request never reaches the server; or it does, and what comes back is a failure.
      case 'fail':
      case 'down':
      case 'lose': {
        const request = pick(this.openRequests(), r[0]!)
        if (!request) return false
        if (what === 'lose' && !request.reached) this.reach(request)
        this.fail(request, what === 'fail' ? pick(FAILURES, r[1]!)!() : offline())
        return true
      }
      case 'waited': {
        const wait = pick(this.openWaits(), r[0]!)
        if (!wait) return false
        wait.over = true
        wait.end()
        return true
      }
      case 'stranger': {
        const before = this.head
        const said: LogEntry[] = [{ id: `s-${this.head + 1}`, type: 'change', at: this.at(), event: { type: 'objectAdded', view: 'landscape', kind: 'person', name: `Stranger ${this.head + 1}` } }]
        if (r[1]! < 0.3) said.push({ id: `s-${this.head + 2}`, type: 'wentTo', position: Math.floor(r[2]! * 3) })
        this.write(said)
        this.kept(before)
        return true
      }
      case 'reload': {
        this.reload(pick(this.writers, r[0]!)!, r[1]! < 0.5)
        return true
      }
      default:
    }
    const writer = pick(this.writers.filter((writer) => writer.log), r[0]!)
    if (!writer) return false
    const log = writer.log!
    const last = writer.ids
    switch (what) {
      case 'change':
      case 'saved':
        this.change(writer, r, what === 'saved')
        return true
      case 'comment': {
        const thread = `t${Math.floor(r[1]! * 3)}`
        const event: CommentEvent = r[2]! < 0.6 ? { type: 'started', thread, comment: 'c1', view: 'landscape', at: { x: 1, y: 2 }, author: 'Ann', text: r[3]! < 0.8 ? 'Why?' : ' ' } : { type: 'replied', thread, comment: `c${Math.floor(r[3]! * 9)}`, author: 'Ann', text: 'So.' }
        log.comment(event, this.at())
        break
      }
      case 'goTo':
        log.goTo(Math.floor(r[1]! * (log.history.log.length + 2)) - (r[2]! < 0.1 ? 0.5 : 0))
        break
      case 'goToSaved':
        this.confirm(writer, log.goToSaved(Math.floor(r[1]! * (log.history.log.length + 1))))
        break
      case 'restore':
        log.restore()
        break
      case 'clear': {
        const { page } = writer
        const told = (what: string) => () => writer.page === page && this.tell(writer, what)
        writer.clears++
        void log.clear().then(() => {
          if (writer.page === page) writer.answered++
          told('cleared')()
        }, told('not cleared'))
        return true
      }
      case 'pull': {
        const { page } = writer
        void log.pull().then(() => writer.page === page && this.tell(writer, 'pulled'))
        return true
      }
      case 'settled': {
        const { page } = writer
        void log.settled().then(() => writer.page === page && this.tell(writer, 'settled'))
        return true
      }
      case 'bring': {
        // A workspace a browser kept: another writer's, so the brought history is a real one.
        const from = this.writers.find((other) => other !== writer && other.log)?.log
        if (!from || from.history.log.length > 12) return false
        const { base, states, log: changes, cursor, comments } = from.history
        const cut = r[1]! < 0.5 ? 0 : Math.min(cursor, 2)
        log.bring({ base: cut === 0 ? base : states[cut]!, states: [...states].slice(cut), log: changes.slice(cut), cursor: cursor - cut, comments })
        break
      }
      case 'refused': {
        // An event the reducer throws on: the caller is told, and nothing is changed.
        const event = { type: 'objectRenamed', object: log.history.states[log.history.cursor]!.model.objects[0]?.id ?? 'x', name: 5 } as unknown as WorkspaceEvent
        const act = () => (r[1]! < 0.5 ? log.dispatch(event, this.at()) : void log.dispatchSaved(event, this.at()))
        try {
          act()
          this.tell(writer, 'not refused')
        } catch {
          this.tell(writer, 'refused')
        }
        return true
      }
      case 'arm':
        writer.armed.push({ on: pick(['saved', 'saved', 'shown', 'problem'] as const, r[1]!)!, hops: Math.floor(r[2]! * 5), roll: r[3]! })
        return true
      case 'word': {
        // Mostly in order; now and then a later one overtakes.
        const at = r[1]! < 0.75 ? 0 : Math.floor(r[2]! * writer.words.length)
        const [word] = writer.words.splice(at, 1)
        if (!word) return false
        this.hear(writer, word)
        return true
      }
      case 'lostWord': {
        const [word] = writer.words.splice(Math.floor(r[1]! * writer.words.length), 1)
        if (word && !word.tentative) writer.missed = true
        return word !== undefined
      }
      case 'bareWord':
        this.hear(writer, { tentative: false, head: this.head, entries: [] })
        return true
      case 'oldWord':
        this.hear(writer, r[1]! < 0.5 ? { tentative: false, head: 0, entries: [] } : { tentative: true, after: this.head, entries: [] })
        return true
      default:
        throw new Error(`no such move: ${what}`)
    }
    this.note(writer, last)
    return true
  }

  hear(writer: Writer, word: Word): void {
    if (word.tentative && word.entries.length > 0) writer.told = Math.max(writer.told, word.after)
    if (word.tentative) writer.log!.tentative(word.after, word.entries)
    else writer.log!.received(word.head, word.entries)
  }
}

/** A history as it is shown: where the editor is, the log, the comments and the workspace there. */
export function shownOf(history: History): string {
  return canonical({ cursor: history.cursor, log: history.log, comments: history.comments, workspace: history.states[history.cursor] })
}

/** A history whole: every state of it too. */
export function wholeOf(history: History): string {
  return canonical({ base: history.base, cursor: history.cursor, log: history.log, comments: history.comments, states: [...history.states] })
}

const WEIGHTS: Record<MoveKind, number> = {
  change: 14, saved: 6, comment: 3, goTo: 6, goToSaved: 2, restore: 2, clear: 1.5, pull: 4, bring: 0.5, settled: 2, refused: 0.5,
  arrive: 9, answer: 24, fail: 4, down: 0, lose: 3, waited: 9,
  word: 16, lostWord: 2, bareWord: 1, oldWord: 0.5, stranger: 2.5, reload: 1.5, arm: 3,
}
/** What a schedule is mostly about: anything; working together, the room quick or the server's word late; the server away for long. */
const MOODS: readonly Partial<Record<MoveKind, number>>[] = [
  {},
  {},
  { word: 30, fail: 0.5, stranger: 0.3, clear: 0.5, lostWord: 0.5, reload: 0.3 },
  { word: 14, lostWord: 8, lose: 5, fail: 0.5, waited: 24, stranger: 0, clear: 0.7, reload: 0.3 },
  { down: 26, waited: 34, answer: 8, arrive: 4, fail: 1, reload: 0.5, stranger: 0.5, clear: 0.5 },
]

/** A schedule by its seed: how many writers, and the steps, mostly one thing each, now and then two or three in one task. */
export function scheduleOf(seed: number, length: number, without: readonly MoveKind[] = []): { writers: number; steps: Step[] } {
  const random = seeded(seed)
  const writers = 1 + Math.floor(random() * 3)
  const weights = Object.entries({ ...WEIGHTS, ...MOODS[Math.floor(random() * MOODS.length)], ...Object.fromEntries(without.map((kind) => [kind, 0])) }) as [MoveKind, number][]
  const total = weights.reduce((sum, [, weight]) => sum + weight, 0)
  const move = (): Move => {
    let roll = random() * total
    const [kind] = weights.find(([, weight]) => (roll -= weight) < 0)!
    return { do: kind, r: [random(), random(), random(), random()] }
  }
  const steps = Array.from({ length }, (_, at) => {
    // The writers open first, mostly.
    if (at < writers && random() < 0.9) return [{ do: 'answer' as const, r: [0, 0, 0, 0] }]
    const count = random() < 0.8 ? 1 : random() < 0.7 ? 2 : 3
    return Array.from({ length: count }, move)
  })
  return { writers, steps }
}
