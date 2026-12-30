// `Mesh` as it was before a browser said that it is `here` (J134, 2026-12-30): what a page opened before the update
// goes on running beside the ones opened after it. Kept as it was; never changed with mesh.ts.
import type { LogEntry } from '@drillgram/model'
import type { ServerEntry } from '../../lib/workspaceLog'
import type { Peer } from '../peer'
import { relayLink, sparing } from '../relay'
import type { Relay } from '../relay'
import type { IceServer } from '../rooms'
import { entriesOf, PEOPLE_COLOURS, pointerOf, selectionOf } from '../said'
import type { Link, Person, Pointer, Selection } from '../said'

// Working together by account (J134, #86): the browsers that have one workspace open, as they
// talk to each other. The server's room of the workspace (apps/server, `api/live.go`) says who
// is there, with the name and the role it knows them by, and passes on what one browser says to
// another, saying from whom: nothing a browser says of itself is believed. The browsers then
// connect directly (WebRTC, collab/peer.ts), every one to every other, but at most 7 each: who
// comes into a room of 8 or more, and two browsers that find no direct way, talk through the
// room instead (`relay`, plain: the server is trusted with the workspace). There is no host:
// each browser writes its own changes to the server's log itself; what goes between the
// browsers is where the pointers are, and each change as it is made, to show it at once.
// No sockets here, and no WebRTC: what carries the messages is given (`MeshDeps`).

export type MemberRole = 'owner' | 'editor' | 'viewer'

/** Somebody in the room, as the server knows them. `colour`: a number no other seat has. */
export type LiveSeat = { id: string; user: string; name: string; role: MemberRole; colour: number }

/** What the room says to a browser. */
export type FromLive =
  /** To who comes in: who they are in the room, and everybody there (them too), in the order they came. */
  | { type: 'welcome'; you: string; ice: IceServer[]; seats: LiveSeat[] }
  | { type: 'joined'; seat: LiveSeat }
  | { type: 'left'; seat: string }
  | { type: 'role'; seat: string; role: MemberRole }
  /** A piece of the handshake of another browser, `from` as the server says. */
  | { type: 'signal'; from: string; data: unknown }
  /** What another browser said through the room. */
  | { type: 'relay'; from: string; data: string }
  /** What the log of the workspace kept: entries after the head this browser may have. */
  | { type: 'kept'; head: number; entries: ServerEntry[] }

/** What a browser says to the room: to another seat, always. */
export type ToLive = { type: 'signal'; to: string; data: unknown } | { type: 'relay'; to: string; data: string }

/**
 * Direct connections a browser keeps at most. The idea is y-webrtc's `maxConns` (20 to 35
 * there); here less, as every change of a diagram goes to every one of them.
 */
export const MAX_DIRECT = 7

/** What browsers say to each other. Who says it is the seat the connection is with, never what a message claims. */
type Said = { t: 'pointer'; at?: Pointer } | { t: 'selection'; at?: Selection } | { t: 'entries'; after: number; entries: LogEntry[] }

export interface MeshDeps {
  send(message: ToLive): void
  /** A direct connection to another browser: `offers` on the side that begins. */
  connect(deps: { offers: boolean; ice: IceServer[]; signal: (data: unknown) => void }): Peer
  onPeople(people: Person[]): void
  onPointer(from: string, at: Pointer | undefined): void
  /** Changes another browser wrote after the entry numbered `after`, from it directly. */
  onEntries(after: number, entries: LogEntry[]): void
  onKept(head: number, entries: ServerEntry[]): void
  /** What another seat has selected; nothing when it selects nothing, or left. */
  onSelection?(from: string, selection: Selection | undefined): void
  /** This browser's own role changed. */
  onRole?(role: MemberRole): void
}

/** Another seat, and the way to it: waiting for its offer, finding a direct way, directly, or through the room. */
type Other = { seat: LiveSeat; way: 'waiting' | 'connecting' | 'direct' | 'relay'; peer?: Peer; link?: Link; relay?: Relay }

const isObject = (value: unknown): value is Record<string, unknown> => typeof value === 'object' && value !== null
const isOffer = (data: unknown) => isObject(data) && isObject(data.description) && data.description.type === 'offer'

