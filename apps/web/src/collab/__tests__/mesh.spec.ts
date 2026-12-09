import { describe, expect, it } from 'vitest'
import { ROOT_VIEW_ID } from '@drillgram/model'
import type { LogEntry } from '@drillgram/model'
import { frames } from '../frames'
import { MAX_DIRECT, Mesh } from '../mesh'
import type { FromLive, LiveSeat, MemberRole, ToLive } from '../mesh'
import type { Peer } from '../peer'
import type { Link, Person, Pointer } from '../session'

// Working together by account (J133, #86), as the browsers of a room talk to each other: the
// server's room says who is there, and passes on what one browser says to another, saying from
// whom (here a room in memory that does what `internal/rooms` does). The browsers connect
// directly, at most 7 each, and the rest through the room.

const change = (id: string, name: string): LogEntry => ({ id, type: 'change', at: '2026-01-01T09:00:00.000Z', event: { type: 'objectAdded', view: ROOT_VIEW_ID, kind: 'softwareSystem', name } })

/** Everything that is on its way has arrived: messages, handshakes, links that open. */
const settled = async () => {
  for (let i = 0; i < 40; i++) await new Promise((resolve) => setTimeout(resolve, 0))
}

/** Two ends of one connection: what one sends, the other gets a moment later, as text went over a wire. */
function pair(): [Link, Link] {
  const ends: Link[] = []
  const end = (other: () => Link): Link => {
    let open = true
    return {
      send(message) {
        const wire = JSON.stringify(message)
        if (open) queueMicrotask(() => other().onMessage?.(JSON.parse(wire)))
      },
      close() {
        if (!open) return
        open = false
        queueMicrotask(() => other().onClose?.())
      },
    }
  }
  ends.push(end(() => ends[1]!), end(() => ends[0]!))
  return [ends[0]!, ends[1]!]
}

/** Direct connections in memory: the offer names the wire, the answer takes it up. */
function wires() {
  const waiting = new Map<string, Link>()
  let made = 0
  return (deps: { offers: boolean; signal: (data: unknown) => void }): Peer => {
    let resolve: (link: Link) => void = () => {}
    let reject: (failure: Error) => void = () => {}
    const link = new Promise<Link>((yes, no) => ((resolve = yes), (reject = no)))
    link.catch(() => {})
    if (deps.offers) deps.signal({ description: { type: 'offer', sdp: `wire-${++made}` } })
    return {
      link,
      signalled(data) {
        const said = data as { description?: { type: string; sdp: string }; unable?: true }
        if (said.unable) return reject(new Error('unable'))
        if (said.description?.type === 'offer') {
          const [mine, theirs] = pair()
          waiting.set(said.description.sdp, theirs)
          deps.signal({ description: { type: 'answer', sdp: said.description.sdp } })
          resolve(mine)
        } else if (said.description?.type === 'answer') {
          resolve(waiting.get(said.description.sdp)!)
        }
      },
      close: () => reject(new Error('closed')),
    }
  }
}

type Seen = { people: Person[]; pointers: [string, Pointer | undefined][]; entries: { after: number; entries: LogEntry[] }[] }

/** The server's room of one workspace, in memory: it seats, announces and stamps. */
function room() {
  const seats: { seat: LiveSeat; hear: (message: FromLive) => void }[] = []
  const connect = wires()
  let made = 0
  /** One message after the other, a moment later, as over sockets. */
  const deliver = (to: string, message: FromLive) => {
    const wire = JSON.stringify(message)
    queueMicrotask(() => seats.find((one) => one.seat.id === to)?.hear(JSON.parse(wire) as FromLive))
  }
  const said = (from: string, message: ToLive) => {
    if (!seats.some((one) => one.seat.id === message.to) || message.to === from) return
    if (message.type === 'signal') deliver(message.to, { type: 'signal', from, data: message.data })
    else deliver(message.to, { type: 'relay', from, data: message.data })
  }

  type Connect = (deps: { offers: boolean; signal: (data: unknown) => void }) => Peer
  /** Somebody opens the workspace. `hear`: a browser of one's own instead of the app's; `direct`: how its browser connects. */
  function enter(name: string, role: MemberRole, { hear, direct = connect }: { hear?: (message: FromLive) => void; direct?: Connect } = {}) {
    const id = `seat-${++made}`
    const taken = new Set(seats.map((one) => one.seat.colour))
    let colour = 0
    while (taken.has(colour)) colour++
    const seat: LiveSeat = { id, user: `user-${name}`, name, role, colour }
    const seen: Seen = { people: [], pointers: [], entries: [] }
    const mesh = new Mesh({
      send: (message) => said(id, message),
      connect: (deps) => direct(deps),
      onPeople: (people) => (seen.people = people),
      onPointer: (from, at) => seen.pointers.push([from, at]),
      onEntries: (after, entries) => seen.entries.push({ after, entries }),
      onKept: () => {},
    })
    seats.push({ seat, hear: hear ?? ((message) => mesh.heard(message)) })
    for (const other of seats) if (other.seat.id !== id) deliver(other.seat.id, { type: 'joined', seat })
    deliver(id, { type: 'welcome', you: id, ice: [], seats: seats.map((one) => one.seat) })
    return { id, mesh, seen, say: (message: ToLive) => said(id, message) }
  }
  function role(id: string, role: MemberRole) {
    const one = seats.find((seated) => seated.seat.id === id)!
    one.seat = { ...one.seat, role }
    for (const other of seats) deliver(other.seat.id, { type: 'role', seat: id, role })
  }
  return { enter, role }
}

