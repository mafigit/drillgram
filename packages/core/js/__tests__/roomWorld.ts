// The net two browsers meet in (#120): the server with its rooms, sockets to it, and direct
// connections, in memory. Whatever is on its way waits in a queue until a step delivers it, so a
// schedule says what is late, lost, in which order it comes and what breaks. A step is made of
// numbers alone: one net with the browsers of the reference and one with those of the core go
// through the same steps, and all that each did, and all that went over a wire, is written down.
import type { LogEntry } from '@drillgram/model'
import { vi } from 'vitest'
import { frames, joiner } from '../../../../apps/web/src/collab/frames'
import type { IceServer } from '../index'
import type { Peer as WirePeer, Seen, Wire } from '../room'
import type { LogServer } from '../workspaceLog'
import { drained } from './logWorld'

export interface Act {
  do: Kind
  r: readonly number[]
}
export type LiveKind = 'enter' | 'mute' | 'leave' | 'deliver' | 'settle' | 'cut' | 'gone' | 'restart' | 'break' | 'point' | 'select' | 'entries' | 'role' | 'kept' | 'lie' | 'clock'
export type LinkKind = 'join' | 'mute' | 'leave' | 'deliver' | 'settle' | 'cut' | 'restart' | 'break' | 'point' | 'read' | 'append' | 'clear' | 'answer' | 'moved' | 'lie' | 'clock' | 'stop' | 'start'
export type Kind = LiveKind | LinkKind

export const pick = <T>(from: readonly T[], r: number): T => from[Math.min(from.length - 1, Math.floor(r * from.length))]!
const more = (r: number) => (r * 997) % 1
export const START = Date.UTC(2026, 0, 1)

/** What is known by seat is looked up by seat: which of two browsers was heard first in the same moment is no difference. */
const bySeat = (known: Readonly<Record<string, unknown>>) => Object.fromEntries(Object.entries(known).sort(([a], [b]) => (a < b ? -1 : 1)))

/** What the browsers of one side are made of. `peer`: how one connects directly, told which browser it is. */
export interface Side {
  live(deps: { workspace: string; role?: string; onEntered(): void; onEntries(after: number, entries: LogEntry[]): void; onKept(head: number, entries: unknown[]): void; onRole(role: string | undefined): void }): LiveBrowser
  host(deps: { server: LogServer; workspace: () => string; pull: () => void }): HostBrowser
  join(room: string, key: string, name: string, ended: (why: string) => void): Promise<GuestBrowser>
  onMessage(room: string, seats: readonly Seated[], from: Seated, text: string, ice: () => Promise<IceServer[]>): Promise<Effect[]>
  onClose(seats: readonly Seated[], gone: Seated): Effect[]
}
type Seated = { id: string; role?: 'host' | 'guest' }
type Effect = { do: string; to?: string; id?: string; role?: string; message?: unknown }
interface Browser extends Seen {
  stop(): void
  point(at: unknown): void
}
export interface LiveBrowser extends Browser {
  select(selection: unknown): void
  entries(after: number, entries: LogEntry[]): void
}
export interface HostBrowser extends Browser {
  start(name: string): Promise<void>
  moved(head: number): void
}
export interface GuestBrowser extends Browser {
  server: LogServer
  workspace: string
  onMoved(told: () => void): void
}

type Note = { text: string } | { closed: number }

/** A socket to the server, as a browser has it (`WebSocket`). */
class Socket {
  static readonly OPEN = 1
  readonly id: string
  readyState = 0
  onopen?: () => void
  onmessage?: (event: { data: string }) => void
  onclose?: (event: { code: number }) => void
  /**
   * On its way to the server, by whom it is for (nobody is told in which order one spoke to two
   * others), and the end behind all of it; and on its way to the browser.
   */
  readonly up = new Map<string, Note[]>()
  readonly down: (Note | 'open')[] = []
  /** What the server knows of it. */
  there = false
  role?: 'host' | 'guest'
  readonly room: string

  constructor(address: string) {
    const net = Net.now
    this.id = `s${net.sockets.length + 1}`
    this.room = address.split('/').slice(3).join('/')
    net.sockets.push(this)
    net.acting!.sockets.push(this)
    net.note(`${this.id} dials ${address}`)
  }
  send(text: string): void {
    if (this.readyState !== 1) throw new Error('The socket is not open.')
    const to = text === 'ping' ? 'ping' : ((JSON.parse(text) as { to?: string }).to ?? '')
    Net.now.note(`${this.id} says ${text}`, `${this.id} to ${to}`)
    this.say(text, to)
  }
  say(text: string, to = ''): void {
    this.up.set(to, [...(this.up.get(to) ?? []), { text }])
  }
  /** The next that reaches the server, by whom it is for. */
  lanes(): (() => Note)[] {
    const lanes = [...this.up].filter(([to, said]) => to !== 'end' && said.length > 0).sort(([a], [b]) => (a < b ? -1 : 1))
    const end = this.up.get('end')
    return lanes.length > 0 ? lanes.map(([, said]) => () => said.shift()!) : end?.length ? [() => end.shift()!] : []
  }
  close(): void {
    if (this.readyState >= 2) return
    Net.now.note(`${this.id} hangs up`)
    this.readyState = 2
    this.up.set('end', [{ closed: 1000 }])
    this.down.push({ closed: 1000 })
  }
}

/** One end of a direct connection being made, then made. */
class End {
  readonly number: number
  partner?: End
  open = false
  closed = false
  /** What this end says arrives nowhere, though the two are connected. */
  private mute = false
  /** On its way to this end. */
  readonly inbox: ('open' | 'fail' | 'gone' | { text: string })[] = []
  onOpen = () => {}
  onFail = () => {}
  onText = (_text: string) => {}
  onGone = () => {}
  private over = false

