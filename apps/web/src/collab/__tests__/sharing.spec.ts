import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { watch } from 'vue'
import { ROOT_VIEW_ID } from '@drillgram/model'
import type { LogEntry } from '@drillgram/model'
import type { LogServer, ServerEntry } from '../../lib/workspaceLog'
import type { Peer, PeerDeps } from '../peer'
import { onClose, onMessage } from '../rooms'
import type { Effect, FromRoom, Seat, ToRoom } from '../rooms'
import type { Link, Person } from '../session'
import { hostSharing, joinSharing } from '../sharing'
import type { GuestSharing } from '../sharing'
import { hostSharingLater } from '../sharingArriving'
import type { HostSharing } from '../shown'
import type { Signal } from '../signal'

// A session with its room and its connections in memory: the room is the Worker's own (rooms.ts), a
// direct way is two ends of which the one who shares can be made to say nothing that arrives.

/** The one room of a test, and who sits in it. A test's own: who still leaves the last one's is nobody in the next. */
interface Room { name: string; seats: { seat: Seat; signal: Signal; open: boolean }[]; relayed: number; /** Once something of the one who shares went through the room. */ answered?: () => void; /** What the room says to a guest from the others, held back where a test wants it late. */ held?: (() => void)[] }
const site = vi.hoisted(() => ({ room: undefined as unknown as Room }))
/** The direct ways made so far, the first guest's first. `silent`: how the next ones are. */
const ways = vi.hoisted(() => ({ silent: false, made: [] as { late: (() => void)[]; cut: () => void; closed: () => boolean }[] }))

function done(room: Room, effects: Effect[]) {
  for (const effect of effects) {
    const one = room.seats.find(({ seat }) => seat.id === ('to' in effect ? effect.to : effect.id))
    if (!one) continue
    if (effect.do === 'seat') one.seat = { ...one.seat, role: effect.role }
    else if (effect.do === 'send') {
      const arrive = () => one.signal.onMessage?.(JSON.parse(JSON.stringify(effect.message)) as FromRoom)
      if (room.held && effect.message.type === 'relay' && one.seat.role === 'guest') room.held.push(arrive)
      else arrive()
    } else {
      one.open = false
      one.signal.onClose?.()
    }
  }
}

vi.mock('../signal', () => ({
  openSignal: async (name: string): Promise<Signal> => {
    const { room } = site
    if (room.name !== name) Object.assign(room, { name, seats: [] })
    let speaking = Promise.resolve()
    const entry = {
      seat: { id: `seat-${room.seats.length}` } as Seat,
      open: true,
      signal: {
        send(message: ToRoom) {
          if (message.type === 'relay') room.relayed++
          speaking = speaking.then(async () => {
            if (entry.open) done(room, await onMessage(name, room.seats.filter(({ open }) => open).map(({ seat }) => seat), entry.seat, JSON.stringify(message), async () => []))
            if (message.type === 'relay' && message.to) room.answered?.()
          })
        },
        close() {
          if (!entry.open) return
          entry.open = false
          done(room, onClose(room.seats.filter(({ open }) => open).map(({ seat }) => seat), entry.seat))
        },
      } as Signal,
    }
    room.seats.push(entry)
    return entry.signal
  },
}))

