import type { DisplayItem, Part } from './display'
import type { Piece } from './picture'

// How much of a live picture is drawn when its diagram is far out (#119): all of it, or no small
// print. That is a bar then: too small to tell its letters, it costs a painter a fraction of a run,
// and says that there is text. A name and a label are never one: they are read at every zoom, as a
// diagram says by them what it shows (J9, J123, J130, J136), and drawn larger there, in steps, so
// that they are down to a zoom of 0.35 (`farAt`). A rule of the picture, not of its painter, so that
// every client shows the same; the core has it too (packages/core src/display/levels.rs).

export type Level = 'full' | 'names'

/** The smallest a run is set as text, in pixels of the screen: small, but words are still known by it. */
const READ = 4
/** The size of the small print: a card's type, what runs inside it. */
const SMALL = 10
/** From this size on a run is no small print, whatever it says: a card's name has it (drawing.ts, `FONT.name`), a heading and what a card kept as drawn has large. */
const LARGE = 15
/** What is read at every zoom: names, what lines and messages say, and the keywords over a name (J176). */
const READABLE: readonly (Part | undefined)[] = ['title', 'label', 'keywords']

/** The level a diagram is drawn at, `zoom` pixels of the screen to one of its own. */
export const levelAt = (zoom: number): Level => (zoom >= READ / SMALL ? 'full' : 'names')

/**
 * The furthest out each step of the zoom goes, `zoom` as above. Nearer than the first all is as large
 * as the diagram has it; at each further one names, labels and what else is read far out are as large
 * as they have to be to be read at the end of the step: up to an eighth larger than that at its start.
 * Past the last nothing grows any more: a label larger than the names would be read before them. At
 * 3/7 the opened box's name is as large as the room above its cards has it (`boundaryNameAt`).
 */
const STEPS = [0.9, 0.8, 0.7, 0.625, 5 / 9, 0.5, 6 / 13, 3 / 7, 0.4, 5 / 14, 10 / 31, 5 / 17]
/** Below it a line's label is drawn larger or waits; nearer it is as large as the diagram has it (canvas/camera.ts `FAR_LABELS`). */
const FAR_LABELS = 0.7
/** What is read is so large on the screen: a name; a label, a card's text and what runs inside it; the keywords over a name. */
const LEGIBLE = { name: 12, text: 10, keywords: 10.5 }
/** The most a name takes far out, px of the diagram: three lines in a card. A label takes no more. */
const MOST = 34
/**
 * Where each half of a step ends, as long as a name grows and the step is no small one: in the nearer half one whose longest word
 * would break at the size of the step is as much smaller as that is still read there (`Far.name`).
 */
const HALVES = STEPS.flatMap((end, at) => (at === 0 || end < LEGIBLE.name / MOST || STEPS[at - 1]! / end < 1.1 ? [end] : [(STEPS[at - 1]! + end) / 2, end]))

/** How large what is read is drawn at a step far out, px of the diagram. */
export interface Far {
  /** The step, as a piece drawn for it says it (`Piece.as`). */
  step: string
  /** So many px of the diagram are one of the screen, at the end of the step. */
  px: number
  /** A card's name: at the least, where its longest word has room for more, and where it has none at the least but for a little less, which is read at this half of the step. */
  name: { least: number; most: number; tight: number }
  /** A card's text and what runs inside it: none where it would be larger than the name. */
  small?: number
  keywords: number
  /** What a port and a junction are called. */
  port: number
  /** A line's label: as large as near where nothing is said; none where they wait. */
  label?: number
  waits: boolean
  /** The name of a frame around cards at the most, and of the opened box. */
  group: number
  frame: number
}

const stepAt = (zoom: number, steps = STEPS) => steps.filter((end) => zoom < end).length