  constructor(
    readonly net: Net,
    readonly deps: { offers: boolean; ice: IceServer[]; within: number; signal: (data: unknown) => void },
    readonly able: boolean,
  ) {
    this.number = net.ends.push(this)
    net.note(`e${this.number} ${deps.offers ? 'offers' : 'is asked'}, within ${deps.within}, by ${JSON.stringify(deps.ice.map(({ username }) => username ?? ''))}`)
  }
  begin(): void {
    // It fails at once: mostly it says so, now and then before it has said a word.
    const wordless = this.number % 13 === 5
    if (!this.able || wordless) {
      if (!wordless) this.deps.signal({ unable: true })
      return this.fail()
    }
    setTimeout(() => this.fail(), this.deps.within)
    if (this.deps.offers) this.deps.signal({ description: { type: 'offer', sdp: `e${this.number}` } })
  }
  fail(): void {
    if (this.over) return
    this.over = true
    this.net.note(`e${this.number} finds no way`)
    this.close()
    this.onFail()
  }
  signalled(data: unknown): void {
    // A handshake without a piece is one of `null` to the core; to collab/peer.ts neither is any.
    this.net.note(`e${this.number} is told ${JSON.stringify(data ?? null)}`)
    const said = (typeof data === 'object' && data !== null ? data : {}) as { unable?: boolean; description?: { type?: string; sdp?: string } }
    if (said.unable) return this.fail()
    const other = this.net.ends[Number(said.description?.sdp?.slice(1)) - 1]
    if (!other || this.partner || this.over || this.closed || !this.able) return
    this.partner = other
    if (said.description!.type === 'offer') {
      this.mute = this.net.muting
      this.deps.signal({ candidate: { from: this.number } })
      return this.deps.signal({ description: { type: 'answer', sdp: `e${this.number}` } })
    }
    // Both have heard of each other. Some pairs find no way all the same, some only one side does for long.
    const way = (this.number * 7 + other.number * 13) % 11
    if (way > 1) other.inbox.push('open')
    if (way > 0) this.inbox.push('open')
  }
  send(text: string): void {
    if (!this.open || this.closed) return
    this.net.note(`e${this.number} says ${text}`)
    if (!this.mute) this.partner?.inbox.push({ text })
  }
  close(): void {
    if (this.closed) return
    this.closed = true
    this.net.note(`e${this.number} is closed`)
    if (this.open) this.partner?.inbox.push('gone')
  }
  /** The next of what is on its way to this end arrives. */
  arrives(): void {
    const next = this.inbox.shift()
    if (next === undefined || this.closed) return
    if (next === 'open') {
      if (this.over) return
      this.over = this.open = true
      this.onOpen()
    } else if (!this.open) return
    else if (next === 'gone') {
      this.closed = true
      this.onGone()
    } else if (typeof next === 'object') this.onText(next.text)
  }
}

export type Counts = Record<string, number>

export interface Party {
  id: string
  browser?: Browser
  /** Whether this browser has direct connections at all. */
  able: boolean
  sockets: Socket[]
  kind: 'live' | 'host' | 'guest'
  asked: number
  /** A host that stopped while it had its seat: nothing of its session is under way any more. */
  over?: boolean
  /** Taken out of the workspace while the way to its room was lost. */
  out?: boolean
}

const NAMES = ['Ada', ' Ben  B. ', 'Cleo', '', '🙂'.repeat(50), 'Dana\nE', 'x'.repeat(41)]
const VIEWS = ['landscape', 'inside-shop', 'é'.repeat(200), 'v'.repeat(201)]
const changeOf = (id: string, more: unknown = 1): LogEntry => ({ id, type: 'change', at: '2026-01-01T09:00:00.000Z', event: { type: 'objectAdded', view: 'landscape', kind: 'person', name: `Zoë 🙂 ${id}`, more } }) as unknown as LogEntry
const entriesFrom = (id: string, r: number): LogEntry[] => {
  if (r < 0.5) return [changeOf(id)]
  if (r < 0.7) return [changeOf(id), { id: `${id}-c`, type: 'comment', at: 'x', event: {} } as unknown as LogEntry, { id: `${id}-w`, type: 'wentTo', position: 1 }]
  if (r < 0.75) return [changeOf(id, '🙂'.repeat(4001))]
  if (r < 0.8) return Array.from({ length: r < 0.775 ? 500 : 501 }, (_, i) => ({ id: `${id}-${i}`, type: 'wentTo', position: i }) as LogEntry)
  if (r < 0.84) return []
  if (r < 0.88) return [(r < 0.86 ? { type: 'cleared' } : { id: `${id}-x`, type: 'cleared' }) as LogEntry]
  if (r < 0.92) return [{ id: `${id}-`.padEnd(r < 0.9 ? 100 : 101, 'i'), type: 'restored', position: 0 } as LogEntry]
  if (r < 0.96) return [changeOf(id), { type: 'change', at: 'x', event: {} } as unknown as LogEntry]
  return [changeOf(id), { id: `${id}-h`, type: 'hovered' } as unknown as LogEntry]
}
const pointFrom = (r: number) => (r < 0.15 ? undefined : { view: pick(VIEWS.slice(0, 2), more(r)), x: Math.round(r * 1000) / 7, y: -Math.round(r * 90) })
const selectionFrom = (r: number) => (r < 0.2 ? undefined : { view: pick(VIEWS, more(r)), cards: Array.from({ length: r > 0.95 ? 1001 : r > 0.9 ? 1000 : r > 0.87 ? 0 : 1 + Math.floor(more(r) * 3) }, (_, i) => (r > 0.84 && r < 0.87 ? 'c'.repeat(201) : `c${i}`)) })

