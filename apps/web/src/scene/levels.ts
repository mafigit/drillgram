import type { DisplayItem } from './display'
import type { Piece } from './picture'

// How much of a live picture is drawn when its diagram is far out (#119): all of it, the names
// alone with a bar for every other run of text, or bars alone. What is too small to tell its letters
// is not set as text: a bar costs a painter a fraction of a run, and says that there is text. A rule of the
// picture, not of its painter, so that every client shows the same; the core has it too
// (packages/core src/display/levels.rs).

export type Level = 'full' | 'names' | 'bars'

/** The smallest a run is set as text, in pixels of the screen: small, but words are still known by it, and a diagram that opens far out says what it shows. */
const READ = 4
/** The size of a card's name (drawing.ts, `FONT.name`), the smallest text there still is at the level `names`. */
const NAME = 15
/** The least zoom of the levels, the first that fits taken: the small print's 10 px and a card's name seen at 4. */
const LEVELS: readonly { level: Level; from: number }[] = [
  { level: 'full', from: READ / 10 },
  { level: 'names', from: READ / NAME },
  { level: 'bars', from: 0 },
]

/** The level a diagram is drawn at, `zoom` pixels of the screen to one of its own. */
export const levelAt = (zoom: number): Level => LEVELS.find((one) => zoom >= one.from)?.level ?? 'bars'

/** A run of text as a bar as wide as it, half as high as its font, where its small letters are. */
function bar(item: Extract<DisplayItem, { type: 'text' }>): DisplayItem {
  const { x, y, width = 0, anchor, middle, font, fill, part, data } = item
  const height = font.size / 2
  const left = anchor === 'end' ? x - width : anchor === 'middle' ? x - width / 2 : x
  return { type: 'rect', ...(data && { data }), ...(part && { part }), x: left, y: (middle ? y : y - 0.35 * font.size) - height / 2, width, height, r: height / 4, ...(fill !== undefined && { fill }), fillOpacity: 0.35 }
}

/** Items as they are drawn at a level. */
export function itemsAt(items: readonly DisplayItem[], level: Level): readonly DisplayItem[] {
  if (level === 'full') return items
  return items.map((item) => {
    if (item.type === 'group') return { ...item, items: itemsAt(item.items, level) }
    return item.type === 'text' && (level === 'bars' || item.font.size < NAME) ? bar(item) : item
  })
}

/** A piece as it is drawn at a level. */
export const pieceAt = (piece: Piece, level: Level): Piece => (level === 'full' ? piece : { ...piece, items: itemsAt(piece.items, level) })
