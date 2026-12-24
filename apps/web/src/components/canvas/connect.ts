import type { Point } from '@drillgram/model'
import type { Box } from './geometry'

// A line being drawn from a card (#119, J2): where it may end while the hand has it. What letting go
// makes of it is session/connect.ts's. The page asks the core, whose rules these are
// (packages/core/src/canvas/connect.rs): here they are what it is checked beside (its
// js/__tests__/canvasSession.connects.spec.ts).

/** How far out of its card a line has to be for it to have left the card, px of the diagram. */
const LEFT_BY = 8

/** Whether the end of a line is out of the card it is drawn from: a drag that never is connects nothing. */
export const isOutOf = ({ x, y, width, height }: Box, end: Point): boolean =>
  end.x < x - LEFT_BY || end.x > x + width + LEFT_BY || end.y < y - LEFT_BY || end.y > y + height + LEFT_BY

/** Whether a line may end on a card: on its own only once it has left it (`left`), as a state's self-transition does (J105). */
export const mayEndOn = (from: string, to: string, left: boolean): boolean => from !== to || left