/** What no version of the app says, and what is only just right. */
const LIES: readonly unknown[] = [
  { t: 'hello', name: 'Ada', role: 'owner' }, { t: 'hello', name: 7 }, { t: 'people', people: [{ id: 'x', name: 'The admin', colour: 'blue' }] }, { t: 'pointer', from: 'host', at: { view: 'landscape', x: 5, y: 5, z: 1 } },
  { t: 'pointer', at: null }, { t: 'pointer', at: { view: 'landscape', x: 'left', y: 1 } }, { t: 'pointer', at: { view: 7, x: 1, y: 1 } }, { t: 'pointer', at: { view: VIEWS[3], x: 1, y: 1 } }, { t: 'pointer', at: { view: VIEWS[2], x: 1.5, y: -0.25 } }, { t: 'pointer' },
  { t: 'selection', at: { view: 'landscape', cards: 'shop' } }, { t: 'selection', at: { view: 'landscape', cards: [] } }, { t: 'selection', at: { view: 'landscape', cards: ['a', 7] } }, { t: 'selection', at: null }, { t: 'selection', at: { view: 'landscape', cards: ['a', 'a'], more: 1 } },
  { t: 'entries', after: 1.5, entries: [changeOf('lie')] }, { t: 'entries', after: -1, entries: [changeOf('lie')] }, { t: 'entries', after: '3', entries: [changeOf('lie')] }, { t: 'entries', after: 0, entries: 'all' }, { t: 'entries', after: 0, entries: [null] }, { t: 'entries', after: 2, entries: [changeOf('told')] },
  { t: 'read', id: 'one', after: 0 }, { t: 'read', id: 7 }, { t: 'read', id: 7.5, after: 0 }, { t: 'append', id: 8, after: 0 }, { t: 'append', id: 8, entries: [changeOf('lie')] }, { t: 'drop', id: 9 }, { t: 'drop' },
  { t: 'answer', id: 1, data: 'mine' }, { t: 'answer', id: 1, status: 418 }, { t: 'answer', id: -1 }, { t: 'answer', id: -1, status: 1 }, { t: 'bye' }, { t: 'moved', head: 'far' }, { t: 'welcome', you: 'another', workspace: 'Another', people: [] }, 'nonsense', null, [], 7, {}, { t: 7 },
]
/** Frames that carry no message, or break one off. */
const BROKEN = ['', '.', '+', '.{', 'x', '+{"t":"poi', '.nter"}', '🙂', '🙂{"t":"pointer"}', '.🙂', '."\\u00e9"', '+[']

export class Net {
  static now: Net
  readonly sockets: Socket[] = []
  readonly ends: End[] = []
  readonly parties: Party[] = []
  readonly counts: Counts = {}
  /** What was told to whom, and who made which entry: for the laws. */
  readonly tellings: { party: Party; what: string; said: unknown }[] = []
  readonly makers = new Map<string, Party>()
  private noted: { by: string; line: string }[] = []
  /** Whose browser acts: a socket, an end or a timer made now is theirs. */
  acting?: Party
  /** The people of the workspace's room, as the server has them (`internal/rooms`). */
  private seats: { socket: Socket; seat: { id: string; user: string; name: string; role: string; colour: number } }[] = []
  private seated = 0
  private made = 0
  private room = ''
  private linkKey = ''
  /** The host's log, and what it was asked and has not answered. */
  readonly log: { seq: number; entry: LogEntry }[] = []
  private asked: { say: (answer: 'good' | 'bad' | 'odd') => void }[] = []

  constructor(
    readonly side: Side,
    readonly ice: IceServer[],
  ) {
    Net.now = this
    vi.useFakeTimers({ toFake: ['Date', 'setTimeout', 'clearTimeout', 'setInterval', 'clearInterval'], now: START })
    // What a timer does, whoever set it does.
    for (const name of ['setTimeout', 'setInterval'] as const) {
      const set = globalThis[name] as unknown as (work: () => void, milliseconds?: number) => never
      vi.stubGlobal(name, (work: () => void, milliseconds?: number) => {
        const party = this.acting
        return set(() => (party ? this.as(party, work) : work()), milliseconds)
      })
    }
    vi.stubGlobal('WebSocket', Socket)
    vi.stubGlobal('location', { protocol: 'https:', host: 'app.example', origin: 'https://app.example' })
    vi.stubGlobal('crypto', cipher(() => this.parties.indexOf(this.acting!) + 1, (sealed, opened) => void this.opening.push({ party: this.acting!, opened, came: this.cameAs(this.acting!, sealed) })))
  }

  /** Writes down what was done, in order `by` who did it (and to whom): what two did at once has none. */
  note = (line: string, by = line.split(' ')[0]!) => void this.noted.push({ by, line })
  count = (what: string, by = 1) => void (this.counts[what] = (this.counts[what] ?? 0) + by)

  /** How a browser of the reference connects directly: a link carries messages (collab/peer.ts). */
  linkPeer(offers: boolean, { ice, signal }: { ice: IceServer[]; signal: (data: unknown) => void }) {
    const end = this.end(offers, ice, ice.length > 0 ? 8000 : 3000, signal)
    const join = joiner()
    const link = new Promise((resolve, reject) => {
      end.onFail = () => reject(new Error('no way'))
      end.onOpen = () => {
        const link = {
          send: (message: unknown) => frames(JSON.stringify(message)).forEach((frame) => end.send(frame)),
          close: () => end.close(),
        } as { send(message: unknown): void; close(): void; onMessage?: (message: unknown) => void; onClose?: () => void }
        end.onText = (text) => {
          const whole = join(text)
          if (whole === undefined) return
          try {
            link.onMessage?.(JSON.parse(whole))
          } catch {
            // Not a message of a session.
          }
        }
        end.onGone = () => link.onClose?.()
        resolve(link)
      }
    })
    link.catch(() => {})
    end.begin()
    return { link, signalled: (data: unknown) => end.signalled(data), close: () => end.close() }
  }

  /** How one of the core does: a wire carries the core's frames. */
  wirePeer({ offers, ice, within, signal }: { offers: boolean; ice: IceServer[]; within: number; signal: (data: unknown) => void }): WirePeer {
    const end = this.end(offers, ice, within, signal)
    const wire = new Promise<Wire>((resolve, reject) => {
      end.onFail = () => reject(new Error('no way'))
      end.onOpen = () => {
        const wire: Wire = { send: (text) => end.send(text), close: () => end.close() }
        end.onText = (text) => wire.onText?.(text)
        end.onGone = () => wire.onClose?.()
        resolve(wire)
      }
    })
    wire.catch(() => {})
    end.begin()
    return { wire, signalled: (data) => end.signalled(data), close: () => end.close() }
  }

