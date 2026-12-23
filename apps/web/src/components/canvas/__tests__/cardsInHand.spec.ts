import type { CanvasCore, CardsHeld, PictureHeld, PictureWhileHeld } from '@drillgram/core'
import { describe, expect, it } from 'vitest'
import type { View } from '../fit'
import { CardsInHand } from '../cardsInHand'
import type { HandCanvas, HandCore, InHand } from '../cardsInHand'

// Cards in a hand (cardsInHand.ts): when the core is asked, and for what. What it answers is the
// core's own, held in packages/core; here it says back what it was asked.

type CardsMoved = Exclude<ReturnType<CanvasCore['sessions']['drop']>, { unported: string } | undefined>

interface World {
  asked: { from: { x: number; y: number }; to: { x: number; y: number } }[]
  held: PictureHeld[]
  selected: (readonly string[])[]
  dropped: unknown[]
  shown: (InHand | undefined)[]
  refused: string[]
  taken: number
  /** How often it was told that cards were let go, and how many changes were made by then. */
  letGo: number[]
  camera: View
  /** The zoom the picture is drawn at, where that is not the camera's. */
  drawnAt?: number
  core?: HandCore
  gone: boolean
  /** What the core says of a drag and of a drop from here on. */
  drags: (asked: World['asked'][number]) => unknown
  drops: Partial<CardsMoved> | { unported: string } | undefined
  laid: Pick<PictureHeld, 'routes' | 'frameRoutes'>
  pan: { x: number; y: number }
  /** The browser draws. */
  frame(): number
  on: HandCanvas
}

function world(): World {
  const waiting: (() => void)[] = []
  const it: World = {
    asked: [],
    held: [],
    selected: [],
    dropped: [],
    shown: [],
    refused: [],
    taken: 0,
    letGo: [],
    camera: { x: 0, y: 0, zoom: 1 },
    gone: false,
    drags: ({ to }) => ({ cards: [{ card: 'a', at: to, lands: undefined }], lands: { x: Math.round(to.x / 20) * 20, y: Math.round(to.y / 20) * 20 }, guides: [], gaps: [] }) as unknown as CardsHeld,
    drops: { moved: true } as Partial<CardsMoved>,
    laid: {},
    pan: { x: 0, y: 0 },
    frame() {
      const now = waiting.splice(0)
      for (const step of now) step()
      return now.length
    },
    on: undefined as unknown as HandCanvas,
  }
  it.core = {
    session: 7,
    picture: 9,
    measure: () => [],
    take: () => void it.taken++,
    core: {
      canvas: { edgePan: () => it.pan },
      sessions: {
        look: (_: number, step: { do: string; cards: readonly string[] }) => void it.selected.push(step.cards),
        drag: (_: number, asked: World['asked'][number]) => (it.asked.push(asked), it.drags(asked)),
        drop: (_: number, asked: unknown, at: string) => (it.dropped.push([asked, at]), it.drops),
      },
      pictures: { held: (asked: PictureHeld) => (it.held.push(asked), { moved: [], gone: [], put: [], pieces: [], arrowheads: [], level: 'full' } as PictureWhileHeld) },
    },
  } as unknown as HandCore
  it.on = {
    core: () => it.core,
    gone: () => it.gone,
    camera: () => it.camera,
    drawnAt: () => it.drawnAt ?? it.camera.zoom,
    size: () => ({ width: 1000, height: 800 }),
    pan: ({ x, y }) => void (it.camera = { ...it.camera, x: it.camera.x + x, y: it.camera.y + y }),
    select: (card) => [card, 'b'],
    laid: () => it.laid,
    show: (now) => void it.shown.push(now),
    refuse: (why) => void it.refused.push(why),
    letGo: () => void it.letGo.push(it.taken),
    nextFrame: (step) => {
      waiting.push(step)
      return () => void waiting.splice(waiting.indexOf(step), 1)
    },
    now: () => '2026-01-01T09:00:00.000Z',
  }
  return it
}

