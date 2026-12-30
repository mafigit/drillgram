// `liveSharing`, `hostSharing` and `joinSharing` of apps/web (collab/live.ts, sharing.ts) and the
// room for the handshake (collab/rooms.ts) on the core (#120, `core.rooms`), so that the web app
// can take them in place of its own. Who is told what, and which way, is the core's (src/room);
// here are the sockets, the timers, the clock and the seal. The direct connections are given
// (`Connect`): they carry the core's frames as they are. The protocol is in docs/agents/core.md.
import type { LogEntry } from '@drillgram/model'
import type { Core, IceServer, RoomInput, RoomOpening, RoomOutput } from './index'
import { newKey, newSecret, roomOf, sealOf } from './sealed'
import type { Seal } from './sealed'
import { through } from './works'
import type { LogServer } from './workspaceLog'

/** An open direct connection to another browser: texts there and back, in order. */
export interface Wire {
  send(text: string): void
  close(): void
  onText?: (text: string) => void
  /** The other side is gone, or the connection is. Not called after `close()`. */
  onClose?: () => void
}
/** A direct connection being made: `wire` rejects when the two find no way to each other `within` that many milliseconds. */
export interface Peer {
  wire: Promise<Wire>
  /** A piece of the handshake from the other browser. */
  signalled(data: unknown): void
  close(): void
}
export type Connect = (deps: { offers: boolean; ice: IceServer[]; within: number; signal: (data: unknown) => void }) => Peer

/** What the page shows of a session; the web app's are `ref`s. */
export interface Seen {
  state: { value: 'off' | 'starting' | 'on' }
  link: { value: string | undefined }
  people: { value: unknown[] }
  you: { value: string }
  pointers: { value: Record<string, unknown> }
  selections: { value: Record<string, unknown> }
}

type Output<Do extends RoomOutput['do']> = Extract<RoomOutput, { do: Do }>
type Told = { [Do in RoomOutput['do']]?: (output: Output<Do>) => void }