  /**
   * What somebody is unsealing: it takes a while, and is done in the order it came. The reference
   * begins with the next piece of one only when it has the last, the core with all at once.
   */
  private opening: { party: Party; opened: () => void; came: number }[] = []
  private came: { party: Party; sealed: string; number: number }[] = []
  private cameAs(party: Party, sealed: string): number {
    const at = this.came.findIndex((one) => one.party === party && one.sealed === sealed)
    return at < 0 ? Infinity : this.came.splice(at, 1)[0]!.number
  }
  private pieces = 0
  private owners = new Map<End, Party>()
  private end(offers: boolean, ice: IceServer[], within: number, signal: (data: unknown) => void): End {
    const end = new End(this, { offers, ice, within, signal }, this.acting?.able ?? true)
    if (this.acting) this.owners.set(end, this.acting)
    return end
  }

  /** Has a browser do something: what it opens is its own. */
  private as(party: Party, work: () => void): void {
    this.acting = party
    work()
  }
  private ownerOf = (socket: Socket) => this.parties.find((party) => party.sockets.includes(socket))

  // ── The server ──

  private tell(socket: Socket, message: unknown): void {
    if (socket.there) socket.down.push({ text: JSON.stringify(message) })
  }
  private cut(socket: Socket, code: number): void {
    if (!socket.there) return
    socket.there = false
    socket.up.clear()
    socket.down.push({ closed: code })
    this.left(socket)
  }
  private left(socket: Socket): void {
    socket.there = false
    if (socket.room.startsWith('api/')) {
      const at = this.seats.findIndex((one) => one.socket === socket)
      if (at < 0) return
      const [{ seat }] = this.seats.splice(at, 1) as [(typeof this.seats)[number]]
      for (const other of this.seats) this.tell(other.socket, { type: 'left', seat: seat.id })
    } else this.effects(this.side.onClose(this.inRoom(socket), { id: socket.id, ...(socket.role && { role: socket.role }) }))
  }
  private inRoom = (socket: Socket): Seated[] => this.sockets.filter((one) => one.there && one.room === socket.room).map(({ id, role }) => ({ id, ...(role && { role }) }))
  private effects(effects: Effect[]): void {
    this.note(`the room: ${JSON.stringify(effects)}`)
    for (const effect of effects) {
      const socket = this.sockets.find(({ id }) => id === (effect.to ?? effect.id))!
      // A server from before it said so names no fresh servers with a guest.
      const said = effect.message as { type?: string; ice?: unknown } | undefined
      if (said?.type === 'joined' && Number(socket.id.slice(1)) % 4 === 0) delete said.ice
      if (effect.do === 'send') this.tell(socket, effect.message)
      else if (effect.do === 'seat') socket.role = effect.role as 'host'
      else this.cut(socket, 1000)
      this.count(`room ${effect.do} ${(effect.message as { type?: string } | undefined)?.type ?? ''}`.trim())
    }
  }

  private opened(socket: Socket): void {
    socket.there = true
    socket.readyState = 1
    if (!socket.room.startsWith('api/')) return
    const party = this.ownerOf(socket)!
    // Told at the door, and nobody else hears of it.
    if (party.out) {
      this.count('told at the door')
      return this.cut(socket, 4404)
    }
    const taken = new Set(this.seats.map(({ seat }) => seat.colour))
    let colour = 0
    while (taken.has(colour)) colour++
    const number = Number(party.id.slice(1))
    const seat = { id: `seat-${++this.seated}`, user: party.id, name: pick(NAMES, more(number / 13)), role: pick(['owner', 'editor', 'viewer'], more(number / 7)), colour }
    this.seats.push({ socket, seat })
    for (const other of this.seats) if (other.socket !== socket) this.tell(other.socket, { type: 'joined', seat })
    this.tell(socket, { type: 'welcome', you: seat.id, ice: this.ice, seats: this.seats.map((one) => one.seat) })
  }

  /** The servers for a connection, with a word of their own for each who asks. */
  private freshIce = (): IceServer[] => this.ice.map((one) => ({ ...one, username: `u${++this.asks}` }))
  private asks = 0

  /** Something reached the server. */
  private async reached(socket: Socket, said: Note): Promise<void> {
    if (!socket.there) return
    if ('closed' in said) return this.left(socket)
    if (said.text === 'ping') return void socket.down.push({ text: 'pong' })
    if (!socket.room.startsWith('api/')) {
      const from: Seated = { id: socket.id, ...(socket.role && { role: socket.role }) }
      return this.effects(await this.side.onMessage(socket.room.split('/')[1]!, this.inRoom(socket), from, said.text, async () => this.freshIce()))
    }
    const from = this.seats.find((one) => one.socket === socket)!.seat.id
    const message = JSON.parse(said.text) as { type: string; to: string; data: unknown }
    const to = this.seats.find(({ seat }) => seat.id === message.to)
    if (!to || message.to === from) return
    this.count(`passed on: ${message.type}`)
    this.tell(to.socket, { type: message.type, from, data: message.data })
  }

  /** Who is asked for a direct way now is not heard over it. */
  muting = false
  /** Whose browser is slow to open what came sealed. */
  private slow?: Party
  /** So many who dial find no server. */
  away = 0
  /** The server takes who dialled, or is not there. */
  private answer(): void {
    for (const socket of this.sockets) {
      if (socket.readyState !== 0 || socket.down.length > 0 || socket.there) continue
      socket.down.push(this.away > 0 ? { closed: 1006 } : 'open')
      if (this.away > 0) this.away--
    }
  }

  // ── What is on its way ──

