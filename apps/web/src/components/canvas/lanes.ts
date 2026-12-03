import type { Box } from './geometry'

// The partitions (swimlanes) of a UML activity (J106) when it is arranged: each lane is laid out
// on its own first, as any frame is (DiagramEditor's `arrangeWithGroups`), then the lanes stand
// next to each other in their order, their tops in a line, as one block. A step of the app, not of
// the layout engine: the engine lays out what it is given.

/** Lanes side by side, left to right in their order, `gap` apart, from 0, 0. */
export function packLanes<T extends Box>(lanes: readonly T[], gap: number): T[] {
  let x = 0
  return lanes.map((lane) => {
    const placed = { ...lane, x, y: 0 }
    x += lane.width + gap
    return placed
  })
}
