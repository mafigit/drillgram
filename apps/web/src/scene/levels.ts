import type { DisplayItem, Part } from './display'
import type { Piece } from './picture'

// How much of a live picture is drawn when its diagram is far out (#119): all of it, or no small
// print. That is a bar then: too small to tell its letters, it costs a painter a fraction of a run,
// and says that there is text. A name and a label are never one: they are read at every zoom, as a
// diagram says by them what it shows (J9, J123, J130, J136), larger there than here, which is up to
// the painter. A rule of the picture, not of its painter, so that every client shows the same; the
// core has it too (packages/core src/display/levels.rs).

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

/** The zooms something is drawn the same at: `from` one on and below another, without which there is no end. */
export interface Holds {
  from: number
  to?: number
}

/**
 * How much further in than its border a level is kept, going in: a pinch that goes back and forth
 * over a border would have what is in sight drawn anew at each turn, and flicker. Further in alone:
 * what is drawn for further out is as large there as it has to be, not the other way round.
 */
export const SLACK = 1.06

/** The zooms what is drawn at this one stays as it is for: once it is drawn, until the zoom leaves them. */
export const holdsAt = (zoom: number): Holds => (levelAt(zoom) === 'full' ? { from: READ / SMALL } : { from: 0, to: (READ / SMALL) * SLACK })

/** A run of text as a bar as wide as it, half as high as its font, where its small letters are. */
function bar(item: Extract<DisplayItem, { type: 'text' }>): DisplayItem {
  const { x, y, width = 0, anchor, middle, font, fill, part, data } = item
  const height = font.size / 2
  const left = anchor === 'end' ? x - width : anchor === 'middle' ? x - width / 2 : x
  return { type: 'rect', ...(data && { data }), ...(part && { part }), x: left, y: (middle ? y : y - 0.35 * font.size) - height / 2, width, height, r: height / 4, ...(fill !== undefined && { fill }), fillOpacity: 0.35 }
}

/**
 * Items as they are drawn at a level: the very same where they are drawn no other way. What is in a
 * group of a name, one cut off at its card, is of the name.
 */
export function itemsAt(items: readonly DisplayItem[], level: Level): readonly DisplayItem[] {
  if (level === 'full') return items
  const drawn = items.map((item) => {
    if (READABLE.includes(item.part)) return item
    if (item.type === 'group') {
      const within = itemsAt(item.items, level)
      return within === item.items ? item : { ...item, items: within }
    }
    return item.type === 'text' && item.font.size < LARGE ? bar(item) : item
  })
  return drawn.some((item, at) => item !== items[at]) ? drawn : items
}

/** A piece as it is drawn at a level, which it says where that is another way than near (`Piece.as`). */
export function pieceAt(piece: Piece, level: Level): Piece {
  const items = itemsAt(piece.items, level)
  return items === piece.items ? piece : { ...piece, items, as: level }
}
