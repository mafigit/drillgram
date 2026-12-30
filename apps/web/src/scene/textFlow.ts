import type { Measure } from './display'
import { mayBreak } from './lineBreaks'

// Lines as the browsers break the text of a card (`white-space: normal`, `overflow-wrap: anywhere`),
// in runs of their own fonts: a paragraph of Markdown with bold, slanted and code in it, a name. Not where
// text.ts breaks a line of one font for the export: at the blanks CSS collapses, and between
// characters where the browsers do (lineBreaks.ts); a piece too long for a line is broken between
// its clusters. The core has the same (packages/core src/text/flow.rs), for a card's height too.
//
// A line is as wide as its runs, each shaped apart where its font changes (a browser shapes the
// text of one font across the elements it is in), its blanks collapsed to one space in the font of
// the first, a blank at its end hanging; inline code has its padding where it starts and ends.

/** A run of a paragraph in one style. */
export interface Run {
  text: string
  /** The CSS font it is measured in: what is of one is shaped together. */
  font: string
  /** Room before and after it, where it starts and where it ends: inline code's padding. */
  pad?: number
  /** Something as wide in the line instead of a text, a task's box. */
  atom?: number
}

/** What a line has of a run, without the blanks at its ends. */
export interface Part {
  /** The run, by its place. */
  run: number
  text: string
  /** From the line's left end. */
  x: number
  width: number
  /** Whether the run starts here, and ends here: where it has its padding. */
  starts: boolean
  ends: boolean
}

export interface Line {
  parts: Part[]
  width: number
}

/** The sign for an atom in the text. */
const ATOM = '\ufffc'
const SOFT_HYPHEN = '\u00ad'
/** What a browser shows at the end of a line broken at a soft hyphen. */
const HYPHEN = '-'

const graphemes = new Intl.Segmenter(undefined, { granularity: 'grapheme' })

/** Whether a text is blanks CSS collapses and breaks a line at. */
const collapses = (text: string) => /^[ \t\n]+$/.test(text)

/** A length in the browsers' layout units, 1/64 px, cut down. */
export const cutLength = (length: number) => Math.floor(length * 64) / 64

/** The same, made up to the next: how wide the text of one font is in a line. */
export const upLength = (length: number) => Math.ceil(length * 64) / 64

/** Whether a line fits in a room: up to one unit of the browsers' layout over it. */
export const fits = (width: number, room: number) => width <= room + 1 / 64

/** A piece of a text between the places a line may break: where the first blank before it is, where it starts and ends. */
interface Piece {
  blank?: number
  start: number
  end: number
}

/** A text's pieces between the places a line may break. */
function piecesOf(text: string): Piece[] {
  const pieces: Piece[] = []
  let start: number | undefined
  let blank: number | undefined
  const clusters = Array.from(graphemes.segment(text))
  const near = (at: number) => clusters[at]?.segment ?? ''
  const close = (end: number) => {
    if (start === undefined) return
    pieces.push({ ...(blank !== undefined && { blank }), start, end })
    start = undefined
    blank = undefined
  }
  for (const [at, { segment, index }] of clusters.entries()) {
    if (collapses(segment)) {
      close(index)
      blank ??= index
    } else {
      if (start !== undefined && mayBreak(near(at - 2), near(at - 1), segment, near(at + 1))) close(index)
      start ??= index
    }
  }
  close(text.length)
  return pieces
}

/** A paragraph's runs as one text, and what is of which. */
class Joined {
  readonly text: string
  private readonly from: number[] = []

  constructor(
    private readonly runs: readonly Run[],
    private readonly measure: Measure,
  ) {
    let text = ''
    for (const run of runs) {
      this.from.push(text.length)
      text += run.atom === undefined ? run.text : ATOM
    }
    this.from.push(text.length)
    this.text = text
  }

