import type { ElementKind } from '@drillgram/model'
import type { SaidLine } from '../lib/markdown'
import type { Colour } from '../export/palette'
import type { DisplayItem, Measure, Paint, Part, RunLink } from './display'
import { MONO, SANS } from './text'
import type { Cut } from './text'

// What the painters of a scene share (drawing.ts, liveSigns.ts, picture.ts): what a picture is
// drawn with, the canvas's fonts, and the items most of them are made of.

export interface DrawingOptions {
  /** The width of a text in a CSS font, in pixels. */
  measure: Measure
  /** The icons the picture may draw, by name: those its reader has pictures of. */
  icons?: ReadonlySet<string>
  /**
   * For a live canvas (picture.ts) instead of the export: with the signs only the canvas has, the
   * coloured kind, where a card opens, where it was gathered from, a table's icons, text and type
   * (liveSigns.ts), and a note's text as the canvas sets it.
   */
  live?: LiveOptions
}

/** What only a live picture is drawn with. */
export interface LiveOptions {
  /** The title of an icon by its name, as the icon library has it. */
  iconTitle: (name: string) => string
}

/** The options as the painters below take them. */
export type Drawing = Required<Omit<DrawingOptions, 'live'>> & Pick<DrawingOptions, 'live'>

/** The fonts of the canvas, as CSS `font` values for measuring. */
export const FONT = {
  title: `600 16px ${SANS}`,
  name: `600 15px ${SANS}`,
  description: `400 11px ${SANS}`,
  type: `400 10px ${MONO}`,
  member: `400 10.5px ${MONO}`,
  keywords: `400 10.5px ${SANS}`,
  feature: `400 11px ${SANS}`,
  end: `400 11px ${SANS}`,
  badge: `600 10px ${MONO}`,
  inside: `400 10px ${SANS}`,
  constraint: `400 11px ${MONO}`,
  label: `500 12px ${SANS}`,
  boundaryName: `600 14px ${SANS}`,
  groupName: `600 12px ${SANS}`,
  groupType: `400 10px ${SANS}`,
  small: `400 12px ${SANS}`,
  keyHeading: `500 12px ${SANS}`,
  meaning: `400 11px ${SANS}`,
}

/** A number to hundredths, as a path says it. */
export const n = (value: number) => String(Math.round(value * 100) / 100)

export const token = (name: Colour): Paint => ({ token: name })
export const MUTED = token('muted-foreground')

interface Text {
  x: number
  y: number
  text: string
  /** The CSS font it was measured in. */
  font: string
  size: number
  weight: number
  fill: Paint
  anchor?: 'start' | 'middle' | 'end'
  family?: 'sans' | 'mono'
  italic?: boolean
  underline?: boolean
  part?: Part
  /** All it says, where the line is cut short. */
  full?: string
  links?: readonly RunLink[]
  data?: Record<string, string>
  extra?: Omit<Extract<DisplayItem, { type: 'text' }>, 'type' | 'x' | 'y' | 'text' | 'font' | 'anchor' | 'middle' | 'italic' | 'underline' | 'data' | 'part' | 'full' | 'links'>
}

/** One line of text, its middle at `y`. */
export function text({ x, y, text, size, weight, fill, anchor = 'middle', family = 'sans', italic, underline, part, full, links, data, extra }: Text): DisplayItem {
  return {
    type: 'text',
    x,
    y,
    text,
    font: { family, size, weight },
    fill,
    anchor,
    middle: true,
    ...(italic && { italic: true }),
    ...(underline && { underline: true }),
    ...(data && { data }),
    ...(part && { part }),
    ...(full !== undefined && { full }),
    ...(links && links.length > 0 && { links }),
    ...extra,
  }
}

/** A line of Markdown's text as `text` takes it, its links where they stand in the line. */
export function linked(line: SaidLine & Cut, font: string, measure: Measure): Cut & { links: RunLink[] } {
  const links = line.links.map(({ href, from, to }): RunLink => {
    const x = measure(line.text.slice(0, from), font)
    return { href, from, to, x, width: measure(line.text.slice(0, to), font) - x }
  })
  return { text: line.text, ...(line.full !== undefined && { full: line.full }), links }
}

/** A kind's icon, `size` px wide, its top-left corner at x, y. */
export function kindIcon(kind: ElementKind, x: number, y: number, size: number, colour: Paint): DisplayItem {
  return { type: 'shape', name: `kind:${kind}`, at: { x, y }, scale: size / 24, fill: 'none', stroke: colour, strokeWidth: 2, cap: 'round', join: 'round' }
}

export const group = (items: DisplayItem[], more: Omit<Extract<DisplayItem, { type: 'group' }>, 'type' | 'items'> = {}): DisplayItem => ({ type: 'group', ...more, items })
