import type { Point } from '@drillgram/model'
import type { Box } from './geometry'
import { exactLabelSize } from './labelSize'
import { FAR_NAME_MOST } from './frameNames'

// Zoomed out, a line's label (12 px of the diagram) would be a few pixels high on the screen.
// Far out each label is drawn larger, at LEGIBLE_LABEL px of the screen or more, saying its words
// without the technology, beside its own line, wherever it has room clear of the names and of the
// other labels (#77): a reader sees what the lines mean without pointing at them one at a time.
// A label without such room waits for a pointer (main.css `.is-far-labels`). Pointed at, chosen
// or on a selected card's line, a label says its technology too, at LIT_LABEL px (#69, #79).

/** The least a label drawn larger is on the screen, in px; far out a card's description is drawn so too (ObjectNode.vue). */
export const LEGIBLE_LABEL = 10
// The most a card's name takes zoomed far out: frameNames.ts, which needs no text measure.
export { FAR_NAME_MOST }
/** A label's own size, px of the diagram: `.vue-flow__edge-text` in main.css. */
const LABEL_FONT = 12
/** Room kept between a label and what it must not lie on, px of a label at its own size (routeLabels.ts): it grows with the label. */
const CLEARANCE = 4
/** How much of its line a label leaves in sight at either end, the arrowhead's, px of a label at its own size. */
const END = 12
/** Of the 24 px of air a fit leaves round the diagram (fit.ts `AIR`), what a label drawn larger may take, px of the screen. */
const AIR_TAKEN = 16
/**
 * How far a label drawn larger stands from its own line, px of a label at its own size: grown, it
 * is at most 4 px of the screen off it (#79), further it would belong to no line.
 */
const TIE = 3

/**
 * The most places tried along a piece of a line, those nearest to where the engine put its label: a
 * line of more than 110,000 px, longer than any diagram has, filled the memory of the page.
 */
const MOST_STEPS = 10_000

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

/** The labels placed, each where it goes, and those with no place, which wait. */
export interface Placed {
  places: ReadonlyMap<string, FarLabel>
  waiting: ReadonlySet<string>
}