/** The sizes at a zoom; none near. */
export function farAt(zoom: number): Far | undefined {
  const step = stepAt(zoom)
  if (step === 0) return undefined
  const waits = step === STEPS.length
  const end = STEPS[Math.min(step, STEPS.length - 1)]!
  const sized = (on: number, most = MOST) => Math.min(most, on / end)
  const least = sized(LEGIBLE.name)
  const small = waits ? undefined : sized(LEGIBLE.text)
  return {
    step: String(step),
    px: 1 / end,
    name: { least, most: Math.max(22, least), tight: Math.min(least, LEGIBLE.name / (HALVES[stepAt(zoom, HALVES)] ?? end)) },
    ...(small !== undefined && { small, ...(end < FAR_LABELS && { label: small }) }),
    keywords: sized(LEGIBLE.keywords, 21),
    port: sized(LEGIBLE.text, 22),
    waits,
    group: Math.max(14, least),
    frame: Math.max(14, LEGIBLE.name / end),
  }
}

/** The zooms something is drawn the same at: `from` one on and below another, without which there is no end. */
export interface Holds {
  from: number
  to?: number
}

/**
 * How much further in than its border a step is kept, going in: a pinch that goes back and forth
 * over a border would have what is in sight drawn anew at each turn, and flicker. Further in alone:
 * what is drawn for further out is as large there as it has to be, not the other way round.
 */
export const SLACK = 1.06

/** The zooms what is drawn at this one stays as it is for: once it is drawn, until the zoom leaves them. */
export function holdsAt(zoom: number): Holds {
  const half = stepAt(zoom, HALVES)
  return half === 0 ? { from: HALVES[0]! } : { from: HALVES[half] ?? 0, to: HALVES[half - 1]! * SLACK }
}

/** How a card says it is drawn at a step (`Piece.as`): another way at one half of it where its name is as small as it is read there alone. */
export function cardAs({ step, name }: Far, items: readonly DisplayItem[]): string {
  const tight = (item: DisplayItem): boolean => (item.type === 'group' ? item.items.some(tight) : item.type === 'text' && item.part === 'title' && item.font.size < name.least && item.font.size >= name.tight)
  return items.some(tight) ? `${step}+` : step
}

/** A run of text as a bar as wide as it, half as high as its font, where its small letters are. */
function bar(item: Extract<DisplayItem, { type: 'text' }>): DisplayItem {
  const { x, y, width = 0, anchor, middle, font, fill, part, data } = item
  const height = font.size / 2
  const left = anchor === 'end' ? x - width : anchor === 'middle' ? x - width / 2 : x
  return { type: 'rect', ...(data && { data }), ...(part && { part }), x: left, y: (middle ? y : y - 0.35 * font.size) - height / 2, width, height, r: height / 4, ...(fill !== undefined && { fill }), fillOpacity: 0.35 }
}

/**
 * What is no small print of ours: what was drawn elsewhere, a card kept as drawn and the text of a
 * drawing (J180), and the words of a note, a constraint's too, which is nothing but them (J69). It
 * shows as it is, small as that is.
 */
const AS_IT_IS = ['drawn', 'drawn-text', 'note-text', 'constraint']
const staysAsItIs = ({ data }: DisplayItem) => data !== undefined && AS_IT_IS.some((key) => key in data)

/**
 * Items as they are drawn at a level: the very same where they are drawn no other way. What is in a
 * group of a name, one cut off at its card, is of the name.
 */
export function itemsAt(items: readonly DisplayItem[], level: Level, scale = 1): readonly DisplayItem[] {
  if (level === 'full') return items
  const drawn = items.map((item) => {
    if (READABLE.includes(item.part) || staysAsItIs(item)) return item
    if (item.type === 'group') {
      const within = itemsAt(item.items, level, scale * (item.scale ?? 1))
      return within === item.items ? item : { ...item, items: within }
    }
    return item.type === 'text' && item.font.size * scale < LARGE ? bar(item) : item
  })
  return drawn.some((item, at) => item !== items[at]) ? drawn : items
}

/** A piece as it is drawn at a level, which it says where that is another way than near (`Piece.as`). */
export function pieceAt(piece: Piece, level: Level): Piece {
  const items = itemsAt(piece.items, level)
  return items === piece.items ? piece : { ...piece, items, as: level }
}
