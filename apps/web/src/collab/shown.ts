import { ref, shallowRef } from 'vue'
import type { Ref, ShallowRef } from 'vue'
import { HOST } from './said'
import type { Person, Pointer, Selection } from './said'

// Working with others as the editor sees it: whether a session is on, who is there, where they point.
// What a session by a link is made with comes later (sharingArriving.ts); this is there from the start.

export interface Sharing {
  /**
   * Whether this browser shares its own workspace, or is in somebody else's (by a link, the
   * app without a server: J19), or is one of the members who have a workspace of the server
   * open (J134).
   */
  role: 'host' | 'guest' | 'member'
  state: Ref<'off' | 'starting' | 'on'>
  /** The link that leads the others here; the host has it while it shares. */
  link: Ref<string | undefined>
  /** Everybody in the session, the host first. */
  people: ShallowRef<Person[]>
  /** Who of them this browser is. */
  you: Ref<string>
  /** Where the others point, by their ids. */
  pointers: ShallowRef<Record<string, Pointer>>
  /** Begins to share (the host). Throws, in words, when the signalling server is not there. */
  start(name: string): Promise<void>
  /** Stops sharing (the host), or leaves (a guest). */
  stop(): void
  /** Says where this browser's own pointer is; nowhere when it left the canvas. */
  point(at: Pointer | undefined): void
  /**
   * What the others have selected, by their ids (J134). Empty in a session by a link (J19),
   * which does not share selections.
   */
  selections: ShallowRef<Record<string, Selection>>
  /** Says what this browser has selected; nothing when it selects nothing. */
  select(selection: Selection | undefined): void
}

export interface HostSharing extends Sharing {
  /** The host's own editor wrote to the log: the guests are told. */
  moved(head: number): void
}

export function seen(): Pick<Sharing, 'state' | 'link' | 'people' | 'you' | 'pointers' | 'selections'> & {
  pointed(from: string, at: Pointer | undefined): void
  selected(from: string, selection: Selection | undefined): void
} {
  const pointers = shallowRef<Record<string, Pointer>>({})
  const selections = shallowRef<Record<string, Selection>>({})
  return {
    selections,
    selected(from, selection) {
      const { [from]: _, ...others } = selections.value
      selections.value = selection ? { ...others, [from]: selection } : others
    },
    state: ref<'off' | 'starting' | 'on'>('off'),
    link: ref<string>(),
    people: shallowRef<Person[]>([]),
    you: ref(HOST),
    pointers,
    pointed(from, at) {
      const { [from]: _, ...others } = pointers.value
      pointers.value = at ? { ...others, [from]: at } : others
    },
  }
}

/** Why a link did not lead into a session. */
export class JoinFailed extends Error {
  constructor(
    /**
     * - `unreachable`: the signalling server does not answer.
     * - `nobody`: nobody shares under this link (not yet, or not any more).
     * - `full`: the session has as many people as it takes.
     * - `noWay`: the two browsers found no way to each other.
     */
    readonly why: 'unreachable' | 'nobody' | 'full' | 'noWay',
  ) {
    super(`The session could not be joined: ${why}.`)
  }
}
