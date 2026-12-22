import type { Point, Size } from '@drillgram/model'
import { MOST_PLACES } from './formPlace'
import { stepThrough } from './geometry'
import type { Box } from './geometry'

/** Between a card and the edge of the canvas or a panel, in px of the screen. */
const EDGE = 8
/** The steps in which a place is looked for, at least, in px of the screen. */
const STEP = 16

const overlaps = (a: Box, b: Box) => a.x < b.x + b.width && b.x < a.x + a.width && a.y < b.y + b.height && b.y < a.y + a.height

/**
 * Where a new card goes so that it is seen, in px of the diagram: where it is wanted (`usual`) if
 * that is wholly on the canvas, under none of the panels floating over it (`panels`, px of the
 * canvas) and `gap` clear of every card; else the place on the grid that is so, nearest to it.
 * `around` is room round the card that must be seen too (an opened box's frame, px of the
 * diagram); `allowed` turns down a place for reasons of the caller's own. With `beyond`, a free
 * `usual` that reaches past the edge of the canvas is kept: the view goes to it, and a row of cards
 * stays a row. Nothing when no place in sight is free: then the view has to go to the card.
 */
export function placeInSight(o: {
  usual: Point
  size: Size
  cards: readonly Box[]
  gap: number
  camera: { x: number; y: number; zoom: number }
  room: { width: number; height: number }
  panels: readonly Box[]
  grid: number
  around?: { top: number; side: number; bottom: number }
  allowed?: (p: Point) => boolean
  beyond?: boolean
}): Point | undefined {
  const { usual, size, cards, gap, camera, room, panels, grid } = o
  const { zoom } = camera
  const around = o.around ?? { top: 0, side: 0, bottom: 0 }
  const onCanvas = (p: Point) => {
    const [x, y] = [(p.x - around.side) * zoom + camera.x, (p.y - around.top) * zoom + camera.y]
    return x >= 0 && y >= 0 && x + (size.width + 2 * around.side) * zoom <= room.width && y + (size.height + around.top + around.bottom) * zoom <= room.height
  }
  const seen = (p: Point) => {
    const box = {
      x: (p.x - around.side) * zoom + camera.x,
      y: (p.y - around.top) * zoom + camera.y,
      width: (size.width + 2 * around.side) * zoom,
      height: (size.height + around.top + around.bottom) * zoom,
    }
    if (box.x < EDGE || box.y < EDGE || box.x + box.width > room.width - EDGE || box.y + box.height > room.height - EDGE) return false
    return !panels.some((panel) => overlaps(box, { x: panel.x - EDGE, y: panel.y - EDGE, width: panel.width + 2 * EDGE, height: panel.height + 2 * EDGE }))
  }
  const free = (p: Point) =>
    !cards.some((card) => overlaps({ x: p.x - gap, y: p.y - gap, width: size.width + 2 * gap, height: size.height + 2 * gap }, card)) && (o.allowed?.(p) ?? true)
  if (free(usual) && (seen(usual) || (o.beyond && !onCanvas(usual)))) return usual

  const [left, top] = [(EDGE - camera.x) / zoom + around.side, (EDGE - camera.y) / zoom + around.top]
  const [right, bottom] = [(room.width - EDGE - camera.x) / zoom - size.width - around.side, (room.height - EDGE - camera.y) / zoom - size.height - around.bottom]
  const step = Math.max(grid, Math.ceil(stepThrough({ width: right - left, height: bottom - top }, STEP / zoom, MOST_PLACES) / grid) * grid)
  // Where a number no longer tells a step from the next, no place on the grid is one of the canvas's.
  if (left + step === left || top + step === top) return undefined
  let best: Point | undefined
  let nearest = Infinity
  for (let y = Math.ceil(top / grid) * grid; y <= bottom; y += step) {
    for (let x = Math.ceil(left / grid) * grid; x <= right; x += step) {
      const far = Math.hypot(x - usual.x, y - usual.y)
      if (far >= nearest) continue
      const p = { x, y }
      if (seen(p) && free(p)) [best, nearest] = [p, far]
    }
  }
  return best
}
