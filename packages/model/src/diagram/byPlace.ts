interface Box {
  x: number
  y: number
  width: number
  height: number
}

/** How wide a square is, px of the diagram: about a card and the room beside it. */
const SQUARE = 512
/** The most squares a box is put in, or looked for in. */
const MOST_SQUARES = 256
/** Squares are counted to here either way, 8 billion px off, so that two counts make one number. */
const FAR = 2 ** 24

/** The squares a box reaches into, `by` more to every side; none where they are too many, or where it lies at no number. */
function squaresOf({ x, y, width, height }: Box, by: number): number[] | undefined {
  const [left, right, top, bottom] = [x - by, x + width + by, y - by, y + height + by].map((at) => Math.floor(at / SQUARE)) as [number, number, number, number]
  if (![left, right, top, bottom].every((at) => Math.abs(at) < FAR)) return undefined
  if (right < left || bottom < top || (right - left + 1) * (bottom - top + 1) > MOST_SQUARES) return undefined
  const squares: number[] = []
  for (let across = left; across <= right; across++) for (let down = top; down <= bottom; down++) squares.push((across + FAR) * 2 * FAR + down + FAR)
  return squares
}

/**
 * Boxes by the squares of the diagram they reach into, so that one is held against what is near it
 * and not against all there is: with 5,000 cards that is 12 million pairs. The core's twin: `by_place.rs`.
 */
export class ByPlace {
  private readonly squares = new Map<number, number[]>()
  /** Those in more squares than are worth it, or in none that has a number: near everything. */
  private readonly vast: number[] = []
  private readonly boxes: Box[] = []

  constructor(boxes: readonly Box[] = []) {
    for (const box of boxes) this.put(box)
  }

  /** One more: its index. */
  put(box: Box): number {
    const at = this.boxes.push(box) - 1
    const squares = squaresOf(box, 0)
    if (!squares) this.vast.push(at)
    else for (const square of squares) (this.squares.get(square) ?? this.squares.set(square, []).get(square)!).push(at)
    return at
  }

  /** Those within `by` of a box, and maybe some more: by their index, in the order they were given. */
  near(box: Box, by: number): number[] {
    // A pixel more, so that no rounding has a say.
    const squares = squaresOf(box, by + 1)
    if (!squares) return this.boxes.map((_, at) => at)
    const found = new Set(this.vast)
    for (const square of squares) for (const at of this.squares.get(square) ?? []) found.add(at)
    return [...found].sort((a, b) => a - b)
  }
}