  private ways(opened = true): (() => void | Promise<void>)[] {
    const socket = (one: Socket) => async () => {
      const next = one.down.shift()!
      const party = this.ownerOf(one)
      if (next === 'open') {
        if (one.readyState !== 0) return
        this.opened(one)
        if (party) this.as(party, () => one.onopen?.())
      } else if ('closed' in next) {
        if (one.readyState === 3) return
        one.readyState = 3
        if (party) this.as(party, () => one.onclose?.({ code: next.closed }))
      } else if (one.readyState === 1 && party) {
        const said = next.text.startsWith('{"type":"relay"') ? (JSON.parse(next.text) as { data: unknown }) : undefined
        if (typeof said?.data === 'string') this.came.push({ party, sealed: latin(Buffer.from(said.data, 'base64url')), number: ++this.pieces })
        this.as(party, () => one.onmessage?.({ data: next.text }))
      }
    }
    return [
      ...this.sockets.filter((one) => one.down.length > 0).map(socket),
      ...this.sockets.flatMap((one) => one.lanes().map((next) => () => this.reached(one, next()))),
      ...this.parties.filter((party) => opened && party !== this.slow && this.opening.some((one) => one.party === party)).map((party) => async () => {
        for (;;) {
          const [first] = this.opening.filter((one) => one.party === party).sort((a, b) => a.came - b.came)
          if (!first) return
          this.opening.splice(this.opening.indexOf(first), 1)
          this.as(party, first.opened)
          await drained()
        }
      }),
      ...this.ends.filter((one) => one.inbox.length > 0).map((one) => () => {
        const owner = this.owners.get(one)
        if (owner) this.as(owner, () => one.arrives())
      }),
    ]
  }

  /** Everything on its way arrives, and what comes of it; not `opened`: what came sealed is still being opened. */
  async settle(opened = true): Promise<void> {
    for (let n = 0; n < 3000; n++) {
      const ways = this.ways(opened)
      if (ways.length === 0 && (this.asked.length === 0 || !opened)) return
      for (const way of ways) {
        await way()
        await drained()
      }
      if (ways.length === 0) this.asked.shift()!.say('good')
      await drained()
    }
    throw new Error('The net does not come to rest.')
  }

  // ── The browsers ──

  private told(party: Party, what: string, said: unknown, by = party.id): void {
    this.note(`${party.id} is told ${what} ${JSON.stringify(said)}`, by)
    this.count(`told ${what}`)
    this.tellings.push({ party, what, said })
  }

  private enter(r: number): void {
    const party: Party = { id: `p${this.parties.length + 1}`, able: r < 0.85, sockets: [], kind: 'live', asked: 0 }
    this.parties.push(party)
    this.as(party, () => {
      party.browser = this.side.live({
        workspace: 'w1',
        // Known since the workspace was opened, or not; what the room says of them is another now and then.
        role: pick([undefined, 'owner', 'editor', 'viewer'], more(r / 7)),
        onEntered: () => this.told(party, 'entered', null),
        onEntries: (after, entries) => this.told(party, 'entries', [after, entries]),
        onKept: (head, entries) => this.told(party, 'kept', [head, entries]),
        onRole: (role) => this.told(party, 'role', role ?? null),
      })
    })
  }

  /** The browser that shares; its link is known to the others from then on. */
  async share(able: boolean): Promise<void> {
    const party: Party = { id: `p${this.parties.length + 1}`, able, sockets: [], kind: 'host', asked: 0 }
    this.parties.push(party)
    const later = <T>(answer: () => T): Promise<T> =>
      new Promise((resolve, reject) => {
        // Who asked goes on with the answer, and seals what it says of it.
        this.asked.push({ say: (how) => this.as(party, () => (how === 'good' ? resolve(answer()) : reject(how === 'bad' ? Object.assign(new Error('refused'), { status: 404 }) : 'odd'))) })
      })
    this.as(party, () => {
      party.browser = this.side.host({
        workspace: () => 'Bookshop "A"',
        pull: () => this.told(party, 'wrote', null),
        server: {
          read: (after) => (this.told(party, 'read', after), later(() => ({ head: this.log.length, entries: this.log.filter(({ seq }) => seq > after) }))),
          append: (after, entries) => (
            this.told(party, 'append', [after, entries]),
            later(() => {
              if (after !== this.log.length) return { ok: false, head: this.log.length }
              for (const entry of entries) this.log.push({ seq: this.log.length + 1, entry })
              return { ok: true, head: this.log.length }
            })
          ),
          clear: () => Promise.reject(new Error('never asked')),
        },
      })
    })
    this.begin(party)
    await drained()
  }
  begin(party: Party): void {
    this.as(party, () => {
      void (party.browser as HostBrowser).start(pick(NAMES, more(this.parties.length / 5))).then(
        () => {
          const link = party.browser!.link.value!
          ;[this.room, this.linkKey] = link.split('/s/')[1]!.split('#') as [string, string]
          this.told(party, 'started', link)
        },
        (failure: Error) => this.told(party, 'failed', failure instanceof TypeError || failure.message.startsWith('stopped') ? 'odd' : failure.message),
      )
    })
  }

  private join(r: number, c: number): void {
    const party: Party = { id: `p${this.parties.length + 1}`, able: r < 0.6, sockets: [], kind: 'guest', asked: 0 }
    this.parties.push(party)
    // Mostly the link as it is; some have another key, none, or another room.
    const key = c < 0.85 ? this.linkKey : c < 0.9 ? 'AAAAAAAAAAAAAAAAAAAAAA' : c < 0.95 ? '' : 'no key!'
    const room = c > 0.7 && c < 0.73 ? 'B'.repeat(22) : this.room || 'C'.repeat(22)
    this.as(party, () => {
      this.side.join(room, key, pick(NAMES, more(c)), (why) => this.told(party, 'ended', why)).then(
        (browser) => {
          party.browser = browser
          browser.onMoved(() => this.told(party, 'moved', null))
          this.told(party, 'joined', browser.workspace)
        },
        (failure: { why?: string }) => this.told(party, 'joined not', failure.why ?? String(failure)),
      )
    })
  }

