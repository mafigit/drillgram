// Working together in the core (#120, src/room) with its clients on top (js/room.ts) against the
// reference, apps/web's collab/: the same schedules of what people do, of what comes late, in
// another order or not at all, of what breaks and of what somebody makes up, played in one net
// after the other (roomWorld.ts), and everything each browser said to the server and to the others,
// was told and shows compared after each step. Then what must hold on the core alone. The
// reference's own specs run on the core in roomReference.spec.ts.
//
// `ROOM_COUNTS=1` prints what the schedules reached, from which the floors are set; `ROOM_SEEDS`
// plays so many of them, for a longer look.
import { readFile } from 'node:fs/promises'
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest'
import { hostSharing, joinSharing } from '../../../../apps/web/src/collab/sharing'
import { seen } from '../../../../apps/web/src/collab/shown'
import { liveSharing } from '../../../../apps/web/src/collab/live'
import { joiner } from '../../../../apps/web/src/collab/frames'
import * as roomsReference from '../../../../apps/web/src/collab/rooms'
import { selectionsShown } from '../../../../apps/web/src/collab/selection'
import { tidyName } from '../../../../apps/web/src/collab/session'
import { loadCore } from '../index'
import type { Core, RoomInput } from '../index'
import * as room from '../room'
import { seeded } from './logWorld'
import { honest, Net, scheduleOf } from './roomWorld'
import type { Act, LiveBrowser, Side } from './roomWorld'
import { below, blocksOf, counted, printed, shortest } from './sideBySide'
import type { Counts } from './sideBySide'

// WebRTC is the client's: both have the net's.
vi.mock('../../../../apps/web/src/collab/peer', () => ({
  offerPeer: (deps: Parameters<Net['linkPeer']>[1]) => Net.now.linkPeer(true, deps),
  answerPeer: (deps: Parameters<Net['linkPeer']>[1]) => Net.now.linkPeer(false, deps),
}))

const SEEDS = (count: number) => Number(process.env.ROOM_SEEDS ?? count)
const LONGEST = process.env.ROOM_SEEDS ? 3_600_000 : 240_000

let core: Core
beforeAll(async () => {
  core = await loadCore(await readFile(new URL('../../pkg/drillgram_core.wasm', import.meta.url)))
  // What a browser's console is told of a way that was given up is compared as well.
  vi.spyOn(console, 'warn').mockImplementation((words: unknown) => Net.now.note(`warns: ${String(words)}`))
})
afterEach(() => Net.close())

const REFERENCE = {
  live: (deps) => liveSharing(deps as never),
  host: (deps) => hostSharing(deps),
  join: (...link) => joinSharing(...(link as Parameters<typeof joinSharing>)),
  onMessage: roomsReference.onMessage,
  onClose: roomsReference.onClose,
} as Side
const connect: room.Connect = (deps) => Net.now.wirePeer(deps)
const CORE = {
  live: (deps) => room.liveSharing(core, { ...(deps as unknown as room.LiveDeps), seen: seen(), connect }),
  host: (deps) => room.hostSharing(core, { ...deps, seen: seen(), connect }),
  join: (name, key, who, ended) => room.joinSharing(core, name, key, who, ended, { seen: seen(), connect }),
  onMessage: (...told) => room.onMessage(core, ...told),
  onClose: (...left) => room.onClose(core, ...left),
} as Side

type Place = 'live' | 'link'
/** What the servers for a connection are: with none, two find no direct way sooner. */
const iceOf = (seed: number) => (seed % 3 === 0 ? [] : [{ urls: 'stun:stun.example.org' }])

async function played(side: Side, place: Place, seed: number, steps: readonly Act[]): Promise<{ lines: string[][]; net: Net }> {
  const net = new Net(side, iceOf(seed))
  const lines: string[][] = []
  if (place === 'link') await net.share(seed % 5 !== 0)
  for (const step of steps) lines.push(await net.step(step))
  return { lines, net }
}

/** The first thing one side did and the other did not. */
async function difference(place: Place, seed: number, steps: readonly Act[], counts: Counts = {}): Promise<string | undefined> {
  const theirs = await played(REFERENCE, place, seed, steps)
  const ours = await played(CORE, place, seed, steps)
  for (const [what, count] of Object.entries(theirs.net.counts)) counted(counts, what, count)
  for (const [at, was] of theirs.lines.entries()) {
    const is = ours.lines[at]!
    counted(counts, 'lines compared', was.length)
    const line = was.findIndex((said, i) => said !== is[i])
    if (line < 0 && was.length === is.length) continue
    const from = line < 0 ? was.length : line
    return `step ${at} (${JSON.stringify(steps[at])}):\n  the reference: ${was.slice(from, from + 3).map((one) => one.slice(0, 400)).join('\n                 ')}\n  the core:      ${is.slice(from, from + 3).map((one) => one.slice(0, 400)).join('\n                 ')}`
  }
  return undefined
}