/** A room of the core with its sockets, connections and waits. `address`: of a socket, by the room it is to. */
function client(core: Core, opening: RoomOpening, { seen, connect, address, seal, told }: { seen: Seen; connect: Connect; address: (room?: string) => string; seal?: Seal; told: Told }) {
  const sockets = new Map<number, { socket: WebSocket; close: () => void }>()
  const peers = new Map<number, { peer: Peer; wire?: Wire }>()
  const waits = new Map<number, ReturnType<typeof setTimeout>>()
  /** What goes to the room, one after the other: sealing takes a moment, the order must hold. */
  let sending: Promise<void> | undefined
  /** Outputs not carried out yet: one can bring an input. */
  const left: RoomOutput[] = []
  let carrying = false
  let freed = false

  const { room, outputs } = core.rooms.open(opening)
  carry(outputs)

  function give(input: RoomInput): void {
    if (!freed) carry(core.rooms.give(room, Date.now(), input).outputs)
  }

  function carry(outputs: RoomOutput[]): void {
    left.push(...outputs)
    if (carrying) return
    carrying = true
    try {
      for (let output = left.shift(); output; output = left.shift()) act(output)
    } finally {
      carrying = false
    }
  }

  /** Behind what is being sealed; at once when nothing is. */
  function inOrder(work: () => void | Promise<void>, slow = false): void {
    if (!sending && !slow) return void work()
    const mine: Promise<void> = (sending ?? Promise.resolve()).then(work).catch(() => {}).then(() => {
      if (sending === mine) sending = undefined
    })
    sending = mine
  }

  function dial({ socket, room, within, word, every }: Output<'dial'>): void {
    const opened = new WebSocket(address(room))
    const late = within === undefined ? undefined : setTimeout(() => opened.close(), within)
    const words = setInterval(() => opened.readyState === WebSocket.OPEN && opened.send(word), every)
    const over = () => {
      clearTimeout(late)
      clearInterval(words)
      sockets.delete(socket)
    }
    sockets.set(socket, { socket: opened, close: () => (over(), opened.close()) })
    opened.onopen = () => {
      clearTimeout(late)
      give({ do: 'dialled', socket })
    }
    opened.onmessage = (event) => typeof event.data === 'string' && event.data !== 'pong' && sockets.has(socket) && give({ do: 'heard', socket, text: event.data })
    opened.onclose = (event) => {
      if (!sockets.has(socket)) return
      over()
      give({ do: 'hungUp', socket, code: event.code })
    }
  }

  function direct({ way, offers, ice, within }: Output<'connect'>): void {
    // A piece of a handshake waits for nothing that is still to be carried out: it goes out at once.
    const signal = (data: unknown) => {
      if (!freed) core.rooms.give(room, Date.now(), { do: 'signal', way, data }).outputs.forEach(act)
    }
    const peer = connect({ offers, ice, within, signal })
    const known: { peer: Peer; wire?: Wire } = { peer }
    peers.set(way, known)
    peer.wire.then(
      (wire) => {
        if (peers.get(way) !== known) return wire.close()
        known.wire = wire
        wire.onText = (text) => give({ do: 'arrived', way, text })
        wire.onClose = () => {
          peers.delete(way)
          give({ do: 'disconnected', way })
        }
        give({ do: 'connected', way })
      },
      () => {
        if (peers.get(way) !== known) return
        peers.delete(way)
        give({ do: 'noWay', way })
      },
    )
  }

  function act(output: RoomOutput): void {
    switch (output.do) {
      case 'dial':
        return dial(output)
      case 'send': {
        const { socket, message } = output
        const send = (data = message.data) => {
          const to = sockets.get(socket)?.socket
          if (to?.readyState === WebSocket.OPEN) to.send(JSON.stringify({ ...message, data }))
        }
        return output.seal ? inOrder(async () => send(await seal!.seal(message.data as string)), true) : inOrder(send)
      }
      case 'hangUp':
        return inOrder(() => sockets.get(output.socket)?.close())
      case 'unseal': {
        const { way, piece } = output
        return void seal!.unseal(output.data).then(
          (text) => give({ do: 'unsealed', way, piece, text }),
          () => give({ do: 'unsealed', way, piece, text: null }),
        )
      }
      case 'connect':
        return direct(output)
      case 'signalled':
        return peers.get(output.way)?.peer.signalled(output.data)
      case 'say':
        for (const frame of output.frames) peers.get(output.way)?.wire?.send(frame)
        return
      case 'disconnect': {
        const known = peers.get(output.way)
        peers.delete(output.way)
        known?.wire?.close()
        return known?.peer.close()
      }
      case 'wait': {
        const { wait } = output
        const over = () => {
          waits.delete(wait)
          give({ do: 'waited', wait })
        }
        return void waits.set(wait, setTimeout(over, output.milliseconds))
      }
      case 'state':
        seen.state.value = output.state
        break
      case 'people':
        seen.people.value = output.people
        seen.you.value = output.you
        break
      case 'pointer':
      case 'selection': {
        const box = output.do === 'pointer' ? seen.pointers : seen.selections
        const { [output.from]: _, ...others } = box.value
        box.value = output.at === undefined ? others : { ...others, [output.from]: output.at }
        break
      }
      case 'nobody':
        seen.people.value = []
        seen.pointers.value = {}
        seen.selections.value = {}
        break
    }
    ;(told[output.do] as ((output: RoomOutput) => void) | undefined)?.(output)
  }

  return {
    give,
    /** Lets go of everything that is open. */
    free() {
      if (freed) return
      freed = true
      for (const wait of waits.values()) clearTimeout(wait)
      inOrder(() => {
        for (const { close } of [...sockets.values()]) close()
      })
      for (const { peer, wire } of peers.values()) {
        wire?.close()
        peer.close()
      }
      peers.clear()
      core.rooms.free(room)
    },
    ways: () => core.rooms.ways(room),
  }
}

const origin = () => `${location.protocol === 'https:' ? 'wss' : 'ws'}://${location.host}`
const session = (room?: string) => `${origin()}/signal/${room}`
const sessionLink = (room: string, key: string) => `${location.origin}/s/${room}#${key}`

type Role = 'owner' | 'editor' | 'viewer'

export interface LiveDeps {
  workspace: string
  seen: Seen
  connect: Connect
  role?: Role
  onEntered(): void
  onEntries(after: number, entries: LogEntry[]): void
  onKept(head: number, entries: { seq: number; entry: LogEntry }[]): void
  onRole(role: Role | undefined): void
}