vi.mock('../peer', () => {
  /** What `offerPeer` made, by the number it gives the other side. */
  const offered: ((theirs: { opened: (link: Link) => void }) => void)[] = []
  function offerPeer({ signal }: PeerDeps): Peer {
    const ends: Link[] = []
    const silent = ways.silent
    const late: (() => void)[] = []
    let open = true
    const cut = () => {
      if (!open) return
      open = false
      for (const end of ends) queueMicrotask(() => end.onClose?.())
    }
    /** Closed by one of the two: the other hears of it later than of anything else. */
    const closedBy = (other: () => Link) => () => {
      if (!open) return
      open = false
      setTimeout(() => other().onClose?.(), 300)
    }
    const end = (other: () => Link, host: boolean): Link => ({
      send(message) {
        const text = JSON.stringify(message)
        const arrive = () => other().onMessage?.(JSON.parse(text))
        if (host && silent) late.push(arrive)
        else if (open) queueMicrotask(arrive)
      },
      close: closedBy(other),
    })
    ends.push(end(() => ends[1]!, false), end(() => ends[0]!, true))
    ways.made.push({ late, cut, closed: () => !open })
    const link = new Promise<Link>((resolve) => {
      offered.push((theirs) => {
        resolve(ends[0]!)
        theirs.opened(ends[1]!)
      })
    })
    signal({ offer: offered.length - 1 })
    return { link, signalled: () => {}, close: () => ends[0]!.close() }
  }
  function answerPeer(): Peer {
    let opened: (link: Link) => void
    let mine: Link | undefined
    const link = new Promise<Link>((resolve) => (opened = (one) => resolve((mine = one))))
    return { link, signalled: (data) => offered[(data as { offer: number }).offer]!({ opened }), close: () => mine?.close() }
  }
  return { offerPeer, answerPeer }
})

/** The log of the one who shares. */
class Log implements LogServer {
  entries: ServerEntry[] = []
  async read(after: number) {
    return { head: this.entries.length, entries: this.entries.filter((entry) => entry.seq > after) }
  }
  async append(after: number, entries: LogEntry[]) {
    if (after !== this.entries.length) return { ok: false, head: this.entries.length }
    for (const entry of entries) this.entries.push({ seq: this.entries.length + 1, entry })
    return { ok: true, head: this.entries.length }
  }
  async clear() {
    return { head: 0 }
  }
}
const change = (name: string): LogEntry => ({ id: name, type: 'change', at: '2026-01-01T09:00:00.000Z', event: { type: 'objectAdded', view: ROOT_VIEW_ID, kind: 'softwareSystem', name } })

/**
 * What is being sealed, unsealed or hashed right now. That takes the browser a moment on threads of its own,
 * which no clock of a test moves on: while there is any, the test's clock stands, however busy the machine is.
 */
let sealing = 0
function countSealing(): void {
  sealing = 0
  for (const name of ['importKey', 'encrypt', 'decrypt', 'digest'] as const) {
    const does = crypto.subtle[name].bind(crypto.subtle) as (...all: unknown[]) => Promise<unknown>
    vi.spyOn(crypto.subtle, name).mockImplementation(((...all: unknown[]) => {
      sealing++
      return does(...all).finally(() => sealing--)
    }) as never)
  }
}
/** All that is being sealed is, and what came of it. */
async function unsealed(): Promise<void> {
  do await new Promise((resolve) => setImmediate(resolve))
  while (sealing > 0)
}

/** Time goes on while something is waited for: 50 ms a look, 15 s at most, and none of it passes really. */
async function comes(look: () => void): Promise<void> {
  for (let looks = 0; looks < 300; looks++) {
    try {
      return look()
    } catch {
      await unsealed()
      await vi.advanceTimersByTimeAsync(50)
    }
  }
  look()
}
/** Everything on its way arrives, and no time goes by that anybody waits for. */
const settled = () => vi.advanceTimersByTimeAsync(5)

const named = (people: Person[]) => people.map(({ name }) => name)
const LINK = /\/s\/([^#]+)#(.+)$/

let log: Log
let ada: HostSharing
let warned: string[]
beforeEach(async () => {
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'setInterval', 'clearInterval', 'Date'] })
  warned = []
  countSealing()
  vi.spyOn(console, 'warn').mockImplementation((...said) => void warned.push(said.join(' ')))
  site.room = { name: '', seats: [], relayed: 0 }
  Object.assign(ways, { silent: false, made: [] })
  log = new Log()
  await log.append(0, [change('Shop')])
  ada = hostSharing({ server: log, workspace: () => 'Bookshop', pull: () => {} })
  await ada.start('Ada')
})
afterEach(() => {
  ada.stop()
  vi.useRealTimers()
  vi.restoreAllMocks()
})

