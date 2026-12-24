import { PIECE } from '../components/canvas/nameBreaks'
import type { DisplayItem, Measure } from './display'
import { FONT, text, token } from './items'
import { cut, truncate } from './text'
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
const NAME_SIZE = 15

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
          text({ x: line.over ? left : left + width / 2, y: top + NAME_LINE * (i + 0.5), ...(part && { part }), text: line.text, line: NAME_LINE, font: FONT.name, size: NAME_SIZE, weight: 600, fill: token('card-foreground'), ...(line.over && { anchor: 'start' }), ...(goesOn[i] && !isCut && { data: { 'goes-on': '' } }), ...look }),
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

/** A name as far out as this: between two sizes, in a room so high. */
export interface FarRoom {
  least: number
  most: number
  /** As small as this where its longest word fits then, and would break at the least. */
  tight: number
  height: number
}
/** A name far out: how tall and how wide it is, and its lines around their middle, its top at y. */
export interface FarName {
  height: number
  width: number
  at: (middle: number, y: number, look?: NameLook) => DisplayItem[]
}

/** Lines of a name far out: as high as near for their size, closer where there is no room for that, and so many at the most. */
const FAR_LINE = { tall: 1.25, close: 1.05, most: 3 }
const SOFT_HYPHEN = '\u00ad'
const graphemes = new Intl.Segmenter(undefined, { granularity: 'grapheme' })

/**
 * Where a word too wide for its line breaks (J179): into as few lines as hold it, each about as long
 * as the others, a hyphen at its end; never within 3 letters of either end. The word with its places
 * to break; where no such cut fits, with the closest there are.
 */
function evenly(word: string, fitsLine: (said: string) => boolean): string {
  const letters = Array.from(graphemes.segment(word), (part) => part.segment)
  const last = Math.floor(letters.length / 3)
  let parts = [word]
  for (let lines = 2; lines <= last; lines++) {
    const cuts = Array.from({ length: lines + 1 }, (_, k) => (k === 0 || k === lines ? (k * letters.length) / lines : Math.min(letters.length - 3, Math.max(3, Math.round((letters.length * k) / lines)))))
    parts = cuts.slice(1).map((cut, k) => letters.slice(cuts[k], cut).join(''))
    if (parts.every((part, k) => fitsLine(k < lines - 1 ? `${part}-` : part))) break
  }
  return parts.join(SOFT_HYPHEN)
}

/**
 * A name far out (J9): as large as its widest word leaves the room for, between the least and the
 * most, in three lines at the most, the last cut off where there is more to say. A word is what a
 * line may end after (`PIECE`); one too wide at the least size breaks (`evenly`), but where it fits
 * at one a little smaller, which is read as well (`tight`).
 */
export function farCardName(name: string, room: number, { least: common, most, tight, height }: FarRoom, measure: Measure): FarName {
  const wide = (said: string) => measure(said, FONT.name)
  const words = name.split(/(\s+)/).map((word) => (/^\s*$/.test(word) ? [word] : word.split(PIECE)))
  const longest = Math.max(1, ...words.flat().map((piece) => (piece.trim() === '' ? 0 : wide(piece))))
  const widest = longest * 1.04
  // The most at which the longest word has its line.
  const holding = (room * NAME_SIZE) / (longest * 1.01)
  const least = holding < common && holding >= tight ? holding : common
  const set = (size: number) => {
    // Set as near, in a room as much narrower as its letters are larger.
    const own = (room * NAME_SIZE) / size
    const fitsLine = (said: string) => wide(said) * 1.01 <= own
    const text = words.map((word) => word.map((piece) => (size > least || holding >= least || fitsLine(piece) ? piece : evenly(piece, fitsLine))).join(BREAK)).join('')
    const lines = flow([{ text, font: FONT.name }], own, measure).map((line) => line.parts.map((part) => part.text.replaceAll(BREAK, '').replaceAll(SOFT_HYPHEN, '')).join(''))
    return { size, own, lines, room: Math.min(FAR_LINE.most, Math.max(1, Math.floor(height / (FAR_LINE.close * size) + 1e-6))) }
  }
  let now = set(Math.max(least, Math.min(most, (room * NAME_SIZE) / widest)))
  if (now.lines.length > now.room && now.size > least) now = set(least)
  const { size, own, room: holds } = now
  const isCut = now.lines.length > holds
  const lines = isCut ? [...now.lines.slice(0, holds - 1), truncate(restOf(name, now.lines.slice(0, holds - 1)), own, FONT.name, measure)] : now.lines
  const scale = size / NAME_SIZE
  const tall = Math.min(FAR_LINE.tall * size, height / lines.length)
  const widths = lines.map((line) => wide(line) * scale)
  return {
    height: lines.length * tall,
    width: Math.max(...widths),
    at: (middle, y, look) =>
      lines.map((line, i) =>
        text({ x: middle, y: y + tall * (i + 0.5), part: 'title', text: line, line: tall, font: FONT.name, size, weight: 600, fill: token('card-foreground'), ...(isCut && i === holds - 1 && { full: name }), ...look, extra: { width: widths[i]! } }),
      ),
  }
}

/** What is left of a name after some lines of it, their hyphens where it was broken passed over. */
function restOf(name: string, lines: readonly string[]): string {
  let at = 0
  for (const line of lines) {
    for (const letter of line) {
      while (/\s/.test(name[at] ?? '') && !/\s/.test(letter)) at++
      if (name.startsWith(letter, at)) at += letter.length
    }
  }
  return name.slice(at).trimStart()
}
