import type { ElementKind } from '@drillgram/model'
import { colourIn, elementOf, markerOf, svgNumber } from './itemElement'
import type { Pen, SvgElement } from './itemElement'
import type { Theme } from './palette'
import { displayListOf } from '../scene/drawing'
import type { Arrowhead, DisplayItem, DisplayList, Measure } from '../scene/display'
import { MONO, SANS, truncate, wrap } from '../scene/text'

// The diagram as an SVG file of its own (#113): one reader of the display list (scene/drawing.ts),
// which says how a view is drawn; this writes it as SVG, in the light theme unless asked for the dark
// one, so that any program can open it (no HTML inside, no links to the app).

import type { Scene } from '../scene/scene'
export type { Scene, SceneCard, SceneConnector, SceneGroup } from '../scene/scene'
export { LIFELINE_DASHES } from '../scene/drawing'
export { LIFELINE_KEY, REPLY_KEY, STEP_KEY } from './key'
export { MONO, SANS, truncate, wrap }

export interface SvgOptions {
  /** The width of a text in a CSS font, in pixels. */
  measure: Measure
  /** The faces of the page's fonts its texts use (fonts.ts `facesUsed`), each a `data:` URL of its woff2 file, to put inside the drawing. */
  fonts?: readonly EmbeddedFace[]
  /** The pictures of the icons, as `data:` URLs, by name. An icon without one is left out. */
  icons?: ReadonlyMap<string, string>
  /** The theme it is drawn in: the light one without. */
  theme?: Theme
}

/** A face of a font the drawing carries: its family's name, its weight, its `unicode-range` and its file. */
export interface EmbeddedFace {
  name: string
  weight: number
  range: string
  url: string
}

/** Text made safe for XML. */
export function escapeXml(text: string): string {
  return text.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&apos;' })[c]!)
}

/** The id of an arrowhead's marker: `arrow` the plain line's, `arrow-to-frame` the open one, `arrow-blue` one of a colour. */
function markerId(end: Arrowhead): string {
  if (end.head === 'open') return 'arrow-to-frame'
  if (end.paint !== 'none' && 'line' in end.paint) return `arrow-${end.paint.line}`
  return 'arrow'
}

/** The export's pen: the colours of a theme, and the pictures of the icons inside the file. */
const penOf = (icons?: ReadonlyMap<string, string>, theme: Theme = 'light'): Pen => ({ colour: (paint) => colourIn(theme, paint), marker: markerId, icon: (name) => icons?.get(name) ?? '' })

/** The elements that close themselves: they hold nothing. */
const EMPTY = new Set(['rect', 'circle', 'line', 'path', 'image', 'polyline'])

/** An element and what it holds as text. */
function written({ tag, attributes, title, text, markup, children }: SvgElement): string {
  const open = `<${tag}${attributes.map(([name, value]) => ` ${name}="${escapeXml(value)}"`).join('')}`
  if (EMPTY.has(tag)) return `${open}/>`
  return `${open}>${title !== undefined ? `<title>${escapeXml(title)}</title>` : ''}${text !== undefined ? escapeXml(text) : ''}${markup ?? ''}${children?.map(written).join('') ?? ''}</${tag}>`
}

/** One item of a display list, and what it holds, as SVG. */
function itemSvg(item: DisplayItem, icons: ReadonlyMap<string, string> | undefined, theme?: Theme): string {
  const element = elementOf(item, penOf(icons, theme))
  return element ? written(element) : ''
}

const marker = (end: Arrowhead, theme?: Theme, id?: string) => written(markerOf(end, penOf(undefined, theme), id))

/**
 * A display list as a standalone SVG document. Its letters are as wide as they were measured: Chromium on
 * Linux else fits each to whole pixels.
 */
export function svgOf(list: DisplayList, options: Pick<SvgOptions, 'fonts' | 'icons' | 'theme'>): string {
  const faces = (options.fonts ?? []).map(
    (face) => `@font-face{font-family:'${face.name}';font-style:normal;font-weight:${face.weight};src:url(${face.url}) format('woff2');unicode-range:${face.range}}`,
  )
  const font = faces.length > 0 ? `<style>${faces.join('')}</style>` : ''
  return [
    `<svg xmlns="http://www.w3.org/2000/svg" width="${list.width}" height="${list.height}" viewBox="0 0 ${list.width} ${list.height}" role="img" text-rendering="geometricPrecision">`,
    `<title>${escapeXml(list.title)}</title>`,
    list.credits.length > 0 ? `<metadata>${list.credits.map(escapeXml).join('\n')}</metadata>` : '',
    `<defs>${font}${list.arrowheads.map((end) => marker(end, options.theme)).join('')}</defs>`,
    ...list.items.map((item) => itemSvg(item, options.icons, options.theme)),
    '</svg>',
  ].join('\n')
}

/** The diagram as a standalone SVG document. Its width and height are whole pixels. */
export function diagramSvg(scene: Scene, options: SvgOptions): string {
  return svgOf(displayListOf(scene, { measure: options.measure, icons: new Set(options.icons?.keys() ?? []) }), options)
}

// For the other pictures of the model (graphSvg.ts, J98): the same text, icons and arrows, in colours given as they are.

interface Text {
  x: number
  y: number
  text: string
  font: string
  size: number
  weight: number
  fill: string
  anchor?: 'start' | 'middle' | 'end'
}

/** One line of text, its middle at `y`. */
function text({ x, y, text, size, weight, fill, anchor = 'middle' }: Text): string {
  return itemSvg({ type: 'text', x, y, text, font: { family: 'sans', size, weight }, fill: { colour: fill }, anchor, middle: true }, undefined)
}

/** A kind's icon, `size` px wide, its top-left corner at x, y. */
function kindIcon(kind: ElementKind, x: number, y: number, size: number, colour: string): string {
  return itemSvg({ type: 'shape', name: `kind:${kind}`, at: { x, y }, scale: size / 24, fill: 'none', stroke: { colour }, strokeWidth: 2, cap: 'round', join: 'round' }, undefined)
}

/** The closed arrow as a marker of this id. */
function arrow(id: string, colour: string): string {
  return marker({ head: 'closed', paint: { colour } }, undefined, id)
}

export { text as svgText, kindIcon, svgNumber, arrow as svgArrow }
