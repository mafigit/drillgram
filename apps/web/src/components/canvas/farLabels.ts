import type { Point } from '@drillgram/model'
import type { Box } from './geometry'
import { labelSize } from './labelSize'
import { clearPlaces } from './routeLabels'

// Zoomed out, a line's label (12 px of the diagram) would be a few pixels high on the screen.
// Where the view has room for all of its labels drawn larger, at LEGIBLE_LABEL px of the screen
// or more, they are drawn so, each beside its own line: few lines, or lines far apart, read as
// what they are for however far out. A view without that room (one of its labels finds none)
// keeps its labels as they were, which wait for a pointer (main.css `.is-far-labels`): one label
// left out would read as a line that says nothing.

/** The least a label drawn larger is on the screen, in px: what a card's description waits for (CanvasControls.vue). */
export const LEGIBLE_LABEL = 10
/**
 * The most a card's name takes zoomed far out, px of the diagram (CanvasControls.vue `farName`):
 * a label is never larger than the names of the cards it joins.
 */
export const FAR_NAME_MOST = 34
/** A label's own size, px of the diagram: `.vue-flow__edge-text` in main.css. */
const LABEL_FONT = 12
/** Room kept between a label and what it must not lie on, px of a label at its own size (routeLabels.ts): it grows with the label. */
const CLEARANCE = 4
/** How much of its line a label leaves in sight at either end, the arrowhead's, px of a label at its own size. */
const END = 12
/** Of the 24 px of air a fit leaves round the diagram (fit.ts `AIR`), what a label drawn larger may take, px of the screen. */
const AIR_TAKEN = 16
/** How far a label drawn larger may stand from its line, in its own heights: further it would belong to no line. */
const NEAR = 2

/**
 * The size a label is drawn at, px of the diagram: its own 12 near in, else at least LEGIBLE_LABEL
 * px of the screen, in steps of 2. A size that changes only in steps leaves the labels where they
 * are while the zoom glides. Where that would be larger than a card's name (below about 0.3),
 * the label keeps its own size and waits: a label larger than the names would read before them.
 */
export function farLabelFont(zoom: number): number {
  const font = Math.max(LABEL_FONT, Math.ceil(LEGIBLE_LABEL / zoom / 2) * 2)
  return font <= FAR_NAME_MOST ? font : LABEL_FONT
}

/**
 * How far past what a fit shows a label drawn at `font` may reach, px of the diagram: at most
 * AIR_TAKEN px of the screen at any zoom that draws it so (one step less would be under
 * LEGIBLE_LABEL, so the zoom is under LEGIBLE_LABEL / (font - 2)).
 */
export function airOf(font: number): number {
  return (AIR_TAKEN * (font - 2)) / LEGIBLE_LABEL
}

/** A label's short form: its words without its technology ("Reads rides from" of "Reads rides from [SQL]"), where it has one. */
export function shortLabel(text: string): string | undefined {
  const short = text.replace(/\s*\[[^\]]*\]$/, '').trim()
  return short !== text && short !== '' ? short : undefined
}

/** A line's label: its words, its line's points and the middle of the place the engine found for it. */
export interface FarLabelInput {
  id: string
  text: string
  route: readonly Point[]
  at: Point
  /** What else it may not lie on, though its line crosses it: the line of a frame (routeLabels.ts). */
  keepOff?: readonly Box[]
}

/** Where a label drawn larger goes, its middle, and what it says there. */
export interface FarLabel {
  text: string
  at: Point
}

/** Clear of each other by `gap`, less a hair for the sums that put a label there. */
const HAIR = 1e-6
const clear = (a: Box, b: Box, gap: number) =>
  a.x + a.width + gap - HAIR <= b.x || b.x + b.width + gap - HAIR <= a.x || a.y + a.height + gap - HAIR <= b.y || b.y + b.height + gap - HAIR <= a.y
