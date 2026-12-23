import { CARD_GAP } from './workspace'
import type { Point, Size } from './workspace'

// What keeps a card from a place (#105, #119). A drag that finds none looks at some 14,000 of them, at
// each step of the pointer: what is in the way is worked out once for the card, in a form that can
// be asked for a whole column of the grid, or a row, as well as for one place.

/** The sides of a box. */
export interface Sides {
  left: number
  top: number
  right: number
  bottom: number
}

export const sidesOf = ({ x, y, width, height }: Point & Size): Sides => ({ left: x, top: y, right: x + width, bottom: y + height })

/**
 * Something that keeps its gap to others wherever a card is tried: the card itself, or a frame that
 * goes with it. `sides`: where it is with the card there; its left and right hang on the place's `x`
 * alone, its top and bottom on its `y`. `others`: what no place changes.
 */
export interface KeptClear {
  sides: (at: Point) => Sides
  others: readonly Sides[]
}

export const clearAcross = (a: Sides, b: Sides): boolean => a.left >= b.right + CARD_GAP || a.right + CARD_GAP <= b.left
export const clearDown = (a: Sides, b: Sides): boolean => a.top >= b.bottom + CARD_GAP || a.bottom + CARD_GAP <= b.top

/** Whether all of it keeps its gap with the card there. */
export function allClear(kept: readonly KeptClear[], at: Point): boolean {
  return kept.every(({ sides, others }) => {
    const now = sides(at)
    return others.every((other) => clearAcross(now, other) || clearDown(now, other))
  })
}

/** A card of a size wherever it is tried. */
export const cardSides = ({ width, height }: Size): KeptClear['sides'] => ({ x, y }) => ({ left: x, top: y, right: x + width, bottom: y + height })
