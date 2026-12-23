import { describe, expect, it } from 'vitest'
import { ROOT_VIEW_ID, addObject, emptyWorkspace, groupCards } from '@drillgram/model'
import type { Point, Size, Workspace } from '@drillgram/model'
import type { LayoutEngine } from 'tidy-layout'
import { blocks } from '../../../../../packages/model/src/diagram/testing/blocks'
import { workOf } from '../../../../../packages/model/src/testing/work'
import { framedOf } from '../../scene/frames'
import { draggedCards, droppedCards } from '../drag'
import { landingPlace } from '../landing'
import type { LandingContext } from '../landing'

// A card dragged where it may not land, with no place near, is tried on every place of the grid
// around, at each step of the pointer. For each of them every frame of the view was worked out
// again, and on a diagram with many the page stood still for seconds at a step (#119).

/** The places of the grid around a wanted one, 100 to each side. */
const PLACES = 201 * 201
/** Blocks of five cards and three frames. */
const BLOCKS = 64

function landing(on: Parameters<typeof blocks>[1]): LandingContext {
  const workspace = blocks(BLOCKS, on)
  return { opened: { workspace, view: workspace.views.at(-1)! }, lines: [], frameLines: [], boundary: undefined, enclosure: undefined, labelSize: () => ({ width: 0, height: 0 }), engine: undefined }
}

describe('a card dragged into the middle of a view with many frames', () => {
  it.each([
    ['b0x3', 'the Overview'],
    ['b0x3', 'a box'],
    ['b0x3', 'a box in a boundary'],
    ['Rider', 'a box in a boundary'],
  ] as const)('costs less for a place it is tried at than a look at each block: %s, on the view of %s', (card, on) => {
    const ctx = landing(on)
    const { workspace, view } = ctx.opened
    expect(framedOf(workspace, view.id)?.isInside(card) ?? false).toBe(card !== 'Rider' && on !== 'the Overview')
    let lands = { x: 0, y: 0 }
    const work = workOf(() => (lands = landingPlace(ctx, card, { x: 4800, y: 2800 })))
    // No place is near: all of them were asked for, and it stays.
    expect(lands).toEqual(view.positions[card])
    expect(work / PLACES).toBeLessThan(BLOCKS)
  }, 60_000)
})

// A card held where no place is free, as far as one is looked for: 2,000 px to each side. It was
// shown over the cards there, let go it went back without a word, and at every step the engine
// tried all the places there are, 640 ms with 1,600 cards (#105).
describe('a card held where no place is near', () => {
  const NO_ENGINE = { opened: undefined!, lines: [], frameLines: [], boundary: undefined, enclosure: undefined, labelSize: () => ({ width: 0, height: 0 }) }
  /** An engine that says how often it is asked, and finds what it is told to. */
  function asked(finds: (wanted: Point) => Point) {
    const wanted: Point[] = []
    const engine = { snap: (request: { wanted: Point }) => (wanted.push(request.wanted), finds(request.wanted)) } as unknown as LayoutEngine
    return { engine, wanted }
  }
  /** One card as large as a diagram, and small ones left of it. */
  function wall(small: readonly string[] = ['Shop'], change = (ws: Workspace) => ws): Workspace {
    let ws = addObject(emptyWorkspace(), ROOT_VIEW_ID, 'box', 'Wall')
    for (const name of small) ws = addObject(ws, ROOT_VIEW_ID, 'box', name)
    const positions: Record<string, Point> = { Wall: { x: 0, y: 0 } }
    small.forEach((name, at) => (positions[name] = { x: -600, y: at * 300 }))
    const sizes: Record<string, Size> = { Wall: { width: 5000, height: 5000 } }
    return change({ ...ws, views: ws.views.map((view) => ({ ...view, positions, sizes })) })
  }
  const held = (workspace: Workspace, engine?: LayoutEngine): LandingContext => ({ ...NO_ENGINE, opened: { workspace, view: workspace.views[0]! }, engine })
  const MIDDLE = { x: 2400, y: 2400 }
  const nothing = () => {
    throw new Error('no free place near the wanted one')
  }

  it('is shown where it stands, and let go says why it stays there', () => {
    for (const engine of [undefined, asked(nothing).engine]) {
      const ctx = held(wall(), engine)
      expect(draggedCards(ctx, 'Shop', [{ id: 'Shop', at: MIDDLE }])).toEqual({ one: { id: 'Shop', place: { x: -600, y: 0 } } })
      expect(droppedCards(ctx, [{ id: 'Shop', at: MIDDLE }])).toEqual({ refused: 'There is no free place near there, so the card stays where it was.' })
    }
  })

  it('stays with those dragged along where one of them finds none', () => {
    const ctx = held(wall(['Shop', 'Billing']), asked((at) => at).engine)
    const dropped = droppedCards(ctx, [{ id: 'Shop', at: { x: -1200, y: 0 } }, { id: 'Billing', at: MIDDLE }])
    expect(dropped).toEqual({ refused: 'There is no free place near there for each of the cards, so they stay where they were.' })
  })

  it('says so too where the frame it would take along finds none', () => {
    // At the right of the wall the card alone has room, but not the frame around it and the other at the left.
    const ctx = held(wall(['Shop', 'Billing'], (ws) => groupCards(ws, ROOT_VIEW_ID, ['Shop', 'Billing'], 'Zone')), asked((at) => at).engine)
    const at = { x: 6400, y: 2400 }
    expect(landingPlace(ctx, 'Shop', at)).toEqual({ x: -600, y: 0 })
    expect(droppedCards(ctx, [{ id: 'Shop', at }])).toEqual({ refused: 'There is no free place near there, so the card stays where it was.' })
  })

  it('does not have the engine try every place there at each step of the hand', () => {
    const { engine, wanted } = asked(nothing)
    const ctx = held(wall(), engine)
    for (let step = 0; step < 10; step++) landingPlace(ctx, 'Shop', { x: 2300 + step * 20, y: 2400 })
    expect(wanted).toEqual([])
    // Where there is one as far off as the engine looks, it says which: 1,980 px to the right.
    landingPlace(ctx, 'Shop', { x: 3040, y: 2400 })
    expect(wanted).toEqual([{ x: 3040, y: 2400 }])
  })

  it('goes to the nearest free place where the engine finds none though there is one', () => {
    // The engine keeps more room to a card it is connected to.
    const ctx = held(wall(), asked(nothing).engine)
    expect(landingPlace(ctx, 'Shop', { x: 4900, y: 2400 })).toEqual({ x: 5020, y: 2400 })
    // Nor does it stand over a card for want of an engine.
    expect(landingPlace(held(wall()), 'Shop', { x: 4900, y: 2400 })).toEqual({ x: 5020, y: 2400 })
  })
})
