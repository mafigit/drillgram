// `Mesh`, `HostSession` and `GuestSession` of apps/web's collab/ on the core's rooms (#120), with
// the interfaces their own specs use: links that carry whole messages. The core has no such parts
// by themselves (a session begins with its room), so what comes before is played here, and the
// frames of a direct connection are joined and cut with the reference's own.
import { frames, joiner } from '../../../../apps/web/src/collab/frames'
import type { MeshDeps } from '../../../../apps/web/src/collab/mesh'
import type { GuestDeps, HostDeps, Link, Person, Pointer, Selection } from '../../../../apps/web/src/collab/session'
import type { LogEntry } from '@drillgram/model'
import type { Core, RoomInput, RoomOpening, RoomOutput } from '../index'

type Of<Do extends RoomOutput['do']> = Extract<RoomOutput, { do: Do }>
type Peer = { link: Promise<Link>; signalled(data: unknown): void; close(): void }

/** A room of the core whose direct connections are links. */
abstract class OnTheCore {
  protected socket = 0
  protected people_: Person[] = []
  private room: number
  private links = new Map<number, { link?: Link; peer?: Peer; join: (frame: string) => string | undefined }>()
  private left: RoomOutput[] = []
  private carrying = false
  private waits: ReturnType<typeof setTimeout>[] = []

  constructor(
    private core: Core,
    opening: RoomOpening,
  ) {
    const { room, outputs } = core.rooms.open(opening)
    this.room = room
    this.carry(outputs)
  }

  protected give(input: RoomInput): void {
    this.carry(this.core.rooms.give(this.room, Date.now(), input).outputs)
  }
  /** What a handshake says goes out before anything else: the links of the specs lose what comes to an end that is not there yet. */
  protected signal(way: number, data: unknown): void {
    for (const output of this.core.rooms.give(this.room, Date.now(), { do: 'signal', way, data }).outputs) this.act(output)
  }
  /** As js/room.ts when it lets go of a room: a wait that no longer matters is not taken back by the core. */
  protected waitForNothing = () => this.waits.splice(0).forEach(clearTimeout)
  protected ways = () => this.core.rooms.ways(this.room)

  private carry(outputs: RoomOutput[]): void {
    this.left.push(...outputs)
    if (this.carrying) return
    this.carrying = true
    for (let output = this.left.shift(); output; output = this.left.shift()) this.act(output)
    this.carrying = false
  }

  protected link(way: number, link: Link): void {
    this.links.get(way)!.link = link
    link.onMessage = (message) => {
      for (const text of frames(JSON.stringify(message) ?? 'null')) this.give({ do: 'arrived', way, text })
    }
    link.onClose = () => {
      this.links.delete(way)
      this.give({ do: 'disconnected', way })
    }
    this.give({ do: 'connected', way })
  }

  /** How a direct connection is made; without one, its link is given (`link`). */
  protected peer(_output: Of<'connect'>): Peer | undefined {
    return undefined
  }

  private act(output: RoomOutput): void {
    if (output.do === 'dial') this.socket = output.socket
    else if (output.do === 'connect') {
      const { way } = output
      this.links.set(way, { join: joiner() })
      const peer = this.peer(output)
      if (!peer) return
      this.links.get(way)!.peer = peer
      peer.link.then(
        (link) => (this.links.has(way) ? this.link(way, link) : link.close()),
        () => {
          peer.close()
          this.links.delete(way)
          this.give({ do: 'noWay', way })
        },
      )
    } else if (output.do === 'signalled') this.links.get(output.way)?.peer?.signalled(output.data)
    else if (output.do === 'say') {
      const known = this.links.get(output.way)
      for (const text of output.frames.map((frame) => known?.join(frame))) if (text !== undefined) known?.link?.send(JSON.parse(text))
    } else if (output.do === 'disconnect') {
      const known = this.links.get(output.way)
      this.links.delete(output.way)
      if (known?.link) known.link.onClose = undefined
      known?.link?.close()
      known?.peer?.close()
    } else if (output.do === 'wait') this.waits.push(setTimeout(() => this.give({ do: 'waited', wait: output.wait }), output.milliseconds))
    else {
      if (output.do === 'people') this.people_ = output.people as Person[]
      this.told(output)
    }
  }

  protected abstract told(output: RoomOutput): void
}

export const meshOn = (core: Core) =>
  class Mesh extends OnTheCore {
    constructor(private deps: MeshDeps) {
      super(core, { as: 'live', now: Date.now() })
    }
    direct = () => this.ways().direct
    relayed = () => this.ways().relayed
    get people(): Person[] {
      return this.people_
    }
    get seat(): string {
      return this.ways().seat
    }
    heard = (message: unknown) => this.give({ do: 'heard', socket: this.socket, text: JSON.stringify(message) })
    point = (at: Pointer | undefined) => this.give({ do: 'point', at })
    select = (selection: Selection | undefined) => this.give({ do: 'select', selection })
    entries = (after: number, entries: LogEntry[]) => this.give({ do: 'entries', after, entries })
    close = () => (this.give({ do: 'stop' }), this.waitForNothing())
    protected override peer({ way, offers, ice }: Of<'connect'>) {
      return this.deps.connect({ offers, ice, signal: (data) => this.signal(way, data) })
    }
    protected told(output: RoomOutput): void {
      if (output.do === 'send') this.deps.send(output.message as never)
      else if (output.do === 'people') this.deps.onPeople(output.people as Person[])
      else if (output.do === 'pointer') this.deps.onPointer(output.from, output.at as Pointer)
      else if (output.do === 'selection') this.deps.onSelection?.(output.from, output.at as Selection)
      else if (output.do === 'entries') this.deps.onEntries(output.after, output.entries as LogEntry[])
      else if (output.do === 'kept') this.deps.onKept(output.head, output.entries as never)
      else if (output.do === 'role') this.deps.onRole?.(output.role as never)
      else if (output.do === 'gaveUp') console.warn('The direct connection to somebody in this workspace opened, and nothing came over it within 3 seconds. Going through the server instead.')
    }
  }

