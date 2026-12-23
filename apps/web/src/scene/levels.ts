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

/** A run of text as a bar as wide as it, half as high as its font, where its small letters are. */
function bar(item: Extract<DisplayItem, { type: 'text' }>): DisplayItem {
  const { x, y, width = 0, anchor, middle, font, fill, part, data } = item
  const height = font.size / 2
  const left = anchor === 'end' ? x - width : anchor === 'middle' ? x - width / 2 : x
  return { type: 'rect', ...(data && { data }), ...(part && { part }), x: left, y: (middle ? y : y - 0.35 * font.size) - height / 2, width, height, r: height / 4, ...(fill !== undefined && { fill }), fillOpacity: 0.35 }
}

/** Items as they are drawn at a level. What is in a group of a name, one cut off at its card, is of the name. */
export function itemsAt(items: readonly DisplayItem[], level: Level): readonly DisplayItem[] {
  if (level === 'full') return items
  return items.map((item) => {
    if (READABLE.includes(item.part)) return item
    if (item.type === 'group') return { ...item, items: itemsAt(item.items, level) }
    return item.type === 'text' && item.font.size < LARGE ? bar(item) : item
  })
}

/** A piece as it is drawn at a level. */
export const pieceAt = (piece: Piece, level: Level): Piece => (level === 'full' ? piece : { ...piece, items: itemsAt(piece.items, level) })
