import type { LogEntry } from '@drillgram/model'
import type { SentEntry } from '../lib/workspaceLog'
import { Mesh } from './mesh'
import type { FromLive, MemberRole } from './mesh'
import { answerPeer, offerPeer } from './peer'
import type { Selection } from './session'
import type { Sharing } from './sharing'
import { seen } from './sharing'

// Working together by account (J134, #86), in the app with a server: opening a workspace is
// being in it with everybody else who has it open. No link, no name to type, no host: the
// server's room of the workspace (`/api/workspaces/<id>/live`) lets in its members, says who
// they are, and passes on the handshake of two browsers (collab/mesh.ts).

/** Being in the room of a workspace. */
export interface LiveSharing extends Sharing {
  /** This browser's changes, on their way to the server: the others show them at once. */
  entries(after: number, entries: LogEntry[]): void
}

/** A connection with nothing to say is closed on its way sooner or later: this often, a word. */
const PING_EVERY = 25_000
/** How the room says that this user may not be in it (any more): no member, or no workspace. */
const GONE = 4404

export interface LiveDeps {
  workspace: string
  /** This user's role as the workspace was opened. */
  role?: MemberRole
  /**
   * This browser is in the room: from here on it hears what the log keeps. What was kept before
   * (since the log was read, or while the connection was lost) nobody says again.
   */
  onEntered(): void
  /** Changes another browser wrote, from it directly. */
  onEntries(after: number, entries: LogEntry[]): void
  /** What the server's log kept. */
  onKept(head: number, entries: SentEntry[]): void
  /** This user's role in the workspace changed; none: they are no member any more. */
  onRole(role: MemberRole | undefined): void
}

/** Enters the room of a workspace, and enters it again when the connection to it is lost. */
export function liveSharing(deps: LiveDeps): LiveSharing {
  const state = seen()
  let mesh: Mesh | undefined
  let socket: WebSocket | undefined
  let stopped = false
  let attempt = 0
  let ping: ReturnType<typeof setInterval> | undefined
  /** What this browser has selected: said again in a room entered anew. */
  let mine: Selection | undefined
  /** This user's role as this browser knows it: the room says it changed only to who is in it. */
  let role = deps.role

  function enter(): void {
    if (stopped) return
    const address = `${location.protocol === 'https:' ? 'wss' : 'ws'}://${location.host}/api/workspaces/${deps.workspace}/live`
    const opened = new WebSocket(address)
    socket = opened
    state.state.value = 'starting'
    const here = new Mesh({
      send: (message) => opened.readyState === WebSocket.OPEN && opened.send(JSON.stringify(message)),
      connect: ({ offers, ice, signal }) => (offers ? offerPeer({ ice, signal }) : answerPeer({ ice, signal })),
      onPeople: (people) => {
        state.people.value = people
        state.you.value = here.seat
        state.state.value = 'on'
        attempt = 0
      },
      onPointer: state.pointed,
      onSelection: state.selected,
      onEntries: deps.onEntries,
      onKept: deps.onKept,
      onRole: (now) => deps.onRole((role = now)),
    })
    mesh = here
    here.select(mine)
    ping = setInterval(() => opened.readyState === WebSocket.OPEN && opened.send('ping'), PING_EVERY)
    opened.onmessage = (event) => {
      if (typeof event.data !== 'string' || event.data === 'pong') return
      try {
        const message = JSON.parse(event.data) as FromLive
        here.heard(message)
        if (message.type !== 'welcome') return
        deps.onEntered()
        // A role that was changed while this browser was out is said now.
        const before = role
        role = message.seats.find((seat) => seat.id === message.you)!.role
        if (before && role !== before) deps.onRole(role)
      } catch {
        // Not a message of the room.
      }
    }
    opened.onclose = (event) => {
      clearInterval(ping)
      here.close()
      if (socket !== opened || stopped) return
      state.people.value = []
      state.pointers.value = {}
      state.selections.value = {}
      if (event.code === GONE) {
        stopped = true
        state.state.value = 'off'
        return deps.onRole(undefined)
      }
      // The server let go (a new version of it, the network): in again, a little later each time.
      state.state.value = 'starting'
      setTimeout(enter, Math.min(1000 * 2 ** attempt++, 15_000))
    }
  }
  enter()

  return {
    role: 'member',
    ...state,
    start: async () => {},
    stop() {
      stopped = true
      clearInterval(ping)
      mesh?.close()
      socket?.close()
      state.state.value = 'off'
      state.people.value = []
      state.pointers.value = {}
      state.selections.value = {}
    },
    point: (at) => mesh?.point(at),
    select(selection) {
      mine = selection
      mesh?.select(selection)
    },
    entries: (after, entries) => mesh?.entries(after, entries),
  }
}
