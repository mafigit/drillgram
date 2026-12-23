import { FILL_COLOUR_HEX, LINE_COLOUR_HEX } from '@drillgram/model'
import type { ElementKind } from '@drillgram/model'
import { COLOURS } from './palette'
import { displayListOf } from '../scene/drawing'
import type { Arrowhead, DisplayItem, DisplayList, Look, Measure, Paint } from '../scene/display'
import { MONO, SANS, truncate, wrap } from '../scene/text'

// The diagram as an SVG file of its own (#113): one reader of the display list (scene/drawing.ts),
// which says how a view is drawn; this writes it as SVG, in the light theme, so that any program
// can open it (no HTML inside, no links to the app).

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
}

/** A face of a font the drawing carries: its family's name, its weight, its `unicode-range` and its file. */
export interface EmbeddedFace {
  name: string
  weight: number
  range: string
  url: string
}

/** Lucide's icons (ISC licence) for the kinds, drawn on a 24 px grid. */
const KIND_SHAPES: Record<ElementKind, string> = {
  box: '<rect width="18" height="18" x="3" y="3" rx="2"/>',
  person: '<path d="M19 21v-2a4 4 0 0 0-4-4H9a4 4 0 0 0-4 4v2"/><circle cx="12" cy="7" r="4"/>',
  softwareSystem:
    '<path d="M21 8a2 2 0 0 0-1-1.73l-7-4a2 2 0 0 0-2 0l-7 4A2 2 0 0 0 3 8v8a2 2 0 0 0 1 1.73l7 4a2 2 0 0 0 2 0l7-4A2 2 0 0 0 21 16Z"/><path d="m3.3 7 8.7 5 8.7-5"/><path d="M12 22V12"/>',
  container: '<rect x="2" y="4" width="20" height="16" rx="2"/><path d="M10 4v4"/><path d="M2 8h20"/><path d="M6 4v4"/>',
  component:
    '<path d="M15.536 11.293a1 1 0 0 0 0 1.414l2.376 2.377a1 1 0 0 0 1.414 0l2.377-2.377a1 1 0 0 0 0-1.414l-2.377-2.377a1 1 0 0 0-1.414 0z"/><path d="M2.297 11.293a1 1 0 0 0 0 1.414l2.377 2.377a1 1 0 0 0 1.414 0l2.377-2.377a1 1 0 0 0 0-1.414L6.088 8.916a1 1 0 0 0-1.414 0z"/><path d="M8.916 17.912a1 1 0 0 0 0 1.415l2.377 2.376a1 1 0 0 0 1.414 0l2.377-2.376a1 1 0 0 0 0-1.415l-2.377-2.376a1 1 0 0 0-1.414 0z"/><path d="M8.916 4.674a1 1 0 0 0 0 1.414l2.377 2.376a1 1 0 0 0 1.414 0l2.377-2.376a1 1 0 0 0 0-1.414l-2.377-2.377a1 1 0 0 0-1.414 0z"/>',
  code: '<path d="M8 3H7a2 2 0 0 0-2 2v5a2 2 0 0 1-2 2 2 2 0 0 1 2 2v5c0 1.1.9 2 2 2h1"/><path d="M16 21h1a2 2 0 0 0 2-2v-5c0-1.1.9-2 2-2a2 2 0 0 1-2-2V5a2 2 0 0 0-2-2h-1"/>',
  infrastructureNode:
    '<rect x="16" y="16" width="6" height="6" rx="1"/><rect x="2" y="16" width="6" height="6" rx="1"/><rect x="9" y="2" width="6" height="6" rx="1"/><path d="M5 16v-3a1 1 0 0 1 1-1h12a1 1 0 0 1 1 1v3"/><path d="M12 12V8"/>',
  deploymentNode:
    '<rect width="20" height="8" x="2" y="2" rx="2" ry="2"/><rect width="20" height="8" x="2" y="14" rx="2" ry="2"/><line x1="6" x2="6.01" y1="6" y2="6"/><line x1="6" x2="6.01" y1="18" y2="18"/>',
}