  /** A line of ranges of the text: its parts where they stand. */
  line(ranges: readonly (readonly [number, number])[]): Line {
    const parts: Part[] = []
    const first = ranges[0]![0]
    const last = ranges.at(-1)![1]
    let width = 0
    // The text of one font being gathered, and how wide what stands before it is.
    let said = ''
    let font: string | undefined
    const wide = (text: string) => (text === '' ? 0 : this.measure(text, font!))
    const close = () => {
      width += upLength(wide(said))
      said = ''
      font = undefined
    }
    for (const [run, { text: _, font: its, pad = 0, atom }] of this.runs.entries()) {
      const [from, to] = [this.from[run]!, this.from[run + 1]!]
      const inside = ranges.flatMap(([start, end]) => (start < to && from < end ? [this.text.slice(Math.max(start, from), Math.min(end, to))] : []))
      if (inside.length === 0) continue
      // The blanks a text ends in hang after its end.
      const [starts, ends] = [from >= first, last >= to || (to === this.text.length && collapses(this.text.slice(last)))]
      if (atom !== undefined) {
        close()
        parts.push({ run, text: '', x: width, width: atom, starts, ends })
        width += atom
        continue
      }
      if (font !== its || pad > 0) close()
      font = its
      if (starts) width += pad
      const text = inside.join('').replace(/[ \t\n]/g, ' ')
      const shown = text.replace(/ +$/, '')
      const lead = text.length - text.replace(/^ +/, '').length
      const x = wide(said + text.slice(0, lead))
      if (shown !== '') parts.push({ run, text: shown.slice(lead), x: width + x, width: wide(said + shown) - x, starts, ends })
      said += text
      if (pad > 0) close()
      if (ends) width += pad
    }
    close()
    // A soft hyphen shows where a line ends in one.
    const end = parts.at(-1)
    if (end && last < this.text.length && this.text[last - 1] === SOFT_HYPHEN) {
      const hyphen = this.measure(HYPHEN, this.runs[end.run]!.font)
      end.text += HYPHEN
      end.width += hyphen
      width += hyphen
    }
    return { parts, width }
  }
}

/**
 * A paragraph's runs in lines of at most a width, one at least; one of no room at all has a cluster
 * a line. Without `anywhere` a piece too long for a line stays whole, as a card's name has it.
 */
export function flow(runs: readonly Run[], width: number, measure: Measure, { anywhere = true } = {}): Line[] {
  const joined = new Joined(runs, measure)
  // Of a line without an end all pieces are at once: tried one after the other each is measured with all before it.
  if (width === Infinity) {
    const whole = piecesOf(joined.text).flatMap(({ blank, start, end }, at) => [...(at > 0 && blank !== undefined ? [[blank, blank + 1] as const] : []), [start, end] as const])
    return whole.length > 0 ? [joined.line(whole)] : []
  }
  const lines: Line[] = []
  let ranges: (readonly [number, number])[] = []
  let line: Line | undefined
  const take = (next: (readonly [number, number])[]) => {
    ranges = next
    line = joined.line(ranges)
  }
  for (const { blank, start, end } of piecesOf(joined.text)) {
    const tried: Line = joined.line([...ranges, ...(ranges.length > 0 && blank !== undefined ? [[blank, blank + 1] as const] : []), [start, end]])
    if (line && !fits(tried.width, width)) {
      lines.push(line)
      take([[start, end]])
    } else {
      if (ranges.length > 0 && blank !== undefined) ranges = [...ranges, [blank, blank + 1]]
      ranges = [...ranges, [start, end]]
      line = tried
    }
    // A piece too wide alone: as many of its clusters as fit on each line, one at least.
    while (anywhere && ranges.length === 1 && !fits(line!.width, width)) {
      const [from] = ranges[0]!
      const ends = Array.from(graphemes.segment(joined.text.slice(from, end)), (part) => from + part.index + part.segment.length)
      if (ends.length <= 1) break
      let [fit, over] = [1, ends.length]
      while (over - fit > 1) {
        const middle = (fit + over) >> 1
        if (fits(joined.line([[from, ends[middle - 1]!]]).width, width)) fit = middle
        else over = middle
      }
      lines.push(joined.line([[from, ends[fit - 1]!]]))
      take([[ends[fit - 1]!, end]])
    }
  }
  if (line) lines.push(line)
  return lines
}

/** How many clusters are measured together to say how wide one of them is: a long text's, each with all before it, would be the square of its length. */
const TOGETHER = 64

/** The least width a paragraph may have (`min-content`): that of its widest cluster, as it stands beside the one after it, with a run's padding where it starts or ends. */
export function widestCluster(runs: readonly Run[], measure: Measure): number {
  let widest = 0
  for (const { run, text, width, starts, ends } of flow(runs, Infinity, measure).flatMap((line) => line.parts)) {
    const { font, pad = 0 } = runs[run]!
    if (text === '') {
      widest = Math.max(widest, width)
      continue
    }
    const clusters = Array.from(graphemes.segment(text)).filter(({ segment }) => !collapses(segment))
    // Where a cluster starts in the text from `start` on: how wide that is up to its end, without it alone.
    const from = ({ segment, index }: { segment: string; index: number }, start: number) => (index === start ? 0 : measure(text.slice(start, index + segment.length), font) - measure(segment, font))
    clusters.forEach((cluster, at) => {
      const { segment, index } = cluster
      const next = clusters[at + 1]
      const start = clusters[at - (at % TOGETHER)]!.index
      const wide = next?.index === index + segment.length ? from(next, start) - from(cluster, start) : measure(segment, font)
      widest = Math.max(widest, wide + (at === 0 && starts ? pad : 0) + (next === undefined && ends ? pad : 0))
    })
  }
  return widest
}