const FILES = ['mesh', 'live', 'said', 'session', 'shown', 'sharing', 'relay', 'frames', 'rooms'].map((name) => `apps/web/src/collab/${name}.ts`)

/** About half of what the seeds reach (`ROOM_COUNTS=1`); one that is missed wants more schedules, never a lower floor. */
const FLOORS: Record<Place, Counts> = {
  live: { broken: 91, delivered: 3000, entries: 430, leave: 150, lies: 470, 'lines compared': 54400, 'passed on: relay': 1400, 'passed on: signal': 3100, point: 680, select: 330, 'told at the door': 13, 'told entered': 600, 'told entries': 180, 'told kept': 260, 'told role': 400 },
  link: { 'asked for a seat still held': 5, broken: 89, delivered: 5200, leave: 30, lies: 1000, 'lines compared': 69200, muted: 60, point: 870, 'room close': 1000, 'room seat': 790, 'room send ended': 100, 'room send full': 26, 'room send hosting': 160, 'room send joined': 620, 'room send joining': 620, 'room send left': 330, 'room send nobody': 810, 'room send refused': 16, 'room send relay': 3600, 'room send signal': 1200, 'started again': 11, 'stop while off': 21, 'stop while on': 36, 'stop while starting': 15, 'told append refused': 240, 'told append': 280, 'told clear refused': 34, 'told ended': 160, 'told failed': 25, 'told joined not': 1000, 'told joined': 450, 'told moved': 930, 'told read refused': 100, 'told read': 190, 'told started': 190, 'told wrote': 74 },
}
const ROOM_FLOORS: Counts = { close: 3500, full: 22, hosting: 38, joined: 74, joining: 74, nobody: 77, refused: 380, relay: 210, seat: 110, signal: 130 }
const LAWS: Record<Place, Counts> = {
  live: { crowded: 340, direct: 1200, 'entries told': 330, relayed: 2600, viewers: 140, 'with others': 100 },
  link: { ended: 150, 'guests there': 340, 'more than the room takes': 11, 'more than there are colours': 18, 'not begun': 3, written: 95 },
}

/** What no schedule of the reference comes to, and why. */
const LEFT_OUT = [
  // A direct way that opens in the very moment its seat goes: between two microtasks.
  'mesh.ts : return link.close()',
  // The page is served by https here: by hand below.
  'live.ts enter: : "ws"',
  // Every guest of these says a name as it comes: by hand below.
  'said.ts tidyName: : ""',
  // They do nothing: a part of `Sharing` that has no meaning there.
  'live.ts start: ',
  'sharing.ts select: ',
  'sharing.ts moved: ',
  'sharing.ts start: async () => {}',
  'session.ts resolve: ',
  // After a `try` whose every way returns or throws.
  'sharing.ts joinSharing:  ',
  // The room says nothing more to somebody whose host it said is gone.
  'relay.ts received: return',
  // Only its own spec asks for it.
  'relay.ts read: ',
  // A message of more than 64 million characters: by hand below, and in src/room/way.rs.
  'frames.ts : : undefined',
]

describe('working together in the core against the reference, side by side', () => {
  it('says, takes, drops and passes on alike, whatever comes late, breaks or is made up', { timeout: LONGEST }, async () => {
    const counts: Record<Place, Counts> = { live: {}, link: {} }
    const wrong: string[] = []
    const blocks = await blocksOf(FILES, async () => {
      for (const place of ['live', 'link'] as const) {
        for (let seed = 1; seed <= SEEDS(place === 'live' ? 100 : 300) && wrong.length === 0; seed++) {
          const steps = scheduleOf(seeded(seed), 120, place)
          const found = await difference(place, seed, steps, counts[place])
          if (!found) continue
          const fewest = await shortest(steps, async (fewer) => (await difference(place, seed, fewer)) !== undefined)
          wrong.push(`${place}, seed ${seed}: ${found}\nthe shortest schedule: ${JSON.stringify(fewest)}\n${await difference(place, seed, fewest)}`)
        }
      }
    })
    if (process.env.ROOM_COUNTS) {
      printed('live', counts.live)
      printed('link', counts.link, blocks)
    }
    expect(wrong.join('\n')).toBe('')
    if (process.env.ROOM_SEEDS) return
    expect(below(counts.live, FLOORS.live)).toEqual([])
    expect(below(counts.link, FLOORS.link)).toEqual([])
    expect([...blocks].filter(([block, count]) => count === 0 && !LEFT_OUT.some((left) => block.startsWith(left))).map(([block]) => block)).toEqual([])
  })
})

type Told = { id: string; name: string; colour: string; role?: string }
type Laws = Counts

