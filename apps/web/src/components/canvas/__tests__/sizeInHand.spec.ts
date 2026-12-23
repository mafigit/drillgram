import type { CanvasBox, CardResized, SameSizes } from '@drillgram/core'
import { describe, expect, it } from 'vitest'
import type { HandCore } from '../cardsInHand'
import type { View } from '../fit'
import { SizeInHand } from '../sizeInHand'
import type { SizeCanvas } from '../sizeInHand'

// A card pulled at a corner (sizeInHand.ts): when the core is asked, and for what. How large a card may
// be and where it lands is the core's own, held in packages/core; here it says back what it was asked.

type Point = { x: number; y: number }
const CARD: CanvasBox = { x: 20, y: 20, width: 220, height: 120 }

function world() {
  const waiting: (() => void)[] = []
  const it = {
    /** What the core was asked for with a step, and with letting go. */
    asked: [] as unknown[],
    compared: [] as unknown[],
    dropped: [] as unknown[],
    /** What became of it, in the order it came. */
    did: [] as unknown[],
    camera: { x: 0, y: 0, zoom: 1 } as View,
    gone: false,
    pulled: (from: Point, to: Point): CanvasBox | null => ({ ...CARD, width: CARD.width + to.x - from.x, height: CARD.height + to.y - from.y }),
    lands: { box: CARD, resized: true } as CardResized | null | { unported: string },
    core: undefined as HandCore | undefined,
    frame() {
      const now = waiting.splice(0)
      for (const step of now) step()
      return now.length
    },
    on: undefined as unknown as SizeCanvas,
  }
  it.core = {
    session: 7,
    picture: 9,
    measure: () => [],
    take: () => void it.did.push('taken'),
    core: {
      sessions: {
        pull: (_: number, pull: { from: Point; to: Point }) => (it.asked.push(pull), it.pulled(pull.from, pull.to)),
        sameSizes: (_: number, __: string, box: CanvasBox, changed?: SameSizes['changed']): SameSizes => (it.compared.push(changed), { changed: { width: box.width !== 220 || (changed?.width ?? false), height: false }, sizes: [{ upright: false, at: 0, from: 0, to: box.width }] }),
        resize: (session: number, card: string, box: CanvasBox, at: string) => (it.dropped.push([session, card, box, at]), it.lands),
      },
      pictures: { held: ({ cards, zoom }: { cards: unknown[]; zoom: number }) => ({ cards, zoom }) },
    },
  } as unknown as HandCore
  it.on = {
    core: () => it.core,
    gone: () => it.gone,
    camera: () => it.camera,
    drawnAt: () => it.camera.zoom,
    laid: () => ({}),
    show: (now) => void it.did.push(now ? [now.box.width, now.sizes[0]!.to, (now.picture as unknown as { cards: { size: unknown }[] }).cards[0]!.size] : 'nothing'),
    refuse: (why) => void it.did.push(why),
    nextFrame: (step) => {
      waiting.push(step)
      return () => void waiting.splice(waiting.indexOf(step), 1)
    },
    now: () => '2026-01-01T09:00:00.000Z',
  }
  const hand = () => new SizeInHand('a', 'bottom-right', { x: 240, y: 140 }, it.on)
  return { it, hand }
}