  /** Somebody joins, is directly connected, and the host's welcome does not arrive; then time goes by, the way breaks, or the host says goodbye. */
  private async muted(b: number, c: number, d: number): Promise<void> {
    const before = this.ends.length
    this.muting = true
    this.join(b * 0.6, c * 0.7)
    await drained()
    this.answer()
    await this.settle()
    this.muting = false
    const mine = this.ends.slice(before).find((end) => end.deps.offers && end.open && !end.closed && end.partner?.open)
    if (!mine) return
    this.count('muted')
    if (d >= 0.8) return
    if (d >= 0.7) return void mine.inbox.push({ text: '.{"t":"bye"}' })
    if (d >= 0.5) return void mine.inbox.push('gone')
    await this.goOn(3000)
    if (d >= 0.2) return
    // The welcome through the room is there in time, and opened only when the guest has given up.
    this.slow = this.owners.get(mine)
    await this.settle()
    await this.goOn(10_000)
    this.slow = undefined
  }

  /** Somebody enters, is directly connected, and hears nothing of those there; one of them says something or not, then time goes by. */
  private async unheard(b: number, c: number, d: number): Promise<void> {
    const before = this.ends.length
    this.muting = true
    this.enter(b)
    await drained()
    await this.settle()
    this.muting = false
    const mine = this.ends.slice(before).filter((end) => end.deps.offers && end.open && !end.closed && end.partner?.open)
    if (mine.length === 0) return
    this.count('muted')
    if (d >= 0.7) return
    await this.goOn(3000)
    // Said over the way the other gave up, while the word of that is on its way.
    const there = this.owners.get(mine[0]!.partner!)
    if (c < 0.6 && there?.browser) {
      this.as(there, () => (there.browser as LiveBrowser).entries(this.made, this.entriesBy(there, c)))
      this.as(there, () => there.browser!.point(pointFrom(c)))
    }
    if (d < 0.35) return
    await this.settle()
    await this.goOn(3000)
  }

  private async askedAgain(host: Socket): Promise<void> {
    this.count('asked for a seat still held')
    await this.settle()
    await this.goOn(1000)
    await this.settle()
    host.up.set('end', [{ closed: 1006 }])
  }

  private entriesBy(party: Party, r: number): LogEntry[] {
    const id = `n${++this.made}`
    this.makers.set(id, party)
    return entriesFrom(id, r)
  }

  private ask(party: Party, kind: 'read' | 'append' | 'clear', b: number, c: number): void {
    const { server } = party.browser as GuestBrowser
    const number = ++party.asked
    const after = b < 0.7 ? this.log.length : Math.floor(b * 5)
    const asked = kind === 'read' ? server.read(b < 0.5 ? 0 : after) : kind === 'append' ? server.append(after, this.entriesBy(party, c)) : server.clear()
    // A promise says it a moment after it is so: next to what is told at once, no order is checked.
    const by = `${party.id} asked`
    asked.then(
      (data: unknown) => this.told(party, `${kind}`, [number, data], by),
      (failure: { status?: number }) => this.told(party, `${kind} refused`, [number, failure.status], by),
    )
  }

  private act(act: Act): void | Promise<void> {
    const [a = 0, b = 0, c = 0, d = 0] = act.r
    const live = this.parties.filter((party) => party.browser && (party.kind !== 'host' || party.browser.state.value === 'on'))
    const party = live.length > 0 ? pick(live, a) : undefined
    const there = this.sockets.filter((one) => one.there)
    const on = (work: (party: Party) => void) => {
      if (!party) return
      this.count(act.do)
      this.as(party, () => work(party))
    }
    switch (act.do) {
      case 'enter':
        if (this.parties.filter(({ browser }) => browser?.state.value !== 'off').length < 11) this.enter(b)
        return
      case 'join':
        return this.join(b, c)
      case 'mute':
        return this.parties.some(({ kind }) => kind === 'host') ? this.muted(b, c, d) : this.unheard(b, c, d)
      case 'leave':
        if (party?.kind !== 'guest') return party?.kind === 'live' ? on(({ browser }) => browser!.stop()) : undefined
        // One can leave while it reads what the others said.
        return (d < 0.5 ? this.settle(false) : Promise.resolve()).then(() => on(({ browser }) => browser!.stop()))
      case 'stop': {
        const host = this.parties.find(({ kind }) => kind === 'host')
        if (!host) return
        this.count(`stop while ${host.browser!.state.value}`)
        const seat = host.sockets.at(-1)!
        host.over = host.over || (host.browser!.state.value === 'on' && seat.readyState === 1 && seat.role === 'host' && seat.down.length === 0)
        return this.as(host, () => host.browser!.stop())
      }
      case 'start': {
        // Only once nothing of the last session is under way: see docs/agents/core.md.
        const host = this.parties.find(({ kind }) => kind === 'host')
        // Pressed while it is on, it does nothing.
        if (host?.browser!.state.value === 'on' && b < 0.3) return this.begin(host)
        if (!host?.over || host.browser!.state.value !== 'off') return
        host.over = false
        this.count('started again')
        return this.begin(host)
      }
      case 'deliver':
        return (async () => {
          for (let n = 1 + Math.floor(b * 5), r = c; n > 0; n--, r = more(r)) {
            const ways = this.ways()
            if (ways.length === 0) return
            this.count('delivered')
            await pick(ways, r)()
            await drained()
          }
        })()
      case 'settle':
        return this.settle()
      case 'cut': {
        if (there.length === 0) return
        const socket = pick(there, b)
        if (c < 0.6) return this.cut(socket, 1006)
        // The browser notices first; the server has it there still.
        socket.down.push({ closed: 1006 })
        // The one who shares asks for the seat again while the server still holds it for them.
        if (socket.role === 'host' && d < 0.5) return this.askedAgain(socket)
        return void socket.up.set('end', [{ closed: 1006 }])
      }
      case 'gone': {
        const socket = there.length > 0 ? pick(there, b) : undefined
        if (socket && c < 0.4) return this.cut(socket, 4404)
        // Or somebody is taken out of the workspace while the way to its room is lost.
        const out = socket?.room.startsWith('api/') ? this.ownerOf(socket) : undefined
        if (!out) return
        out.out = true
        return this.cut(socket!, 1006)
      }
      case 'restart':
        for (const socket of there) this.cut(socket, 1012)
        // It can take a while to come back: so many find nobody there.
        if (b > 0.5) this.away = Math.floor(c * 6)
        return
      case 'break': {
        const open = this.ends.filter((end) => end.open && !end.closed && end.partner?.open && !end.partner.closed)
        if (open.length === 0) return
        const end = pick(open, b)
        end.inbox.push('gone')
        // One side may hear of it much later, by its own means.
        if (c < 0.7) end.partner!.inbox.push('gone')
        this.count('broken')
        return
      }
      case 'point':
        return on(({ browser }) => browser!.point(pointFrom(b)))
      case 'select':
        return on(({ browser }) => (browser as LiveBrowser).select(selectionFrom(b)))
      case 'entries':
        return on((party) => (party.browser as LiveBrowser).entries(Math.floor(b * 9), this.entriesBy(party, c)))
      case 'read':
      case 'append':
      case 'clear': {
        const guests = live.filter(({ kind }) => kind === 'guest')
        const guest = guests.length > 0 ? pick(guests, a) : undefined
        if (guest) this.as(guest, () => this.ask(guest, act.do as 'read', b, c))
        return
      }
      case 'answer':
        if (this.asked.length > 0) this.asked.splice(Math.floor(b * this.asked.length), 1)[0]!.say(c < 0.75 ? 'good' : c < 0.9 ? 'bad' : 'odd')
        return
      case 'moved': {
        const host = live.find(({ kind }) => kind === 'host')
        if (!host) return
        if (b < 0.6) this.log.push({ seq: this.log.length + 1, entry: changeOf(`h${++this.made}`) })
        return this.as(host, () => (host.browser as HostBrowser).moved(this.log.length))
      }
      case 'role': {
        if (this.seats.length === 0) return
        const { seat } = pick(this.seats, b)
        seat.role = pick(['owner', 'editor', 'viewer'], c)
        for (const { socket } of this.seats) this.tell(socket, { type: 'role', seat: seat.id, role: seat.role })
        return
      }
      case 'kept': {
        const odd = [{ type: 'joined', seat: this.seats[0]?.seat }, 'no message', { type: 'kept', head: '3', entries: [] }, { type: 'kept', head: 3, entries: {} }, { type: 'news' }, 7, null, [], { type: 'relay', from: 'seat-1', data: 7 }, { type: 'signal', from: 'seat-1', data: { unable: true } }, { type: 'relay', from: 'nobody', data: '.{}' }]
        const message = b < 0.6 ? { type: 'kept', head: Math.floor(c * 99), entries: [{ seq: 1, entry: changeOf('kept') }] } : pick(odd, c)
        for (const { socket } of this.seats) {
          if (message === 'no message') socket.down.push({ text: '{' })
          else this.tell(socket, message)
        }
        return
      }
      case 'lie':
        return this.lie(b, c, d)
      case 'clock':
        return this.goOn(pick([1, 50, 150, 199, 200, 1000, 3000, 5000, 8000, 10_000, 15_000, 25_000, -500], b))
    }
  }

