// The layout engine linked into the core (#119, src/layout.rs) against the engine's own WebAssembly
// module (packages/layout/pkg, what the web app runs): the same request to both, the texts of the two
// answers compared byte for byte. The two are other builds of one source: the core's has other
// versions and features of the crates (`serde_json` with `float_roundtrip` and `preserve_order`) and
// is asked in numbers, not in text. So: the diagrams of the engine's own fixtures and examples, then
// seeded ones, on the grid and off it, in numbers with as many digits as a double has.
//
// And the bounds beyond which the core does not ask the engine, each held on both sides. What is
// beyond them is never given to the engine here either: some of it would take all memory there is.
import { readFileSync, readdirSync } from 'node:fs'
import { beforeAll, describe, expect, it } from 'vitest'
import type { ArrangeRequest, Card, Connection, RouteRequest, SnapRequest } from '../../../layout/js/index'
import { loadCore } from '../index'
import type { Core } from '../index'

const ENGINE = new URL('../../../layout/', import.meta.url)

/** A module's memory and functions, asked in text: both modules are asked the same way. */
interface Raw {
  memory: WebAssembly.Memory
  alloc(length: number): number
  dealloc(pointer: number, length: number): void
}
type Asked = (pointer: number, length: number) => bigint
/** More than any request here takes: an answer that took more is a mistake of the test, found before the machine's memory is. */
const MOST_MEMORY = 512 * 2 ** 20

function askText(module: Raw, call: Asked, text: string): string {
  const input = new TextEncoder().encode(text)
  const pointer = module.alloc(input.length)
  new Uint8Array(module.memory.buffer, pointer, input.length).set(input)
  const packed = BigInt.asUintN(64, call(pointer, input.length))
  module.dealloc(pointer, input.length)
  const [at, length] = [Number(packed >> 32n), Number(packed & 0xffff_ffffn)]
  const answer = new TextDecoder().decode(new Uint8Array(module.memory.buffer, at, length))
  module.dealloc(at, length)
  if (module.memory.buffer.byteLength > MOST_MEMORY) throw new Error(`a request took ${module.memory.buffer.byteLength} bytes`)
  return answer
}

const OPERATIONS = ['snap', 'route', 'arrange'] as const
type Operation = (typeof OPERATIONS)[number]

let core: Core
let ofCore: Raw & Record<`layout_${Operation}`, Asked>
let ofEngine: Raw & Record<Operation, Asked>
beforeAll(async () => {
  const bytes = readFileSync(new URL('../../pkg/drillgram_core.wasm', import.meta.url))
  core = await loadCore(bytes)
  ofCore = (await WebAssembly.instantiate(bytes)).instance.exports as unknown as typeof ofCore
  ofEngine = (await WebAssembly.instantiate(readFileSync(new URL('pkg/tidy_layout.wasm', ENGINE)))).instance.exports as unknown as typeof ofEngine
})

/** Asks both, says whether they answered alike, and what. */
function both(operation: Operation, request: SnapRequest | RouteRequest | ArrangeRequest | string): { same: boolean; core: string; engine: string } {
  const text = typeof request === 'string' ? request : JSON.stringify(request)
  const engine = askText(ofEngine, ofEngine[operation], text)
  const said = askText(ofCore, ofCore[`layout_${operation}`], text)
  return { same: said === engine, core: said, engine }
}

