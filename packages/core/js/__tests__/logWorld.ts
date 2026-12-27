// A world for the client of a workspace's log (#120): a server, one to three writers with an
// outbox each, and the room that passes on what is said between them, all in memory and none of
// it moving by itself. Nothing is answered, no wait is over and no word arrives until a step says
// so, and a step says it by numbers alone. So two worlds, one of the reference's `WorkspaceLog`
// and one of the core's, go through the same steps, and all each writer does is written down in
// the order it does it (`told`).
import type { ChangeAuthor, CommentEvent, History, LogEntry, View, Workspace, WorkspaceEvent } from '@drillgram/model'
import { canonical } from '../canonical'
import type { ChangeWords } from '../index'
import type { LogDeps, LogProblem, ServerEntry } from '../workspaceLog'
import { seeded } from './byName'

export { seeded }

/** What the world uses of a log: the interface both have. */
export interface AnyLog {
  history: History
  tried(event: WorkspaceEvent, view: string): { changed: boolean; view?: View }
  wouldSay(event: WorkspaceEvent): string
  opened(...views: string[]): Workspace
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
  words(from: number, to: number): ChangeWords[]
  unwritten(): LogEntry[]
  settled(): Promise<void>
  /** The core's alone. */
  free?(): void
}
export type Open = (deps: LogDeps) => Promise<AnyLog>

/** Everything that waited to run has run: every small task (microtask) there was, and those they made. */
export const drained = () => new Promise<void>((resolve) => setImmediate(resolve))

const copy = <T>(value: T): T => JSON.parse(JSON.stringify(value)) as T

export interface Request {
  writer: Writer
  /** The page of the writer that asked, and how often the writer had cleared the workspace by then, with this if it is a clear. */
  page: number
  clears: number
  kind: 'append' | 'read' | 'clear'
  after: number
  entries: LogEntry[]
  /** What the server said, once the request reached it. */
  answer?: unknown
  refused?: unknown
  reached: boolean
  /** Answered, one way or the other. */
  over: boolean
  /** The page was told that it failed, whatever the server did. */
  failed: boolean
  resolve(answer: unknown): void
  reject(failure: unknown): void
}
interface Wait {
  writer: Writer
  milliseconds: number
  over: boolean
  end(): void
}
/** Something on its way to a writer: what another browser said directly, or what the log kept, as the server passes it on. */
type Word = { tentative: true; after: number; entries: LogEntry[] } | { tentative: false; head: number; entries: ServerEntry[] }

/** What became of an entry a user made, as far as anybody told. */
export interface Made {
  id: string
  type: LogEntry['type']
  writer: number
  /** The page it was made on, and how often the writer had cleared the workspace by then. */
  page: number
  clears: number
}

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
  /** How often it cleared the workspace, and the last of these the server did, as far as its page was told. */
  clears: number
  cleared: number
  /** The entry the last change told directly was written after. */
  told: number
  /** The entry what it has comes after, as it last saved it, and the other one before that. */
  after: number
  before: number
  /**
   * What others told it directly that it showed before it made a change of its own: by id, the
   * entry it was written after. The log going past that without it takes it back, and so does a
   * later word of the same changes that does not say it.
   */
  heard: Map<string, number>
  /** The batches it was told directly, by the ids in them. */
  said: string[][]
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
/**
 * A world with large changes (J197): what a page is held to there, and the most a proxy in front of
 * its server takes, in bytes; a change weighs up to 2,000. So some are not made, some are refused
 * alone, some only together, and now and then one is refused that weighs next to nothing.
 */
