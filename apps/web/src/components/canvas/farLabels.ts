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
 * `least` px of the screen, LEGIBLE_LABEL or LIT_LABEL, so the zoom is under least / (font - 2)).
 */
export function airOf(font: number, least = LEGIBLE_LABEL): number {
  return (AIR_TAKEN * (font - 2)) / least
}

/** What a label of a selected card's line is on the screen far out, px: as #60 grew it. */
export const LIT_LABEL = 11

/**
 * The size a label of a selected card's line is drawn at far out, px of the diagram: LIT_LABEL px
 * of the screen at the least, in steps of 2, never under its own 12 (#60, #69). It is one card's
 * few labels, shown while the card is selected: not capped at a name's size as the labels of the
 * whole view are (`farLabelFont`).
 */
export function litLabelFont(zoom: number): number {
  return Math.max(LABEL_FONT, Math.ceil(LIT_LABEL / zoom / 2) * 2)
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

/** What a label drawn larger keeps to: what a fit shows and the air round it, the cards, the other lines. */
interface Ground {
  room: Box
  outside: Box[]
  obstacles: readonly Box[]
  lines: Box[][]
  scale: number
}

/** The ground for labels drawn at `font` px of the diagram in `shown`, with `air` px of the diagram round it. */
function groundOf(labels: readonly FarLabelInput[], obstacles: readonly Box[], shown: Box, font: number, air: number): Ground {
  const room = { x: shown.x - air, y: shown.y - air, width: shown.width + 2 * air, height: shown.height + 2 * air }
  // Outside the room is in the way too: a label is pushed off its edge as off a card.
  const FAR = 1e6
  const outside: Box[] = [
    { x: room.x - FAR, y: room.y - FAR, width: 3 * FAR, height: FAR },
    { x: room.x - FAR, y: room.y + room.height, width: 3 * FAR, height: FAR },
    { x: room.x - FAR, y: room.y - FAR, width: FAR, height: 3 * FAR },
    { x: room.x + room.width, y: room.y - FAR, width: FAR, height: 3 * FAR },
  ]
  return { room, outside, obstacles, lines: labels.map((label) => piecesOf(label.route)), scale: font / LABEL_FONT }
}

/**
 * Where the `i`th label goes, clear of what is `taken` already, or nothing where it has no room.
 * It stays where the engine put it where it lies on nothing there; else it goes beside its own
 * line, never on it (J42), as near as there is room, at most NEAR of its heights away; else it
 * says its short form, there or beside its line. It stands where it crosses no other line where
 * there is such a place, its short form too; else across one, whose piece its ground covers, as
 * at its own size.
 */
function placeLabel(label: FarLabelInput, i: number, ground: Ground, taken: readonly Box[]): { text: string; box: Box } | undefined {
  const { room, outside, obstacles, lines, scale } = ground
  const [own, others] = [lines[i]!, lines.filter((_, j) => j !== i).flat()]
  const gap = CLEARANCE * scale
  const reach = END * scale
  // The ends of its own line stay in sight, its arrowhead too.
  const ends = [label.route[0]!, label.route.at(-1)!].map((end) => ({ x: end.x - reach, y: end.y - reach, width: 2 * reach, height: 2 * reach }))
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
      if (box) return { text, box }
    }
  }
  return undefined
}

const middleOf = (found: { text: string; box: Box }): FarLabel => ({ text: found.text, at: { x: found.box.x + found.box.width / 2, y: found.box.y + found.box.height / 2 } })

/**
 * Where each label goes drawn at `font` px of the diagram, or nothing where one of them has no
 * room (a busy view) or they are drawn at their own size (`placeLabel` says where one goes).
 * It lies on no obstacle (the cards and the names of frames), on no other label and inside
 * `room`, what a fit shows, or in the air the fit leaves round it (`airOf`): on the screen where
 * the view is shown whole.
 */
export function farLabels({ labels, obstacles, room: shown, font }: { labels: readonly FarLabelInput[]; obstacles: readonly Box[]; room: Box; font: number }): ReadonlyMap<string, FarLabel> | undefined {
  if (font <= LABEL_FONT) return undefined
  const ground = groundOf(labels, obstacles, shown, font, airOf(font))
  const placed = new Map<string, FarLabel>()
  const taken: Box[] = []
  for (const [i, label] of labels.entries()) {
    const found = placeLabel(label, i, ground, taken)
    if (!found) return undefined
    taken.push(found.box)
    placed.set(label.id, middleOf(found))
  }
  return placed
}

/**
 * Far out, the labels of a selected card's lines (#69), drawn at `font` px of the diagram
 * (`litLabelFont`): each where `placeLabel` finds room for it, whole or in its short form, on
 * no card, no frame's name and no other of them; one that finds none waits, and the bar over
 * the card says it (DiagramEditor.vue). Unlike the labels of the whole view, one that waits
 * leaves the others where they are: they are one card's, and the bar says the rest.
 */
export function litLabels({ labels, obstacles, room: shown, font }: { labels: readonly FarLabelInput[]; obstacles: readonly Box[]; room: Box; font: number }): { places: ReadonlyMap<string, FarLabel>; waiting: ReadonlySet<string> } {
  const ground = groundOf(labels, obstacles, shown, font, airOf(font, LIT_LABEL))
  const places = new Map<string, FarLabel>()
  const waiting = new Set<string>()
  const taken: Box[] = []
  for (const [i, label] of labels.entries()) {
    const found = placeLabel(label, i, ground, taken)
    if (!found) {
      waiting.add(label.id)
      continue
    }
    taken.push(found.box)
    places.set(label.id, middleOf(found))
  }
  return { places, waiting }
}