/** Somebody opens Ada's link. `ended`: what they were told of the end of the session. */
function joining(name: string, key?: string) {
  const [, at, secret] = LINK.exec(ada.link.value!)!
  const told = { ended: [] as string[], in: undefined as GuestSharing | undefined, failed: undefined as unknown }
  void joinSharing(at!, key ?? secret!, name, (why) => told.ended.push(why)).then(
    (sharing) => (told.in = sharing),
    (failure) => (told.failed = failure),
  )
  return told
}
async function joined(name: string) {
  const told = joining(name)
  await comes(() => expect(told.in).toBeDefined())
  return { ...told, sharing: told.in! }
}

it('has for a guest what was changed while what shares was on its way', async () => {
  ada.stop()
  ada = hostSharingLater({ server: log, workspace: () => 'Bookshop', pull: () => {} })
  const started = ada.start('Ada')
  expect(ada.state.value).toBe('starting')
  ada.moved((await log.append(1, [change('Till')])).head)
  await started
  const ben = await joined('Ben')
  expect(named(ada.people.value)).toEqual(['Ada', 'Ben'])
  expect((await through(ben.sharing.server.read(0))).entries.map(({ entry }) => entry.id)).toEqual(['Shop', 'Till'])
})

describe('a guest and the way to the one who shares', () => {
  it('talks directly where the two find a way, and leaves the meeting point', async () => {
    const ben = await joined('Ben')
    expect(named(ada.people.value)).toEqual(['Ada', 'Ben'])
    expect(ben.sharing.workspace).toBe('Bookshop')
    expect((await ben.sharing.server.read(0)).entries).toHaveLength(1)
    await vi.advanceTimersByTimeAsync(20_000)
    expect(site.room.relayed).toBe(0)
    expect(site.room.seats.map(({ open }) => open)).toEqual([true, false])
    expect(warned).toEqual([])
  })

  it('goes on through the meeting point where a direct way opened and says nothing for 3 seconds, as the same one person', async () => {
    const cleo = await joined('Cleo')
    /** Every list of people Ada and Cleo were shown from now on. */
    const lists: Person[][] = []
    const stop = [ada, cleo.sharing].map(({ people }) => watch(people, (now) => lists.push(now), { flush: 'sync' }))

    ways.silent = true
    const ben = joining('Ben')
    await settled()
    // His word arrived: Ada sees him, and he waits for hers.
    expect(named(ada.people.value)).toEqual(['Ada', 'Cleo', 'Ben'])
    await vi.advanceTimersByTimeAsync(2_900)
    expect(site.room.relayed).toBe(0)
    await vi.advanceTimersByTimeAsync(200)
    await comes(() => expect(ben.in).toBeDefined())

    expect(ben.in!.workspace).toBe('Bookshop')
    expect((await through(ben.in!.server.read(0))).entries).toHaveLength(1)
    expect(await through(ben.in!.server.append(1, [change('Till')]))).toEqual({ ok: true, head: 2 })
    expect(log.entries).toHaveLength(2)
    for (const { people } of [ada, cleo.sharing, ben.in!]) expect(named(people.value)).toEqual(['Ada', 'Cleo', 'Ben'])
    // He came once, and nobody saw him go, come twice or change his colour.
    expect(lists.length).toBeGreaterThan(0)
    for (const list of lists) expect(named(list)).toEqual(['Ada', 'Cleo', 'Ben'])
    expect(new Set(lists.map((list) => list[2]!.colour)).size).toBe(1)
    expect(ways.made[1]!.closed()).toBe(true)
    expect(ben.ended).toEqual([])
    expect(warned).toEqual(['The direct connection to the one who shares opened, and no answer came over it within 3 seconds. Trying the meeting point instead.'])
    stop.forEach((end) => end())
  })

  it('takes nothing from the way it gave up: a late welcome there, and its end, change nothing', async () => {
    ways.silent = true
    const ben = joining('Ben')
    await vi.advanceTimersByTimeAsync(3_100)
    // Before the answer through the meeting point, and after it.
    ways.made[0]!.late.forEach((arrive) => arrive())
    await comes(() => expect(ben.in).toBeDefined())
    ways.silent = false
    await joined('Cleo')
    await comes(() => expect(named(ben.in!.people.value)).toEqual(['Ada', 'Ben', 'Cleo']))
    // It names who was there then.
    ways.made[0]!.late.forEach((arrive) => arrive())
    await vi.advanceTimersByTimeAsync(20_000)
    expect(named(ada.people.value)).toEqual(['Ada', 'Ben', 'Cleo'])
    expect(named(ben.in!.people.value)).toEqual(['Ada', 'Ben', 'Cleo'])
    expect(ben.in!.state.value).toBe('on')
    expect(ben.ended).toEqual([])
    expect((await through(ben.in!.server.read(0))).entries).toHaveLength(1)

    ben.in!.stop()
    await comes(() => expect(named(ada.people.value)).toEqual(['Ada', 'Cleo']))
  })

  it('keeps the colour the others saw, though a free one comes before it by now', async () => {
    const cleo = await joined('Cleo')
    ways.silent = true
    const ben = joining('Ben')
    await settled()
    const { colour } = ada.people.value[2]!
    cleo.sharing.stop()
    await comes(() => expect(named(ada.people.value)).toEqual(['Ada', 'Ben']))
    await comes(() => expect(ben.in).toBeDefined())
    expect(named(ada.people.value)).toEqual(['Ada', 'Ben'])
    expect(ada.people.value[1]!.colour).toBe(colour)
    expect(ben.in!.people.value[1]!.colour).toBe(colour)
  })

  it('goes on through the meeting point at once where the direct way breaks before the welcome', async () => {
    ways.silent = true
    const ben = joining('Ben')
    await settled()
    ways.made[0]!.cut()
    await vi.advanceTimersByTimeAsync(500)
    await comes(() => expect(ben.in).toBeDefined())
    expect(named(ada.people.value)).toEqual(['Ada', 'Ben'])
    expect(ben.ended).toEqual([])
    expect(warned).toEqual(['The direct connection to the one who shares opened, and broke before an answer came over it. Trying the meeting point instead.'])
  })

  it('is told that the session is over though that comes right behind the welcome', async () => {
    ways.silent = true
    // The connection of the one who shares to the room breaks, with the welcome just through.
    const [host] = site.room.seats
    site.room.answered = () => host!.signal.close()
    const ben = joining('Ben')
    await vi.advanceTimersByTimeAsync(3_100)
    await comes(() => expect(ben.in).toBeDefined())
    await comes(() => expect(ben.ended).toEqual(['lost']))
    expect(ben.in!.state.value).toBe('off')
  })

  it('is told once that there is no way, whatever still comes: neither a late welcome nor its end', async () => {
    ways.silent = true
    const held: (() => void)[] = (site.room.held = [])
    const ben = joining('Ben')
    await vi.advanceTimersByTimeAsync(3_100)
    await comes(() => expect(ben.failed).toMatchObject({ why: 'noWay' }))
    expect(held.length).toBeGreaterThan(0)
    held.forEach((arrive) => arrive())
    site.room.seats[1]!.signal.onClose?.()
    await unsealed()
    expect(ben.ended).toEqual([])
  })

  it('says that there is no way where the meeting point leads nowhere either, and is gone for the one who shares', async () => {
    ways.silent = true
    const ben = joining('Ben', 'AAAAAAAAAAAAAAAAAAAAAA')
    await vi.advanceTimersByTimeAsync(3_100)
    await comes(() => expect(ben.failed).toMatchObject({ why: 'noWay' }))
    await settled()
    expect(named(ada.people.value)).toEqual(['Ada'])
    expect(ben.ended).toEqual([])
  })
})

/** Time goes on until the answer is there. */
async function through<T>(answer: Promise<T>): Promise<T> {
  let got: { value: T } | undefined
  void answer.then((value) => (got = { value }))
  await comes(() => expect(got).toBeDefined())
  return got!.value
}