describe('what holds whatever happens, on the core alone', () => {
  it('in a workspace\'s room everybody reaches everybody, one way and the same from both ends, at most 7 directly, and nothing stays open', { timeout: LONGEST }, async () => {
    const counts: Laws = {}
    const before = core.rooms.kept()
    for (let seed = 1; seed <= SEEDS(100); seed++) {
      const { net } = await played(CORE, 'live', seed, honest(scheduleOf(seeded(seed + 5000), 120, 'live')))
      await net.heal()
      // Nobody waits for an offer any more, though nobody has said anything yet.
      for (const { browser } of net.parties) {
        if (browser!.state.value === 'off') continue
        const { seat, direct, relayed } = (browser as unknown as { ways(): { seat: string; direct: string[]; relayed: string[] } }).ways()
        const others = (browser!.people.value as Told[]).map(({ id }) => id).filter((id) => id !== seat)
        expect({ seed, seat, reached: [...direct, ...relayed].sort() }).toEqual({ seed, seat, reached: others.sort() })
      }
      const places = await net.pointAll()
      const browsers = net.parties.filter(({ browser }) => browser!.state.value !== 'off').map(({ browser }) => browser as LiveBrowser & { ways(): { seat: string; direct: string[]; relayed: string[] } })
      const all = new Map(browsers.map((browser) => [browser.you.value, browser.ways()]))
      expect({ seed, in: places.size }).toEqual({ seed, in: browsers.length })
      for (const browser of browsers) {
        const you = browser.you.value
        const { direct, relayed } = all.get(you)!
        const others = [...all.keys()].filter((id) => id !== you).sort()
        expect({ seed, you, others: [...direct, ...relayed].sort() }).toEqual({ seed, you, others })
        expect(direct.length).toBeLessThanOrEqual(7)
        for (const id of direct) expect({ seed, id, direct: all.get(id)!.direct.includes(you) }).toEqual({ seed, id, direct: true })
        // The same people everywhere, and each pointer where its owner's came to rest.
        expect({ seed, people: browser.people.value }).toEqual({ seed, people: browsers[0]!.people.value })
        expect({ seed, you, pointers: browser.pointers.value }).toEqual({ seed, you, pointers: Object.fromEntries([...places].filter(([id]) => id !== you)) })
        counted(counts, 'direct', direct.length)
        counted(counts, 'relayed', relayed.length)
        counted(counts, others.length > 7 ? 'crowded' : others.length > 0 ? 'with others' : 'alone')
      }
      // Who is a viewer changes nothing for anybody.
      const roles = new Map(net.parties.flatMap(({ browser }) => (browser!.people.value as Told[]).map(({ id, role }) => [id, role])))
      const viewers = net.parties.filter(({ browser }) => roles.get(browser!.you.value) === 'viewer')
      for (const { what, said } of net.tellings) {
        if (what !== 'entries') continue
        const [, entries] = said as [number, { id: string }[]]
        const maker = net.makers.get(entries[0]!.id.split('-')[0]!)
        if (!maker) continue
        counted(counts, 'entries told')
        expect({ seed, viewer: viewers.includes(maker) }).toEqual({ seed, viewer: false })
      }
      counted(counts, 'viewers', viewers.length)
      for (const { browser } of net.parties) browser!.stop()
      expect({ seed, ...net.open, kept: core.rooms.kept() - before }).toEqual({ seed, sockets: 0, ends: 0, timers: 0, kept: 0 })
      Net.close()
    }
    if (process.env.ROOM_COUNTS) printed('laws of a room by account', counts)
    if (process.env.ROOM_SEEDS) return
    expect(below(counts, LAWS.live)).toEqual([])
  })

  it('in a session by a link every guest sees who the host does, all of a guest\'s writes are in the log once, and nothing stays open', { timeout: LONGEST }, async () => {
    const counts: Laws = {}
    let before = core.rooms.kept()
    for (let seed = 1; seed <= SEEDS(150); seed++) {
      const { net } = await played(CORE, 'link', seed, honest(scheduleOf(seeded(seed + 7000), 120, 'link')))
      await net.heal()
      const places = await net.pointAll()
      const [host, ...guests] = net.parties
      const { people } = host!.browser!
      const there = guests.filter(({ browser }) => browser?.state.value === 'on')
      if (host!.browser!.state.value === 'off') {
        // The server let go before it had its seat: it was told, and nobody is in.
        expect({ seed, failed: net.tellings.some(({ what }) => what === 'failed'), there: there.length }).toEqual({ seed, failed: true, there: 0 })
        counted(counts, 'not begun')
        before = core.rooms.kept()
        Net.close()
        continue
      }
      expect({ seed, people: (people.value as Told[]).map(({ id }) => id).sort() }).toEqual({ seed, people: [...places.keys()].sort() })
      // The room lets in 12 at a time; who talks directly has left it (docs/agents/core.md).
      expect(net.inTheRoom('guest')).toBeLessThanOrEqual(12)
      if (there.length > 12) counted(counts, 'more than the room takes')
      if (guests.length < 8) expect(new Set((people.value as Told[]).map(({ colour }) => colour)).size).toBe(there.length + 1)
      for (const { browser } of [host!, ...there]) {
        const you = browser!.you.value
        expect({ seed, you, people: browser!.people.value }).toEqual({ seed, you, people: people.value })
        expect({ seed, you, pointers: browser!.pointers.value }).toEqual({ seed, you, pointers: Object.fromEntries([...places].filter(([id]) => id !== you)) })
      }
      counted(counts, 'guests there', there.length)
      if (there.length > 7) counted(counts, 'more than there are colours')
      // Who is told that it is written finds it in the log, once; who is refused for good does not.
      const kept = net.log.map(({ entry }) => (entry as { id: string }).id)
      expect({ seed, twice: kept.filter((id, at) => kept.indexOf(id) !== at) }).toEqual({ seed, twice: [] })
      const good = net.tellings.filter(({ what, said }) => what === 'append' && (said as [number, { ok?: boolean }])[1].ok === true).length
      expect(new Set(kept.filter((id) => id.startsWith('n')).map((id) => id.split('-')[0])).size).toBeGreaterThanOrEqual(good)
      counted(counts, 'written', good)
      // A session ends once, and only for who was in it.
      for (const party of guests) {
        const ends = net.tellings.filter((one) => one.party === party && one.what === 'ended').length
        expect(ends).toBeLessThanOrEqual(1)
        counted(counts, 'ended', ends)
      }
      for (const { browser } of net.parties) (browser as { stop(): void; free(): void } | undefined)?.stop()
      await net.settle()
      for (const { browser } of net.parties) (browser as { stop(): void; free(): void } | undefined)?.free()
      expect({ seed, ...net.open, kept: core.rooms.kept() - before, works: core.works.kept() }).toEqual({ seed, sockets: 0, ends: 0, timers: 0, kept: 0, works: 0 })
      Net.close()
    }
    if (process.env.ROOM_COUNTS) printed('laws of a session by a link', counts)
    if (process.env.ROOM_SEEDS) return
    expect(below(counts, LAWS.link)).toEqual([])
  })
})

