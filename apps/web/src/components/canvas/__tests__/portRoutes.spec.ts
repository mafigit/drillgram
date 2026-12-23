import { describe, expect, it } from 'vitest'
import fc from 'fast-check'
import { portHalf, portRequest } from '../portRoutes'
import type { RouteCard } from '../portRoutes'

const card = (id: string, x: number, y: number, width = 200, height = 120): RouteCard => ({ id, x, y, width, height })
/** A port 24 px square, its middle on a point of a border. */
const port = (id: string, x: number, y: number): RouteCard => card(id, x - 12, y - 12, 24, 24)

describe('portHalf', () => {
  const owner = { x: 100, y: 100, width: 200, height: 120 }

  it('is the part of a port on the right side outside its owner, a pixel clear of it and of a port beside it', () => {
    expect(portHalf(port('p', 300, 160), owner, false)).toEqual({ x: 301, y: 149, width: 11, height: 22 })
  })

  it('is the part inside the owner, inward', () => {
    expect(portHalf(port('p', 300, 160), owner, true)).toEqual({ x: 288, y: 149, width: 11, height: 22 })
  })

  it('takes the side the port stands on: left, top and bottom', () => {
    expect(portHalf(port('p', 100, 160), owner, false)).toEqual({ x: 88, y: 149, width: 11, height: 22 })
    expect(portHalf(port('p', 200, 100), owner, false)).toEqual({ x: 189, y: 88, width: 22, height: 11 })
    expect(portHalf(port('p', 200, 220), owner, false)).toEqual({ x: 189, y: 221, width: 22, height: 11 })
  })
})