/** Text made safe for XML. */
export function escapeXml(text: string): string {
  return text.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&apos;' })[c]!)
}

/** A number as short as SVG needs it. */
const n = (value: number) => String(Math.round(value * 100) / 100)

/** A colour of the display list in the light theme. */
function colourOf(paint: Paint): string {
  if (paint === 'none') return 'none'
  if ('token' in paint) return COLOURS[paint.token]
  if ('line' in paint) return LINE_COLOUR_HEX[paint.line]
  if ('fill' in paint) return FILL_COLOUR_HEX[paint.fill]
  return paint.colour
}

/** The id of an arrowhead's marker: `arrow` the plain line's, `arrow-to-frame` the open one, `arrow-blue` one of a colour. */
function markerId(end: Arrowhead): string {
  if (end.head === 'open') return 'arrow-to-frame'
  if (end.paint !== 'none' && 'line' in end.paint) return `arrow-${end.paint.line}`
  return 'arrow'
}

/** Vue Flow's closed arrow, or an open one of two strokes (a line to the frame, J40), in the units of the line's stroke. */
function marker(end: Arrowhead): string {
  const colour = colourOf(end.paint)
  const fill = end.head === 'closed' ? colour : 'none'
  const points = end.head === 'closed' ? '-5,-4 0,0 -5,4 -5,-4' : '-5,-4 0,0 -5,4'
  return `<marker id="${markerId(end)}" viewBox="-10 -10 20 20" markerWidth="16" markerHeight="16" markerUnits="strokeWidth" orient="auto-start-reverse" refX="0" refY="0"><polyline points="${points}" fill="${fill}" stroke="${colour}" stroke-width="1" stroke-linecap="round" stroke-linejoin="round"/></marker>`
}

/** An item's look as SVG's attributes. */
function lookOf(look: Look): string {
  return [
    look.fill !== undefined ? ` fill="${colourOf(look.fill)}"` : '',
    look.fillOpacity !== undefined ? ` fill-opacity="${n(look.fillOpacity)}"` : '',
    look.stroke !== undefined ? ` stroke="${colourOf(look.stroke)}"` : '',
    look.strokeOpacity !== undefined ? ` stroke-opacity="${n(look.strokeOpacity)}"` : '',
    look.strokeWidth !== undefined ? ` stroke-width="${n(look.strokeWidth)}"` : '',
    look.dash !== undefined ? ` stroke-dasharray="${look.dash}"` : '',
    look.cap !== undefined ? ` stroke-linecap="${look.cap}"` : '',
    look.join !== undefined ? ` stroke-linejoin="${look.join}"` : '',
    look.opacity !== undefined ? ` opacity="${n(look.opacity)}"` : '',
  ].join('')
}

/** What an item is, as `data-` attributes. */
const dataOf = (item: DisplayItem) => Object.entries(item.data ?? {}).map(([name, value]) => ` data-${name}="${escapeXml(value)}"`).join('')

const moved = (at: { x: number; y: number } | undefined, scale?: number) => (at || scale !== undefined ? ` transform="translate(${n(at?.x ?? 0)} ${n(at?.y ?? 0)})${scale !== undefined ? ` scale(${n(scale)})` : ''}"` : '')

