import type { LineDropped, LineHeld } from '@drillgram/core'
import { describe, expect, it } from 'vitest'
import type { HandCore } from '../cardsInHand'
import type { View } from '../fit'
import { LineInHand, handLine } from '../lineInHand'
import type { LineCanvas } from '../lineInHand'

// A line in a hand (lineInHand.ts): when the core is asked, and for what. Which card takes the end, and
// what a line makes, is the core's own, held in packages/core; here it says back what it was asked.

function world() {
  const waiting: (() => void)[] = []
  const it = {
    asked: [] as unknown[],
    dropped: [] as unknown[],
    /** What became of it, in the order it came. */
    did: [] as unknown[],
    camera: { x: 0, y: 0, zoom: 1 } as View,
    pan: { x: 0, y: 0 },
    gone: false,
    held: (to: { x: number; y: number }, left: boolean): LineHeld | null => ({ from: { x: 240, y: 60 }, to, left: left || to.x > 300 }),
    made: { line: 'c1' } as LineDropped | null | { unported: string },
    core: undefined as HandCore | undefined,
    frame() {
      const now = waiting.splice(0)
      for (const step of now) step()
      return now.length
    },
    on: undefined as unknown as LineCanvas,
  }
  const core = {
    session: 7,
    measure: () => [],
    take: () => void it.did.push('taken'),
    core: {
      canvas: { edgePan: () => it.pan },
      sessions: {
        connect: (_: number, asked: { to: { x: number; y: number }; left: boolean }) => (it.asked.push(asked), it.held(asked.to, asked.left)),
        connected: (session: number, asked: unknown, at: string) => (it.dropped.push([session, asked, at]), it.made),
      },
    },
  } as unknown as HandCore
  it.core = core
  it.on = {
    core: () => it.core,
    gone: () => it.gone,
    camera: () => it.camera,
    size: () => ({ width: 1000, height: 800 }),
    pan: ({ x, y }) => void (it.camera = { ...it.camera, x: it.camera.x + x, y: it.camera.y + y }),
    show: (now) => void it.did.push(now ? `to ${now.to.x}` : 'nothing'),
    drawn: (made) => void it.did.push(made),
    refuse: (why) => void it.did.push(why),
    nextFrame: (step) => {
      waiting.push(step)
      return () => void waiting.splice(waiting.indexOf(step), 1)
    },
    now: () => '2026-01-01T09:00:00.000Z',
  }
  return { it, core }
}