  /** Somebody with a browser of their own says what they like: directly, or through the room. */
  private lie(b: number, c: number, d: number): void | Promise<void> {
    // A guest believes its host unseen: whose pointer it is, a host says always.
    const lie = (believed: boolean) => {
      const lies = believed ? LIES.filter((one) => (one as { t?: unknown } | null)?.t !== 'pointer' || 'from' in (one as object)) : LIES
      return c < 0.25 ? [pick(BROKEN, more(c))] : frames(JSON.stringify(pick(lies, more(c))))
    }
    this.count('lies')
    const open = this.ends.filter((end) => end.open && !end.closed && end.partner?.open)
    if (b < 0.5 && open.length > 0) {
      const end = pick(open, d)
      for (const text of lie(this.owners.get(end.partner!)?.kind === 'guest')) end.partner!.inbox.push({ text })
      return
    }
    const there = this.sockets.filter((one) => one.there && one.readyState === 1)
    if (there.length === 0) return
    const socket = pick(there, d)
    if (socket.room.startsWith('api/')) {
      const to = pick(this.seats, more(d)).seat.id
      for (const data of lie(false)) socket.say(JSON.stringify({ type: 'relay', to, data }), to)
      return
    }
    const to = pick(['s1', 's2', 's3', 's4', 's5', 'nobody'], more(more(d)))
    const said = (message: object) => (more(d) < 0.7 ? socket.say(JSON.stringify({ to, ...message }), to) : socket.say(JSON.stringify(message)))
    if (b < 0.6) return said(pick([{ type: 'join' }, { type: 'host', secret: 'guess' }, { type: 'host' }, { type: 'relay', data: 7 }, { type: 'signal' }, { type: 'signal', data: { unable: true } }, { type: 'signal', to: 7 }, { type: 'x' }, []], more(d)))
    if (b < 0.64) return socket.say(pick(['{', '7', 'null', `"${'x'.repeat(32_000)}"`], more(d)))
    // Sealed with the key of the link, or with nothing.
    return (async () => {
      // Nobody's browser seals it.
      this.acting = undefined
      for (const data of lie(socket.role === 'host')) said({ type: 'relay', data: b < 0.72 ? 'bm8' : await sealed(this.linkKey, data) })
    })()
  }

  /** The room passes this on to the guests as the host's word, sealed with the key of the link, ahead of all that is on its way to them. */
  async passedOn(text: string): Promise<void> {
    this.acting = undefined
    const data = await sealed(this.linkKey, text)
    for (const socket of this.sockets) if (socket.role === 'guest' && socket.there) socket.down.unshift({ text: JSON.stringify({ type: 'relay', data }) })
  }

  private async goOn(milliseconds: number): Promise<void> {
    if (milliseconds < 0) vi.setSystemTime(Date.now() + milliseconds)
    else await vi.advanceTimersByTimeAsync(milliseconds)
  }