export const hostOn = (core: Core) =>
  class HostSession extends OnTheCore {
    /** The way of the guest that came last. */
    private way = 0
    private begun = false
    constructor(private deps: HostDeps) {
      super(core, { as: 'host', now: Date.now(), room: 'room', secret: 'secret', name: deps.name, workspace: deps.workspace })
      this.give({ do: 'dialled', socket: this.socket })
      this.hear({ type: 'hosting', ice: [] })
      this.begun = true
    }
    private hear = (message: unknown) => this.give({ do: 'heard', socket: this.socket, text: JSON.stringify(message) })
    get people(): Person[] {
      return this.people_
    }
    add(id: string, link: Link): void {
      this.hear({ type: 'joined', peer: id })
      this.link(this.way, link)
    }
    moved = (head: number) => this.give({ do: 'moved', head })
    pointer = (at: Pointer | undefined) => this.give({ do: 'point', at })
    stop = () => this.give({ do: 'stop' })
    protected override peer({ way }: Of<'connect'>) {
      this.way = way
      return undefined
    }
    protected told(output: RoomOutput): void {
      if (!this.begun) return
      if (output.do === 'people') this.deps.onPeople(this.people_)
      else if (output.do === 'nobody') this.people_ = this.people_.slice(0, 1)
      else if (output.do === 'pointer') this.deps.onPointer(output.from, output.at as Pointer)
      else if (output.do === 'wrote') this.deps.wrote()
      else if (output.do === 'read' || output.do === 'append') {
        const { server } = this.deps
        const { request } = output
        ;(output.do === 'read' ? server.read(output.after) : server.append(output.after, output.entries as LogEntry[])).then(
          (data) => this.give({ do: 'answered', request, data }),
          (failure: { status?: number }) => this.give({ do: 'refused', request, status: failure.status }),
        )
      }
    }
  }

export const guestOn = (core: Core) =>
  class GuestSession extends OnTheCore {
    private way = 0
    private asked = 0
    private waiting = new Map<number, { resolve: (data: never) => void; reject: (failure: unknown) => void }>()
    private welcomed?: { resolve: (welcome: { you: string; workspace: string; people: Person[] }) => void; reject: (failure: unknown) => void }
    constructor(
      private to: Link,
      private deps: GuestDeps,
    ) {
      super(core, { as: 'guest', now: Date.now(), room: 'room', name: deps.name, key: true })
      this.give({ do: 'dialled', socket: this.socket })
      this.give({ do: 'heard', socket: this.socket, text: '{"type":"joining","ice":[]}' })
    }
    hello = () =>
      new Promise<{ you: string; workspace: string; people: Person[] }>((resolve, reject) => {
        this.welcomed = { resolve, reject }
        this.link(this.way, this.to)
      })
    private ask = (input: { do: 'read'; after: number } | { do: 'append'; after: number; entries: LogEntry[] } | { do: 'clear' }) =>
      new Promise<never>((resolve, reject) => {
        const request = ++this.asked
        this.waiting.set(request, { resolve, reject })
        this.give({ ...input, request })
      })
    server = {
      read: (after: number) => this.ask({ do: 'read', after }),
      append: (after: number, entries: LogEntry[]) => this.ask({ do: 'append', after, entries }),
      clear: () => this.ask({ do: 'clear' }),
    }
    pointer = (at: Pointer | undefined) => this.give({ do: 'point', at })
    leave = () => this.give({ do: 'stop' })
    protected override peer({ way }: Of<'connect'>) {
      this.way = way
      return undefined
    }
    protected told(output: RoomOutput): void {
      if (output.do === 'people') this.deps.onPeople(this.people_)
      else if (output.do === 'pointer') this.deps.onPointer(output.from, output.at as Pointer)
      else if (output.do === 'moved') this.deps.onMoved()
      else if (output.do === 'ended') this.deps.onEnded(output.why as 'bye' | 'lost')
      else if (output.do === 'joined') this.welcomed?.resolve({ you: output.you, workspace: output.workspace, people: this.people_ })
      else if (output.do === 'failed') this.welcomed?.reject(new Error(output.why))
      else if (output.do === 'answered') this.waiting.get(output.request)?.resolve(output.data as never)
      else if (output.do === 'refused') this.waiting.get(output.request)?.reject(Object.assign(new Error('refused'), { status: output.status }))
    }
  }
