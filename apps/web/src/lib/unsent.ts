import type { ChangeWords, History, LogEntry } from '@drillgram/model'
import type { LogServer, Outbox } from './workspaceLog'

// What this browser did that the log of the workspace is not known to have. Where somebody else was
// first the log drops it (lib/workspaceLog.ts), and what was dropped is told by name. The words are
// asked for while the change is still in the history, and wait beside it for a page loaded anew. A
// guest's page (J19) holds it differently: collab/unsent.ts.

export type Waiting = NonNullable<ReturnType<Outbox['load']>> & {
  /** What the changes did, in words, by the ids of their entries. */
  words?: Readonly<Record<string, string>>
}

/** Where what waits is kept, with its words. */
export interface WordedOutbox {
  load(): Waiting | undefined
  save(after: number, entries: LogEntry[], words?: Readonly<Record<string, string>>): void
}

/** What an entry is called that is no change of the workspace, or whose words nobody asked for in time. */
function plainly(entry: LogEntry): string {
  if (entry.type === 'wentTo') return 'A step in the history'
  if (entry.type === 'restored') return 'A version restored'
  if (entry.type !== 'comment') return 'A change'
  return 'text' in entry.event ? `A comment: "${entry.event.text}"` : 'A change to a comment'
}

export class Unsent {
  protected waiting: Waiting | undefined
  private words = new Map<string, string>()
  /** What went from those that wait the last time some did: written, or dropped. */
  private left: LogEntry[] = []
  /** Of those that waited, the ones that were seen in the log: they are kept, whatever became of the answer. */
  private seen = new Set<string>()

  /** `kept`: where a page loaded anew finds it. None: it is held here alone. */
  constructor(private kept?: WordedOutbox) {
    this.take()
  }

  /** What a page before left: known before the log is read, which may have it. */
  private take(): Waiting | undefined {
    if (!this.kept) return this.waiting
    this.waiting = this.kept.load()
    for (const [id, says] of Object.entries(this.waiting?.words ?? {})) this.words.set(id, says)
    return this.waiting
  }

  /** Where the log keeps what waits. */
  outbox(): Outbox {
    return {
      load: () => this.take(),
      save: (after, entries) => {
        const still = new Set(entries.map((entry) => entry.id))
        const left = (this.waiting?.entries ?? []).filter((entry) => !still.has(entry.id))
        // The log says a moment later that it dropped them: another change may be made before.
        if (left.length > 0) this.left = left
        this.waiting = entries.length > 0 ? { after, entries: [...entries] } : undefined
        this.keep(after, entries)
      },
    }
  }

  private keep(after: number, entries: LogEntry[]): void {
    this.kept?.save(after, entries, Object.fromEntries(entries.flatMap(({ id }) => (id !== undefined && this.words.has(id) ? [[id, this.words.get(id)!]] : []))))
  }

  /** The log on the server, looked at for what waits here. */
  server(of: LogServer): LogServer {
    return {
      ...of,
      read: async (after) => {
        const answer = await of.read(after)
        const mine = new Set(this.waiting?.entries.map((entry) => entry.id))
        for (const { entry } of answer.entries) if (entry.id !== undefined && mine.has(entry.id)) this.seen.add(entry.id)
        return answer
      },
    }
  }

  /** The history as it is after a change: the last of what waits are its last changes, whose words are asked for. */
  shown({ log, cursor }: History, words: (from: number, to: number) => ChangeWords[]): void {
    const entries = this.waiting?.entries ?? []
    let from = entries.length
    while (from > 0 && entries[from - 1]!.type === 'change' && !this.words.has(entries[from - 1]!.id!)) from--
    const made = entries.slice(from)
    if (made.length === 0 || cursor !== log.length || made.length > log.length) return
    for (const [at, { says }] of words(log.length - made.length, log.length).entries()) this.words.set(made[at]!.id!, says)
    this.keep(this.waiting!.after, entries)
  }

  /** What waits, in words, in the order it was done. */
  changes(): string[] {
    return this.named(this.waiting?.entries ?? [])
  }

  /** What was dropped just now, as the log said that it was: in words, without what the log has. */
  lost(): string[] {
    return this.named(this.left.filter((entry) => !this.seen.has(entry.id!)))
  }

  private named(entries: LogEntry[]): string[] {
    return entries.map((entry) => this.words.get(entry.id!) ?? plainly(entry))
  }
}

/** Changes under what is said of them, for a card. */
export const listed = (said: string, changes: string[]): string => [said, ...changes.map((change) => `• ${change}`)].join('\n')

/** That changes of the reader were lost, and which. `why`: what happened, in a sentence. */
export const notKept = (why: string, lost: string[], became: 'not kept' | 'taken back'): string =>
  listed(`${why} ${lost.length} of your changes ${lost.length === 1 ? 'was' : 'were'} ${became}:`, lost)
