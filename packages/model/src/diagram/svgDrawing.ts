// A box kept as drawn (J181): what an import has no shape of ours for (figures a drawing groups as
// one, a free drawing, an image, a line that joins no two shapes) comes in with its figures, and
// its card shows them as SVG, marked, until it is converted to a shape of ours ("Change kind…",
// which drops them). The figures are data, never markup: the card draws each with an element of
// its own, and each is checked for its form here, so nothing a drawing says can run in the page or
// reach out of it (no script, no address but an image's own `data:` one, no CSS in a colour).

/** The figures of a box kept as drawn, in its own pixels: from its top left corner, `width` by `height`. */
export interface SvgDrawing {
  width: number
  height: number
  /** Drawn in order, the first under the rest. */
  parts: SvgPart[]
}

export type SvgPart = SvgPath | SvgEllipse | SvgText | SvgImage

/** How a path or an ellipse is drawn: its line and its ground, none where not said. */
export interface SvgPaint {
  /** A colour (`#rgb`, `#rrggbb`, `#rrggbbaa`, a colour's name) or `currentColor`, the theme's text. */
  stroke?: string
  strokeWidth?: number
  fill?: string
  dash?: 'dashed' | 'dotted'
  /** 0 to 1; whole without. */
  opacity?: number
}

export interface SvgPath extends SvgPaint {
  type: 'path'
  /** Moves, lines, curves and arcs, as SVG's `d` writes them: letters and numbers only. */
  d: string
}

export interface SvgEllipse extends SvgPaint {
  type: 'ellipse'
  cx: number
  cy: number
  rx: number
  ry: number
}

export interface SvgText {
  type: 'text'
  /** The top left corner of the text, its first line's top. */
  x: number
  y: number
  /** Its lines, by `\n`. */
  text: string
  /** Its font size in pixels; a line is 1.25 of it. */
  size: number
  /** How wide it is as drawn, which `align` lines its lines up in; none: as wide as it is. */
  width?: number
  align?: 'left' | 'center' | 'right'
  colour?: string
  opacity?: number
}

export interface SvgImage {
  type: 'image'
  x: number
  y: number
  width: number
  height: number
  /** The image itself, as a `data:` address of a PNG, JPEG, GIF, WebP or SVG file: no other place is ever asked. */
  href: string
  opacity?: number
}

/** The colour of the theme's text: what a drawing draws black. */
export const SVG_TEXT_COLOUR = 'currentColor'

const COLOUR = /^(?:#[0-9a-fA-F]{3,4}|#[0-9a-fA-F]{6}|#[0-9a-fA-F]{8}|[a-zA-Z]{3,20})$/
const PATH_DATA = /^[MmLlHhVvCcSsQqTtAaZz0-9eE.,+\-\s]*$/
const IMAGE = /^data:image\/(?:png|jpeg|gif|webp|svg\+xml);base64,[A-Za-z0-9+/]*={0,2}$/
/** How much a drawing may hold: a figure, a path, a text, an image, the parts of one box. */
const MOST_PARTS = 20_000
const LONGEST_PATH = 1_000_000
const LONGEST_TEXT = 100_000
const LARGEST_IMAGE = 8_000_000

/** Whether a colour of a drawing is one, and only that. */
export function isSvgColour(value: unknown): value is string {
  return typeof value === 'string' && COLOUR.test(value)
}

const isNumber = (value: unknown): value is number => typeof value === 'number' && Number.isFinite(value)
const isSize = (value: unknown): value is number => isNumber(value) && value >= 0

function paintProblem(part: Record<string, unknown>): string | undefined {
  for (const key of ['stroke', 'fill'] as const) if (part[key] !== undefined && !isSvgColour(part[key])) return `its ${key} is no colour`
  if (part.strokeWidth !== undefined && !isSize(part.strokeWidth)) return 'its line has no width'
  if (part.dash !== undefined && part.dash !== 'dashed' && part.dash !== 'dotted') return 'its dashes are neither dashed nor dotted'
  return opacityProblem(part)
}

function opacityProblem(part: Record<string, unknown>): string | undefined {
  return part.opacity !== undefined && !(isNumber(part.opacity) && part.opacity >= 0 && part.opacity <= 1) ? 'its opacity is not from 0 to 1' : undefined
}

function partProblem(value: unknown): string | undefined {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) return 'a part is no figure'
  const part = value as Record<string, unknown>
  switch (part.type) {
    case 'path':
      if (typeof part.d !== 'string' || part.d.length > LONGEST_PATH || !PATH_DATA.test(part.d)) return 'a path is not drawn of moves, lines and curves alone'
      return paintProblem(part)
    case 'ellipse':
      if (![part.cx, part.cy].every(isNumber) || ![part.rx, part.ry].every(isSize)) return 'an ellipse has no centre or radii'
      return paintProblem(part)
    case 'text':
      if (typeof part.text !== 'string' || part.text.length > LONGEST_TEXT) return 'a text says nothing'
      if (![part.x, part.y].every(isNumber) || !(isNumber(part.size) && part.size > 0)) return 'a text has no place or size'
      if (part.width !== undefined && !isSize(part.width)) return 'a text has no width'
      if (part.align !== undefined && !['left', 'center', 'right'].includes(part.align as string)) return 'a text is lined up neither left, in the centre nor right'
      if (part.colour !== undefined && !isSvgColour(part.colour)) return 'a text\'s colour is no colour'
      return opacityProblem(part)
    case 'image':
      if (![part.x, part.y].every(isNumber) || ![part.width, part.height].every(isSize)) return 'an image has no place or size'
      if (typeof part.href !== 'string' || part.href.length > LARGEST_IMAGE || !IMAGE.test(part.href)) return 'an image is not one of its own (a data: address of a PNG, JPEG, GIF, WebP or SVG)'
      return opacityProblem(part)
    default:
      return `a part is of no kind drawn: ${JSON.stringify(part.type)}`
  }
}

/** What is wrong with a drawing kept on a box, in words; nothing when it is one. */
export function svgDrawingProblem(value: unknown): string | undefined {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) return 'its drawing is none'
  const drawing = value as Record<string, unknown>
  if (!isSize(drawing.width) || !isSize(drawing.height)) return 'its drawing has no size'
  if (!Array.isArray(drawing.parts) || drawing.parts.length > MOST_PARTS) return 'its drawing has no figures'
  for (const part of drawing.parts) {
    const problem = partProblem(part)
    if (problem !== undefined) return `its drawing: ${problem}`
  }
  return undefined
}

/** What a report of an import says of the boxes it kept as drawn: nothing for none. */
export function keptAsDrawnText(drawn: number): string {
  if (drawn === 0) return ''
  return drawn === 1
    ? '1 box is kept as drawn, marked red until it is converted to a Drillgram shape. '
    : `${drawn} boxes are kept as drawn, marked red until they are converted to Drillgram shapes. `
}
