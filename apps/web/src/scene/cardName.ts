import { PIECE } from '../components/canvas/nameBreaks'
import type { DisplayItem, Measure } from './display'
import { FONT, text, token } from './items'
import { cut } from './text'
import { fits, flow, upLength } from './textFlow'

// The name of a card as the canvas has it (`.card-name`, canvas/ObjectNode.vue): in as many lines
// as it takes, broken where the browsers break a text and where one of its words begins; a word too
// long for a line stays whole and is cut off at the card's edge, but for a code element's, which
// breaks anywhere. A container's is on one line, cut short with "…": what it holds starts under
// it. The core has the same (packages/core src/display/names.rs, src/text/name.rs).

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

/** A name in a room so wide, `pad` beside it where what is too wide still shows; `oneLine`: a container's. */
export function cardName(name: string, room: number, measure: Measure, { pad = 0, anywhere = false, oneLine = false } = {}): CardName {
  const lines = flow([{ text: name.replace(PIECES, BREAK), font: FONT.name }], room, measure, { anywhere }).map((line) => ({
    text: line.parts.map((part) => part.text.replaceAll(BREAK, '')).join(''),
    width: line.width,
    over: !fits(line.width, room),
  }))
  if (oneLine && (lines.length > 1 || lines[0]?.over)) {
    const said = cut(name, room, FONT.name, measure, true)
    return {
      height: NAME_LINE,
      width: room,
      at: (x, y, look) => [text({ x: x + room / 2, y: y + NAME_LINE / 2, part: 'title', ...said, line: NAME_LINE, font: FONT.name, size: 15, weight: 600, fill: token('card-foreground'), ...look })],
    }
  }
  const goesOn = insideWords(name, lines)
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
          text({ x: line.over ? left : left + width / 2, y: top + NAME_LINE * (i + 0.5), ...(part && { part }), text: line.text, line: NAME_LINE, font: FONT.name, size: 15, weight: 600, fill: token('card-foreground'), ...(line.over && { anchor: 'start' }), ...(goesOn[i] && !isCut && { data: { 'goes-on': '' } }), ...look }),
        )
      return isCut ? [{ type: 'group', part: 'title', at: { x, y }, clip: { x: -pad, y: 0, width: room + 2 * pad, height }, full: name, items: drawn(0, 0) }] : drawn(x, y, 'title')
    },
  }
}

/** Of each line of a name whether it ends inside a word, which goes on in the next: for who says the name. */
function insideWords(name: string, lines: readonly { text: string }[]): boolean[] {
  let at = 0
  return lines.map(({ text }) => {
    for (const letter of text.replace(/\s/g, '')) {
      while (/[\s\u00ad]/.test(name[at] ?? '')) at++
      if (name.startsWith(letter, at)) at += letter.length
    }
    return at < name.length && !/\s/.test(name[at]!)
  })
}
