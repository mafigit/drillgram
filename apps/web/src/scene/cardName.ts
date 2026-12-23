import { PIECE } from '../components/canvas/nameBreaks'
import type { DisplayItem, Measure } from './display'
import { FONT, text, token } from './items'
import { fits, flow, upLength } from './textFlow'

// The name of a card as the canvas has it (`.card-name`, canvas/ObjectNode.vue): in as many lines
// as it takes, broken where the browsers break a text and where one of its words begins; a word too
// long for a line stays whole and is cut off at the card's edge, but for a code element's, which
// breaks anywhere. The core has the same (packages/core src/text/name.rs).

/** A place to break that shows nothing: what a `<wbr>` is in a line. */
const BREAK = '\u200b'
const PIECES = new RegExp(PIECE, 'g')
const NAME_LINE = 18.75

/** How a name is set: slanted, underlined. */
export type NameLook = { italic?: boolean; underline?: boolean }

export interface CardName {
  height: number
  /** How wide it is: its line, or all its room where it takes more than one. */
  width: number
  /** The name with the left end of its room at x, its top at y: its lines in the middle of `width`. */
  at: (x: number, y: number, look?: NameLook) => DisplayItem[]
}

/** A name in a room so wide, `pad` beside it where what is too wide still shows. */
export function cardName(name: string, room: number, measure: Measure, { pad = 0, anywhere = false } = {}): CardName {
  const lines = flow([{ text: name.replace(PIECES, BREAK), font: FONT.name }], room, measure, { anywhere }).map((line) => ({
    text: line.parts.map((part) => part.text.replaceAll(BREAK, '')).join(''),
    width: line.width,
    over: !fits(line.width, room),
  }))
  const height = Math.max(lines.length, 1) * NAME_LINE
  const isCut = lines.some((line) => line.over)
  const width = lines.length === 1 && !isCut ? Math.min(upLength(lines[0]!.width), room) : room
  return {
    height,
    width,
    at: (x, y, look) => {
      // A line wider than its room starts where the room does.
      const drawn = (left: number, top: number, part?: 'title') =>
        lines.map((line, i) =>
          text({ x: line.over ? left : left + width / 2, y: top + NAME_LINE * (i + 0.5), ...(part && { part }), text: line.text, line: NAME_LINE, font: FONT.name, size: 15, weight: 600, fill: token('card-foreground'), ...(line.over && { anchor: 'start' }), ...look }),
        )
      return isCut ? [{ type: 'group', part: 'title', at: { x, y }, clip: { x: -pad, y: 0, width: room + 2 * pad, height }, full: name, items: drawn(0, 0) }] : drawn(x, y, 'title')
    },
  }
}
