import { Unsent } from '../lib/unsent'
import type { Outbox } from '../lib/workspaceLog'

// What a guest of a shared session (J19) did that the one who shares is not known to have. Of a
// session nothing is kept in a guest's browser, so it is held by the page alone, for as long as that is
// open: a guest whose connection broke joins again by the same link, and the log takes it up from here
// as it takes up a reload's outbox, by the same rules (lib/workspaceLog.ts).

export class GuestUnsent extends Unsent {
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
  override outbox(): Outbox {
    const session = ++this.session
    const { load, save } = super.outbox()
    return { load, save: (after, entries) => session === this.session && save(after, entries) }
  }
}