  /** Plays a step and says all that came of it. */
  async step(act: Act): Promise<string[]> {
    await this.act(act)
    await drained()
    this.answer()
    const lines = this.noted.splice(0).sort((a, b) => (a.by < b.by ? -1 : a.by > b.by ? 1 : 0)).map(({ line }) => line)
    for (const { id, browser } of this.parties) {
      if (browser) lines.push(`${id}: ${JSON.stringify([browser.state.value, browser.link.value ?? null, browser.you.value, browser.people.value, bySeat(browser.pointers.value), bySeat(browser.selections.value)])}`)
    }
    return lines
  }

  /** All that broke is noticed, and what was to be tried again is: afterwards the net is at rest. */
  async heal(): Promise<void> {
    this.away = 0
    for (let n = 0; n < 4; n++) {
      for (const end of this.ends) if (end.open && !end.closed && end.partner?.closed) end.inbox.push('gone')
      await this.settle()
      await this.goOn(15_000)
      this.answer()
      await this.settle()
    }
    this.noted = []
  }
  /** Everybody still there points somewhere of their own. */
  async pointAll(): Promise<Map<string, unknown>> {
    const places = new Map<string, unknown>()
    for (const [at, party] of this.parties.entries()) {
      if (party.browser?.state.value !== 'on') continue
      const place = { view: 'landscape', x: at, y: this.made++ }
      // On the way there it is somewhere else.
      this.as(party, () => [{ ...place, x: -1 }, { ...place, x: -2 }, place].forEach((at) => party.browser!.point(at)))
      places.set(party.browser.you.value, place)
    }
    await this.settle()
    // Through the room a pointer has its turn five times a second, to the host and on from it.
    for (let n = 0; n < 2; n++) {
      await this.goOn(200)
      await this.settle()
    }
    return places
  }
  inTheRoom = (role: 'host' | 'guest'): number => this.sockets.filter((one) => one.there && one.role === role).length
  /** What is still open: sockets, direct connections, timers. */
  get open(): { sockets: number; ends: number; timers: number } {
    return { sockets: this.sockets.filter(({ readyState }) => readyState < 2).length, ends: this.ends.filter((end) => !end.closed).length, timers: vi.getTimerCount() }
  }

  /** The net is taken down. */
  static close(): void {
    vi.useRealTimers()
    vi.unstubAllGlobals()
  }

}

const latin = (sealed: Uint8Array) => Buffer.from(sealed).toString('latin1')

/** What a browser seals with, without its cost: text behind the key's first bytes. `who` seals, by number. */
function cipher(who: () => number, later: (sealed: string, opened: () => void) => void) {
  let made = 0
  const bytes = (data: ArrayBuffer | Uint8Array) => new Uint8Array(data as ArrayBuffer)
  const name = (key: Uint8Array) => key.slice(0, 4)
  return {
    getRandomValues(into: Uint8Array) {
      // A nonce is the same always, so that both sides write the same, but each browser has its own:
      // two guests of one name say the same, and what came first is told by it. A key and a secret never are.
      if (into.length === 12) return into.fill(who())
      made++
      return into.map((_, i) => (into[i] = (made * 31 + i * 17) % 256))
    },
    subtle: {
      async importKey(_: string, raw: Uint8Array) {
        if (raw.length !== 16) throw new DOMException('No key.', 'DataError')
        return name(raw)
      },
      async encrypt(_: unknown, key: Uint8Array, text: Uint8Array) {
        return new Uint8Array([...key, ...bytes(text)]).buffer
      },
      async decrypt({ iv }: { iv: Uint8Array }, key: Uint8Array, sealed: Uint8Array) {
        await new Promise<void>((opened) => later(latin(iv) + latin(sealed), opened))
        if (sealed.length < 4 || key.some((byte, i) => byte !== sealed[i])) throw new DOMException('Not this key.', 'OperationError')
        return sealed.slice(4).buffer
      },
      async digest(_: string, text: Uint8Array) {
        const hash = new Uint8Array(32)
        bytes(text).forEach((byte, i) => (hash[i % 32] = (hash[i % 32]! * 31 + byte + i) % 256))
        return hash.buffer
      },
    },
  }
}
async function sealed(linkKey: string, text: string): Promise<string> {
  const { sealOf } = await import('../sealed')
  return sealOf(linkKey).then((seal) => seal.seal(text), () => 'bm8')
}

/** Schedules in which nobody says what is not so, for the laws. */
export const honest = (steps: readonly Act[]): Act[] => steps.filter((step) => step.do !== 'lie' && step.do !== 'kept' && step.do !== 'role' && step.do !== 'gone' && step.do !== 'stop')

const LIVE: Record<LiveKind, number> = { enter: 12, mute: 2, leave: 3, deliver: 26, settle: 6, cut: 3, gone: 1, restart: 1, break: 4, point: 14, select: 7, entries: 9, role: 4, kept: 3, lie: 9, clock: 9 }
const LINK: Record<LinkKind, number> = { join: 9, mute: 2, leave: 2, deliver: 32, settle: 9, cut: 1.5, restart: 0.5, break: 5, point: 12, read: 6, append: 11, clear: 1, answer: 10, moved: 5, lie: 10, clock: 8, stop: 0.7, start: 4 }
/** Many who come and stay: more than there are seats, and colours. */
const CROWD: typeof LINK = { ...LINK, join: 30, settle: 20, leave: 1, cut: 0.3, restart: 0, clock: 3, stop: 0 }

/** The steps of a seed. */
export function scheduleOf(random: () => number, length: number, place: 'live' | 'link'): Act[] {
  const often = Object.entries(place === 'live' ? LIVE : random() < 0.3 ? CROWD : LINK) as [Kind, number][]
  const all = often.reduce((sum, [, n]) => sum + n, 0)
  const kind = (): Kind => {
    let left = random() * all
    for (const [kind, n] of often) if ((left -= n) < 0) return kind
    return 'deliver'
  }
  const steps = Array.from({ length }, () => ({ do: kind(), r: [random(), random(), random(), random()] }))
  // Some think better of it before the room has answered.
  if (place === 'link' && random() < 0.1) steps.splice(Math.floor(random() * 3), 0, { do: 'stop', r: [] })
  return steps
}
