import type { ElementKind } from '@drillgram/model'
import type { Colour } from '../export/palette'
import type { DisplayItem, Measure, Paint, Part, RunLink } from './display'
import type { Far } from './levels'
import { MONO, SANS, baseline } from './text'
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
  /** How wide an icon's picture is for its height; none said: a square. */
  iconRatio?: (name: string) => number | undefined
  /** A UML node drawn as a card (drawing.ts): its look says what it is, not a sign of its kind before its type. */
  kindless?: true
  /** Far out: how large what is read is drawn there (levels.ts, farCard.ts). */
  far?: Far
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
  /** The room it was cut to (`cut`): on the canvas what was cut starts at the left end of it. */
  room?: number
  /** On the canvas (`lineOf`): how tall the line of the page is that it stands in, `y` its middle. Its letters stand where a browser sets them in it, which is not its very middle. */
  line?: number
  data?: Record<string, string>
  extra?: Omit<Extract<DisplayItem, { type: 'text' }>, 'type' | 'x' | 'y' | 'text' | 'font' | 'anchor' | 'middle' | 'italic' | 'underline' | 'data' | 'part' | 'full'>
}

/** The height of a line of the page, for `text`: a live picture's letters stand as the page has them, the export's in the middle. */
export const lineOf = (options: Drawing, height: number): number | undefined => (options.live ? height : undefined)

/** One line of text, its middle at `y`; in a `line` of the page on its baseline. */
export function text({ x, y, text, size, weight, fill, anchor = 'middle', family = 'sans', italic, underline, part, full, room, line, data, extra }: Text): DisplayItem {
  const atEdge = line !== undefined && room !== undefined && anchor === 'middle'
  return {
    type: 'text',
    x: atEdge ? x - room / 2 : x,
    y: line === undefined ? y : y - line / 2 + baseline(size, line),
    text,
    font: { family, size, weight },
    fill,
    anchor: atEdge ? 'start' : anchor,
    ...(line === undefined && { middle: true as const }),
    ...(italic && { italic: true }),
    ...(underline && { underline: true }),
    ...(data && { data }),
    ...(part && { part }),
    ...(full !== undefined && { full }),
    ...extra,
  }
}

/** A kind's icon, `size` px wide, its top-left corner at x, y. */
export function kindIcon(kind: ElementKind, x: number, y: number, size: number, colour: Paint): DisplayItem {
  return { type: 'shape', name: `kind:${kind}`, at: { x, y }, scale: size / 24, fill: 'none', stroke: colour, strokeWidth: 2, cap: 'round', join: 'round' }
}

export const group = (items: DisplayItem[], more: Omit<Extract<DisplayItem, { type: 'group' }>, 'type' | 'items'> = {}): DisplayItem => ({ type: 'group', ...more, items })