/** The box a label placed at `font` px of the diagram takes. */
export function boxOfPlace(place: FarLabel, font: number): Box {
  const own = exactLabelSize(place.text)
  const [width, height] = [(own.width * font) / LABEL_FONT, (own.height * font) / LABEL_FONT]
  return { x: place.at.x - width / 2, y: place.at.y - height / 2, width, height }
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

/** How far a box lies from the nearest of these pieces of a line. */
function distanceTo(box: Box, pieces: readonly Box[]): number {
  let best = Infinity
  for (const piece of pieces) {
    const dx = Math.max(0, piece.x - (box.x + box.width), box.x - (piece.x + piece.width))
    const dy = Math.max(0, piece.y - (box.y + box.height), box.y - (piece.y + piece.height))
    best = Math.min(best, Math.hypot(dx, dy))
  }
  return best
}

/** What a label drawn larger keeps to: what a fit shows and the air round it, the cards, the other lines. */
interface Ground {
  room: Box
  obstacles: readonly Box[]
  lines: ReadonlyMap<string, Box[]>
  scale: number
}

/** The ground for labels drawn at `font` px of the diagram in `shown`, with `air` px of the diagram round it. */
function groundOf(labels: readonly FarLabelInput[], obstacles: readonly Box[], shown: Box, font: number, air: number, within?: Box): Ground {
  const aired = { x: shown.x - air, y: shown.y - air, width: shown.width + 2 * air, height: shown.height + 2 * air }
  // Where a fit shows only a part of the diagram, that part of it (#78): a label beyond it would
  // be cut by the canvas's edge, or lie under the title or the toolbar.
  const [left, top] = [Math.max(aired.x, within?.x ?? -Infinity), Math.max(aired.y, within?.y ?? -Infinity)]
  const right = Math.min(aired.x + aired.width, within ? within.x + within.width : Infinity)
  const bottom = Math.min(aired.y + aired.height, within ? within.y + within.height : Infinity)
  const room = { x: left, y: top, width: Math.max(0, right - left), height: Math.max(0, bottom - top) }
  return { room, obstacles, lines: new Map(labels.map((label) => [label.id, piecesOf(label.route)])), scale: font / LABEL_FONT }
}

/**
 * The places beside a line's pieces for a box of `size`, `tie` off the piece on either side: its
 * middle at the piece's, at the engine's place, `clear` from either end, and along the piece in
 * steps of half its height, MOST_STEPS at most about `at`. The nearest to `at` first.
 */
function besideLine(pieces: readonly Box[], size: { width: number; height: number }, tie: number, at: Point, clear: number): Box[] {
  const places: Box[] = []
  const step = size.height / 2
  for (const piece of pieces) {
    const upright = piece.width === 0
    const [low, high] = upright ? [piece.y, piece.y + piece.height] : [piece.x, piece.x + piece.width]
    const half = upright ? size.height / 2 : size.width / 2
    const last = Math.floor((high - low) / step)
    const about = Math.round(((upright ? at.y : at.x) - low) / step)
    const first = Math.max(0, Math.min(about - MOST_STEPS / 2, last - MOST_STEPS))
    const steps = Array.from({ length: Math.min(last - first, MOST_STEPS) + 1 }, (_, i) => low + (first + i) * step)
    const fixed = [(low + high) / 2, upright ? at.y : at.x, low + clear + half, high - clear - half].filter((middle) => middle >= low && middle <= high)
    for (const middle of [...fixed, ...steps]) {
      for (const side of [-1, 1]) {
        places.push(
          upright
            ? { x: side < 0 ? piece.x - tie - size.width : piece.x + tie, y: middle - half, ...size }
            : { x: middle - half, y: side < 0 ? piece.y - tie - size.height : piece.y + tie, ...size },
        )
      }
    }
  }
  const far = (box: Box) => Math.hypot(box.x + box.width / 2 - at.x, box.y + box.height / 2 - at.y)
  return places.sort((a, b) => far(a) - far(b))
}

/**
 * Where a label goes, saying the first of `texts` that has room, clear of what is `taken`
 * already, or nothing where none has, nor beside a line without a route. It stays where the engine put it where it lies on nothing
 * there and stands beside its own line, never on it (J42), at most TIE away; else it goes beside
 * its line, TIE away, as near the engine's place as it can (#79: further off it would belong to
 * no line). It stands where it crosses no other line where there is such a place; else across
 * one, whose piece its ground covers, as at its own size.
 */
function placeLabel(label: FarLabelInput, texts: readonly string[], ground: Ground, taken: readonly Box[]): { text: string; box: Box } | undefined {
  const [start, end] = [label.route[0], label.route.at(-1)]
  if (!start || !end) return undefined
  const { room, obstacles, lines, scale } = ground
  const own = lines.get(label.id) ?? piecesOf(label.route)
  const others = [...lines].flatMap(([id, pieces]) => (id === label.id ? [] : pieces))
  const gap = CLEARANCE * scale
  const tie = TIE * scale
  const reach = END * scale
  // The ends of its own line stay in sight, its arrowhead too.
  const ends = [start, end].map((end) => ({ x: end.x - reach, y: end.y - reach, width: 2 * reach, height: 2 * reach }))
  // Beside its own line, tied to it: off it, and no further than TIE.
  const tied = (box: Box) => {
    const far = distanceTo(box, own)
    return far > HAIR && far <= tie + HAIR
  }
  for (const crossed of [others, []]) {
    const blocking = [...obstacles, ...taken, ...(label.keepOff ?? []), ...ends, ...crossed]
    const fits = (box: Box) => within(box, room) && tied(box) && blocking.every((other) => clear(box, other, gap))
    for (const text of texts) {
      const size = exactLabelSize(text)
      const scaled = { width: size.width * scale, height: size.height * scale }
      const there = { x: label.at.x - scaled.width / 2, y: label.at.y - scaled.height / 2, ...scaled }
      const box = fits(there) ? there : besideLine(own, scaled, tie, label.at, reach + gap).find(fits)
      if (box) return { text, box }
    }
  }
  return undefined
}

const middleOf = (found: { text: string; box: Box }): FarLabel => ({ text: found.text, at: { x: found.box.x + found.box.width / 2, y: found.box.y + found.box.height / 2 } })

/** Each label, one after another, where `placeLabel` finds room for it saying one of `textsOf` it; one that finds none waits. */
function placeAll(labels: readonly FarLabelInput[], textsOf: (label: FarLabelInput) => string[], ground: Ground, taken: readonly Box[]): Placed {
  const places = new Map<string, FarLabel>()
  const waiting = new Set<string>()
  const boxes = [...taken]
  for (const label of labels) {
    const found = placeLabel(label, textsOf(label), ground, boxes)
    if (!found) {
      waiting.add(label.id)
      continue
    }
    boxes.push(found.box)
    places.set(label.id, middleOf(found))
  }
  return { places, waiting }
}

/** A label's words: without its technology where it has one (#77). */
export const wordsOf = (text: string) => shortLabel(text) ?? text

/**
 * Far out, the labels of the whole view drawn at `font` px of the diagram (#77): each says its
 * words without the technology, where it finds room (`placeLabel`), on no obstacle (the cards
 * and the names of frames), on no other label and inside `room`, what a fit shows, or in the air
 * the fit leaves round it (`airOf`). One without room waits, as near in its line says it while
 * it is pointed at. Nothing where they are drawn at their own size.
 */
export function farLabels({ labels, obstacles, room, font, within }: { labels: readonly FarLabelInput[]; obstacles: readonly Box[]; room: Box; font: number; within?: Box }): Placed | undefined {
  if (font <= LABEL_FONT) return undefined
  return placeAll(labels, (label) => [wordsOf(label.text)], groundOf(labels, obstacles, room, font, airOf(font), within), [])
}

/**
 * Far out, the labels of a selected card's lines (#69), drawn at `font` px of the diagram
 * (`litLabelFont`): each where `placeLabel` finds room for it, whole or in its short form, on
 * no card, no frame's name and no other of them; one that finds none waits.
 */
export function litLabels({ labels, obstacles, room, font, within }: { labels: readonly FarLabelInput[]; obstacles: readonly Box[]; room: Box; font: number; within?: Box }): Placed {
  const texts = (label: FarLabelInput) => [label.text, ...(shortLabel(label.text) ? [shortLabel(label.text)!] : [])]
  return placeAll(labels, texts, groundOf(labels, obstacles, room, font, airOf(font, LIT_LABEL), within), [])
}

/**
 * The labels of the whole view (`farLabels`) that stay while a card is selected: a selected
 * card's labels (`litLabels`) come first, and the view's in their way wait meanwhile, as do
 * those they show themselves. The others stay where they are: nothing moves as a card is selected.
 */
export function outOfTheWay(far: { font: number; places: ReadonlyMap<string, FarLabel> }, lit: { font: number; places: ReadonlyMap<string, FarLabel> }): ReadonlyMap<string, FarLabel> {
  const gap = (CLEARANCE * lit.font) / LABEL_FONT
  const lits = [...lit.places.values()].map((place) => boxOfPlace(place, lit.font))
  return new Map([...far.places].filter(([id, place]) => !lit.places.has(id) && lits.every((box) => clear(boxOfPlace(place, far.font), box, gap))))
}

/**
 * Far out, the label of a line pointed at or chosen (#79), drawn at `font` px of the diagram as a
 * selected card's: whole, else its words, where it finds room clear of the cards and names, of
 * the labels `taken` where it can, else over them (it is on top while pointed at). `lines` are
 * the other lines it keeps off where it can. Nothing where it has no room at all.
 */
export function pointedLabel({ label, lines = [], obstacles, room, font, taken = [], within }: { label: FarLabelInput; lines?: readonly FarLabelInput[]; obstacles: readonly Box[]; room: Box; font: number; taken?: readonly Box[]; within?: Box }): FarLabel | undefined {
  const ground = groundOf([label, ...lines.filter((line) => line.id !== label.id)], obstacles, room, font, airOf(font, LIT_LABEL), within)
  const texts = [label.text, ...(shortLabel(label.text) ? [shortLabel(label.text)!] : [])]
  for (const around of [taken, []]) {
    const found = placeLabel(label, texts, ground, around)
    if (found) return middleOf(found)
  }
  return undefined
}
