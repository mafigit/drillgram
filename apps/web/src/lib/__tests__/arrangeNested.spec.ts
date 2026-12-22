import { describe, expect, it } from 'vitest'
import { CARD, NESTED_GAP, NESTED_HEAD, NESTED_PAD } from '@drillgram/model'
import { arrangeNested } from '../arrangeNested'
import type { Arranger, ArrangeCard } from '../arrangeNested'

// "Arrange" on a SysML interconnection view (#103): a part shown inside its owner's card is laid out
// inside it. Each container's parts are laid out among themselves first, deepest first; then the
// container is one card among the others, as large as its parts with its room around them, and its
// parts go where it goes. The layout engine is asked per level; it never sees a part and its
// container side by side.

const card = (id: string, width = 100, height = 60): ArrangeCard => ({ id, x: 0, y: 0, width, height })

/** A layout engine that puts the cards in a row, 20 apart (its gap between cards not connected), and notes what it was asked. */
function rowEngine(): { arrange: Arranger; asked: { cards: string[]; connections: string[] }[] } {
  const asked: { cards: string[]; connections: string[] }[] = []
  const arrange: Arranger = async (cards, connections) => {
    asked.push({ cards: cards.map((one) => one.id), connections: connections.map((link) => `${link.from}>${link.to}`) })
    let x = 0
    return cards.map((one) => {
      const placed = { ...one, x, y: 0 }
      x += one.width + 20
      return placed
    })
  }
  return { arrange, asked }
}

