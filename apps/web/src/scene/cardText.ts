import { plainLines, textBlocks } from '../lib/markdown'
import type { TextBlock, TextSpan } from '../lib/markdown'
import type { DisplayItem, Measure, Paint } from './display'
import { MUTED, token } from './items'
import { MONO, SANS } from './text'
import { cutLength, flow, upLength, widestCluster } from './textFlow'
import type { Line, Run } from './textFlow'

// A card's text as the canvas shows it (`.card-text` in assets/main.css, on lib/markdown.ts's
// HTML), for a live picture (picture.ts): each run where the browser has it, in its own weight and
// slant, with the bullets and numbers of lists, the ground of code, a quote's bar, rules and
// tables. The export draws its plain lines (`plainLines`). The core has the same, by which it also
// knows how tall a card's text is (packages/core src/text/blocks.rs); cardText.spec.ts there holds
// it against the page.
//
// Two things a browser draws with the machine's own look are drawn plainly: the box of a task and
// no bar under code that is wider than the card. A picture (`![…](…)`) is only its words here: how
// large it is nobody knows before it is loaded, and `pictures` says that there is one.

/** What a card's text is written in: its font, its size and where its sentences stand. */
export interface TextLook {
  family: 'sans' | 'mono'
  size: number
  align: 'start' | 'middle'
  /** The room the canvas keeps around it, in which it still shows what reaches out of the text. */
  pad?: { x: number; y: number }
  /** A rule of it reaches through that room, to the card's border: a code element's. */
  rulesOut?: true
}

/** A card's description, a classifier's and a table's under their rows, a sticky note's text, a code element's members. */
export const CARD_TEXT: TextLook = { family: 'sans', size: 11, align: 'middle' }
export const PART_TEXT: TextLook = { family: 'sans', size: 11, align: 'start', pad: { x: 12, y: 6 } }
export const NOTE_TEXT: TextLook = { family: 'sans', size: 13, align: 'start' }
export const CODE_TEXT: TextLook = { family: 'mono', size: 10.5, align: 'start', pad: { x: 12, y: 6 }, rulesOut: true }

/** A text laid out in a room. */
export interface LaidText {
  items: DisplayItem[]
  height: number
  /** Whether it reaches out of its width: a table with too many columns. */
  wide: boolean
  /** Whether it has pictures, which are not drawn. */
  pictures: boolean
}

/** The height of a line, in its font's size. */
const LINE = 1.375
const HEADING = { line: 1.25, sizes: [14, 13, 12] }
/** Over each block but the first, in its own font's size. */
const GAP = 0.45
const LIST = { bulleted: 1.3, numbered: 1.6 }
const QUOTE = { bar: 2, gap: 0.6 }
const CODE = { size: 10, pad: 3, radius: 6 }
const BLOCK = { padX: 6, padY: 5, radius: 6, tab: 4 }
const TABLE = { size: 10, padX: 4, padY: 1 }
const TASK = { size: 10, gap: 2, radius: 2.5, pale: 0.4, tick: 'M2.2 5.2L4.2 7.2L7.8 3' }
const BORDER = token('border')
const GROUND = token('muted')
const INK = token('card-foreground')

/** How far the letters of Geist reach over their line and under it, in whole pixels as the browsers take them. */
const above = (size: number) => Math.round(1.005 * size)
const under = (size: number) => Math.round(0.295 * size)
/** Where the letters of a line stand, from its top: in its middle, the room over them in whole pixels. */
const baseline = (size: number, line: number) => Math.floor((line - above(size) - under(size)) / 2) + above(size)

/** How the words being read are set. */
interface Style {
  family: 'sans' | 'mono'
  size: number
  weight: number
  italic: boolean
  align: 'start' | 'middle' | 'end'
  colour: Paint
  strong?: true
  struck?: true
  href?: string
}

type Piece = Run & { style: Style }

/** How the words' font is measured. */
const fontOf = ({ family, size, weight, italic }: Style) => `${italic ? 'italic ' : ''}${weight} ${size}px ${family === 'mono' ? MONO : SANS}`
const piece = (text: string, style: Style): Piece => ({ text, style, font: fontOf(style) })

/** A block laid out: how tall it is, and where the letters of its first line stand. */
interface Laid {
  height: number
  first?: number
}