describe('portRequest', () => {
  const around = { owners: new Map([['a.p', 'a'], ['b.q', 'b']]), containers: new Map<string, string>(), head: 56 }
  const cards = [card('a', 0, 0), port('a.p', 200, 60), card('b', 400, 0), port('b.q', 400, 60)]

  it('routes a line between ports from the outer half of one to the outer half of the other, the owners in the way', () => {
    const asked = portRequest(cards, [{ from: 'a.p', to: 'b.q' }], around)
    expect(asked.ends).toEqual([{ from: '\u0000port a.p out', to: '\u0000port b.q out' }])
    expect(asked.cards.map((c) => c.id).sort()).toEqual(['\u0000port a.p out', '\u0000port b.q out', 'a', 'b'])
  })

  it('puts the ends of a route back on the ports’ borders', () => {
    const asked = portRequest(cards, [{ from: 'a.p', to: 'b.q' }], around)
    // Laid to the halves: 1 px past the left half's top, then down and across.
    const route = [{ x: 205, y: 49 }, { x: 205, y: 30 }, { x: 388, y: 30 }, { x: 388, y: 49 }]
    expect(asked.drawn(0, route)).toEqual([{ x: 205, y: 48 }, { x: 205, y: 30 }, { x: 388, y: 30 }, { x: 388, y: 48 }])
    // Straight across, from the outer side of one to the outer side of the other: as it is.
    expect(asked.drawn(0, [{ x: 212, y: 60 }, { x: 388, y: 60 }])).toEqual([{ x: 212, y: 60 }, { x: 388, y: 60 }])
  })

  it('stands a container in by its head, and routes a port of a card inside it to the outside outward', () => {
    const inside = { owners: new Map([['c.p', 'c']]), containers: new Map([['c', 'bus']]), head: 56 }
    const asked = portRequest([card('bus', 0, 0, 400, 300), card('c', 40, 80), port('c.p', 240, 140), card('d', 600, 0)], [{ from: 'c.p', to: 'd' }], inside)
    expect(asked.cards.find((c) => c.id === '\u0000head bus')).toEqual({ id: '\u0000head bus', x: 0, y: 0, width: 400, height: 54 })
    expect(asked.cards.some((c) => c.id === 'bus')).toBe(false)
    expect(asked.ends).toEqual([{ from: '\u0000port c.p out', to: 'd' }])
  })

  it('routes a port of a container to a card it holds inward', () => {
    const holding = { owners: new Map([['bus.p', 'bus']]), containers: new Map([['c', 'bus']]), head: 56 }
    const asked = portRequest([card('bus', 0, 0, 400, 300), port('bus.p', 0, 200), card('c', 40, 80)], [{ from: 'bus.p', to: 'c' }], holding)
    expect(asked.ends).toEqual([{ from: '\u0000port bus.p in', to: 'c' }])
  })

  it('leaves a line to a container unrouted: the container has no card for the engine', () => {
    const holding = { owners: new Map<string, string>(), containers: new Map([['c', 'bus']]), head: 56 }
    const asked = portRequest([card('bus', 0, 0, 400, 300), card('c', 40, 80), card('d', 600, 0)], [{ from: 'd', to: 'bus' }, { from: 'd', to: 'c' }], holding)
    expect(asked.ends).toEqual([undefined, { from: 'd', to: 'c' }])
  })

  it('leaves out of cards that lie on each other the same as by holding each against every other', () => {
    const box = fc.record({ x: fc.integer({ min: 0, max: 1500 }), y: fc.integer({ min: 0, max: 1500 }), width: fc.integer({ min: 30, max: 600 }), height: fc.integer({ min: 30, max: 600 }) })
    fc.assert(
      fc.property(fc.array(box, { minLength: 2, maxLength: 20 }), fc.array(fc.tuple(fc.nat(), fc.nat()), { maxLength: 12 }), (boxes, pairs) => {
        const all = boxes.map((b, i) => card(`c${i}`, b.x, b.y, b.width, b.height))
        const lines = pairs.map(([a, b]) => ({ from: `c${a % boxes.length}`, to: `c${b % boxes.length}` }))
        let ends = lines.map((line) => (line.from === line.to ? undefined : line))
        const gone = new Set<string>()
        all.forEach((a, i) => all.slice(i + 1).forEach((b) => {
          const apart = Math.max(b.x - (a.x + a.width), a.x - (b.x + b.width), b.y - (a.y + a.height), a.y - (b.y + b.height))
          if (gone.has(a.id) || gone.has(b.id) || apart > 0) return
          const ending = (id: string) => ends.some((end) => end?.from === id || end?.to === id)
          const going = ending(b.id) && !ending(a.id) ? a.id : b.id
          gone.add(going)
          ends = ends.map((end) => (end?.from === going || end?.to === going ? undefined : end))
        }))
        const asked = portRequest(all, lines, { owners: new Map(), containers: new Map(), head: 56 })
        expect(asked.cards).toEqual(all.filter(({ id }) => !gone.has(id)))
        expect(asked.ends).toEqual(ends)
      }),
      { numRuns: 500 },
    )
  })

  // At every change of the diagram, on the page's own thread: 150 ms with 5,000 cards.
  it('holds a card against those near it, not against all: four times the cards, four times the work', () => {
    const reads = (count: number) => {
      let read = 0
      const across = Math.sqrt(count)
      const all = Array.from({ length: count }, (_, i) => {
        const { x, ...rest } = card(`c${i}`, (i % across) * 320, Math.floor(i / across) * 240)
        return Object.defineProperty(rest as typeof rest & { x: number }, 'x', { enumerable: true, get: () => (read++, x) })
      })
      expect(portRequest(all, [], { owners: new Map(), containers: new Map(), head: 56 }).cards).toHaveLength(count)
      return read
    }
    expect(reads(1600) / reads(400)).toBeLessThan(5.5)
  })

  it('never asks about two cards that overlap or touch, and keeps every line whose ends it keeps', () => {
    const box = fc.record({ x: fc.integer({ min: 0, max: 400 }), y: fc.integer({ min: 0, max: 400 }), width: fc.integer({ min: 30, max: 200 }), height: fc.integer({ min: 30, max: 200 }) })
    fc.assert(
      fc.property(fc.array(box, { minLength: 2, maxLength: 7 }), fc.array(fc.tuple(fc.nat(), fc.nat()), { maxLength: 8 }), (boxes, pairs) => {
        // Each card with a port in the middle of its right side.
        const all = boxes.flatMap((b, i) => [card(`c${i}`, b.x, b.y, b.width, b.height), port(`c${i}.p`, b.x + b.width, b.y + b.height / 2)])
        const owners = new Map(boxes.map((_, i) => [`c${i}.p`, `c${i}`]))
        const lines = pairs.map(([a, b]) => ({ from: `c${a % boxes.length}.p`, to: `c${b % boxes.length}` }))
        const asked = portRequest(all, lines, { owners, containers: new Map(), head: 56 })
        for (const [i, a] of asked.cards.entries()) {
          for (const b of asked.cards.slice(i + 1)) {
            const apart = Math.max(b.x - (a.x + a.width), a.x - (b.x + b.width), b.y - (a.y + a.height), a.y - (b.y + b.height))
            expect(apart, `${a.id} and ${b.id}`).toBeGreaterThan(0)
          }
        }
        const ids = new Set(asked.cards.map((c) => c.id))
        for (const end of asked.ends) if (end) expect(ids.has(end.from) && ids.has(end.to)).toBe(true)
      }),
    )
  })
})