describe('cards in a hand', () => {
  it('are no more than pressed until the hand moves by more than a pixel', () => {
    const it = world()
    const hand = new CardsInHand('a', { x: 100, y: 100 }, it.on)
    hand.move({ x: 101, y: 100 })
    expect(it.frame()).toBe(0)
    hand.drop({ x: 101, y: 100 })
    expect([it.selected, it.asked, it.dropped, it.shown, it.taken]).toEqual([[], [], [], [], 0])
  })

  it('are drawn as the picture is, whose step of the zoom holds a little further in than the camera is', () => {
    const it = world()
    it.camera = { x: 0, y: 0, zoom: 0.41 }
    it.drawnAt = 0.4
    const hand = new CardsInHand('a', { x: 100, y: 100 }, it.on)
    hand.move({ x: 110, y: 100 })
    it.frame()
    expect(it.held[0]).toMatchObject({ zoom: 0.4 })
  })

  it('go with it from where it is then, asked for once a frame, in px of the diagram', () => {
    const it = world()
    it.camera = { x: 50, y: 20, zoom: 0.5 }
    const hand = new CardsInHand('a', { x: 100, y: 100 }, it.on)
    hand.move({ x: 104, y: 100 })
    expect(it.selected).toEqual([['a', 'b']])
    for (const x of [110, 120, 130]) hand.move({ x, y: 100 })
    expect(it.asked).toEqual([])
    expect(it.frame()).toBe(1)
    expect(it.asked).toEqual([{ card: 'a', from: { x: 108, y: 160 }, to: { x: 160, y: 160 } }])
    // Nothing moves: nothing is asked again.
    expect(it.frame()).toBe(0)
    // The card in the hand says where it would land, for its lines.
    expect(it.held[0]).toMatchObject({ handle: 9, zoom: 0.5, cards: [{ card: 'a', at: { x: 160, y: 160 }, lands: { x: 160, y: 160 } }] })
    expect(it.shown).toHaveLength(1)
    hand.drop({ x: 140, y: 110 })
    expect(it.dropped).toEqual([[{ card: 'a', from: { x: 108, y: 160 }, to: { x: 180, y: 180 } }, '2026-01-01T09:00:00.000Z']])
    expect([it.shown.at(-1), it.taken, it.refused]).toEqual([undefined, 1, []])
  })

  it('are let go of at the place of the hand, though the frame of its last move has not come', () => {
    const it = world()
    const hand = new CardsInHand('a', { x: 0, y: 0 }, it.on)
    hand.move({ x: 2, y: 0 })
    hand.drop({ x: 300, y: 0 })
    expect(it.dropped).toEqual([[{ card: 'a', from: { x: 2, y: 0 }, to: { x: 300, y: 0 } }, '2026-01-01T09:00:00.000Z']])
    expect(it.frame()).toBe(0)
    hand.move({ x: 400, y: 0 })
    hand.drop({ x: 400, y: 0 })
    expect([it.dropped.length, it.frame()]).toEqual([1, 0])
  })

  it('are told to be let go once the change is made, also where that is none, and not where something else says why', () => {
    const it = world()
    const drag = (end: 'drop' | 'cancel' = 'drop') => {
      const hand = new CardsInHand('a', { x: 0, y: 0 }, it.on)
      hand.move({ x: 20, y: 0 })
      hand[end]({ x: 20, y: 0 })
    }
    drag()
    expect(it.letGo).toEqual([1])
    it.drops = { moved: false } as Partial<CardsMoved>
    drag()
    expect(it.letGo).toEqual([1, 1])
    it.drops = { refused: 'No room there.' } as Partial<CardsMoved>
    drag()
    it.drops = undefined
    drag()
    it.drops = { moved: true } as Partial<CardsMoved>
    drag('cancel')
    new CardsInHand('a', { x: 0, y: 0 }, it.on).drop({ x: 0, y: 0 })
    expect(it.letGo).toEqual([1, 1])
  })

  it('say why they stay where they are, and make no change that is none', () => {
    const it = world()
    it.drops = { refused: 'No room there.' } as Partial<CardsMoved>
    const drag = () => {
      const hand = new CardsInHand('a', { x: 0, y: 0 }, it.on)
      hand.move({ x: 20, y: 0 })
      hand.drop({ x: 20, y: 0 })
    }
    drag()
    expect([it.refused, it.taken, it.shown.at(-1)]).toEqual([['No room there.'], 0, undefined])
    it.drops = undefined
    drag()
    it.drops = { unported: 'something' }
    drag()
    expect([it.refused.length, it.taken]).toEqual([1, 0])
  })

  it('called off are back where they were, with no change', () => {
    const it = world()
    const hand = new CardsInHand('a', { x: 0, y: 0 }, it.on)
    hand.move({ x: 20, y: 0 })
    it.frame()
    hand.move({ x: 30, y: 0 })
    hand.cancel()
    expect([it.shown.at(-1), it.frame()]).toEqual([undefined, 0])
    hand.move({ x: 90, y: 0 })
    hand.drop({ x: 90, y: 0 })
    expect([it.dropped, it.taken, it.asked.length]).toEqual([[], 0, 1])
  })

  it('that cannot be moved yet say so once, and go on from where the hand is as the core comes: they do not jump', () => {
    const it = world()
    const core = it.core
    it.core = undefined
    const hand = new CardsInHand('a', { x: 0, y: 0 }, it.on)
    for (const x of [20, 40, 200]) hand.move({ x, y: 0 })
    expect(it.refused).toEqual([expect.stringContaining('still loading')])
    it.core = core
    hand.move({ x: 210, y: 0 })
    it.frame()
    expect(it.asked).toEqual([{ card: 'a', from: { x: 210, y: 0 }, to: { x: 210, y: 0 } }])
    hand.move({ x: 215, y: 0 })
    hand.drop({ x: 215, y: 0 })
    expect(it.dropped).toEqual([[{ card: 'a', from: { x: 210, y: 0 }, to: { x: 215, y: 0 } }, expect.anything()]])
  })

  it('let go of before the core comes stay, and say another thing where it comes no more', () => {
    const it = world()
    it.core = undefined
    it.gone = true
    const hand = new CardsInHand('a', { x: 0, y: 0 }, it.on)
    hand.move({ x: 20, y: 0 })
    hand.drop({ x: 20, y: 0 })
    expect([it.refused, it.dropped, it.shown]).toEqual([[expect.stringContaining('did not load')], [], []])
  })

  it('are let go of as the core breaks, or as their card is not to be moved any more', () => {
    for (const ends of [(it: World) => void (it.core = undefined), (it: World) => void (it.drags = () => undefined), (it: World) => void (it.drags = () => ({ unported: 'something' }))]) {
      const it = world()
      const hand = new CardsInHand('a', { x: 0, y: 0 }, it.on)
      hand.move({ x: 20, y: 0 })
      it.frame()
      ends(it)
      hand.move({ x: 40, y: 0 })
      it.frame()
      expect(it.shown.at(-1)).toBeUndefined()
      hand.drop({ x: 40, y: 0 })
      expect([it.dropped, it.taken]).toEqual([[], 0])
    }
  })

  it('near the edge take the view with them, for as long as the hand rests there', () => {
    const it = world()
    const hand = new CardsInHand('a', { x: 900, y: 0 }, it.on)
    hand.move({ x: 990, y: 0 })
    it.pan = { x: -8, y: 0 }
    for (let i = 0; i < 3; i++) expect(it.frame()).toBe(1)
    expect(it.asked.map(({ to }) => to.x)).toEqual([998, 1006, 1014])
    it.pan = { x: 0, y: 0 }
    expect([it.frame(), it.frame()]).toEqual([1, 0])
  })

  it('are shown again as their lines are laid, and where they are now as the workspace changes', () => {
    const it = world()
    const hand = new CardsInHand('a', { x: 0, y: 0 }, it.on)
    hand.again()
    hand.changed()
    expect(it.held).toEqual([])
    hand.move({ x: 20, y: 0 })
    it.frame()
    it.laid = { routes: { l: null } }
    hand.again()
    expect([it.asked.length, it.held.length, it.held[1]!.routes]).toEqual([1, 2, { l: null }])
    hand.changed()
    expect([it.asked.length, it.held.length]).toEqual([2, 3])
  })

  it('that go along with the one in the hand land nowhere by themselves, and what the core cannot draw yet is not shown', () => {
    const it = world()
    it.drags = ({ to }) => ({ cards: [{ card: 'a', at: to }, { card: 'note', at: to }], lands: { x: 0, y: 0 }, guides: [], gaps: [] }) as unknown as CardsHeld
    const hand = new CardsInHand('a', { x: 0, y: 0 }, it.on)
    hand.move({ x: 20, y: 0 })
    it.frame()
    expect(it.held[0]!.cards).toEqual([{ card: 'a', at: { x: 20, y: 0 }, lands: { x: 0, y: 0 } }, { card: 'note', at: { x: 20, y: 0 } }])
    expect(it.shown).toHaveLength(1)
    it.core!.core.pictures.held = () => ({ needs: [] }) as never
    hand.move({ x: 40, y: 0 })
    it.frame()
    expect(it.shown).toHaveLength(1)
  })
})