describe('a line in a hand', () => {
  it('is none until the hand moves by more than a pixel: that was a press', () => {
    const { it } = world()
    const hand = new LineInHand('a', { x: 240, y: 60 }, it.on)
    hand.move({ x: 241, y: 60 })
    hand.drop({ x: 241, y: 60 })
    expect([it.asked, it.dropped, it.did]).toEqual([[], [], []])
  })

  it('goes with the hand in px of the diagram, says on that it had left its card, and is made where it is let go', () => {
    const { it } = world()
    it.camera = { x: 40, y: 20, zoom: 0.5 }
    const hand = new LineInHand('a', { x: 160, y: 50 }, it.on)
    hand.move({ x: 165, y: 50 })
    hand.move({ x: 200, y: 50 })
    hand.move({ x: 170, y: 50 })
    expect(it.asked).toEqual([
      { card: 'a', to: { x: 250, y: 60 }, left: false },
      { card: 'a', to: { x: 320, y: 60 }, left: false },
      { card: 'a', to: { x: 260, y: 60 }, left: true },
    ])
    hand.drop({ x: 172, y: 50 })
    expect(it.dropped).toEqual([[7, { card: 'a', to: { x: 264, y: 60 }, left: true }, '2026-01-01T09:00:00.000Z']])
    // Made in the workspace before the editor is told, which asks for its label.
    expect(it.did).toEqual(['to 250', 'to 320', 'to 260', 'to 264', 'nothing', 'taken', { line: 'c1' }])
    hand.move({ x: 300, y: 50 })
    expect(it.asked).toHaveLength(4)
  })

  it('makes no change where it picks a step or a message, or says why it makes nothing', () => {
    for (const made of [{ step: { connection: 'c', back: true } }, { message: { from: 'a', to: 'b' } }, { refused: 'Not here.' }]) {
      const { it } = world()
      it.made = made
      const hand = new LineInHand('a', { x: 240, y: 60 }, it.on)
      hand.move({ x: 320, y: 60 })
      hand.drop({ x: 320, y: 60 })
      expect(it.did.slice(-2)).toEqual(['nothing', made])
    }
  })

  it('makes nothing where the core takes no line there as it is let go, or cannot tell', () => {
    for (const made of [null, { unported: 'steps' }]) {
      const { it } = world()
      it.made = made
      const hand = new LineInHand('a', { x: 240, y: 60 }, it.on)
      hand.move({ x: 320, y: 60 })
      hand.drop({ x: 320, y: 60 })
      expect(it.did.at(-1)).toBe('nothing')
    }
  })

  it('takes the view along at the edge for as long as the hand is there, and no further once it is let go', () => {
    const { it } = world()
    it.pan = { x: -8, y: 0 }
    const hand = new LineInHand('a', { x: 240, y: 60 }, it.on)
    hand.move({ x: 990, y: 60 })
    hand.move({ x: 991, y: 60 })
    expect(it.camera.x).toBe(0)
    expect(it.frame()).toBe(1)
    expect(it.camera.x).toBe(-8)
    expect(it.asked.at(-1)).toMatchObject({ to: { x: 999, y: 60 } })
    expect(it.frame()).toBe(1)
    // Away from the edge before the frame comes, the view stays.
    it.pan = { x: 0, y: 0 }
    expect([it.frame(), it.camera.x, it.frame()]).toEqual([1, -16, 0])
    it.pan = { x: -8, y: 0 }
    hand.move({ x: 992, y: 60 })
    hand.cancel()
    expect(it.frame()).toBe(0)
    expect([it.dropped, it.did.at(-1)]).toEqual([[], 'nothing'])
  })

  it('says why there is none without the core, once', () => {
    for (const gone of [false, true]) {
      const { it, core } = world()
      it.core = undefined
      it.gone = gone
      const hand = new LineInHand('a', { x: 240, y: 60 }, it.on)
      hand.move({ x: 280, y: 60 })
      it.core = core
      hand.move({ x: 300, y: 60 })
      hand.drop({ x: 300, y: 60 })
      expect(it.did).toEqual([gone ? 'No line can be drawn: a part of Drillgram did not load. Load the page anew, then try again.' : 'No line can be drawn just yet: a part of Drillgram is still loading. Try again in a moment.'])
    }
  })

  it('is over where the core breaks or takes no line from there any more', () => {
    for (const end of ['broke', 'locked'] as const) {
      const { it } = world()
      const hand = new LineInHand('a', { x: 240, y: 60 }, it.on)
      hand.move({ x: 280, y: 60 })
      if (end === 'broke') it.core = undefined
      else it.held = () => null
      hand.move({ x: 290, y: 60 })
      expect(it.did).toEqual(['to 280', 'nothing'])
      hand.drop({ x: 290, y: 60 })
      expect([it.dropped, it.did.length]).toEqual([[], 2])
    }
  })
})

describe('the line as it is drawn meanwhile', () => {
  it('leaves the card to the right and comes to the hand from the left, also where the hand is left of it', () => {
    expect(handLine({ from: { x: 0, y: 0 }, to: { x: 100, y: 40 } })).toBe('M0,0 C50,0 50,40 100,40')
    expect(handLine({ from: { x: 0, y: 0 }, to: { x: -100, y: 40 } })).toBe('M0,0 C62.5,0 -162.5,40 -100,40')
  })
})