class Layout {
  readonly items: DisplayItem[] = []
  wide = false
  pictures = false

  constructor(
    private readonly measure: Measure,
    private readonly ruleOut: number,
  ) {}

  /**
   * Blocks one under another; a text's own with room between them. Beside a list's mark, whose letters
   * stand `mark` under its line's top, the first with a line makes room for it.
   */
  blocks(blocks: readonly TextBlock[], x: number, y: number, width: number, style: Style, { apart = false, mark = 0 } = {}): Laid {
    let height = 0
    let first: number | undefined
    for (const [at, block] of blocks.entries()) {
      if (apart && at > 0) height += cutLength(GAP * sizeOf(block, style))
      const from = this.items.length
      const laid = this.block(block, x, y + height, width, style)
      if (first === undefined && laid.first !== undefined) {
        const down = Math.max(0, mark - laid.first)
        if (down > 0) this.items.push(...this.items.splice(from).map((one) => moved(one, down)))
        height += down
        first = height + laid.first
      }
      height += laid.height
    }
    return { height, ...(first !== undefined && { first }) }
  }

  private block(block: TextBlock, x: number, y: number, width: number, style: Style): Laid {
    switch (block.type) {
      case 'paragraph':
        return this.text(block.text, x, y, width, style, LINE)
      case 'heading':
        return this.text(block.text, x, y, width, { ...style, size: sizeOf(block, style), weight: 600, colour: INK }, HEADING.line)
      case 'rule':
        this.items.push({ type: 'rect', x: x - this.ruleOut, y, width: width + 2 * this.ruleOut, height: 1, fill: BORDER })
        return { height: 1 }
      case 'code':
        return this.code(block.text, x, y, width, style)
      case 'quote': {
        const indent = QUOTE.bar + cutLength(QUOTE.gap * style.size)
        const at = this.items.length
        const laid = this.blocks(block.blocks, x + indent, y, Math.max(0, width - indent), { ...style, italic: true, align: 'start' })
        this.items.splice(at, 0, { type: 'rect', x, y, width: QUOTE.bar, height: laid.height, fill: BORDER })
        return laid
      }
      case 'list':
        return this.list(block, x, y, width, { ...style, align: 'start' })
      case 'table':
        return this.table(block, x, y, width, { ...style, size: TABLE.size, align: 'start' })
    }
  }

  /** A text's runs, a line of them for each of its own. */
  private runs(spans: readonly TextSpan[], base: Style): Piece[][] {
    const lines: Piece[][] = [[]]
    const open: Style[] = []
    let style = base
    for (const span of spans) {
      const line = lines.at(-1)!
      if (typeof span === 'string') line.push(piece(span, style))
      else if ('code' in span) line.push({ ...piece(span.code, { ...style, family: 'mono', size: CODE.size }), pad: CODE.pad })
      else if ('picture' in span) {
        this.pictures = true
        line.push(piece(span.picture, style))
      } else if ('break' in span) lines.push([])
      else if ('close' in span) style = open.pop()!
      else {
        open.push(style)
        if (span.open === 'strong') style = { ...style, weight: 700, colour: INK }
        else if (span.open === 'em') style = { ...style, italic: true }
        else if (span.open === 's') style = { ...style, struck: true }
        else style = { ...style, colour: token('primary'), href: (span as { href: string }).href }
      }
    }
    return lines
  }

  private text(spans: readonly TextSpan[], x: number, y: number, width: number, style: Style, tall: number, task?: boolean): Laid {
    const line = tall * style.size
    const letters = baseline(style.size, line)
    const lines = this.runs(spans, style)
    if (task !== undefined) lines[0]!.unshift({ ...piece('', style), atom: TASK.size + TASK.gap }, piece(' ', style))
    // What stands after the last break is a line where there is something to see.
    if (!lines.at(-1)!.some((run) => run.pad !== undefined || run.atom !== undefined || /[^ \t\n]/.test(run.text))) lines.pop()
    let height = 0
    for (const runs of lines) {
      const flowed = flow(runs, width, this.measure)
      flowed.forEach((one, at) => this.line(one, runs, x, y + height + line * at + letters, width, task))
      height += Math.max(flowed.length, 1) * line
    }
    return { height, ...(lines.length > 0 && { first: letters }) }
  }

