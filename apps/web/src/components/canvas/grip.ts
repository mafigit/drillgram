import type { ResizeGrip } from '@drillgram/core'
import type { Point } from '@drillgram/model'
import type { Piece } from '../../scene/picture'

// A press on the canvas that paints a picture may be somebody's before it is the view's
// (DisplayCanvas.vue `take`): a card dragged or pulled larger, a message moved, a band drawn. Points are px of the canvas.

/** A press: where, on which card, or on which `piece` that is chosen by itself (a message, a state change), `line`: on the handle a line is drawn from; `size`: on a corner or a side it is resized by; with Shift or without; `adds`: with a key held, or in a mode, by which it joins those selected. */
export interface Taking {
  at: Point
  card?: string
  piece?: Pick<Piece, 'id' | 'of' | 'thing' | 'box'>
  line?: boolean
  size?: ResizeGrip
  shift: boolean
  adds: boolean
}

/** What a press holds until it is let go. */
export interface Grip {
  move(at: Point): void
  /** Let go. */
  drop(at: Point): void
  /** Called off: Escape, a second finger, the pointer taken away. Nothing happened. */
  cancel(): void
}
