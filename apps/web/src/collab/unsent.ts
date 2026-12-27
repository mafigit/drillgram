import type { ChangeWords, History, LogEntry } from '@drillgram/model'
import type { LogServer, Outbox } from '../lib/workspaceLog'

// What a guest of a shared session (J19) did that the one who shares is not known to have. Of a
// session nothing is kept in a guest's browser, so it is held by the page alone, for as long as that is
// open: a guest whose connection broke joins again by the same link, and the log takes it up from here
// as it takes up a reload's outbox, by the same rules (lib/workspaceLog.ts). What was not kept is told
// by name, which is asked while the change is still in the history.

type Waiting = { after: number; entries: LogEntry[] }

/** What an entry is called that is no change of the workspace, or whose words nobody asked for in time. */
function plainly(entry: LogEntry): string {
  if (entry.type === 'wentTo') return 'A step in the history'
  if (entry.type === 'restored') return 'A version restored'
  if (entry.type !== 'comment') return 'A change'
  return 'text' in entry.event ? `A comment: "${entry.event.text}"` : 'A change to a comment'
}

export class Unsent {
  private waiting: Waiting | undefined
  /** What the changes that wait did, in words, by their ids. */
  private words = new Map<string, string>()
  /** What went from those that wait the last time some did: written, or dropped. */
  private left: LogEntry[] = []
  /** Of those that waited, the ones that were seen in the log: they are kept, whatever became of the answer. */
  private seen = new Set<string>()
  /** Who did it. */
  by: string | undefined
  private session = 0

  /** Somebody is in the session: the one who did what waits, or somebody else, whose it is not to pass on. Gives what is dropped for that, in words. */
  joined(name: string): string[] {
    const dropped = this.by === undefined || this.by === name ? [] : this.changes()
    if (this.by !== name) this.waiting = undefined
    this.by = name
    return dropped
  }

  /** Where the log of the session that begins keeps what waits. That of the session before says nothing any more. */
  outbox(): Outbox {
    const session = ++this.session
    return {
      load: () => this.waiting,
      save: (after, entries) => {
        if (session !== this.session) return
        const kept = new Set(entries.map((entry) => entry.id))
        this.left = (this.waiting?.entries ?? []).filter((entry) => !kept.has(entry.id))
        this.waiting = entries.length > 0 ? { after, entries: [...entries] } : undefined
      },
    }
  }

  /** The host's log, looked at for what waits here. */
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
