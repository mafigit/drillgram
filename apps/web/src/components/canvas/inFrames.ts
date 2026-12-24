import { shallowRef } from 'vue'

// Work that would hold the page in one go, done a piece with each frame, in its order: of a large
// picture that is another one all over, the canvas that paints has the core keep it, then paints it,
// then has what stands over it (PaintedCanvas.vue, DisplayCanvas.vue, #105).

export class InFrames {
  /** Whether some of it is not done yet, the last piece too: for who watches it. */
  readonly busy = shallowRef(false)
  private left: (() => void)[] = []
  private frame?: number

  /** This is done from the next frame on, in place of what was still to come. */
  start(...work: (() => void)[]): void {
    this.drop()
    this.left = work
    this.busy.value = true
    this.next()
  }

  /** Whether some is still to come. */
  get waits(): boolean {
    return this.left.length > 0
  }

  /** What is still to come is done at once: somebody goes by it. */
  now(): void {
    const { left } = this
    this.drop()
    try {
      for (const piece of left) piece()
    } finally {
      if (this.frame === undefined) this.busy.value = false
    }
  }

  /** What is still to come is not done. */
  stop(): void {
    this.drop()
    this.busy.value = false
  }

  private drop(): void {
    if (this.frame !== undefined) cancelAnimationFrame(this.frame)
    this.frame = undefined
    this.left = []
  }

  private next(): void {
    this.frame = requestAnimationFrame(() => {
      this.frame = undefined
      const piece = this.left.shift()
      // Asked for before it is done: a piece that fails takes no other along, and one may start anew.
      if (this.left.length > 0) this.next()
      try {
        piece?.()
      } finally {
        // Unless it started more.
        if (this.frame === undefined) this.busy.value = false
      }
    })
  }
}
