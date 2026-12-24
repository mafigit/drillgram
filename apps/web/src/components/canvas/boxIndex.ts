import type { Box } from './geometry'

// Where a bar or a form goes is looked for among thousands of places, each clear of all that is on the
// canvas (barPlace.ts, formPlace.ts): at 1,000 cards, far out, that was a fifth of a second for one press.
// So what is there is kept by the part of the room it lies in, and a place asks only what is near it.

/** Into so many parts the room is cut each way: a canvas on a screen into some 40 px each. */
const PARTS = 32
/** So few are gone through as they are: to look up where they lie takes longer. */
export const FEW = 60

export class BoxIndex {
  private readonly boxes: readonly Box[]
  /** What lies in each part of the room, by the places in `boxes`; nothing where they are few. */
  private readonly cells?: (number[] | undefined)[]
  private readonly cell: { width: number; height: number }
  /** The sides of each, read once. */
  private readonly sides: { left: number; top: number; right: number; bottom: number }[]
  /** Which was found by which asking: one that lies in several parts is found once. */
  private readonly found: number[] = []
  private asking = 0

  /** `boxes` may lie outside the room, and are found there too. */
  constructor(boxes: readonly Box[], room: { width: number; height: number }) {
    this.boxes = boxes
    this.cell = { width: Math.max(1, room.width / PARTS), height: Math.max(1, room.height / PARTS) }
    this.sides = boxes.map(({ x, y, width, height }) => ({ left: x, top: y, right: x + width, bottom: y + height }))
    if (boxes.length <= FEW) return
    const cells: (number[] | undefined)[] = Array.from({ length: PARTS * PARTS })
    this.sides.forEach((side, at) => this.partsOf(side, (part) => void (cells[part] ??= []).push(at)))
    this.cells = cells
  }

  /** Whether any of them lies under this one; edge to edge is not under it. */
  any(box: Box): boolean {
    const asked = { left: box.x, top: box.y, right: box.x + box.width, bottom: box.y + box.height }
    if (!this.cells) return this.sides.some((side) => meet(side, asked))
    return this.partsOf(asked, (part) => this.cells![part]?.some((at) => meet(this.sides[at]!, asked)))
  }

  /** Those that lie under this one, in the order they were given. */
  over(box: Box): Box[] {
    const asked = { left: box.x, top: box.y, right: box.x + box.width, bottom: box.y + box.height }
    if (!this.cells) return this.boxes.filter((_, at) => meet(this.sides[at]!, asked))
    const [turn, those] = [++this.asking, [] as number[]]
    this.partsOf(asked, (part) => {
      for (const at of this.cells![part] ?? []) {
        if (this.found[at] === turn || !meet(this.sides[at]!, asked)) continue
        this.found[at] = turn
        those.push(at)
      }
    })
    return those.sort((a, b) => a - b).map((at) => this.boxes[at]!)
  }

  /** The parts of the room these sides reach into, until one of them says yes; what lies outside the room is in those at its edge. */
  private partsOf({ left, top, right, bottom }: { left: number; top: number; right: number; bottom: number }, each: (part: number) => unknown): boolean {
    const { width, height } = this.cell
    const [from, to, last] = [partAt(left, width), partAt(right, width), partAt(bottom, height)]
    for (let row = partAt(top, height); row <= last; row++) {
      for (let column = from; column <= to; column++) if (each(row * PARTS + column)) return true
    }
    return false
  }
}

/** Where a room is as large as no number says there is one part. */
const partAt = (at: number, size: number) => Math.min(PARTS - 1, Math.max(0, Math.floor(at / size) || 0))

const meet = (a: { left: number; top: number; right: number; bottom: number }, b: { left: number; top: number; right: number; bottom: number }) => b.left < a.right && a.left < b.right && b.top < a.bottom && a.top < b.bottom
