import { CARD_GAP, FRAME, cardSize, interactionNotation } from '@drillgram/model'
import type { Point, Size, WorkspaceEvent } from '@drillgram/model'
import { framedOf } from '../../scene/frames'
import { SNAP_GRID, attachedOf, frameStaysClear, onTheGrid } from '../../session/places'
import type { Opened } from '../../session/places'
import type { TryOut } from '../../lib/tried'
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

/** The canvas a new card is to be seen on, and what is selected and was added last. */
export interface SeenOn {
  selected: readonly string[]
  /** The card added last. */
  added?: string
  camera: { x: number; y: number; zoom: number }
  room: { width: number; height: number }
  /** What floats over the canvas, px of the canvas: asked for only where a place is looked for. */
  panels: () => readonly Box[]
  /** The frames of the groups, where they are drawn now. */
  frames: readonly Box[]
}
/** Where a new card goes; `unseen` where that is not on the canvas. Nothing where the diagram places it itself. */
export interface SeenPlace {
  at?: Point
  unseen?: boolean
}

/**
 * Where a card asked for nowhere in particular goes (J124): beside the card that is selected, else
 * the one added last, else the last there is (on its right where that is free); the first of a
 * diagram in the middle of the canvas, the first part of a box where its empty frame stands.
 * Always wholly in sight and under none of the panels that float over the canvas (the title too),
 * at the free place nearest to that (`placeInSight`), clear of the frames of groups; beside a card, a
 * free place past the edge of the canvas is kept, so a row stays a row. Inside a box the cards beside
 * are its parts, and its frame must be in sight and stay clear of the boxes around it. `unseen` where
 * it is not on the canvas: the canvas is then to go to it. Not on a flow or an interaction, which
 * place their cards themselves. `tried`: the store's; the card's id and size are the log's to say.
 */
export function newCardPlace(opened: Opened, event: WorkspaceEvent, o: SeenOn, tried: TryOut): SeenPlace {
  const { workspace, view } = opened
  if (event.type !== 'objectAdded' || view.flow || interactionNotation(view) !== undefined || view.context !== undefined) return {}
  const before = new Set(Object.keys(view.positions))
  const trial = tried(event, view.id).view
  const id = trial && Object.keys(trial.positions).find((key) => !before.has(key))
  if (!trial || id === undefined) return {}
  const size = cardSize(trial, id)
  const { camera, room } = o
  const inside = framedOf(workspace, view.id)?.isInside
  const isAttached = attachedOf(opened)
  const own = (card: string) => Object.hasOwn(view.positions, card) && !isAttached(card) && (inside?.(card) ?? true)
  const beside = [o.selected.length === 1 ? o.selected[0] : undefined, o.added, Object.keys(view.positions).filter(own).at(-1)].find((card): card is string => card !== undefined && own(card))
  // As far right of it as the diagram's own places are apart (320 from card to card): room for a line's label.
  // The first part of an opened box goes where its empty frame stands, which opened in sight.
  if (inside && beside === undefined) return {}
  const wanted = beside
    ? { x: view.positions[beside]!.x + cardSize(view, beside).width + 5 * SNAP_GRID, y: view.positions[beside]!.y }
    : { x: (room.width / 2 - camera.x) / camera.zoom - size.width / 2, y: (room.height / 2 - camera.y) / camera.zoom - size.height / 2 }
  const usual = onTheGrid(wanted)
  const at = placeInSight({
    usual,
    size,
    cards: [
      ...Object.entries(view.positions)
        .filter(([card]) => !isAttached(card))
        .map(([card, p]) => ({ ...p, ...cardSize(view, card) })),
      ...o.frames,
    ],
    gap: CARD_GAP,
    camera,
    room,
    panels: o.panels(),
    grid: SNAP_GRID,
    // Beside a card a row stays a row: past the edge of the canvas the view goes to it.
    beyond: beside !== undefined,
    ...(inside && { around: FRAME, allowed: (p: Point) => frameStaysClear(opened, id, p, size) }),
  })
  if (!at) return { at: usual, unseen: true }
  const [x, y] = [at.x * camera.zoom + camera.x, at.y * camera.zoom + camera.y]
  const onCanvas = x >= 0 && y >= 0 && x + size.width * camera.zoom <= room.width && y + size.height * camera.zoom <= room.height
  return onCanvas ? { at } : { at, unseen: true }
}
