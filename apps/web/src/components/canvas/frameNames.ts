import { FRAME, GROUP_FRAME } from '@drillgram/model'
import type { Box } from './geometry'

// The names on frames, where they are drawn (DiagramEditor.vue's template): a line runs around
// them as around a card, and no label lies on them (J42, J79). The frame itself is crossed by the
// lines into it. Measured as the template draws them, with a text measure (`textWidth`).

/** How wide a text is in a CSS font. */
export type Measure = (text: string, font: string) => number

const FONT = '"Geist Variable", sans-serif'
/** Beyond the name as measured: the browser lays text out a little differently from the canvas. */
const SLACK = 2

/**
 * The name of a frame around cards (a group): a button at its top left, `top-1` and `left-1.5`
 * inside the 1 px line (`left-8` after a cloud's icon, which then counts as part of the name),
 * `px-1.5 py-0.5`, the name semibold at 12 px and what it is at 10 px under it, each a line of
 * 1.25; never wider than the frame less 36 px (62 with the icon), and above the frame's cards.
 */
export function groupNameBox(frame: Box, name: { name: string; type?: string; icon?: boolean }, measure: Measure): Box {
  const inner = { x: frame.x + 1, y: frame.y + 1, width: frame.width - 2 }
  const left = name.icon ? 32 : 6
  const text = Math.max(measure(name.name, `600 12px ${FONT}`), name.type ? measure(`[${name.type}]`, `10px ${FONT}`) : 0)
  const width = Math.min(text + 12, inner.width - (name.icon ? 62 : 36))
  // The icon stands `top-1.5 left-1.5`, 24 px.
  const height = Math.max(4 + 15 + (name.type ? 12.5 : 0), name.icon ? 26 : 0)
  const x = inner.x + 6 - SLACK
  const y = inner.y + 4 - SLACK
  const right = inner.x + left + width + SLACK
  // Clear of the cards under it, which stand `GROUP_FRAME.top` below the frame's line.
  const bottom = Math.min(inner.y + 4 + height + SLACK, frame.y + GROUP_FRAME.top - SLACK)
  return { x, y, width: right - x, height: bottom - y }
}

/**
 * The name of the opened box on its frame: `px-5 pt-4` inside the 2 px line, its kind's chip
 * (24 px), the name semibold at 14 px and its kind in brackets at 12 px, 8 px apart; as wide as
 * that, never wider than the frame. Grown far out by `scale` about its top left, the padding
 * not (`boundaryNameAt`); without its kind where it has none.
 */
export function boundaryNameBox(frame: Box, name: { name: string; kind?: string; instances?: string }, measure: Measure, scale = 1): Box {
  const inner = { x: frame.x + 2, y: frame.y + 2, width: frame.width - 4 }
  const width = Math.min(20 + rowWidth(name, measure) * scale + 20 + SLACK, inner.width)
  const height = Math.min(16 + 24 * scale + SLACK, FRAME.top - 2 * SLACK)
  return { x: inner.x - SLACK, y: inner.y - SLACK, width: width + SLACK, height: height + SLACK }
}

/** The chip, the name, and its kind with a deployment node's instance count (J84) where it has a kind: px at their own size. */
function rowWidth(name: { name: string; kind?: string; instances?: string }, measure: Measure): number {
  const named = 24 + 8 + measure(name.name, `600 14px ${FONT}`)
  if (name.kind === undefined) return named
  const count = name.instances ? 8 + measure(`x${name.instances}`, `600 12px ${FONT}`) : 0
  return named + 8 + measure(`[${name.kind}]`, `12px ${FONT}`) + count
}

/** The least a name is on the screen far out, px: a card's (CanvasControls.vue `farName`). */
const LEGIBLE_NAME = 12
/** The opened box's name's own size, px of the diagram (`text-sm`). */
const BOUNDARY_FONT = 14

/**
 * The size the opened box's name is drawn at, px of the diagram: its own 14 near in, else 12 px
 * of the screen at the least, in steps of 2, as a card's name far out (#76). A size that changes
 * only in steps leaves it, and the labels kept off it, alone while the zoom glides.
 */
export function farBoundaryFont(zoom: number): number {
  return Math.max(BOUNDARY_FONT, Math.ceil(LEGIBLE_NAME / zoom / 2) * 2)
}

/**
 * How the opened box's name is drawn at `font` px of the diagram (`farBoundaryFont`): grown by
 * `scale` with its kind where the frame is wide enough, else the name alone; none where even
 * that is wider than the frame, or higher than the room above its cards: then it waits, and the
 * view's title says it (#76).
 */
export function boundaryNameAt(frame: Box, name: { name: string; kind: string; instances?: string }, font: number, measure: Measure): { scale: number; kind: boolean } | undefined {
  const scale = font / BOUNDARY_FONT
  if (scale <= 1) return { scale: 1, kind: true }
  if (16 + 24 * scale + SLACK > FRAME.top - 2 * SLACK - 2) return undefined
  const room = frame.width - 4 - 20 - 20 - SLACK
  if (rowWidth(name, measure) * scale <= room) return { scale, kind: true }
  if (rowWidth({ name: name.name }, measure) * scale <= room) return { scale, kind: false }
  return undefined
}

const apart = (a: Box, b: Box, gap: number) =>
  a.x + a.width + gap <= b.x || b.x + b.width + gap <= a.x || a.y + a.height + gap <= b.y || b.y + b.height + gap <= a.y

/**
 * The names that can stand in the way of lines as cards do: those at least `gap` away from every
 * card and from every name before them. The layout engine takes no cards that touch; a name that
 * a card reaches (a card of another frame dragged close) is left out instead.
 */
export function namesInTheWay(names: readonly Box[], cards: readonly Box[], gap = 1): Box[] {
  const kept: Box[] = []
  for (const name of names) {
    if (cards.every((card) => apart(name, card, gap)) && kept.every((other) => apart(name, other, gap))) kept.push(name)
  }
  return kept
}