/** `liveSharing`: in the room of a workspace, by account. */
export function liveSharing(core: Core, deps: LiveDeps) {
  const { give, free, ways } = client(core, { as: 'live', now: Date.now(), role: deps.role }, {
    seen: deps.seen,
    connect: deps.connect,
    address: () => `${origin()}/api/workspaces/${deps.workspace}/live`,
    told: {
      entered: () => deps.onEntered(),
      entries: ({ after, entries }) => deps.onEntries(after, entries as LogEntry[]),
      kept: ({ head, entries }) => deps.onKept(head, entries as { seq: number; entry: LogEntry }[]),
      role: ({ role }) => deps.onRole(role as Role | undefined),
      gaveUp: () => console.warn('The direct connection to somebody in this workspace opened, and nothing came over it within 3 seconds. Going through the server instead.'),
    },
  })
  return {
    role: 'member' as const,
    ...deps.seen,
    start: async () => {},
    stop() {
      give({ do: 'stop' })
      free()
    },
    point: (at?: unknown) => give({ do: 'point', at }),
    select: (selection?: unknown) => give({ do: 'select', selection }),
    entries: (after: number, entries: LogEntry[]) => give({ do: 'entries', after, entries }),
    ways,
  }
}

const statusOf = (failure: unknown) => {
  const status = (failure as { status?: unknown } | null | undefined)?.status
  return typeof status === 'number' ? { status } : {}
}

/** `hostSharing`: shares a workspace this browser keeps, by a link. */
export function hostSharing(core: Core, deps: { server: LogServer; workspace: () => string; pull: () => void; seen: Seen; connect: Connect }) {
  const { seen, server } = deps
  let sharing: ReturnType<typeof client> | undefined
  /** Lets go of the session there was, once the log answered all that its guests asked: what one of them wrote is told still. */
  let letGo = () => {}
  return {
    role: 'host' as const,
    ...seen,
    async start(name: string) {
      if (seen.state.value !== 'off') return
      seen.state.value = 'starting'
      const secret = newSecret()
      const room = await roomOf(secret)
      const linkKey = newKey()
      const seal = await sealOf(linkKey)
      await new Promise<void>((resolve, reject) => {
        let asked = 0
        let over = false
        const answer = (request: number, answered: Promise<unknown>) => {
          asked++
          void answered
            .then(
              (data) => mine.give({ do: 'answered', request, data }),
              (failure: unknown) => mine.give({ do: 'refused', request, ...statusOf(failure) }),
            )
            .then(() => --asked === 0 && over && mine.free())
        }
        letGo()
        letGo = () => {
          over = true
          if (asked === 0) mine.free()
        }
        const mine: ReturnType<typeof client> = client(core, { as: 'host', now: Date.now(), room, secret, name, workspace: deps.workspace() }, {
          seen,
          connect: deps.connect,
          address: session,
          seal,
          told: {
            state({ state }) {
              seen.link.value = state === 'on' ? sessionLink(room, linkKey) : undefined
              if (state === 'on') resolve()
            },
            failed: ({ why }) => reject(new Error(why)),
            odd: ({ why }) => reject(new Error(why)),
            read: ({ request, after }) => void answer(request, server.read(after)),
            append: ({ request, after, entries }) => void answer(request, server.append(after, entries as LogEntry[])),
            wrote: deps.pull,
          },
        })
        sharing = mine
      })
    },
    stop: () => sharing?.give({ do: 'stop' }),
    point: (at?: unknown) => sharing?.give({ do: 'point', at }),
    select: () => {},
    moved: (head: number) => sharing?.give({ do: 'moved', head }),
    /** Lets go of the core's room, once nobody asks this one anything any more. */
    free: () => letGo(),
  }
}

/** Why a link did not lead into a session. */
export class JoinFailed extends Error {
  constructor(readonly why: 'unreachable' | 'nobody' | 'full' | 'noWay') {
    super(`The session could not be joined: ${why}.`)
  }
}

/** A request the host refused, or could not be asked: a status as of a server. */
class Refused extends Error {
  constructor(readonly status: number) {
    super(`The host answered with ${status}.`)
  }
}