/** One item of a display list, and what it holds, as SVG. */
function itemSvg(item: DisplayItem, icons: ReadonlyMap<string, string> | undefined): string {
  const look = lookOf(item)
  const data = dataOf(item)
  switch (item.type) {
    case 'rect':
      return `<rect${data} x="${n(item.x)}" y="${n(item.y)}" width="${n(item.width)}" height="${n(item.height)}"${item.r !== undefined ? ` rx="${n(item.r)}"` : ''}${look}/>`
    case 'circle':
      return `<circle${data} cx="${n(item.cx)}" cy="${n(item.cy)}" r="${n(item.r)}"${look}/>`
    case 'line':
      return `<line${data} x1="${n(item.x1)}" y1="${n(item.y1)}" x2="${n(item.x2)}" y2="${n(item.y2)}"${look}/>`
    case 'path':
      return `<path${data} d="${item.d}"${moved(item.at)}${look}${item.end ? ` marker-end="url(#${markerId(item.end)})"` : ''}/>`
    case 'text': {
      const { font } = item
      const family = font.family === undefined ? '' : ` font-family="${escapeXml(font.family === 'mono' ? MONO : SANS)}"`
      return [
        `<text${data} x="${n(item.x)}" y="${n(item.y)}"${family} font-size="${n(font.size)}"${font.weight !== undefined ? ` font-weight="${font.weight}"` : ''}${look}`,
        item.anchor !== undefined ? ` text-anchor="${item.anchor}"` : '',
        item.middle ? ' dominant-baseline="central"' : '',
        item.italic ? ' font-style="italic"' : '',
        item.underline || item.struck ? ` text-decoration="${[item.underline && 'underline', item.struck && 'line-through'].filter(Boolean).join(' ')}"` : '',
        item.letterSpacing !== undefined ? ` letter-spacing="${n(item.letterSpacing)}"` : '',
        item.keepSpaces ? ' xml:space="preserve"' : '',
        item.strokeUnder ? ' paint-order="stroke"' : '',
        `>${escapeXml(item.text)}</text>`,
      ].join('')
    }
    case 'image':
      return `<image${data} x="${n(item.x)}" y="${n(item.y)}" width="${n(item.width)}" height="${n(item.height)}" preserveAspectRatio="xMidYMid meet" href="${escapeXml(icons?.get(item.icon) ?? '')}"/>`
    case 'shape':
      return `<g${data}${moved(item.at, item.scale)}${look}>${shapeSvg(item.name)}</g>`
    case 'group': {
      const items = item.items.map((one) => itemSvg(one, icons)).join('')
      // An SVG in the SVG shows what is in it of its room, and needs no id as a clip path does.
      const { clip } = item
      const room = clip && [clip.x, clip.y, clip.width, clip.height].map(n)
      const seen = room ? `<svg x="${room[0]}" y="${room[1]}" width="${room[2]}" height="${room[3]}" viewBox="${room.join(' ')}">${items}</svg>` : items
      return `<g${data}${moved(item.at, item.scale)}${look}>${item.title !== undefined ? `<title>${escapeXml(item.title)}</title>` : ''}${seen}</g>`
    }
  }
}

/** A picture of our library by name: a kind's sign. */
function shapeSvg(name: string): string {
  const [library, which] = name.split(':') as [string, ElementKind]
  if (library !== 'kind' || KIND_SHAPES[which] === undefined) throw new Error(`No picture ${name}`)
  return KIND_SHAPES[which]
}

/** A display list as a standalone SVG document. */
export function svgOf(list: DisplayList, options: Pick<SvgOptions, 'fonts' | 'icons'>): string {
  const faces = (options.fonts ?? []).map(
    (face) => `@font-face{font-family:'${face.name}';font-style:normal;font-weight:${face.weight};src:url(${face.url}) format('woff2');unicode-range:${face.range}}`,
  )
  const font = faces.length > 0 ? `<style>${faces.join('')}</style>` : ''
  return [
    `<svg xmlns="http://www.w3.org/2000/svg" width="${list.width}" height="${list.height}" viewBox="0 0 ${list.width} ${list.height}" role="img">`,
    `<title>${escapeXml(list.title)}</title>`,
    list.credits.length > 0 ? `<metadata>${list.credits.map(escapeXml).join('\n')}</metadata>` : '',
    `<defs>${font}${list.arrowheads.map(marker).join('')}</defs>`,
    ...list.items.map((item) => itemSvg(item, options.icons)),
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

/** Vue Flow's closed arrow as a marker of this id. */
function arrow(id: string, colour: string): string {
  return marker({ head: 'closed', paint: { colour } }).replace('id="arrow"', `id="${id}"`)
}

export { text as svgText, kindIcon, n as svgNumber, arrow as svgArrow }
