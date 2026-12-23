import type { ItemDropped, ItemHeld, ItemPull } from '@drillgram/core'
import { describe, expect, it } from 'vitest'
import { notMoved } from '../cardsInHand'
import type { HandCore } from '../cardsInHand'
import type { View } from '../fit'
import { ItemInHand } from '../itemInHand'
import type { ItemCanvas } from '../itemInHand'

// A message or a state change dragged (itemInHand.ts): when the core is asked, and for what. Which way it
// goes and where it lands is the core's own, held in packages/core; here it says back what it was asked.

const MESSAGE: ItemPull['item'] = { type: 'message', id: 'm' }

function world() {
  const waiting: (() => void)[] = []
  const it = {
    /** What the core was asked for with a step, and with letting go. */
    asked: [] as unknown[],
    dropped: [] as unknown[],
    /** What became of it, in the order it came. */
    did: [] as unknown[],
    camera: { x: 100, y: 0, zoom: 2 } as View,
    gone: false,
    held: ({ from, to }: ItemPull): ItemHeld | null | { unported: string } => ({ by: { x: 0, y: to.y - from.y } }),
    lands: { moved: true } as ItemDropped | null | { unported: string },
    core: undefined as HandCore | undefined,
    frame() {
      const now = waiting.splice(0)
      for (const step of now) step()
      return now.length
    },
    on: undefined as unknown as ItemCanvas,
  }
  it.core = {
    session: 7,
    picture: 9,
    measure: () => [],
    take: () => void it.did.push('taken'),
    core: {
      sessions: {
        dragItem: (session: number, pull: ItemPull) => (it.asked.push([session, pull]), it.held(pull)),
        dropItem: (session: number, pull: ItemPull, at: string) => (it.dropped.push([session, pull, at]), it.lands),
      },
    },
  } as unknown as HandCore
  it.on = {
    core: () => it.core,
    gone: () => it.gone,
    camera: () => it.camera,
    show: (by) => void it.did.push(by ?? 'nothing'),
    press: () => void it.did.push('pressed'),
    refuse: (why) => void it.did.push(why),
    nextFrame: (step) => {
      waiting.push(step)
      return () => void waiting.splice(waiting.indexOf(step), 1)
    },
    now: () => '2026-01-01T09:00:00.000Z',
  }
  // At 100, 50 of the diagram.
  const hand = () => new ItemInHand(MESSAGE, { x: 300, y: 100 }, it.on)
  return { it, hand }
}
const pulled = (to: { x: number; y: number }) => ({ item: MESSAGE, from: { x: 100, y: 50 }, to })

describe('a message in the hand', () => {
  it('stays as it is until the hand moves by more than a pixel: that was a press, and the click after it selects', () => {
    const { it: seen, hand } = world()
    const mine = hand()
    mine.move({ x: 301, y: 100 })
    expect(seen.frame()).toBe(0)
    mine.drop({ x: 301, y: 100 })
    expect([seen.asked, seen.dropped, seen.did]).toEqual([[], [], []])
  })

  it('is asked for once a frame, for where the hand is then, in the measures of the diagram', () => {
    const { it: seen, hand } = world()
    const mine = hand()
    mine.move({ x: 300, y: 120 })
    mine.move({ x: 300, y: 140 })
    expect([seen.frame(), seen.frame(), seen.asked]).toEqual([1, 0, [[7, pulled({ x: 100, y: 70 })]]])
    expect(seen.did).toEqual([{ x: 0, y: 20 }])
    // The wheel moved the view under the resting hand.
    seen.camera = { x: 100, y: -40, zoom: 2 }
    mine.move({ x: 300, y: 140 })
    seen.frame()
    expect(seen.did).toEqual([{ x: 0, y: 20 }, { x: 0, y: 40 }])
  })

  it('let go is dropped where the hand is, one change by the clock, also where no frame came since', () => {
    const { it: seen, hand } = world()
    const mine = hand()
    mine.move({ x: 300, y: 120 })
    mine.drop({ x: 300, y: 180 })
    expect(seen.dropped).toEqual([[7, pulled({ x: 100, y: 90 }), '2026-01-01T09:00:00.000Z']])
    expect([seen.did, seen.frame()]).toEqual([['nothing', 'taken'], 0])
    mine.move({ x: 300, y: 220 })
    mine.drop({ x: 300, y: 220 })
    expect([seen.dropped.length, seen.frame()]).toEqual([1, 0])
  })

  it('says why it goes back, makes nothing where it lands on its own place, and is pressed where it hardly moved', () => {
    const answers: [ItemDropped | null | { unported: string }, unknown[]][] = [
      [{ refused: 'Customer already changes its state at 0.' }, ['nothing', 'Customer already changes its state at 0.']],
      [{ moved: false }, ['nothing']],
      [{}, ['nothing']],
      [null, ['nothing']],
      [{ unported: 'a notation' }, ['nothing']],
      [{ press: true }, ['nothing', 'pressed']],
    ]
    for (const [lands, did] of answers) {
      const { it: seen, hand } = world()
      seen.lands = lands
      const mine = hand()
      mine.move({ x: 300, y: 103 })
      mine.drop({ x: 300, y: 103 })
      expect(seen.did).toEqual(did)
    }
  })

  it('called off is where it was, and nothing is made', () => {
    const { it: seen, hand } = world()
    const mine = hand()
    mine.move({ x: 300, y: 140 })
    seen.frame()
    mine.move({ x: 300, y: 160 })
    mine.cancel()
    expect([seen.frame(), seen.did, seen.dropped]).toEqual([0, [{ x: 0, y: 20 }, 'nothing'], []])
    mine.drop({ x: 300, y: 160 })
    expect(seen.dropped).toEqual([])
  })

  it('is let go of where there is none to be moved any more', () => {
    for (const none of [null, { unported: 'a notation' }]) {
      const { it: seen, hand } = world()
      const mine = hand()
      mine.move({ x: 300, y: 140 })
      seen.frame()
      seen.held = () => none
      mine.changed()
      mine.drop({ x: 300, y: 160 })
      expect([seen.did, seen.dropped]).toEqual([[{ x: 0, y: 20 }, 'nothing'], []])
    }
  })

  it('is shown again as the workspace or the picture changes under the hand, and by nothing before it moves', () => {
    const { it: seen, hand } = world()
    const mine = hand()
    mine.changed()
    mine.again()
    expect(seen.asked).toEqual([])
    mine.move({ x: 300, y: 140 })
    seen.frame()
    mine.changed()
    mine.again()
    expect(seen.did).toEqual([{ x: 0, y: 20 }, { x: 0, y: 20 }, { x: 0, y: 20 }])
    // A frame that was asked for before comes to nothing once it is let go.
    mine.move({ x: 300, y: 160 })
    mine.changed()
    mine.drop({ x: 300, y: 160 })
    expect([seen.frame(), seen.did.slice(3)]).toEqual([0, [{ x: 0, y: 30 }, 'nothing', 'taken']])
  })

  it('without the core says once why nothing is moved, and holds nothing', () => {
    for (const gone of [false, true]) {
      const { it: seen, hand } = world()
      Object.assign(seen, { core: undefined, gone })
      const mine = hand()
      mine.move({ x: 300, y: 140 })
      mine.move({ x: 300, y: 160 })
      mine.drop({ x: 300, y: 160 })
      expect([seen.frame(), seen.did]).toEqual([0, [notMoved(gone)]])
    }
  })
})