const within = (box: Box, room: Box) =>
  box.x >= room.x - HAIR && box.y >= room.y - HAIR && box.x + box.width <= room.x + room.width + HAIR && box.y + box.height <= room.y + room.height + HAIR

/** The pieces of a line, as boxes without a width or a height. */
function piecesOf(route: readonly Point[]): Box[] {
  return route.slice(1).map((to, i) => {
    const from = route[i]!
    return { x: Math.min(from.x, to.x), y: Math.min(from.y, to.y), width: Math.abs(from.x - to.x), height: Math.abs(from.y - to.y) }
  })
}

/**
 * Where each label goes drawn at `font` px of the diagram, or nothing where one of them has no
 * room (a busy view) or they are drawn at their own size. A label stays where the engine put it
 * where it lies on nothing there; else it goes beside its own line, never on it (J42), as near
 * as there is room, at most NEAR of its heights away; else it says its short form, there or
 * beside its line.
 * It lies on no obstacle (the cards and the names of frames), on no other label and inside
 * `room`, what a fit shows, or in the air the fit leaves round it (`airOf`): on the screen where
 * the view is shown whole. It stands where it
 * crosses no other line where there is such a place, its short form too; else across one, whose
 * piece its ground covers, as at its own size.
 */
export function farLabels({ labels, obstacles, room: shown, font }: { labels: readonly FarLabelInput[]; obstacles: readonly Box[]; room: Box; font: number }): ReadonlyMap<string, FarLabel> | undefined {
  if (font <= LABEL_FONT) return undefined
  const scale = font / LABEL_FONT
  // What a fit shows, and some of the air it leaves round it.
  const air = airOf(font)
  const room = { x: shown.x - air, y: shown.y - air, width: shown.width + 2 * air, height: shown.height + 2 * air }
  const placed = new Map<string, FarLabel>()
  const taken: Box[] = []
  // Outside the room is in the way too: a label is pushed off its edge as off a card.
  const FAR = 1e6
  const outside: Box[] = [
    { x: room.x - FAR, y: room.y - FAR, width: 3 * FAR, height: FAR },
    { x: room.x - FAR, y: room.y + room.height, width: 3 * FAR, height: FAR },
    { x: room.x - FAR, y: room.y - FAR, width: FAR, height: 3 * FAR },
    { x: room.x + room.width, y: room.y - FAR, width: FAR, height: 3 * FAR },
  ]
  const lines = labels.map((label) => piecesOf(label.route))
  const gap = CLEARANCE * scale
  const reach = END * scale
  for (const [i, label] of labels.entries()) {
    const [own, others] = [lines[i]!, lines.filter((_, j) => j !== i).flat()]
    // The ends of its own line stay in sight, its arrowhead too.
    const ends = [label.route[0]!, label.route.at(-1)!].map((end) => ({ x: end.x - reach, y: end.y - reach, width: 2 * reach, height: 2 * reach }))
    let found: { text: string; box: Box } | undefined
    for (const crossed of [others, []]) {
      const blocking = [...obstacles, ...taken, ...(label.keepOff ?? []), ...ends, ...own, ...crossed]
      const fits = (box: Box) => within(box, room) && blocking.every((other) => clear(box, other, gap))
      for (const text of [label.text, shortLabel(label.text)]) {
        if (text === undefined) continue
        const own = labelSize(text)
        const size = { width: own.width * scale, height: own.height * scale }
        const there = { x: label.at.x - size.width / 2, y: label.at.y - size.height / 2, ...size }
        const box = fits(there)
          ? there
          : clearPlaces(label.route, size, [...blocking, ...outside], false, gap)
              .filter((place) => place.gap <= NEAR * size.height)
              .map((place) => ({ ...place.corner, ...size }))
              .find(fits)
        if (box) {
          found = { text, box }
          break
        }
      }
      if (found) break
    }
    if (!found) return undefined
    taken.push(found.box)
    placed.set(label.id, { text: found.text, at: { x: found.box.x + found.box.width / 2, y: found.box.y + found.box.height / 2 } })
  }
  return placed
}
