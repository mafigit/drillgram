import { ByPlace as Near } from '@drillgram/model'
import type { Box } from './geometry'

/**
 * Boxes by where they are, each with whose it is, so that a place is held against what is near it
 * and not against all there is: 2,000 labels against 5,000 cards and as many lines, one by one,
 * held the page up for half a second.
 */
export class ByPlace<T> {
  private readonly boxes: { box: Box; whose: T }[] = []
  private readonly byPlace = new Near()

  constructor(boxes: readonly Box[] = [], whose?: T) {
    for (const box of boxes) this.put(box, whose!)
  }

  put(box: Box, whose: T): void {
    this.byPlace.put(box)
    this.boxes.push({ box, whose })
  }

  /** Those that reach within `by` of one of these places, and maybe some more, each once, in the order they were put. */
  near(places: readonly Box[], by: number): readonly { box: Box; whose: T }[] {
    const found = new Set(places.flatMap((place) => this.byPlace.near(place, by)))
    return [...found].sort((a, b) => a - b).map((at) => this.boxes[at]!)
  }
}
