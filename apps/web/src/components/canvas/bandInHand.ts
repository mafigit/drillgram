import type { Point } from '@drillgram/model'
import type { CanvasBox, CanvasCore } from '@drillgram/core'
import type { View } from './fit'
import { moved } from './gesture'
import type { Grip } from './grip'
import { notMoved } from './cardsInHand'

// A rubber band drawn with Shift around cards, on the canvas that paints a picture (PaintedCanvas.vue):
// it selects those wholly in it, by the core's rule (`bandTakes`), as it is drawn.

export interface BandCanvas {
  core(): CanvasCore | undefined
  /** Nor does it come any more. */
  gone(): boolean
  camera(): View
  cards(): readonly (CanvasBox & { id: string })[]
  /** It is being drawn, px of the canvas; nothing: it was let go. */
  show(band: CanvasBox | undefined): void
  select(cards: ReadonlySet<string>): void
  refuse(why: string): void
}

export function bandInHand(from: Point, on: BandCanvas): Grip {
  let state: 'pressed' | 'drawn' | 'over' = 'pressed'
  let cards: readonly (CanvasBox & { id: string })[] = []
  const end = () => {
    if (state === 'drawn') on.show(undefined)
    state = 'over'
  }
  return {
    move(at) {
      if (state === 'over' || (state === 'pressed' && !moved(from, at))) return
      const core = on.core()
      if (!core) {
        end()
        return on.refuse(notMoved(on.gone()))
      }
      if (state === 'pressed') cards = on.cards()
      state = 'drawn'
      const band = { x: Math.min(from.x, at.x), y: Math.min(from.y, at.y), width: Math.abs(at.x - from.x), height: Math.abs(at.y - from.y) }
      on.show(band)
      on.select(new Set(core.canvas.bandTakes(cards, band, on.camera())))
    },
    drop: end,
    cancel: end,
  }
}