/** A room of the core told by hand: what it has its client do at each word. */
function byHand(opening: Parameters<Core['rooms']['open']>[0]) {
  const { room: number, outputs } = core.rooms.open(opening)
  return {
    outputs,
    give: (input: RoomInput, now = 0) => core.rooms.give(number, now, input).outputs,
    free: () => core.rooms.free(number),
  }
}
const seatOf = (id: string, colour: number, role = 'editor') => ({ id, user: id, name: id, role, colour })
/** In a workspace's room with somebody else, talking through the room. */
function together() {
  const live = byHand({ as: 'live', now: 0 })
  const socket = (live.outputs[0] as { socket: number }).socket
  const heard = (message: unknown) => live.give({ do: 'heard', socket, text: typeof message === 'string' ? message : JSON.stringify(message) })
  const offers = heard({ type: 'welcome', you: 'a', ice: [], seats: [seatOf('b', 1), seatOf('a', 0)] })
  live.give({ do: 'noWay', way: (offers.find((output) => output.do === 'connect') as { way: number }).way })
  return { ...live, socket, heard, relayed: (data: string) => heard({ type: 'relay', from: 'b', data }) }
}

describe('working together in the core, by hand', () => {
  it('takes a message of 64 million characters and not one more, as the reference does, and the next one after it', () => {
    const { relayed, free } = together()
    const join = joiner()
    const said = (length: number) => {
      const [start, end] = ['{"t":"pointer","at":{"view":"v","x":1,"y":2},"more":"', '"}']
      const text = `${start}${'x'.repeat(length - start.length - end.length)}${end}`
      const frames = Array.from({ length: Math.ceil(length / 8_000_000) }, (_, n) => text.slice(n * 8_000_000, (n + 1) * 8_000_000)).map((part, n, all) => `${n === all.length - 1 ? '.' : '+'}${part}`)
      const ours = frames.flatMap(relayed)
      const theirs = frames.map(join).at(-1)
      expect(ours).toEqual(theirs === undefined ? [] : [{ do: 'pointer', from: 'b', at: { view: 'v', x: 1, y: 2 } }])
      return theirs !== undefined
    }
    expect([said(64_000_000), said(64_000_001), said(100), said(64_000_000)]).toEqual([true, false, true, true])
    free()
  })

  it('says what it cannot read as JavaScript does, and goes on', async () => {
    const { heard, relayed, free } = together()
    for (const text of ['{"t":"pointer","at":{"view":"\\ud83d","x":1,"y":1}}', '{"t":"pointer","at":{"view":"v","x":1e999,"y":1}}']) {
      expect(relayed(`.${text}`)).toEqual([{ do: 'unported', why: expect.any(String) }])
      expect(heard(text)).toEqual([{ do: 'unported', why: expect.any(String) }])
      await expect(room.onMessage(core, 'r', [], { id: 'a' }, text, async () => [])).rejects.toThrow()
    }
    expect(relayed('.{"t":"pointer"}')).toEqual([{ do: 'pointer', from: 'b' }])
    expect(core.works.kept()).toBe(0)
    free()
  })

  it('takes nothing for a name, a selection or a card that is none, as the reference does', () => {
    const rules = room.roomRules(core)
    for (const typed of [undefined, null, 7, {}, [], '', '  ', ' 　', 'Ada', ' Ada  \n B. ', '🙂'.repeat(41), 'x'.repeat(40), `${'x'.repeat(39)} y`, 'é'.repeat(30), '﻿Ada', 'a​b', 'a\u0085b']) {
      expect({ typed, name: rules.tidyName(typed) }).toEqual({ typed, name: tidyName(typed) })
    }
    for (const name of ['', 'A'.repeat(21), 'A'.repeat(22), 'A'.repeat(23), `${'A'.repeat(20)}_-`, `${'A'.repeat(21)}+`, `${'A'.repeat(21)}é`, `${'A'.repeat(22)}\n`, 'ä'.repeat(11)]) {
      expect({ name, is: rules.isRoom(name) }).toEqual({ name, is: roomsReference.ROOM_NAME.test(name) })
    }
    // A name that is no text comes to a host too.
    const host = byHand({ as: 'host', now: 0, room: 'r', secret: 's', name: 'Ada', workspace: 'Shop' })
    const socket = (host.outputs.find((output) => output.do === 'dial') as { socket: number }).socket
    host.give({ do: 'dialled', socket })
    for (const message of [{ type: 'hosting', ice: [] }, { type: 'joined', peer: 'g' }]) host.give({ do: 'heard', socket, text: JSON.stringify(message) })
    const [, connecting] = [0, host.give({ do: 'heard', socket, text: JSON.stringify({ type: 'joined', peer: 'g' }) })]
    const { way } = connecting.find((output) => output.do === 'connect') as { way: number }
    host.give({ do: 'connected', way })
    expect(host.give({ do: 'arrived', way, text: '.{"t":"hello","name":7}' }).at(-1)).toEqual({ do: 'people', you: 'host', people: [{ id: 'host', name: 'Ada', colour: 'blue' }, { id: 'g', name: 'Guest', colour: 'pink' }] })
    host.free()
  })

  it('shows of the others\' selections what the reference shows', () => {
    const rules = room.roomRules(core)
    const random = seeded(17)
    const some = <T>(from: readonly T[]): T => from[Math.floor(random() * from.length)]!
    let shown = 0
    for (let n = 0; n < 4000; n++) {
      const people = Array.from({ length: Math.floor(random() * 5) }, (_, at) => ({ id: `p${at}`, name: 'Ada', colour: 'blue' }))
      const selections = Object.fromEntries(['p0', 'p1', 'p2', 'gone', '__proto__x'].filter(() => random() < 0.7).map((id) => [id, { view: some(['v', 'w']), cards: Array.from({ length: Math.floor(random() * 4) }, () => some(['a', 'b', 'c', 'd'])) }]))
      const has = (card: string) => card !== 'd'
      const [you, view] = [some(['p0', 'p1', 'nobody']), some(['v', 'w', 'x'])]
      const theirs = selectionsShown(people, selections, you, view, has)
      expect(rules.selectionsShown(people, selections, you, view, has)).toEqual(theirs)
      shown += theirs.length
    }
    expect(shown).toBeGreaterThan(550)
  })

  it('does as the room for the handshake what the reference does, whoever is there and whatever they say', async () => {
    const random = seeded(19)
    const some = <T>(from: readonly T[]): T => from[Math.floor(random() * from.length)]!
    const secret = 'the secret'
    const name = await roomsReference.roomOf(secret)
    const long = (length: number) => `{"type":"relay","to":"g1","data":"${'é'.repeat(length - 36)}"}`
    expect(long(32_000).length).toBe(32_000)
    const texts = [...[{ type: 'host', secret }, { type: 'host', secret: 'another' }, { type: 'host' }, { type: 'join' }, { type: 'join', to: 7 }, { type: 'signal', data: { a: [1, null] } }, { type: 'signal', to: 'g1' }, { type: 'signal', to: 'h' }, { type: 'signal', to: null, data: 1 }, { type: 'relay', to: 'g1', data: 'x' }, { type: 'relay', data: 'x' }, { type: 'relay', to: 'g2', data: 7 }, { type: 'relay', to: 'n', data: 'x' }, [], null, 'join', 7].map((said) => JSON.stringify(said)), '{', '', long(32_000), long(32_001)]
    const ice = async () => [{ urls: 'stun:stun.example.org' }]
    const counts: Counts = {}
    for (let n = 0; n < 9000; n++) {
      const guests = some([0, 1, 2, 11, 12, 13])
      const seats: room.Seat[] = [...(random() < 0.6 ? [{ id: 'h', role: 'host' as const }] : []), { id: 'n' }, ...Array.from({ length: guests }, (_, at) => ({ id: `g${at + 1}`, role: 'guest' as const }))]
      const from = some([seats[0]!, seats[1] ?? seats[0]!, seats.at(-1)!])
      const text = some(texts)
      const theirs = await roomsReference.onMessage(name, seats, from, text, ice)
      expect({ seats, from, text: text.slice(0, 60), effects: await room.onMessage(core, name, seats, from, text, ice) }).toEqual({ seats, from, text: text.slice(0, 60), effects: theirs })
      expect(room.onClose(core, seats, from)).toEqual(roomsReference.onClose(seats, from))
      for (const effect of theirs) counted(counts, effect.do === 'send' ? effect.message.type : effect.do)
    }
    if (process.env.ROOM_COUNTS) printed('the room for the handshake', counts)
    expect(below(counts, ROOM_FLOORS)).toEqual([])
  })

  it('says nothing over a way that is closed, and takes nothing of one that is gone', () => {
    // A guest asked the host's log, the host stopped, and then the log answers: it is written, and nobody is there to be told.
    const host = byHand({ as: 'host', now: 0, room: 'r', secret: 's', name: 'Ada', workspace: 'Shop' })
    const { socket } = host.outputs.find((output) => output.do === 'dial') as { socket: number }
    const heard = (message: object) => host.give({ do: 'heard', socket, text: JSON.stringify(message) })
    host.give({ do: 'dialled', socket })
    heard({ type: 'hosting', ice: [] })
    const says = (message: object) => {
      const { way, piece } = heard({ type: 'relay', from: 'g', data: 'sealed' }).find((output) => output.do === 'unseal') as { way: number; piece: number }
      return host.give({ do: 'unsealed', way, piece, text: `.${JSON.stringify(message)}` })
    }
    says({ t: 'hello', name: 'Ben' })
    const { request } = says({ t: 'append', id: 1, after: 0, entries: [{ id: 'e', type: 'change' }] }).find((output) => output.do === 'append') as { request: number }
    const asked = says({ t: 'read', id: 2, after: 0 }).find((output) => output.do === 'read') as { request: number }
    expect(host.give({ do: 'answered', request: asked.request, data: { ok: true, head: 1 } }).map((output) => output.do)).toEqual(['send'])
    expect(host.give({ do: 'stop' }).filter((output) => output.do === 'send').length).toBe(1)
    expect(host.give({ do: 'answered', request, data: { ok: true, head: 1 } })).toEqual([{ do: 'wrote' }])
    host.free()

    const guest = byHand({ as: 'guest', now: 0, room: 'r', name: 'Ben', key: true })
    const door = (guest.outputs[0] as { socket: number }).socket
    const told = (message: object) => guest.give({ do: 'heard', socket: door, text: JSON.stringify(message) })
    guest.give({ do: 'dialled', socket: door })
    const { way } = told({ type: 'joining', ice: [] }).find((output) => output.do === 'connect') as { way: number }
    // Until it is in, it is let go of and not stopped.
    expect(guest.give({ do: 'stop' })).toEqual([])
    guest.give({ do: 'noWay', way })
    expect(told({ type: 'signal', data: { unable: true } })).toEqual([])
    expect(told({ type: 'relay', data: 'sealed' })).toEqual([{ do: 'unseal', way: expect.any(Number), piece: expect.any(Number), data: 'sealed' }])
    told({ type: 'ended' })
    expect(told({ type: 'relay', data: 'sealed' })).toEqual([])
    guest.free()

    // Nor is anything asked for again, or let go twice, after it was left.
    const live = together()
    expect(live.heard({ type: 'joined', seat: seatOf('c', 2) }).map((output) => output.do)).toEqual(['people'])
    const wait = live.give({ do: 'hungUp', socket: live.socket, code: 1006 }).find((output) => output.do === 'wait') as { wait: number }
    expect(live.give({ do: 'stop' }).map((output) => output.do)).toEqual(['hangUp', 'state', 'nobody'])
    expect(live.give({ do: 'waited', wait: wait.wait })).toEqual([])
    live.free()
  })

  it('goes on through the room where its hello is refused on the direct way, and does not come in where it is refused there too, as the reference', async () => {
    const lines: Record<string, string[]> = {}
    for (const [name, side] of Object.entries({ reference: REFERENCE, core: CORE })) {
      const all: string[] = (lines[name] = [])
      for (const refusedAgain of [false, true]) {
        const net = new Net(side, iceOf(1))
        const step = async (act: Act) => all.push(...(await net.step(act)))
        await net.share(true)
        for (let n = 0; n < 2; n++) await step({ do: 'settle', r: [] })
        // Joined by a direct way over which the welcome does not come (seed 2434 of the schedules).
        await step({ do: 'mute', r: [0, 0, 0, 0.9] })
        const mine = net.ends.find((end) => end.deps.offers && end.open)!
        mine.inbox.push({ text: '.{"t":"answer","id":-1,"status":403}' })
        if (refusedAgain) {
          await step({ do: 'deliver', r: [0, 0, 0] })
          await net.passedOn('.{"t":"answer","id":-1,"status":403}')
        }
        for (let n = 0; n < 3; n++) await step({ do: 'settle', r: [] })
        Net.close()
      }
    }
    expect(lines.core).toEqual(lines.reference)
    expect(lines.core!.filter((line) => /is told joined/.test(line))).toEqual(['p2 is told joined "Bookshop \\"A\\""', 'p2 is told joined not "noWay"'])
  })

  it('does not come in without a key where no direct way is to be had', () => {
    // A way that was not to be had is not closed again.
    const keyless = byHand({ as: 'guest', now: 0, room: 'r', name: 'Ben', key: false })
    const { socket } = keyless.outputs[0] as { socket: number }
    keyless.give({ do: 'dialled', socket })
    const sought = keyless.give({ do: 'heard', socket, text: '{"type":"joining","ice":[]}' }).find((output) => output.do === 'connect') as { way: number }
    expect(keyless.give({ do: 'noWay', way: sought.way })).toEqual([{ do: 'hangUp', socket }, { do: 'failed', why: 'noWay' }])
    keyless.free()
  })

  it('gives up on a silent server and a silent host when the reference does, and asks one that is away as seldom', async () => {
    const lines: Record<string, string[]> = {}
    const at = (said: string) => lines.core!.filter((line) => line.includes(said)).map((line) => Number(line.split(':')[0]))
    for (const [name, side] of Object.entries({ reference: REFERENCE, core: CORE })) {
      const all: string[] = (lines[name] = [])
      const seconds = async (net: Net, count: number, each: () => Promise<void> = async () => {}) => {
        for (let n = 0; n < count; n++) {
          all.push(...(await net.step({ do: 'clock', r: [0, 0.4] })).map((line) => `${n + 1}: ${line}`))
          await each()
        }
      }
      // The room says nothing to a host that asks for its seat.
      let net = new Net(side, [])
      await net.share(false)
      await seconds(net, 1)
      await net.step({ do: 'deliver', r: [0, 0, 0] })
      await seconds(net, 12)
      Net.close()
      // The host says nothing to a guest that has a direct way to it.
      net = new Net(side, [])
      await net.share(true)
      for (let n = 0; n < 2; n++) await net.step({ do: 'settle', r: [] })
      await net.step({ do: 'join', r: [0, 0, 0.1] })
      for (let n = 0; n < 40 && !net.ends.some((end) => end.deps.offers && end.open); n++) await net.step({ do: 'deliver', r: [0, 0, 0] })
      await seconds(net, 14)
      Net.close()
      // The server is away for two minutes.
      net = new Net(side, [])
      await net.step({ do: 'enter', r: [0, 0] })
      await net.settle()
      await net.step({ do: 'settle', r: [] })
      net.away = 7
      await net.step({ do: 'restart', r: [0, 0] })
      await net.settle()
      await seconds(net, 80, () => net.settle())
      Net.close()
    }
    expect(lines.core).toEqual(lines.reference)
    expect(at('is told failed')).toEqual([10])
    // 3 s of the direct way, which opened, and 10 of the one through the room.
    expect(at('no answer came over it within 3 seconds')).toEqual([3])
    expect(at('is told joined not')).toEqual([13])
    expect(at('/live')).toEqual([1, 3, 7, 15, 30, 45, 60, 75])
  })

  it('takes whatever text comes without breaking, and says nothing to nobody', () => {
    // Every message there is, with a part of it changed, left out or put elsewhere.
    const random = seeded(23)
    const some = <T>(from: readonly T[]): T => from[Math.floor(random() * from.length)]!
    const odd = [null, 7, -1, 1.5, 'b', '', [], {}, true, '__proto__', 1e300, [null], { description: { type: 'offer' } }]
    const messages: object[] = [
      { type: 'welcome', you: 'a', ice: [], seats: [seatOf('b', 1), seatOf('a', 0)] }, { type: 'joined', seat: seatOf('c', 2) }, { type: 'joined', peer: 'b', ice: [] }, { type: 'left', seat: 'b' }, { type: 'left', peer: 'b' }, { type: 'role', seat: 'b', role: 'viewer' },
      { type: 'signal', from: 'b', data: { description: { type: 'offer' } } }, { type: 'relay', from: 'b', data: '.{"t":"hello","name":"Ben"}' }, { type: 'kept', head: 3, entries: [] }, { type: 'hosting', ice: [] }, { type: 'joining', ice: [] }, { type: 'ended' }, { type: 'nobody' }, { type: 'full' }, { type: 'refused' },
      { t: 'hello', name: 'Ben' }, { t: 'welcome', you: 'a', workspace: 'Shop', people: [] }, { t: 'people', people: [] }, { t: 'answer', id: 1, data: {} }, { t: 'pointer', from: 'b', at: { view: 'v', x: 1, y: 2 } }, { t: 'selection', at: { view: 'v', cards: ['a'] } }, { t: 'entries', after: 0, entries: [{ id: 'e', type: 'change' }] }, { t: 'read', id: 1, after: 0 }, { t: 'append', id: 1, after: 0, entries: [{ id: 'e', type: 'change' }] }, { t: 'bye' }, { t: 'moved', head: 1 },
    ]
    const changed = (message: object): unknown => {
      const entries = Object.entries(message)
      if (random() < 0.4 || entries.length === 0) return message
      const [key] = some(entries)
      return Object.fromEntries(entries.flatMap(([name, value]) => (name !== key ? [[name, value]] : random() < 0.3 ? [] : [[name, typeof value === 'object' && value !== null && random() < 0.5 ? changed(value) : some(odd)]])))
    }
    const before = core.rooms.kept()
    let said = 0
    for (let n = 0; n < 1500; n++) {
      const one = byHand(some<Parameters<typeof byHand>[0]>([{ as: 'live', now: 0 }, { as: 'host', now: 0, room: 'r', secret: 's', name: 'Ada', workspace: 'Shop' }, { as: 'guest', now: 0, room: 'r', name: 'Ada', key: random() < 0.8 }]))
      const waiting = [...one.outputs]
      const { socket } = one.outputs.find((output) => output.do === 'dial') as { socket: number }
      // It is let in, so that the rest is not all said to a closed door.
      waiting.push(...one.give({ do: 'dialled', socket }), ...messages.filter((message) => ['welcome', 'hosting', 'joining'].includes((message as { type: string }).type)).flatMap((message) => one.give({ do: 'heard', socket, text: JSON.stringify(message) })))
      const way = () => some([3, ...waiting.flatMap((output) => (output.do === 'connect' ? [output.way] : []))])
      for (const output of [...waiting]) if (output.do === 'connect') waiting.push(...one.give({ do: 'connected', way: output.way }))
      for (let step = 0; step < 40; step++) {
        // What it asked for comes about, or something it did not ask for.
        const asked = waiting.length > 0 && random() < 0.5 ? some(waiting) : undefined
        const text = JSON.stringify(changed(some(messages)))
        const input: RoomInput =
          asked?.do === 'dial' ? (random() < 0.1 ? { do: 'hungUp', socket: asked.socket, code: some([1006, 4404]) } : { do: 'dialled', socket: asked.socket })
          : asked?.do === 'connect' ? { do: some(['connected', 'connected', 'noWay', 'disconnected'] as const), way: asked.way }
          : asked?.do === 'wait' ? { do: 'waited', wait: asked.wait }
          : asked?.do === 'unseal' ? { do: 'unsealed', way: asked.way, piece: asked.piece, text: random() < 0.2 ? null : `${some(['.', '.', '+'])}${text}` }
          : asked?.do === 'read' || asked?.do === 'append' ? { do: 'answered', request: asked.request, data: some(odd) }
          : some<RoomInput>([{ do: 'heard', socket: Math.floor(random() * 4), text }, { do: 'heard', socket, text }, { do: 'arrived', way: way(), text: `.${text}` }, { do: 'arrived', way: way(), text: `.${text}` }, { do: 'heard', socket, text }, { do: 'point', at: some(odd) }, { do: 'select' }, { do: 'moved', head: 1 }, { do: 'read', request: step, after: 0 }, { do: 'waited', wait: 99 }, { do: 'signal', way: way(), data: 1 }])
        const outputs = one.give(input, step * 70)
        waiting.push(...outputs)
        said += outputs.length
      }
      one.free()
    }
    expect(core.rooms.kept()).toBe(before)
    expect(said).toBeGreaterThan(4000)
  })

  it('keeps no room that is let go: the next one takes its place', () => {
    const numbers = [1, 2].map(() => {
      const { room: number } = core.rooms.open({ as: 'live', now: 0 })
      core.rooms.free(number)
      return number
    })
    expect(numbers).toEqual([numbers[0], numbers[0]])
    expect(() => core.rooms.give(numbers[0]!, 0, { do: 'stop' })).toThrow('no room')
  })

  it('shares anew under a new link though its seat was being asked for again: where the reference is not found any more', async () => {
    // The one difference: in the core each time of sharing is a room of its own.
    const found: Record<string, unknown> = {}
    for (const [name, side] of Object.entries({ reference: REFERENCE, core: CORE })) {
      const net = new Net(side, [])
      await net.share(false)
      const [host] = net.parties
      for (let n = 0; n < 2; n++) await net.step({ do: 'settle', r: [] })
      // The server is started again; before the seat is asked for again, sharing is stopped and begun.
      await net.step({ do: 'restart', r: [] })
      await net.settle()
      host!.browser!.stop()
      net.begin(host!)
      const seconds = async (count: number) => {
        for (let n = 0; n < count; n++) {
          await net.step({ do: 'clock', r: [0, 0.4] })
          await net.settle()
        }
      }
      // It is on before that second is over.
      for (let n = 0; n < 2; n++) await net.step({ do: 'settle', r: [] })
      await seconds(20)
      await net.step({ do: 'join', r: [0, 0.9, 0.1] })
      await seconds(20)
      found[name] = { host: host!.browser!.state.value, guest: net.tellings.filter(({ party }) => party.kind === 'guest').map(({ what, said }) => [what, said]), refused: (net.counts['room send refused'] ?? 0) > 2 }
      Net.close()
    }
    expect(found.core).toEqual({ host: 'on', guest: [['joined', 'Bookshop "A"']], refused: false })
    expect(found.reference).toMatchObject({ host: 'on', refused: true })
  })
})