export class Mesh {
  private you = ''
  private ice: IceServer[] = []
  /** Everybody in the room, this browser too, in the order the server has them. */
  private seats: LiveSeat[] = []
  private others = new Map<string, Other>()
  private over = false
  /** What this browser has selected: said to each other browser as the way to it opens. */
  private selection: Selection | undefined

  constructor(private deps: MeshDeps) {}

  /** The seats this browser talks to directly. */
  direct(): string[] {
    return [...this.others.values()].filter((other) => other.way === 'direct').map((other) => other.seat.id)
  }

  /** The seats this browser talks to through the room. */
  relayed(): string[] {
    return [...this.others.values()].filter((other) => other.way === 'relay').map((other) => other.seat.id)
  }

  get people(): Person[] {
    return this.seats.map((seat) => ({ id: seat.id, name: seat.name, colour: PEOPLE_COLOURS[seat.colour % PEOPLE_COLOURS.length]!, role: seat.role }))
  }

  /** This browser's seat. */
  get seat(): string {
    return this.you
  }

  /** Something the room said. */
  heard(message: FromLive): void {
    if (this.over || !isObject(message)) return
    if (message.type === 'welcome') {
      this.you = message.you
      this.ice = message.ice
      this.seats = message.seats
      const others = message.seats.filter((seat) => seat.id !== message.you)
      // Into a room of 8 or more: through the room, to everybody.
      const crowded = others.length > MAX_DIRECT
      for (const seat of others) {
        const other = this.add(seat)
        if (crowded || this.connections() >= MAX_DIRECT) this.relay(other)
        else this.offer(other)
      }
      this.deps.onPeople(this.people)
    } else if (message.type === 'joined') {
      const crowded = this.seats.length > MAX_DIRECT
      this.seats = [...this.seats.filter((seat) => seat.id !== message.seat.id), message.seat]
      const other = this.add(message.seat)
      // Who comes begins the handshake; who is in a room of 8 or more talks through it.
      if (crowded || this.connections() >= MAX_DIRECT) this.relay(other)
      this.deps.onPeople(this.people)
    } else if (message.type === 'left') {
      const other = this.others.get(message.seat)
      if (other) this.drop(other)
      this.others.delete(message.seat)
      this.seats = this.seats.filter((seat) => seat.id !== message.seat)
      this.deps.onPointer(message.seat, undefined)
      this.deps.onSelection?.(message.seat, undefined)
      this.deps.onPeople(this.people)
    } else if (message.type === 'role') {
      this.seats = this.seats.map((seat) => (seat.id === message.seat ? { ...seat, role: message.role } : seat))
      const other = this.others.get(message.seat)
      if (other) other.seat = { ...other.seat, role: message.role }
      this.deps.onPeople(this.people)
      if (message.seat === this.you) this.deps.onRole?.(message.role)
    } else if (message.type === 'signal') {
      this.signalled(message.from, message.data)
    } else if (message.type === 'relay') {
      const other = this.others.get(message.from)
      if (!other || typeof message.data !== 'string') return
      // The other side takes this way: so does this one.
      this.relay(other)
      other.relay?.received(message.data)
    } else if (message.type === 'kept') {
      if (typeof message.head === 'number' && Array.isArray(message.entries)) this.deps.onKept(message.head, message.entries)
    }
  }

  /** Where this browser's pointer is; nowhere when it left the canvas. */
  point(at: Pointer | undefined): void {
    this.toAll({ t: 'pointer', at })
  }

  /**
   * What this browser has selected; nothing when it selects nothing (J134). Its own state, no
   * change: a viewer's is said too.
   */
  select(selection: Selection | undefined): void {
    this.selection = selection
    this.toAll({ t: 'selection', at: selection })
  }

  /** This browser's changes, on their way to the server after the entry numbered `after`. */
  entries(after: number, entries: LogEntry[]): void {
    this.toAll({ t: 'entries', after, entries })
  }

  /** This browser leaves: every connection is closed. */
  close(): void {
    this.over = true
    for (const other of this.others.values()) this.drop(other)
    this.others.clear()
  }