  /** A line of runs, its letters standing at `y`. */
  private line({ parts, width: wide }: Line, runs: readonly Piece[], left: number, y: number, room: number, task?: boolean): void {
    const { align } = runs[0]!.style
    const x = left + (align === 'start' ? 0 : Math.max(0, room - wide) / (align === 'middle' ? 2 : 1))
    for (const part of parts) {
      const { pad = 0, atom } = runs[part.run]!
      if (atom !== undefined) this.box(x + part.x, y + 1 - TASK.size, task!)
      if (pad === 0) continue
      const [before, after] = [part.starts ? pad : 0, part.ends ? pad : 0]
      this.items.push({ type: 'rect', x: x + part.x - before, y: y - above(CODE.size), width: part.width + before + after, height: above(CODE.size) + under(CODE.size), r: CODE.radius, fill: GROUND })
    }
    for (const part of parts) if (part.text !== '') this.words(part.text, runs[part.run]!.style, x + part.x, y, part.width)
  }

  private words(text: string, { family, size, weight, italic, colour, struck, href }: Style, x: number, y: number, width: number, keepSpaces = false): void {
    this.items.push({
      type: 'text',
      x,
      y,
      text,
      font: { family, size, weight },
      fill: colour,
      width,
      ...(italic && { italic: true }),
      ...(struck && { struck: true }),
      ...(keepSpaces && { keepSpaces: true }),
      ...(href !== undefined && { underline: true, ...(href !== '' && { links: [{ href, from: 0, to: text.length, x: 0, width }] }) }),
    })
  }

  /** The box of a task, ticked where it is done. */
  private box(x: number, y: number, done: boolean): void {
    this.items.push({ type: 'rect', x: x + 0.5, y: y + 0.5, width: TASK.size - 1, height: TASK.size - 1, r: TASK.radius, fill: done ? MUTED : 'none', fillOpacity: TASK.pale, stroke: MUTED, strokeOpacity: TASK.pale })
    if (done) this.items.push({ type: 'path', d: TASK.tick, at: { x, y }, fill: 'none', stroke: token('card'), strokeWidth: 1.5, cap: 'round', join: 'round' })
  }

  /** Lines of code as they are, which do not break. */
  private code(text: string, x: number, y: number, width: number, style: Style): Laid {
    const line = LINE * style.size
    const letters = BLOCK.padY + baseline(style.size, line)
    const lines = text.split('\n')
    if (lines.at(-1) === '') lines.pop()
    const height = 2 * BLOCK.padY + lines.length * line
    this.items.push({ type: 'rect', x, y, width, height, r: BLOCK.radius, fill: GROUND })
    const its: Style = { ...style, family: 'mono', size: CODE.size }
    const font = fontOf(its)
    // As wide as four letters of the font around the code, not of its own.
    const blank = this.measure(' ', fontOf({ ...its, size: style.size }))
    const tab = BLOCK.tab * blank
    const at = this.items.length
    let widest = 0
    for (const [row, said] of lines.entries()) {
      let from = 0
      for (const [i, part] of said.split('\t').entries()) {
        // To the next stop, but one nearer than half a blank.
        if (i > 0) from = (Math.floor((from + blank / 2) / tab) + 1) * tab
        const shown = part.trimEnd()
        if (shown !== '') this.words(shown, its, x + BLOCK.padX + from, y + letters + line * row, this.measure(shown, font), true)
        if (part !== '') from += this.measure(part, font)
      }
      widest = Math.max(widest, from)
    }
    // What is wider scrolls.
    if (widest > width - 2 * BLOCK.padX) this.items.push({ type: 'group', clip: { x, y, width, height }, items: this.items.splice(at) })
    return { height, ...(lines.length > 0 && { first: letters }) }
  }

