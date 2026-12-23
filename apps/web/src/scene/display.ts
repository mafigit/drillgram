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
  /** Which part of its piece it is (picture.ts). Only a live picture says it. */
  part?: Part
}

/**
 * Which part of the thing it belongs to an item of a live picture is (picture.ts), for what a
 * press, a pointer or a reader of the page finds there. Unsaid: its body, the outline of a card, the
 * course of a line, the frame of a group.
 */
export type Part =
  /** A name: a card's, a frame's, a group's. */
  | 'title'
  /** The keywords over a name: «interface». */
  | 'keywords'
  /** What it is: a card's last line, a frame's tag, a group's kind. */
  | 'type'
  /** What it says: a card's text, a constraint's. */
  | 'text'
  | 'icon'
  /** A deployment node's instance count. */
  | 'instances'
  /** What runs inside a deployment node. */
  | 'inside'
  /** A compartment of a classifier, a table's columns, an inline interaction's messages. */
  | 'compartment'
  /** The figure of a person or an actor. */
  | 'figure'
  /** The lollipops and sockets of a card's interfaces. */
  | 'interfaces'
  /** The badge of a perspective. */
  | 'badge'
  /** The pin of a sticky note stuck on a card. */
  | 'pin'
  /** What the case drawn in the card is about: the name on its frame. */
  | 'subject'
  /** Where it opens: the magnifier, the square in a square of what has parts. */
  | 'open'
  /** The sign of its kind, in the kind's colour. */
  | 'kind'
  /** Where it was gathered from: "from Payments team". */
  | 'origin'
  /** The ends of a line: their marks, multiplicities and roles. */
  | 'source'
  | 'target'
  /** What a line carries: a small arrow each. */
  | 'flow'
  /** The ball and socket of an assembly. */
  | 'joint'
  /** What a line or a message says. */
  | 'label'
  /** A fragment's operator, and the guard of an operand. */
  | 'operator'
  | 'guard'
  /** A state's level on a timeline, a value on it. */
  | 'level'
  | 'value'

/** A link in a run of text: its characters (as JavaScript counts them), and where they stand from the run's left end. */
export interface RunLink {
  href: string
  from: number
  to: number
  x: number
  width: number
}

export interface Point {
  x: number
  y: number
}

export interface Room {
  x: number
  y: number
  width: number
  height: number
}

/** A font: the diagram's (sans) or the monospaced one, its size in pixels, its weight. Unsaid, the reader's own. */
export interface Font {
  family?: 'sans' | 'mono'
  size: number
  weight?: number
}

/** What an icon stands on in a dark theme, white, as many are drawn for a light page: the room it keeps around it, its corners. */
export interface Tile {
  pad: number
  r: number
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
      /** Crossed out. */
      struck?: true
      letterSpacing?: number
      /** Its spaces as they are, a run of them kept (a constraint's indents). */
      keepSpaces?: true
      /** The stroke under the fill: a halo of the stroke's paint around the letters. */
      strokeUnder?: true
      /** How wide the run is as measured. Only a live picture says it, as what follows. */
      width?: number
      /** What it says in full, where the run is cut short. */
      full?: string
      /** The links of its Markdown. */
      links?: readonly RunLink[]
    }
  /**
   * An icon of the workspace or a library, by name, fitted into its box; in a live picture with its
   * title, and in a dark theme on a white tile as large as its box, `pad` px of it around it. Or, only there, a picture a card kept as drawn (J181) holds, at its `data:` address,
   * filling its box.
   */
  | { type: 'image'; icon: string; href?: string; title?: string; tile?: Tile; x: number; y: number; width: number; height: number }
  /** A picture of our library by name (`kind:person`, Lucide's), on a 24 px grid, its top left at `at`, scaled. */
  | { type: 'shape'; name: string; at: Point; scale: number }
  /**
   * Items together: moved by `at`, scaled, painted alike, with a tooltip. Only in a live picture:
   * what is in `clip` of them alone is seen, a room in their own coordinates, `full` what a text
   * says that is cut off so, and `unported` what of it is not drawn: a text's pictures.
   */
  | { type: 'group'; at?: Point; scale?: number; title?: string; clip?: Room; full?: string; unported?: 'pictures'; items: readonly DisplayItem[] }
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