  /** Direct connections, made or being made. */
  private connections(): number {
    return [...this.others.values()].filter((other) => other.way === 'connecting' || other.way === 'direct').length
  }

  private add(seat: LiveSeat): Other {
    const known = this.others.get(seat.id)
    if (known) this.drop(known)
    const other: Other = { seat, way: 'waiting' }
    this.others.set(seat.id, other)
    return other
  }

  private toAll(message: Said): void {
    for (const other of this.others.values()) if (other.way === 'direct' || other.way === 'relay') other.link?.send(message)
  }

  private signal(other: Other) {
    return (data: unknown) => this.deps.send({ type: 'signal', to: other.seat.id, data })
  }

  private offer(other: Other): void {
    other.way = 'connecting'
    other.peer = this.deps.connect({ offers: true, ice: this.ice, signal: this.signal(other) })
    this.follow(other, other.peer)
  }

  private signalled(from: string, data: unknown): void {
    const other = this.others.get(from)
    if (!other) return
    if (other.peer) return other.peer.signalled(data)
    if (other.way === 'waiting' && this.connections() < MAX_DIRECT) {
      other.way = 'connecting'
      other.peer = this.deps.connect({ offers: false, ice: this.ice, signal: this.signal(other) })
      this.follow(other, other.peer)
      other.peer.signalled(data)
    } else if (other.way !== 'direct' && isOffer(data)) {
      // No more direct connections here: the other side need not wait for one.
      this.signal(other)({ unable: true })
      this.relay(other)
    }
  }

  private follow(other: Other, peer: Peer): void {
    peer.link.then(
      (link) => {
        if (this.others.get(other.seat.id) !== other || other.peer !== peer) return link.close()
        other.way = 'direct'
        other.link = link
        link.onMessage = (message) => this.said(other, message)
        this.greet(other)
        // A direct connection that breaks: on through the room.
        link.onClose = () => {
          if (this.others.get(other.seat.id) === other && other.link === link) this.relay(other)
        }
      },
      () => {
        if (this.others.get(other.seat.id) !== other || other.peer !== peer) return
        // The other side is told: it may still wait for an offer that was never made, and would
        // say nothing to this one until then.
        this.signal(other)({ unable: true })
        this.relay(other)
      },
    )
  }

  private relay(other: Other): void {
    if (other.way === 'relay' || this.over) return
    this.drop(other)
    other.way = 'relay'
    const relay = relayLink({ send: (data) => this.deps.send({ type: 'relay', to: other.seat.id, data }) })
    // Through the server, a pointer goes a few times a second: enough to follow it.
    const link = sparing(relay.link)
    link.onMessage = (message) => this.said(other, message)
    other.relay = relay
    other.link = link
    this.greet(other)
  }

  /** A way to a seat is open: it learns what this browser has selected. */
  private greet(other: Other): void {
    if (this.selection) other.link?.send({ t: 'selection', at: this.selection } satisfies Said)
  }

  /** Lets go of the ways to a seat. */
  private drop(other: Other): void {
    const { peer, link } = other
    other.peer = undefined
    other.link = undefined
    other.relay = undefined
    if (link) {
      link.onClose = undefined
      link.close()
    }
    peer?.close()
  }

  private said(other: Other, message: unknown): void {
    if (!isObject(message) || this.others.get(other.seat.id) !== other) return
    if (message.t === 'pointer') {
      const at = message.at === undefined ? undefined : pointerOf(message.at)
      if (message.at === undefined || at) this.deps.onPointer(other.seat.id, at)
    } else if (message.t === 'selection') {
      // Selecting changes nothing: a viewer's selection counts as anybody's.
      const at = message.at === undefined ? undefined : selectionOf(message.at)
      if (message.at === undefined || at) this.deps.onSelection?.(other.seat.id, at)
    } else if (message.t === 'entries') {
      // A viewer changes nothing: what comes from a seat the server named viewer is not taken.
      if (other.seat.role === 'viewer') return
      const entries = entriesOf(message.entries)
      if (entries && typeof message.after === 'number' && Number.isInteger(message.after) && message.after >= 0) this.deps.onEntries(message.after, entries)
    }
  }
}
