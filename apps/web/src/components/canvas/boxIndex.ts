import type { Box } from './geometry'

// Where a bar or a form goes is looked for among thousands of places, each clear of all that is on the
// canvas (barPlace.ts, formPlace.ts): at 1,000 cards, far out, that was a fifth of a second for one press.
// So what is there is kept by the part of the room it lies in, and a place asks only what is near it.

/** Into so many parts the room is cut each way: a canvas on a screen into some 40 px each. */
const PARTS = 32

export class BoxIndex {
  private readonly cells = new Map<number, number[]>()
  private readonly cell: { width: number; height: number }
  private readonly boxes: readonly Box[]
  /** The sides of each, read once. */
  private readonly sides: { left: number; top: number; right: number; bottom: number }[]

  /** `boxes` may lie outside the room, and are found there too. */
  constructor(boxes: readonly Box[], room: { width: number; height: number }) {
    this.boxes = boxes
    this.cell = { width: Math.max(1, room.width / PARTS), height: Math.max(1, room.height / PARTS) }
    this.sides = boxes.map(({ x, y, width, height }) => ({ left: x, top: y, right: x + width, bottom: y + height }))
    this.sides.forEach((side, at) => {
      for (const cell of this.cellsOf(side)) {
        const there = this.cells.get(cell)
        if (there) there.push(at)
        else this.cells.set(cell, [at])
      }
    })
  }

  /** Whether any of them lies under this one; edge to edge is not under it. */
  any(box: Box): boolean {
    const asked = { left: box.x, top: box.y, right: box.x + box.width, bottom: box.y + box.height }
    for (const cell of this.cellsOf(asked)) if (this.cells.get(cell)?.some((at) => this.meets(at, asked))) return true
    return false
  }

  /** Those that lie under this one, in the order they were given. */
  over(box: Box): Box[] {
    const asked = { left: box.x, top: box.y, right: box.x + box.width, bottom: box.y + box.height }
    const found = new Set<number>()
    for (const cell of this.cellsOf(asked)) for (const at of this.cells.get(cell) ?? []) if (this.meets(at, asked)) found.add(at)
    return [...found].sort((a, b) => a - b).map((at) => this.boxes[at]!)
  }

  private meets(at: number, { left, top, right, bottom }: { left: number; top: number; right: number; bottom: number }): boolean {
    const side = this.sides[at]!
    return left < side.right && side.left < right && top < side.bottom && side.top < bottom
  }

  /** The parts of the room these sides reach into; what lies outside it is in the parts at its edge. */
  private *cellsOf({ left, top, right, bottom }: { left: number; top: number; right: number; bottom: number }): Generator<number> {
    // Where a room is as large as no number says there is one part.
    const part = (at: number, size: number) => Math.min(PARTS - 1, Math.max(0, Math.floor(at / size) || 0))
    const [from, to] = [part(left, this.cell.width), part(right, this.cell.width)]
    for (let row = part(top, this.cell.height); row <= part(bottom, this.cell.height); row++) {
      for (let column = from; column <= to; column++) yield row * PARTS + column
    }
  }
}
