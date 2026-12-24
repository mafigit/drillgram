import type { Point } from '@drillgram/model'
import { shallowRef } from 'vue'
import type { Piece } from '../../scene/picture'

// What stands over the painting (CanvasThings.vue) of a large diagram that is opened, or come back to:
// an element for each card and line there is, in sight or not. Made in one go they held the page for
// half a second at 1,000 cards, where the painting is there at once: so they come in pieces, one with
// each frame, the nearest to the middle of the canvas first. Where a view is left they go in one go,
// with the sheet they stand on: one by one that took the browser a fifth of a second.

/** So many are made in one piece; where no more are new, nothing waits. */
export const IN_ONE_GO = 60
/**
 * So many as the canvas is opened: no hand is at it yet. Each piece has the page look through all that
 * stands, and with 1,000 cards and their lines 60 a piece had the last card there a second later than all
 * in one go; so many do not hold the page longer than that did.
 */
export const AS_IT_OPENS = 360

/** Whether what stood is best thrown away together, with what it stands in: there was much of it, and most of it goes. */
export function mostGo(stood: ReadonlySet<string>, now: readonly { id: string }[]): boolean {
  const stay = now.reduce((count, { id }) => count + (stood.has(id) ? 1 : 0), 0)
  return stood.size > IN_ONE_GO && stay < stood.size / 2
}

export class Standing {
  /** What stands, in the picture's order. */
  readonly now = shallowRef<readonly Piece[]>([])
  /** Whether some come only with the frames to come, until the last stands. */
  readonly busy = shallowRef(false)
  /** Another number is another sheet: what stood on the one before is thrown away with it. */
  readonly sheet = shallowRef(0)
  private all: readonly Piece[] = []
  /** Until all of the first picture stands. */
  private opening = true
  /** What waits, the nearest first. */
  private waiting: string[] = []
  private frame?: number
  private readonly middle: () => Point
  private readonly focused: () => string | undefined

  /** `middle`: the point of the diagram the reader looks at. `focused`: the piece whose element, or something in it, has the focus. */
  constructor(middle: () => Point, focused: () => string | undefined = () => undefined) {
    this.middle = middle
    this.focused = focused
  }

  /** This is to stand from now on. What stood already does in its new state at once. */
  show(all: readonly Piece[]): void {
    const stood = new Set(this.now.value.map(({ id }) => id))
    this.leave(all)
    this.all = all
    const waited = new Set(this.waiting)
    const fresh = all.filter(({ id, of }) => !stood.has(id) && (of === 'card' || of === 'line'))
    // What waited goes on waiting; more that is new joins it, unless that is little.
    const waits = fresh.filter(({ id }) => !waited.has(id)).length > IN_ONE_GO ? fresh : fresh.filter(({ id }) => waited.has(id))
    const { x, y } = this.middle()
    const off = ({ box }: Piece) => Math.hypot(box.x + box.width / 2 - x, box.y + box.height / 2 - y)
    this.waiting = waits.map((piece) => ({ id: piece.id, off: off(piece) })).sort((a, b) => a.off - b.off).map(({ id }) => id)
    // The next piece comes with its frame where one is on its way.
    if (this.frame === undefined) this.next()
    else this.stand()
  }

  /**
   * Of what there is now these are left, by their pieces' ids: where that is little, all goes in one go,
   * with its sheet, and the rest stands again on the next. Not from under the keyboard: a card that has
   * the focus and stays is the element it was.
   */
  leave(left: readonly { id: string }[]): void {
    const focused = this.focused()
    if (!mostGo(new Set(this.now.value.map(({ id }) => id)), left) || (focused !== undefined && left.some(({ id }) => id === focused))) return
    this.sheet.value++
    this.now.value = []
  }

  /** Nothing more comes: the canvas is gone. */
  stop(): void {
    if (this.frame !== undefined) cancelAnimationFrame(this.frame)
    this.frame = undefined
  }

  private next(): void {
    this.waiting.splice(0, this.opening ? AS_IT_OPENS : IN_ONE_GO)
    this.stand()
  }

  private stand(): void {
    const waits = new Set(this.waiting)
    if (waits.size > 0) this.busy.value = true
    this.now.value = waits.size === 0 ? this.all : this.all.filter(({ id }) => !waits.has(id))
    if (waits.size > 0) this.frame ??= requestAnimationFrame(() => ((this.frame = undefined), this.next()))
    else {
      this.stop()
      this.busy.value = false
      if (this.all.length > 0) this.opening = false
    }
  }
}