describe('Arrange with parts inside their owners\' cards', () => {
  it('lays out each container\'s parts inside it, deepest first, and the container as one card sized around them', async () => {
    // powertrain holds engine and transmission; engine holds piston. tank and wheels stand beside.
    const nested = new Map([['engine', 'powertrain'], ['transmission', 'powertrain'], ['piston', 'engine']])
    const cards = [card('tank'), card('powertrain'), card('engine'), card('transmission'), card('piston', 80, 40), card('wheels')]
    const links = [
      { from: 'tank', to: 'piston' },
      { from: 'engine', to: 'transmission' },
      { from: 'transmission', to: 'wheels' },
      { from: 'piston', to: 'transmission' },
    ]
    const { arrange, asked } = rowEngine()
    const laid = new Map((await arrangeNested(cards, links, nested, arrange)).map((one) => [one.id, one]))
    expect(asked).toEqual([
      // A container of one part: no layout to ask for. engine stands for the piston in it, a line to itself none.
      { cards: ['engine', 'transmission'], connections: ['engine>transmission', 'engine>transmission'] },
      // The powertrain stands for all it holds.
      { cards: ['tank', 'powertrain', 'wheels'], connections: ['tank>powertrain', 'powertrain>wheels'] },
    ])
    const engine = laid.get('engine')!
    // Never smaller than a card, as the model sizes a container.
    expect(engine).toMatchObject({ width: CARD.width, height: Math.max(CARD.height, 40 + NESTED_HEAD + NESTED_PAD) })
    const powertrain = laid.get('powertrain')!
    expect(powertrain.width).toBe(engine.width + 20 + 100 + 2 * NESTED_PAD)
    expect(powertrain.height).toBe(Math.max(engine.height, 60) + NESTED_HEAD + NESTED_PAD)
    // Each part inside its container, its room around it.
    const within = (inner: ArrangeCard, outer: ArrangeCard) =>
      inner.x >= outer.x + NESTED_PAD && inner.y >= outer.y + NESTED_HEAD && inner.x + inner.width <= outer.x + outer.width - NESTED_PAD && inner.y + inner.height <= outer.y + outer.height - NESTED_PAD
    expect(within(laid.get('piston')!, engine)).toBe(true)
    expect(within(engine, powertrain)).toBe(true)
    expect(within(laid.get('transmission')!, powertrain)).toBe(true)
    // The others beside it, as far from it as the model keeps them (else it pushes them below).
    expect(laid.get('tank')!.x + 100 + NESTED_GAP).toBeLessThanOrEqual(powertrain.x)
    expect(laid.get('wheels')!.x).toBeGreaterThanOrEqual(powertrain.x + powertrain.width + NESTED_GAP)
  })

  it('sizes a container around what stands on its parts\' borders, and gives the engine a container at the top with the room the model keeps around it', async () => {
    const { arrange, asked } = rowEngine()
    const sizes: number[] = []
    const noting: Arranger = async (cards, connections) => {
      sizes.push(...cards.map((one) => one.width))
      return arrange(cards, connections)
    }
    const laid = await arrangeNested([card('p'), card('a', 300, 160), card('q')], [], new Map([['a', 'p']]), noting, (id) => (id === 'a' ? { left: 0, top: 12, right: 12, bottom: 0 } : { left: 0, top: 0, right: 0, bottom: 0 }))
    const p = laid.find((one) => one.id === 'p')!
    expect(p).toMatchObject({ width: 300 + 12 + 2 * NESTED_PAD, height: 12 + 160 + NESTED_HEAD + NESTED_PAD })
    expect(laid.find((one) => one.id === 'a')).toMatchObject({ x: p.x + NESTED_PAD, y: p.y + NESTED_HEAD + 12 })
    // The engine saw it larger by the room around it, which keeps the next card NESTED_GAP away.
    expect(asked).toEqual([{ cards: ['p', 'q'], connections: [] }])
    expect(sizes).toEqual([p.width + 2 * (NESTED_GAP - 20), 100])
    expect(laid.find((one) => one.id === 'q')!.x - (p.x + p.width)).toBeGreaterThanOrEqual(NESTED_GAP)
  })

  it('keeps clear of what stands on the borders of the cards at the top, as much on both sides, and says where the cards themselves go', async () => {
    const { arrange } = rowEngine()
    const given: ArrangeCard[] = []
    const noting: Arranger = async (cards, connections) => {
      given.push(...cards.map((one) => ({ ...one })))
      return arrange(cards, connections)
    }
    // A port named above the container p, one named right of q.
    const reach = (id: string) => ({ left: 0, bottom: 0, top: id === 'p' ? 28 : 0, right: id === 'q' ? 61.5 : 0 })
    const laid = new Map((await arrangeNested([{ ...card('p'), x: 500, y: 300 }, card('a'), card('q')], [], new Map([['a', 'p']]), noting, reach)).map((one) => [one.id, one]))
    const [p, q] = [laid.get('p')!, laid.get('q')!]
    const around = NESTED_GAP - 20
    // Given where it stands, its room around it: what is arranged already stays where it is.
    expect(given).toEqual([
      { id: 'p', x: 500 - around, y: 300 - around - 28, width: p.width + 2 * around, height: p.height + 2 * (around + 28) },
      { id: 'q', x: -62, y: 0, width: 100 + 2 * 62, height: 60 },
    ])
    expect(p).toMatchObject({ x: around, y: around + 28, width: CARD.width })
    expect(q).toMatchObject({ x: p.x + p.width + NESTED_GAP + 62, y: 0, width: 100, height: 60 })
  })

  it('makes a container as wide as its title', async () => {
    const { arrange } = rowEngine()
    const laid = await arrangeNested([card('p'), card('a')], [], new Map([['a', 'p']]), arrange, undefined, (id) => (id === 'p' ? 420 : 999))
    expect(laid.find((one) => one.id === 'p')).toMatchObject({ width: 420 })
    expect(laid.find((one) => one.id === 'a')).toMatchObject({ width: 100 })
  })

  it('lays out a container whose parts are not all asked as any card, and asks once where nothing is nested', async () => {
    const { arrange, asked } = rowEngine()
    const laid = await arrangeNested([card('powertrain'), card('engine'), card('tank')], [], new Map([['engine', 'powertrain'], ['transmission', 'powertrain']]), arrange)
    expect(laid.map((one) => one.id).sort()).toEqual(['engine', 'powertrain', 'tank'])
    expect(asked).toEqual([{ cards: ['powertrain', 'engine', 'tank'], connections: [] }])
    const flat = rowEngine()
    await arrangeNested([card('a'), card('b')], [{ from: 'a', to: 'b' }], new Map(), flat.arrange)
    expect(flat.asked).toEqual([{ cards: ['a', 'b'], connections: ['a>b'] }])
  })
})