describe('a card pulled at a corner', () => {
  it('stays as it is until the hand moves by more than a pixel: that was a press', () => {
    const { it: seen, hand } = world()
    const mine = hand()
    mine.move({ x: 241, y: 140 })
    expect(seen.frame()).toBe(0)
    mine.drop({ x: 241, y: 140 })
    expect([seen.asked, seen.dropped, seen.did]).toEqual([[], [], []])
  })

  it('is asked for once a frame, for where the hand is then, each time with what it was before', () => {
    const { it: seen, hand } = world()
    const mine = hand()
    mine.move({ x: 250, y: 140 })
    mine.move({ x: 260, y: 140 })
    expect(seen.frame()).toBe(1)
    const at = { card: 'a', grip: 'bottom-right', from: { x: 240, y: 140 } }
    expect(seen.asked).toEqual([{ ...at, to: { x: 260, y: 140 } }])
    expect(seen.did).toEqual([[240, 240, { width: 240, height: 120 }]])
    mine.move({ x: 240, y: 140 })
    seen.frame()
    expect(seen.asked[1]).toEqual({ ...at, to: { x: 240, y: 140 }, last: { ...CARD, width: 240 } })
    // That it was another size stays known: only then its own is marked as another card's.
    expect(seen.compared).toEqual([undefined, { width: true, height: false }])
  })

  it('follows the hand in px of the diagram, however the view lies', () => {
    const { it: seen, hand } = world()
    seen.camera = { x: 40, y: 40, zoom: 0.5 }
    const mine = hand()
    mine.move({ x: 250, y: 160 })
    seen.frame()
    expect(seen.asked.at(-1)).toMatchObject({ from: { x: 400, y: 200 }, to: { x: 420, y: 240 } })
  })

  it('goes the way of the hand a step of the grid at a time, as far as the text has room', () => {
    const { it: seen, hand } = world()
    // No smaller than 160: a step that would make it so leaves it as it was.
    let last = CARD
    seen.pulled = (from, to) => (last = 220 + to.x - from.x < 160 ? last : { ...CARD, width: 220 + to.x - from.x })
    const mine = hand()
    mine.move({ x: 130, y: 140 })
    seen.frame()
    expect(seen.asked).toHaveLength(6)
    expect(last.width).toBeCloseTo(165, 0)
    mine.drop({ x: 130, y: 140 })
    // Where the hand rests nothing is gone along again.
    expect(seen.asked).toHaveLength(7)
    expect((seen.dropped[0] as [number, string, CanvasBox])[2].width).toBeCloseTo(165, 0)
  })

  it('lands where the hand let go, also where no frame came since, in one change', () => {
    const { it: seen, hand } = world()
    const mine = hand()
    mine.move({ x: 250, y: 140 })
    mine.drop({ x: 300, y: 160 })
    expect(seen.dropped).toEqual([[7, 'a', { ...CARD, width: 280, height: 140 }, '2026-01-01T09:00:00.000Z']])
    expect(seen.did).toEqual(['nothing', 'taken'])
    expect(seen.frame()).toBe(0)
  })

  it.each([
    ['why where it keeps its size', { box: CARD, resized: false, refused: 'No room' }, ['nothing', 'No room']],
    ['nothing where it lies as it did', { box: CARD, resized: false }, ['nothing']],
    ['nothing where it is none any more', null, ['nothing']],
    ['nothing where the core cannot', { unported: 'x' }, ['nothing']],
  ])('says %s', (_, lands, did) => {
    const { it: seen, hand } = world()
    seen.lands = lands
    const mine = hand()
    mine.move({ x: 250, y: 140 })
    mine.drop({ x: 250, y: 140 })
    expect(seen.did).toEqual(did)
  })

  it('is as it was once it is called off, and where it is not to be resized any more', () => {
    const called = world()
    const one = called.hand()
    one.move({ x: 250, y: 140 })
    called.it.frame()
    one.cancel()
    one.move({ x: 280, y: 140 })
    one.drop({ x: 280, y: 140 })
    expect(called.it.did.slice(1)).toEqual(['nothing'])
    expect(called.it.dropped).toEqual([])

    const locked = world()
    const two = locked.hand()
    locked.it.pulled = () => (locked.it.asked.length > 1 ? CARD : null)
    two.move({ x: 300, y: 140 })
    locked.it.frame()
    two.drop({ x: 300, y: 140 })
    expect([locked.it.did, locked.it.dropped]).toEqual([['nothing'], []])
  })

  it('goes on with a workspace that changed under it; only drawn anew where its lines are laid', () => {
    const { it: seen, hand } = world()
    const mine = hand()
    mine.again()
    mine.changed()
    expect(seen.asked).toEqual([])
    mine.move({ x: 250, y: 140 })
    seen.frame()
    mine.again()
    expect([seen.asked.length, seen.did.length]).toEqual([1, 2])
    mine.changed()
    expect([seen.asked.length, seen.did.length]).toEqual([2, 3])
  })

  it('says why without the core, once, and is over', () => {
    for (const [gone, why] of [[false, /still loading/], [true, /did not load/]] as const) {
      const { it: seen, hand } = world()
      seen.core = undefined
      seen.gone = gone
      const mine = hand()
      mine.move({ x: 250, y: 140 })
      mine.move({ x: 260, y: 140 })
      mine.drop({ x: 260, y: 140 })
      expect(seen.did).toEqual([expect.stringMatching(why)])
    }
  })

  it('is over where the core breaks with it in the hand', () => {
    const { it: seen, hand } = world()
    const mine = hand()
    mine.move({ x: 250, y: 140 })
    seen.core = undefined
    seen.frame()
    mine.drop({ x: 260, y: 140 })
    expect([seen.did, seen.dropped]).toEqual([['nothing'], []])
  })
})