  private list(list: Extract<TextBlock, { type: 'list' }>, x: number, y: number, width: number, style: Style): Laid {
    const numbered = list.from !== undefined
    const indent = cutLength((numbered ? LIST.numbered : LIST.bulleted) * style.size)
    const [left, inner] = [x + indent, Math.max(0, width - indent)]
    const line = LINE * style.size
    const own = baseline(style.size, line)
    let height = 0
    let first: number | undefined
    for (const [at, item] of list.items.entries()) {
      // The box of a task stands where a bullet does.
      const out = item.task === undefined ? 0 : cutLength(LIST.bulleted * style.size)
      const [head, ...rest] = item.blocks
      const top = y + height
      const mark = this.items.length
      let laid: Laid
      if (item.task !== undefined && head?.type === 'paragraph') {
        laid = this.text(head.text, left - out, top, inner + out, style, LINE, item.task)
        laid = { ...laid, height: laid.height + this.blocks(rest, left - out, top + laid.height, inner + out, style).height }
      } else laid = this.blocks(item.blocks, left, top, inner, style, { mark: own })
      // The mark stands at the first line there is, else on one of its own.
      const letters = laid.first ?? own
      if (item.task === undefined) this.items.splice(mark, 0, ...this.mark(numbered ? list.from! + at : undefined, left, top + letters, style))
      first ??= height + letters
      height += laid.first === undefined ? Math.max(laid.height, line) : laid.height
    }
    return { height, ...(first !== undefined && { first }) }
  }

  /** What stands before an item of a list whose letters stand at `y`: a dot, or its number. */
  private mark(number: number | undefined, left: number, y: number, style: Style): DisplayItem[] {
    if (number !== undefined) {
      const wide = this.measure(`${number}. `, fontOf(style))
      const at = this.items.length
      this.words(`${number}.`, style, left - wide, y, this.measure(`${number}.`, fontOf(style)))
      return this.items.splice(at)
    }
    // As the browsers draw it: from how far the letters reach over their line, in whole pixels.
    const up = above(style.size)
    const room = Math.floor((up * 2) / 3)
    const size = Math.floor((room + 1) / 2)
    return [{ type: 'circle', cx: left - room - 7 + size / 2, cy: y - up + Math.floor((3 * (up - room)) / 2) + size / 2, r: size / 2, fill: style.colour }]
  }

  /** A table as wide as the text, its columns sharing the room by what is in them. */
  private table({ rows, aligns }: Extract<TextBlock, { type: 'table' }>, x: number, y: number, width: number, style: Style): Laid {
    const cells = rows.map((row, at) => row.map((spans, column) => this.runs(spans, { ...style, ...(at === 0 && { weight: 600, colour: INK }), align: { '': 'start', left: 'start', center: 'middle', right: 'end' }[aligns[column] ?? ''] as Style['align'] })[0]!))
    const pad = 2 * TABLE.padX + 1
    const widest = (of: (runs: readonly Piece[]) => number) => aligns.map((_, column) => pad + Math.max(0, ...cells.map((row) => of(row[column] ?? []))))
    const least = widest((runs) => upLength(widestCluster(runs, this.measure)))
    const most = widest((runs) => sum(flow(runs, Infinity, this.measure).map((line) => inUnits(line, runs))))
    const room = width - 1
    const [low, high] = [sum(least), sum(most)]
    const wide = room >= high ? most.map((one) => cutLength((one * room) / high)) : room > low ? least.map((one, i) => one + cutLength(((most[i]! - one) * (room - low)) / (high - low))) : least
    // What is cut off each share goes to the last one.
    if (room > low) wide[wide.length - 1]! += room - sum(wide)
    if (low > room) this.wide = true
    const line = LINE * style.size
    const letters = baseline(style.size, line)
    const full = Math.max(width, sum(wide) + 1)
    const rules: DisplayItem[] = []
    let height = 0
    let first: number | undefined
    for (const [at, row] of cells.entries()) {
      const flowed = row.map((runs, column) => flow(runs, wide[column]! - pad, this.measure))
      const lines = Math.max(1, ...flowed.map((one) => one.length))
      const tall = lines * line + 2 * TABLE.padY + 1
      if (at === 0) this.items.push({ type: 'rect', x, y: y + height, width: full, height: tall, fill: GROUND })
      rules.push({ type: 'rect', x, y: y + height, width: full, height: 1, fill: BORDER })
      let left = x + 1 + TABLE.padX
      for (const [column, one] of flowed.entries()) {
        const top = y + height + 1 + TABLE.padY + ((lines - Math.max(one.length, 1)) * line) / 2
        one.forEach((each, i) => this.line(each, row[column]!, left, top + letters + line * i, wide[column]! - pad))
        left += wide[column]!
      }
      // A table stands on the ground of its first row, not on its letters: what is in its cells is in their middle.
      first ??= 1 + TABLE.padY + lines * line
      height += tall
    }
    rules.push({ type: 'rect', x, y: y + height, width: full, height: 1, fill: BORDER })
    let at = x
    for (const one of [0, ...wide]) {
      at += one
      rules.push({ type: 'rect', x: at, y, width: 1, height: height + 1, fill: BORDER })
    }
    this.items.push(...rules)
    return { height: height + 1, ...(first !== undefined && { first }) }
  }
}