const LARGE = { largest: 1500, least: 400, takes: 900 }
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
  problems: { writer: number; page: number; problem: LogProblem; needless: boolean }[] = []
  /** All the log ever held, a clear with the request that asked for it. */
  private ever: { seq: number; id?: string; clear?: Request }[] = []
  /** How often something told directly was never kept, and shown until the log went on. */
  neverKept = 0
  /** Ids that were in the log when it was cleared, each with the request that did. */
  cleared = new Map<string, Request>()
  private clock = 0

  constructor(
    private open: Open,
    writers: number,
    private large = false,
  ) {
    for (let index = 0; index < writers; index++) {
      const writer: Writer = { index, page: 0, opening: false, outbox: undefined, words: [], missed: false, clears: 0, cleared: 0, told: -1, after: 0, before: 0, heard: new Map(), said: [], armed: [], ids: 0 }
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
    writer.told = -1
    writer.heard = new Map()
    writer.said = []
    writer.armed = []
    // A page that is gone runs no further, though its promises here do.
    const alive = () => writer.page === page
    const ask = <T>(kind: Request['kind'], after: number, entries: LogEntry[]) =>
      new Promise<T>((resolve, reject) => {
        if (!alive()) return
        const request: Request = {
          writer,
          page,
          clears: writer.clears,
          kind,
          after,
          entries,
          reached: false,
          over: false,
          failed: false,
          resolve: (answer) => {
            if (alive()) resolve(answer as T)
          },
          reject: (failure) => {
            if (!alive()) return
            if (kind === 'read') writer.missed = true
            reject(failure)
          },
        }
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
          this.tell(writer, 'save', text)
          if (after !== writer.after) writer.before = writer.after
          writer.after = after
          for (const [id, told] of writer.heard) if (told < after && !this.ever.some((kept) => kept.id === id && kept.seq <= after)) writer.heard.delete(id)
          writer.outbox = entries.length > 0 ? text : undefined
        },
      },
      ...(writer.index === 1 && { who: 'Ada' }),
      ...(this.large && { limits: { largest: LARGE.largest, least: LARGE.least } }),
      onHistory: (history) => {
        if (!alive()) return
        this.tell(writer, 'show', shownOf(history))
        this.follow(writer, 'shown')
      },
      onProblem: (problem) => {
        if (!alive()) return
        this.tell(writer, `problem ${problem}`)
        this.problems.push({ writer: writer.index, page, problem, needless: problem === 'conflict' && !this.wasNews(writer) })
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

  /**
   * Whether the log went on, from what a writer had until just now, with what is not its own and
   * it did not show. Its own clear is news to it when it was told that this failed: the entry has no id.
   */
  private wasNews(writer: Writer): boolean {
    return this.ever.some(({ seq, id, clear }) => seq > writer.before && !id?.startsWith(`w${writer.index}-`) && !(id && writer.heard.has(id)) && !(clear?.writer === writer && clear.page === writer.page && !clear.failed))
  }

  /**
   * What others told directly and the log never kept stays shown until the log goes on; so it
   * does. Only the one who said it could say that it was refused (docs/agents/core.md).
   */
  goOn(): boolean {
    const wrong = this.writers.filter((writer) => writer.told >= this.head)
    this.neverKept += wrong.length
    return wrong.length > 0 && this.move({ do: 'stranger', r: [0, 0, 0, 0] })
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
    request.failed = true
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
      for (const { entry } of this.entries) if (entry.id !== undefined) this.cleared.set(entry.id, request)
      this.entries = []
      const before = this.head
      this.write([{ type: 'cleared' }], request)
      request.answer = { head: this.head }
      return this.kept(before)
    }
    const { after, entries } = request
    if (this.large && Buffer.byteLength(JSON.stringify({ after, entries })) > LARGE.takes) {
      request.refused = { status: 413 }
      return
    }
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

  private write(entries: LogEntry[], clear?: Request): void {
    for (const entry of entries) {
      this.entries.push({ seq: ++this.head, entry: copy(entry) })
      this.ever.push({ seq: this.head, id: entry.id, clear })
    }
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
    // One in three weighs something, in letters of two bytes.
    const weight = this.large && r[0]! < 0.33 ? 'é'.repeat(Math.floor(r[3]! * 900)) : ''
    if (kind < 4 || objects.length === 0) return { type: 'objectAdded', view: 'landscape', kind: 'softwareSystem', name: pick(NAMES, r[3]!) + weight }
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
    // As the editor asks before it: nobody hears of that.
    log.tried(event, 'landscape')
    log.opened('landscape', 'inside-Shop')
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
      if (Number(count) > last && entry.id!.startsWith(`w${writer.index}-`)) this.made.push({ id: entry.id!, type: entry.type, writer: writer.index, page: writer.page, clears: writer.clears })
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
        this.fail(request, what !== 'fail' ? offline() : this.large && r[2]! < 0.2 ? { status: 413 } : pick(FAILURES, r[1]!)!())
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
        const clear = ++writer.clears
        void log.clear().then(() => {
          if (writer.page === page) writer.cleared = Math.max(writer.cleared, clear)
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
    if (!word.tentative) return writer.log!.received(word.head, word.entries)
    const { history } = writer.log!
    writer.log!.tentative(word.after, word.entries)
    if (writer.log!.history === history) return
    const ids = word.entries.map(({ id }) => id!)
    const said = writer.said.filter((batch) => batch.some((id) => ids.includes(id)))
    writer.said = [...writer.said.filter((batch) => !said.includes(batch)), ids]
    for (const id of said.flat()) if (!ids.includes(id)) writer.heard.delete(id)
    if (writer.outbox === undefined) for (const id of ids) writer.heard.set(id, word.after)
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

/** What each writer of a world is like after a step, beyond what it told. */
function standing(world: World, whole: boolean): string[] {
  const out: string[] = []
  for (const writer of world.writers) {
    if (!writer.log) out.push(`writer ${writer.index}: ${writer.opening ? 'opening' : 'closed'}`)
    else out.push(`writer ${writer.index}: ${JSON.stringify(writer.log.unwritten())} ${whole ? wholeOf(writer.log.history) : shownOf(writer.log.history)}`)
    out.push(`outbox ${writer.index}: ${writer.outbox ?? 'empty'}`)
  }
  return out
}

/**
 * Plays steps on a world of the reference and one of the core; the first difference, with the step it
 * came at. `meanwhile`: what happens to the core alone, in the same task as each step, before it.
 * `large`: with large changes (J197).
 */
export async function compared(reference: Open, core: Open, steps: Iterable<Step>, writers: number, counts: Record<string, number> = {}, meanwhile?: () => void, large = false): Promise<string | undefined> {
  const [theirs, ours] = [new World(reference, writers, large), new World(core, writers, large)]
  let at = 0
  let found: string | undefined
  const play = async (world: World, step: Step) => {
    if (world === ours) meanwhile?.()
    const done = step.map((move) => world.move(move))
    await drained()
    return { done, told: world.told(), standing: standing(world, at % 16 === 0) }
  }
  for (const step of steps) {
    const a = await play(theirs, step)
    const b = await play(ours, step)
    counts.steps = (counts.steps ?? 0) + 1
    counts.moves = (counts.moves ?? 0) + a.done.filter(Boolean).length
    const lines = (one: typeof a) => [JSON.stringify(one.done), ...one.told, ...one.standing]
    const [was, is] = [lines(a), lines(b)]
    const line = was.findIndex((said, i) => said !== is[i])
    if (line >= 0 || was.length !== is.length) {
      const place = line >= 0 ? line : was.length
      found = `step ${at} (${step.map((move) => move.do).join(', ')}):\n  the reference: ${was[place]?.slice(0, 600)}\n  the core:      ${is[place]?.slice(0, 600)}\nall the reference told:\n${a.told.map((said) => `    ${said.slice(0, 160)}`).join('\n')}\nall the core told:\n${b.told.map((said) => `    ${said.slice(0, 160)}`).join('\n')}`
      break
    }
    at++
  }
  for (const [what, count] of Object.entries(theirs.counts)) counts[what] = (counts[what] ?? 0) + count
  for (const world of [theirs, ours]) free(world)
  return found
}

export function free(world: World): void {
  for (const writer of world.writers) writer.log?.free?.()
}

/** The fewest of the steps that still fail, by leaving out ever smaller runs of them; then the fewest moves. */
export async function shortest(steps: Step[], fails: (steps: Step[]) => Promise<boolean>): Promise<Step[]> {
  let left = steps
  for (let size = Math.ceil(left.length / 2); size >= 1; size = size === 1 ? 0 : Math.ceil(size / 2)) {
    for (let at = 0; at < left.length; ) {
      const fewer = [...left.slice(0, at), ...left.slice(at + size)]
      if (await fails(fewer)) left = fewer
      else at += size
    }
  }
  for (let at = 0; at < left.length; at++) {
    for (let move = left[at]!.length - 1; move >= 0 && left[at]!.length > 1; move--) {
      const fewer = left.map((step, i) => (i === at ? step.filter((_, j) => j !== move) : step))
      if (await fails(fewer)) left = fewer
    }
  }
  return left
}