describe('a room of browsers that work together by account', () => {
  it('connects each browser directly to 7 others at most, and the rest through the server', async () => {
    const workspace = room()
    const people = []
    for (let n = 1; n <= 10; n++) {
      people.push(workspace.enter(`Person ${n}`, 'editor'))
      await settled()
    }
    for (const [at, { mesh }] of people.entries()) {
      expect(mesh.direct().length).toBeLessThanOrEqual(MAX_DIRECT)
      // Everybody reaches everybody else, one way or the other.
      expect(mesh.direct().length + mesh.relayed().length).toBe(9)
      // The first eight are a full mesh; who comes into a room of 8 or more goes through the server.
      expect(mesh.direct().length).toBe(at < 8 ? 7 : 0)
    }
    // Both ends of a pair agree on the way between them.
    for (const { id, mesh } of people) {
      for (const other of people) if (mesh.direct().includes(other.id)) expect(other.mesh.direct()).toContain(id)
    }

    // What is said reaches everybody, directly or through the server.
    const last = people[9]!
    last.mesh.point({ view: ROOT_VIEW_ID, x: 1, y: 2 })
    people[0]!.mesh.entries(3, [change('a', 'Shop')])
    await settled()
    for (const { seen } of people.slice(0, 9)) expect(seen.pointers).toContainEqual([last.id, { view: ROOT_VIEW_ID, x: 1, y: 2 }])
    expect(last.seen.entries).toEqual([{ after: 3, entries: [change('a', 'Shop')] }])
  })

  it('names everybody as the server does, whatever a browser says of itself', async () => {
    const workspace = room()
    const ada = workspace.enter('Ada', 'owner')
    await settled()
    // Mallory is a viewer, with a browser that says what it likes, through the server.
    const heard: FromLive[] = []
    const mallory = workspace.enter('Mallory', 'viewer', { hear: (message) => heard.push(message) })
    await settled()
    const lie = (message: unknown) => {
      for (const frame of frames(JSON.stringify(message))) mallory.say({ type: 'relay', to: ada.id, data: frame })
    }
    lie({ t: 'hello', name: 'Ada', role: 'owner' })
    lie({ t: 'people', people: [{ id: mallory.id, name: 'The admin', colour: 'blue' }] })
    lie({ t: 'pointer', from: ada.id, at: { view: ROOT_VIEW_ID, x: 5, y: 5 } })
    await settled()

    expect(ada.seen.people.map(({ id, name, role }) => ({ id, name, role }))).toEqual([
      { id: ada.id, name: 'Ada', role: 'owner' },
      { id: mallory.id, name: 'Mallory', role: 'viewer' },
    ])
    // A pointer is of the seat it came from, never of the one it names.
    expect(ada.seen.pointers).toEqual([[mallory.id, { view: ROOT_VIEW_ID, x: 5, y: 5 }]])
  })

  it('ignores a change that comes from a seat the server named viewer', async () => {
    const workspace = room()
    const ada = workspace.enter('Ada', 'owner')
    await settled()
    const cleo = workspace.enter('Cleo', 'viewer')
    await settled()
    expect(ada.mesh.direct()).toEqual([cleo.id])

    cleo.mesh.entries(0, [change('c', 'Hers')])
    await settled()
    expect(ada.seen.entries).toEqual([])

    // Made an editor by the owner, the server says so: from then on her changes count.
    workspace.role(cleo.id, 'editor')
    await settled()
    expect(ada.seen.people.find((person) => person.id === cleo.id)?.role).toBe('editor')
    cleo.mesh.entries(0, [change('d', 'Hers now')])
    await settled()
    expect(ada.seen.entries).toEqual([{ after: 0, entries: [change('d', 'Hers now')] }])
  })

  it('goes through the server with somebody it finds no direct way to', async () => {
    const workspace = room()
    const ada = workspace.enter('Ada', 'owner')
    await settled()
    // Ben's browser has no direct way (WebRTC off, a firewall): it says so in its handshake.
    const ben = workspace.enter('Ben', 'editor', {
      direct: (deps) => {
        deps.signal({ unable: true })
        const link = Promise.reject<Link>(new Error('unable'))
        link.catch(() => {})
        return { link, signalled: () => {}, close: () => {} }
      },
    })
    await settled()
    expect(ada.mesh.relayed()).toEqual([ben.id])
    expect(ben.mesh.relayed()).toEqual([ada.id])
    ada.mesh.point({ view: ROOT_VIEW_ID, x: 3, y: 4 })
    await settled()
    expect(ben.seen.pointers).toEqual([[ada.id, { view: ROOT_VIEW_ID, x: 3, y: 4 }]])
  })
})
