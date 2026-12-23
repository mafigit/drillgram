import type { Point } from '@drillgram/model'

// A press on the canvas that paints a picture may be somebody's before it is the view's
// (DisplayCanvas.vue `take`): a card dragged, a band drawn. Points are px of the canvas.

/** A press: where, on which card, with Shift or without. */
export interface Taking {
  at: Point
  card?: string
  shift: boolean
}

/** What a press holds until it is let go. */
export interface Grip {
  move(at: Point): void
  /** Let go. */
  drop(at: Point): void
  /** Called off: Escape, a second finger, the pointer taken away. Nothing happened. */
  cancel(): void
}