/** mulberry32: a seeded stream of numbers in [0, 1). */
function seeded(seed: number): () => number {
  let a = seed >>> 0
  return () => {
    a = (a + 0x6d2b79f5) >>> 0
    let t = a
    t = Math.imul(t ^ (t >>> 15), t | 1)
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61)
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

const read = (path: string) => JSON.parse(readFileSync(new URL(path, ENGINE), 'utf8')) as unknown

/** The cards and connections of a fixture, however it writes them: objects, or lists of numbers. */
function diagramOf(one: Record<string, unknown>): { cards: Card[]; connections: Connection[] } | undefined {
  const cardList = (one['cards'] ?? one['nodes']) as unknown
  const links = (one['links'] ?? one['edges'] ?? one['connections'] ?? []) as unknown
  if (!Array.isArray(cardList) || !Array.isArray(links)) return undefined
  const cards = cardList.map((card: unknown, at): Card => {
    if (Array.isArray(card)) return card.length === 2 ? { id: `c${at}`, x: 0, y: 0, width: card[0], height: card[1] } : { id: `c${at}`, x: card[0], y: card[1], width: card[2], height: card[3] }
    const { id, x, y, width, height } = card as Card
    return { id: String(id ?? `c${at}`), x, y, width, height }
  })
  const named = (end: unknown) => (typeof end === 'number' && !cards.some((card) => card.id === String(end)) ? (cards[end]?.id ?? 'nobody') : String(end))
  const connections = links.map((link: unknown): Connection => {
    if (Array.isArray(link)) return { from: named(link[0]), to: named(link[1]), ...(link[2] > 0 && link[3] > 0 && { label: { width: link[2], height: link[3] } }) }
    const { from, to, label } = link as Connection
    return { from: named(from), to: named(to), ...(label && { label }) }
  })
  return { cards, connections }
}

/** How a seeded diagram's numbers are made. */
const NUMBERS = {
  /** As the editor has them: on the grid, a label's in whole pixels. */
  grid: { at: (random: () => number) => Math.floor(random() * 90 - 20) * 20, side: (random: () => number) => [24, 60, 100, 120, 220, 300][Math.floor(random() * 6)]!, label: (random: () => number) => 12 + Math.floor(random() * 240) },
  /** As a file may: with all the digits a double has. */
  digits: { at: (random: () => number) => (random() - 0.4) * 2000, side: (random: () => number) => 20 + random() * 380, label: (random: () => number) => random() * 260 },
  /** Halves and thirds, of cards laid out in a row and moved by a mean. */
  parts: { at: (random: () => number) => Math.floor(random() * 90) * 20 + pick(random, [0, 0.5, 1 / 3, 1e-7, -1 / 7]), side: (random: () => number) => 120 + pick(random, [0, 0.1, 100 / 3]), label: (random: () => number) => 30 + pick(random, [0, 0.2, 1 / 3]) },
}
const pick = <T>(random: () => number, list: readonly T[]): T => list[Math.floor(random() * list.length)]!

function diagram(random: () => number, numbers: (typeof NUMBERS)[keyof typeof NUMBERS], most: number): { cards: Card[]; connections: Connection[] } {
  const count = 1 + Math.floor(random() * most)
  const cards = Array.from({ length: count }, (_, at): Card => ({ id: `c${at}`, x: numbers.at(random), y: numbers.at(random), width: numbers.side(random), height: numbers.side(random) }))
  const connections = Array.from({ length: Math.floor(random() * count * 1.7) }, (): Connection => ({
    from: `c${Math.floor(random() * count)}`,
    to: `c${Math.floor(random() * count)}`,
    ...(random() < 0.6 && { label: { width: numbers.label(random), height: 22 } }),
  }))
  return { cards, connections }
}

/** Whether no card touches another, as the router asks. */
const clear = (cards: readonly Card[]) => cards.every((a, at) => cards.slice(at + 1).every((b) => a.x > b.x + b.width || b.x > a.x + a.width || a.y > b.y + b.height || b.y > a.y + a.height))

/** The diagram without the cards that touch one before them, and their connections. */
function apartFrom({ cards, connections }: { cards: Card[]; connections: Connection[] }): RouteRequest {
  const left = cards.reduce<Card[]>((kept, card) => (clear([...kept, card]) ? [...kept, card] : kept), [])
  const ids = new Set(left.map((card) => card.id))
  return { cards: left, connections: connections.filter((line) => ids.has(line.from) && ids.has(line.to)) }
}

describe('the layout engine in the core (#119)', () => {
  it('has the names of its functions to itself: the engine brings none into the core', async () => {
    const names = (bytes: Uint8Array) => WebAssembly.Module.exports(new WebAssembly.Module(bytes as BufferSource)).map((one) => one.name)
    expect(names(readFileSync(new URL('pkg/tidy_layout.wasm', ENGINE))).sort()).toEqual(['alloc', 'arrange', 'dealloc', 'memory', 'route', 'snap'])
    const own = names(readFileSync(new URL('../../pkg/drillgram_core.wasm', import.meta.url)))
    for (const name of OPERATIONS) expect([own.includes(`layout_${name}`), own.includes(name)], name).toEqual([true, false])
  })

  it("answers the engine's own fixtures and examples as the engine's module does, byte for byte", () => {
    const files = [...readdirSync(new URL('tests/fixtures/', ENGINE)).map((name) => `tests/fixtures/${name}`), ...readdirSync(new URL('examples/data/', ENGINE)).map((name) => `examples/data/${name}`)]
    const compared = { snap: 0, route: 0, arrange: 0 }
    const differing: string[] = []
    const ask = (operation: Operation, request: SnapRequest | RouteRequest | ArrangeRequest, of: string) => {
      const { same, core, engine } = both(operation, request)
      compared[operation]++
      if (!same) differing.push(`${of} ${operation}: ${core.slice(0, 200)} ≠ ${engine.slice(0, 200)}`)
    }
    for (const file of files) {
      const found = read(file)
      const whole = !Array.isArray(found)
      for (const [at, one] of (whole ? [found] : found).entries()) {
        const given = diagramOf(one as Record<string, unknown>)
        if (!given || given.cards.length === 0 || given.cards.length > 25) continue
        const of = `${file} ${at}`
        if (clear(given.cards)) ask('route', given, of)
        // An arrange of a diagram takes a hundred times as long as its routes: each whole file, and some of each
        // list (all 173 of every fortieth, and three times the seeded ones below, were alike on 2026-12-22).
        if (whole || at % 160 === 0) ask('arrange', given, of)
        if (whole) ask('arrange', { ...given, shortPaths: true }, of)
        const [first] = given.cards
        ask('snap', { ...given, moving: first!.id, wanted: { x: first!.x + 130, y: first!.y - 70 }, ...(at % 2 === 0 && { cellSize: 20 }) }, of)
      }
    }
    console.log(`the engine's fixtures, core against module: ${JSON.stringify(compared)}`)
    expect(differing).toEqual([])
    // Measured on 2026-12-22: 6250 places, 4599 diagrams routed, 56 arranged. A new fixture of the engine only adds to them.
    expect(compared.route).toBeGreaterThan(4000)
    expect(compared.arrange).toBeGreaterThan(40)
    expect(compared.snap).toBeGreaterThan(5500)
  }, 600_000)

  it('answers seeded diagrams alike, on the grid and in numbers with all their digits', () => {
    const random = seeded(119)
    const compared: Record<string, number> = {}
    const differing: string[] = []
    let refused = 0
    const plays = { snap: 1500, route: 700, arrange: 50 }
    for (const [name, numbers] of Object.entries(NUMBERS)) {
      for (const operation of OPERATIONS) {
        for (let at = 0; at < plays[operation]; at++) {
          const given = diagram(random, numbers, operation === 'arrange' ? 12 : 16)
          const request =
            operation === 'snap'
              ? { ...given, moving: 'c0', wanted: { x: numbers.at(random), y: numbers.at(random) }, ...(random() < 0.7 && { cellSize: 20 }) }
              : operation === 'route'
                ? apartFrom(given)
                : { ...given, ...(random() < 0.3 && { shortPaths: random() < 0.8 }) }
          const { same, core, engine } = both(operation, request)
          compared[`${operation} ${name}`] = (compared[`${operation} ${name}`] ?? 0) + 1
          if (engine.startsWith('{"error"')) refused++
          if (!same) differing.push(`${JSON.stringify(request)}: ${core.slice(0, 200)} ≠ ${engine.slice(0, 200)}`)
        }
      }
    }
    console.log(`seeded diagrams, core against module: ${JSON.stringify(compared)}, ${refused} of them refused by both`)
    expect(differing.length, differing[0]).toBe(0)
    for (const operation of OPERATIONS) for (const name of Object.keys(NUMBERS)) expect(compared[`${operation} ${name}`]).toBe(plays[operation])
    // Nearly all of them are laid out: an error alike says little.
    expect(refused).toBeLessThan(60)
  }, 600_000)

  it("refuses in the engine's words what is no request, and what the engine cannot lay out", () => {
    const card = (id: string, x: number, more: Partial<Card> = {}): Card => ({ id, x, y: 0, width: 100, height: 60, ...more })
    const wrong: [Operation, SnapRequest | RouteRequest | ArrangeRequest | string][] = [
      ['snap', '{}'], ['route', 'null'], ['arrange', '[1,'], ['arrange', '{"cards":[{"id":"a","x":null,"y":0,"width":1,"height":1}],"connections":[]}'],
      ['route', { cards: [card('a', 0), card('b', 50)], connections: [] }],
      ['route', { cards: [card('a', 0)], connections: [{ from: 'a', to: 'b' }] }],
      ['arrange', { cards: [card('a', 0, { width: 0 })], connections: [] }],
      ['arrange', { cards: [card('a', 0), card('b', 5, { height: -3 })], connections: [] }],
      ['snap', { cards: [card('a', 0)], connections: [], moving: 'b', wanted: { x: 0, y: 0 } }],
      ['snap', { cards: [card('a', 0)], connections: [], moving: 'a', wanted: { x: 0, y: 0 }, cellSize: 0.5 }],
      ['arrange', { cards: [], connections: [] }],
      ['snap', { cards: [card('a', 0)], connections: [], moving: 'a', wanted: { x: -0, y: -3 }, cellSize: 20 }],
    ]
    for (const [operation, request] of wrong) {
      const { core, engine } = both(operation, request)
      expect(core, JSON.stringify(request)).toBe(engine)
    }
    expect(() => core.layout.route({ cards: [card('a', 0), card('b', 50)], connections: [] })).toThrow('cards a and b overlap or touch')
    expect(core.layout.arrange({ cards: [card('a', 3)], connections: [] })).toEqual({ cards: [{ id: 'a', x: 3, y: 0, width: 100, height: 60 }], seed: 3 })
  })

  /** The bounds of src/layout.rs: what stands just within is answered as the engine does, what is just beyond is not asked. */
  describe('is not asked for more than the core can be sure of an end of', () => {
    const row = (count: number, more: Partial<Card> = {}): Card[] => Array.from({ length: count }, (_, at) => ({ id: `c${at}`, x: at * 200, y: 0, width: 100, height: 60, ...more }))
    const lines = (count: number): Connection[] => Array.from({ length: count }, () => ({ from: 'c0', to: 'c1' }))
    const beyond = (operation: Operation, request: SnapRequest | RouteRequest | ArrangeRequest, why: RegExp) => {
      const said = JSON.parse(askText(ofCore, ofCore[`layout_${operation}`], JSON.stringify(request))) as { unported?: string }
      expect(said.unported, JSON.stringify(request).slice(0, 200)).toMatch(why)
    }
    const within = (operation: Operation, request: SnapRequest | RouteRequest | ArrangeRequest) => {
      const { core, engine } = both(operation, request)
      expect(core, JSON.stringify(request).slice(0, 200)).toBe(engine)
      expect(core).not.toMatch(/^\{"(unported|error)"/)
    }

    it('a hundred cards and five hundred lines', () => {
      within('route', { cards: row(100), connections: [{ from: 'c0', to: 'c99' }] })
      for (const operation of ['route', 'arrange'] as const) beyond(operation, { cards: row(101), connections: [] }, /^101 cards for the layout engine at once: .* 100 at most$/)
      within('arrange', { cards: row(2), connections: [...lines(1), ...Array.from({ length: 499 }, () => ({ from: 'c0', to: 'c0' }))] })
      for (const operation of ['route', 'arrange'] as const) beyond(operation, { cards: row(2), connections: lines(501) }, /^501 lines for the layout engine at once: .* 500 at most$/)
      // A place is looked for among as many cards as there are.
      within('snap', { cards: row(1500), connections: [], moving: 'c0', wanted: { x: 700, y: 10 }, cellSize: 20 })
    })

    it('cards ten million px from the middle of the canvas, each way', () => {
      for (const far of [{ x: 1e7 }, { x: -1e7 }, { y: 1e7 }, { y: -1e7 }]) {
        within('arrange', { cards: [...row(1), { id: 'far', x: 0, y: 100, width: 100, height: 60, ...far }], connections: [] })
        within('snap', { cards: [...row(1), { id: 'far', x: 0, y: 100, width: 100, height: 60, ...far }], connections: [], moving: 'c0', wanted: { x: 0, y: 0, ...far }, cellSize: 20 })
      }
      for (const far of [{ x: 10_000_001 }, { x: -10_000_001 }, { y: 1e300 }, { y: -10_000_001 }]) {
        for (const operation of ['route', 'arrange'] as const) beyond(operation, { cards: row(1, far), connections: [] }, /too far out for the layout engine/)
        beyond('snap', { cards: row(1, far), connections: [], moving: 'c0', wanted: { x: 0, y: 0 } }, /^a card .* too far out/)
        beyond('snap', { cards: row(1), connections: [], moving: 'c0', wanted: { x: 0, y: 0, ...far } }, /^a place .* too far out/)
      }
    })

    it('a diagram a million px wide or high to route', () => {
      const apart = (width: number, height: number): RouteRequest => ({ cards: [...row(1), { id: 'c1', x: width - 100, y: height - 60, width: 100, height: 60 }], connections: [{ ...lines(1)[0]!, label: { width: 80, height: 22 } }] })
      within('route', apart(1_000_000, 60))
      within('route', apart(100, 1_000_000))
      beyond('route', apart(1_000_001, 60), /^a diagram 1000001 px wide or high/)
      beyond('route', apart(100, 1_000_001), /^a diagram 1000001 px wide or high/)
    })

    it('cards a hundred thousand px long together to arrange, a label ten thousand px long, a card forty thousand cells large', () => {
      const [wide, more] = [row(4, { width: 25_000, height: 20_000 }), row(4, { width: 100, height: 25_001 })]
      within('arrange', { cards: wide, connections: [] })
      beyond('arrange', { cards: more, connections: [] }, /^cards 100004 px long together/)
      const label = (width: number, height: number) => ({ cards: row(2, { x: 0 }).map((card, at) => ({ ...card, y: at * 20_000 })), connections: [{ from: 'c0', to: 'c1', label: { width, height } }] })
      for (const operation of ['route', 'arrange'] as const) {
        within(operation, label(10_000, 22))
        within(operation, label(22, 10_000))
        beyond(operation, label(10_001, 22), /^a label more than 10000 px long/)
        beyond(operation, label(22, 10_001), /^a label more than 10000 px long/)
      }
      // 24 px is the smallest card's side here: a cell of 36.
      const beside = (width: number, height: number): ArrangeRequest => ({ cards: [{ id: 'c0', x: 0, y: 0, width, height }, { id: 'c1', x: 0, y: 0, width: 24, height: 24 }], connections: [] })
      within('arrange', beside(7200, 7200))
      beyond('arrange', beside(7200, 7201), /^a card too large beside the smallest/)
      // A cell is ten px at least.
      within('arrange', { cards: [{ id: 'c0', x: 0, y: 0, width: 2000, height: 2000 }, { id: 'c1', x: 0, y: 0, width: 1, height: 3 }], connections: [] })
      beyond('arrange', { cards: [{ id: 'c0', x: 0, y: 0, width: 2001, height: 2000 }, { id: 'c1', x: 0, y: 0, width: 1, height: 3 }], connections: [] }, /^a card too large beside/)
    })
  })
})
