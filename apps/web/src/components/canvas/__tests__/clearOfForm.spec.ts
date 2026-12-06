import { describe, expect, it } from 'vitest'
import fc from 'fast-check'
import { liftClearOf } from '../clearOfForm'
import type { Box } from '../geometry'

// A form open at the bottom of the canvas (a new box's, J127) lies over no card: the view moves
// up until the cards under it are clear of it, as far as the top of the canvas lets it.

const FORM: Box = { x: 470, y: 300, width: 340, height: 410 }
const GAP = 8

describe('liftClearOf', () => {
  it('moves nothing when no card lies under the form', () => {
    expect(liftClearOf({ cards: [{ x: 860, y: 330, width: 220, height: 120 }], cover: FORM, top: 60, gap: GAP })).toBe(0)
  })

  it('lifts the cards under the form until their bottom is above it', () => {
    const api: Box = { x: 520, y: 330, width: 220, height: 120 }
    expect(liftClearOf({ cards: [api], cover: FORM, top: 60, gap: GAP })).toBe(FORM.y - GAP - (api.y + api.height))
  })

  it('lifts no card above the top it is given, whatever that leaves under the form', () => {
    const api: Box = { x: 520, y: 100, width: 220, height: 300 }
    expect(liftClearOf({ cards: [api], cover: FORM, top: 60, gap: GAP })).toBe(-40)
  })

  it('never moves down, and leaves every card it covered clear of the form or at the top', () => {
    const box = fc.record({ x: fc.integer({ min: 0, max: 1200 }), y: fc.integer({ min: 0, max: 700 }), width: fc.integer({ min: 20, max: 300 }), height: fc.integer({ min: 20, max: 300 }) })
    fc.assert(
      fc.property(fc.array(box, { maxLength: 8 }), fc.integer({ min: 0, max: 100 }), (cards, top) => {
        const lift = liftClearOf({ cards, cover: FORM, top, gap: GAP })
        expect(lift).toBeLessThanOrEqual(0)
        const covered = cards.filter((c) => c.x < FORM.x + FORM.width && FORM.x < c.x + c.width && c.y < FORM.y + FORM.height && FORM.y < c.y + c.height)
        if (covered.length === 0) {
          expect(lift).toBe(0)
          return
        }
        const highest = Math.min(...covered.map((c) => c.y))
        const clear = covered.every((c) => c.y + c.height + lift <= FORM.y - GAP)
        expect(clear || highest + lift === Math.min(top, highest)).toBe(true)
      }),
    )
  })
})
