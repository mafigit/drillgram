import type { FillColour, LineColour } from '@drillgram/model'
import type { Colour } from '../export/palette'

// The display list (#113, stage 1 of #105): how a scene is drawn, as data, for every client to
// draw: the export and the web as SVG (`svgOf` in export/svg.ts), the iPad with Core Graphics.
// Nothing in it is SVG's own: a few kinds of item with their fill and stroke, text already laid
// out (each run one line at its place in its font, broken and cut by the measure passed in),
// colours by name, pictures by name. The core in Rust will give the same (stage 2.4).

/**
 * A colour: of the theme by its token (`export/palette.ts` says each in the light theme), a
 * line's or a card's colour by its name, or one a workspace or a library gives as it is (a group
 * style's own colour). `none`: not painted.
 */
export type Paint = { token: Colour } | { line: LineColour } | { fill: FillColour } | { colour: string } | 'none'

/** How an item is painted. A group's look holds for what is in it, unless an item says its own. */
export interface Look {
  fill?: Paint
  fillOpacity?: number
  stroke?: Paint
  strokeOpacity?: number
  strokeWidth?: number
  /** Dashes and gaps, in pixels: "6 4". */
  dash?: string
  cap?: 'round'
  join?: 'round'
  /** Of the item and all it holds. */
  opacity?: number
}

/** What an item is, for a reader to find it by (the journeys, a test, accessibility): `{ 'uml-card': 'Order' }`. */
export interface Named {
  data?: Readonly<Record<string, string>>
}

export interface Point {
  x: number
  y: number
}

/** A font: the diagram's (sans) or the monospaced one, its size in pixels, its weight. Unsaid, the reader's own. */
export interface Font {
  family?: 'sans' | 'mono'
  size: number
  weight?: number
}

/** An arrowhead at the end of a path, in its stroke's units: Vue Flow's closed one, or two strokes. */
export interface Arrowhead {
  head: 'closed' | 'open'
  paint: Paint
}

export type DisplayItem = (
  | { type: 'rect'; x: number; y: number; width: number; height: number; /** Its corners' radius. */ r?: number }
  | { type: 'circle'; cx: number; cy: number; r: number }
  | { type: 'line'; x1: number; y1: number; x2: number; y2: number }
  /** A path in SVG's path syntax, moved by `at`; an arrowhead at its end. */
  | { type: 'path'; d: string; at?: Point; end?: Arrowhead }
  | {
      type: 'text'
      x: number
      y: number
      text: string
      font: Font
      /** Which point of the run `x` is. Unsaid, its start. */
      anchor?: 'start' | 'middle' | 'end'
      /** `y` is the middle of the line, not its baseline. */
      middle?: true
      italic?: true
      underline?: true
      letterSpacing?: number
      /** Its spaces as they are, a run of them kept (a constraint's indents). */
      keepSpaces?: true
      /** The stroke under the fill: a halo of the stroke's paint around the letters. */
      strokeUnder?: true
    }
  /** An icon of the workspace or a library, by name, fitted into its box. */
  | { type: 'image'; icon: string; x: number; y: number; width: number; height: number }
  /** A picture of our library by name (`kind:person`, Lucide's), on a 24 px grid, its top left at `at`, scaled. */
  | { type: 'shape'; name: string; at: Point; scale: number }
  /** Items together: moved by `at`, scaled, painted alike, with a tooltip. */
  | { type: 'group'; at?: Point; scale?: number; title?: string; items: readonly DisplayItem[] }
) &
  Look &
  Named

/** A picture: its size, title, who its custom icons are by, the arrowheads its lines may end in, its items from back to front. */
export interface DisplayList {
  width: number
  height: number
  title: string
  /** One line each: whose a custom icon of the picture is, under what licence (#104). */
  credits: readonly string[]
  arrowheads: readonly Arrowhead[]
  items: readonly DisplayItem[]
}

/** The width of a text in a CSS font, in pixels: the platform's. */
export type Measure = (text: string, font: string) => number
