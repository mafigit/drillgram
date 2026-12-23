import type { Point } from '@drillgram/model'
import type { View } from './fit'
import type { Box } from './geometry'
import { moved } from './gesture'
import type { Grip } from './grip'

// A rubber band drawn with Shift around cards, on the canvas that paints a picture (PaintedCanvas.vue):
// it selects those wholly in it as it is drawn. The page does that by itself, as it does a press on a
// card: to select changes nothing, and needs not wait for the core.

type Card = Box & { id: string }

export interface BandCanvas {
  camera(): View
  cards(): readonly Card[]
  /** It is being drawn, px of the canvas; nothing: it was let go. */
  show(band: Box | undefined): void
  select(cards: ReadonlySet<string>): void
}

/** The cards wholly in a band, to a px² of the diagram: the core's rule (`bandTakes` of `core.canvas`), and Vue Flow's. */
export function bandTakes(cards: readonly Card[], band: Box, { x, y, zoom }: View): string[] {
  const [left, top, right, bottom] = [(band.x - x) / zoom, (band.y - y) / zoom, (band.x - x) / zoom + band.width / zoom, (band.y - y) / zoom + band.height / zoom]
  return cards.flatMap((card) => {
    const across = Math.max(0, Math.min(right, card.x + card.width) - Math.max(left, card.x))
    const down = Math.max(0, Math.min(bottom, card.y + card.height) - Math.max(top, card.y))
    return Math.ceil(across * down) >= card.width * card.height ? [card.id] : []
  })
}

export function bandInHand(from: Point, on: BandCanvas): Grip {
  let state: 'pressed' | 'drawn' | 'over' = 'pressed'
  let cards: readonly Card[] = []
  const end = () => {
    if (state === 'drawn') on.show(undefined)
    state = 'over'
  }
  return {
    move(at) {
      if (state === 'over' || (state === 'pressed' && !moved(from, at))) return
      if (state === 'pressed') cards = on.cards()
      state = 'drawn'
      const band = { x: Math.min(from.x, at.x), y: Math.min(from.y, at.y), width: Math.abs(at.x - from.x), height: Math.abs(at.y - from.y) }
      on.show(band)
      on.select(new Set(bandTakes(cards, band, on.camera())))
    },
    drop: end,
    cancel: end,
  }
}