const sum = (all: readonly number[]) => all.reduce((one, other) => one + other, 0)
/** How wide a line is with each of its runs made up to the browsers' units, 1/64 px. */
function inUnits({ parts, width }: Line, runs: readonly Piece[]): number {
  const from = parts.map((part) => part.x - (part.starts ? (runs[part.run]!.pad ?? 0) : 0))
  return sum(from.map((one, at) => upLength((from[at + 1] ?? width) - one)))
}

/** An item so much lower. */
function moved(item: DisplayItem, down: number): DisplayItem {
  switch (item.type) {
    case 'rect':
    case 'text':
      return { ...item, y: item.y + down }
    case 'circle':
      return { ...item, cy: item.cy + down }
    case 'path':
      return { ...item, at: { x: item.at!.x, y: item.at!.y + down } }
    case 'group':
      return { ...item, clip: { ...item.clip!, y: item.clip!.y + down }, items: item.items.map((one) => moved(one, down)) }
    default:
      return item
  }
}

/** The size of a block's font, which its room over it is in. */
const sizeOf = (block: TextBlock, style: Style) => (block.type === 'heading' ? (HEADING.sizes[block.level - 1] ?? style.size) : block.type === 'table' ? TABLE.size : style.size)

/** A card's text as wide as it may be, from 0, 0. */
export function laidText(text: string, width: number, look: TextLook, measure: Measure): LaidText {
  const layout = new Layout(measure, look.rulesOut ? look.pad!.x : 0)
  const { height } = layout.blocks(textBlocks(text), 0, 0, width, { family: look.family, size: look.size, weight: 400, italic: false, align: look.align, colour: MUTED }, { apart: true })
  return { items: layout.items, height, wide: layout.wide, pictures: layout.pictures }
}

/** Where an item starts, from the top. */
function topOf(item: DisplayItem): number {
  switch (item.type) {
    case 'text':
      return item.y - item.font.size
    case 'rect':
      return item.y
    case 'circle':
      return item.cy - item.r
    case 'path':
      return item.at!.y
    default:
      return item.type === 'group' ? item.clip!.y : 0
  }
}

/** A card's text to be put on it: how tall it is with the room around it, and drawn. */
export interface CardText {
  height: number
  /** The text with its room at x, y; of more than `room` it shows only that, cut off as the canvas does, and says the rest. */
  at: (x: number, y: number, room: number) => DisplayItem
}

/** A text laid out, as it shows on a card in a room so wide, `pad` around it. */
export function shownText(laid: LaidText, said: string, width: number, pad = { x: 0, y: 0 }): CardText {
  const height = laid.height + 2 * pad.y
  return {
    height,
    at: (x, y, room) => {
      const shown = Math.max(0, Math.min(room, height))
      const isCut = shown < height || laid.wide
      const bottom = shown - pad.y
      return {
        type: 'group',
        part: 'text',
        at: { x: x + pad.x, y: y + pad.y },
        ...(isCut && { clip: { x: -pad.x, y: -pad.y, width, height: shown }, full: said }),
        ...(laid.pictures && { unported: 'pictures' as const }),
        items: isCut ? laid.items.filter((item) => topOf(item) < bottom) : laid.items,
      }
    },
  }
}

/** A card's Markdown in a room so wide. */
export function cardText(text: string, width: number, look: TextLook, measure: Measure): CardText {
  return shownText(laidText(text, width - 2 * (look.pad?.x ?? 0), look, measure), plainLines(text).join('\n'), width, look.pad)
}
