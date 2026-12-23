import { describe, expect, it } from 'vitest'
import { blocks } from '../../../../../packages/model/src/diagram/testing/blocks'
import { workOf } from '../../../../../packages/model/src/testing/work'
import { framedOf } from '../../scene/frames'
import { landingPlace } from '../landing'
import type { LandingContext } from '../landing'

// A card dragged where it may not land, with no place near, is tried on every place of the grid
// around, at each step of the pointer. For each of them every frame of the view was worked out
// again, and on a diagram with many the page stood still for seconds at a step (#119).

/** The places of the grid around a wanted one, 60 to each side. */
const PLACES = 121 * 121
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
  ] as const)('costs less for a place it is tried at than a look at each card and frame: %s, on the view of %s', (card, on) => {
    const ctx = landing(on)
    const { workspace, view } = ctx.opened
    expect(framedOf(workspace, view.id)?.isInside(card) ?? false).toBe(card !== 'Rider' && on !== 'the Overview')
    let lands = { x: 0, y: 0 }
    const work = workOf(() => (lands = landingPlace(ctx, card, { x: 4800, y: 2800 })))
    // No place is near: all of them were asked for, and it stays.
    expect(lands).toEqual(view.positions[card])
    expect(work / PLACES).toBeLessThan(8 * BLOCKS)
  }, 60_000)
})