/** `joinSharing`: joins the session of a link. Throws `JoinFailed`. */
export async function joinSharing(core: Core, room: string, linkKey: string, name: string, ended: (why: 'bye' | 'lost') => void, { seen, connect }: { seen: Seen; connect: Connect }) {
  const seal = await sealOf(linkKey).catch(() => undefined)
  let moved = () => {}
  let asked = 0
  const waiting = new Map<number, { resolve: (data: never) => void; reject: (failure: unknown) => void }>()
  const settle = (request: number) => {
    const found = waiting.get(request)
    waiting.delete(request)
    return found
  }
  let guest!: ReturnType<typeof client>
  const ask = <T>(input: { do: 'read'; after: number } | { do: 'append'; after: number; entries: LogEntry[] } | { do: 'clear' }) =>
    new Promise<T>((resolve, reject) => {
      const request = ++asked
      waiting.set(request, { resolve, reject })
      guest.give({ ...input, request })
    })
  const workspace = await new Promise<string>((resolve, reject) => {
    guest = client(core, { as: 'guest', now: Date.now(), room, name, key: seal !== undefined }, {
      seen,
      connect,
      address: session,
      ...(seal && { seal }),
      told: {
        joined({ workspace }) {
          seen.link.value = sessionLink(room, linkKey)
          resolve(workspace)
        },
        failed({ why }) {
          guest.free()
          reject(new JoinFailed(why as JoinFailed['why']))
        },
        gaveUp: ({ why }) => console.warn(`The direct connection to the one who shares opened, ${why === 'broke' ? 'and broke before an answer came over it' : 'and no answer came over it within 3 seconds'}. Trying the meeting point instead.`),
        ended: ({ why }) => ended(why as 'bye' | 'lost'),
        moved: () => moved(),
        answered: ({ request, data }) => settle(request)?.resolve(data as never),
        refused: ({ request, status }) => settle(request)?.reject(new Refused(status)),
      },
    })
  })
  const server: LogServer = {
    read: (after) => ask({ do: 'read', after }),
    append: (after, entries) => ask({ do: 'append', after, entries }),
    clear: () => ask({ do: 'clear' }),
  }
  return {
    role: 'guest' as const,
    ...seen,
    server,
    workspace,
    onMoved: (told: () => void) => (moved = told),
    start: async () => {},
    stop: () => guest.give({ do: 'stop' }),
    /** Lets go of the core's room, once nobody asks the log anything any more. */
    free: () => guest.free(),
    point: (at?: unknown) => guest.give({ do: 'point', at }),
    select: () => {},
  }
}

/** Somebody connected to the room for the handshake; what its server is to do. */
export type Seat = { id: string; role?: 'host' | 'guest' }
export type Effect = { do: 'send'; to: string; message: { type: string } & Record<string, unknown> } | { do: 'seat'; id: string; role: 'host' | 'guest' } | { do: 'close'; id: string }

/** `onMessage` of the room for the handshake. */
export async function onMessage(core: Core, room: string, seats: readonly Seat[], from: Seat, text: string, ice: () => Promise<IceServer[]>): Promise<Effect[]> {
  const done = await through(core, core.rooms.heard({ room, seats, from, text }), (step) => (step.do === 'ice' ? ice() : roomOf(step.secret as string)))
  return done.effects as Effect[]
}

/** `onClose` of it. `seats`: who is still there. */
export const onClose = (core: Core, seats: readonly Seat[], gone: Seat) => core.rooms.rule({ op: 'left', seats, gone }) as Effect[]

/** `tidyName`, `selectionsShown` and `ROOM_NAME` of apps/web's collab/. */
export const roomRules = (core: Core) => ({
  tidyName: (typed: unknown) => core.rooms.rule({ op: 'tidyName', typed: typeof typed === 'string' ? typed : null }) as string,
  isRoom: (name: string) => core.rooms.rule({ op: 'isRoom', name }) as boolean,
  /** `has`: whether a card is on the diagram open here. */
  selectionsShown: <Person extends { id: string }>(people: readonly Person[], selections: Readonly<Record<string, unknown>>, you: string, view: string, has: (card: string) => boolean) =>
    (core.rooms.rule({ op: 'selectionsShown', people, selections, you, view }) as { person: number; card: string }[]).filter(({ card }) => has(card)).map(({ person, card }) => ({ person: people[person]!, card })),
})
