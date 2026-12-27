import { FILL_COLOUR_HEX } from '@drillgram/model'
import type { ElementKind } from '@drillgram/model'
import { THEMES } from './palette'
import type { Theme } from './palette'
import type { Arrowhead, DisplayItem, Look, Paint, Room } from '../scene/display'
import { MONO, SANS } from '../scene/text'

// What an item of the display list is in SVG: one definition for the two that draw it there, the
// export as text (svg.ts) and the canvas as elements of the page (components/canvas/painter.ts).
// They differ in their pen: where a colour, an arrowhead and an icon's picture come from.

/** An SVG element: its attributes in their order, and what it holds. */
export interface SvgElement {
  tag: string
  attributes: readonly (readonly [string, string])[]
  /** Its tooltip. */
  title?: string
  text?: string
  /** SVG of our own library: never anything a workspace says. */
  markup?: string
  children?: readonly SvgElement[]
}

/** What an item is drawn with. */
export interface Pen {
  colour(paint: Paint): string
  /** The id of an arrowhead's marker. */
  marker(end: Arrowhead): string
  /** The URL of an icon's picture; none: the item is left out. */
  icon(name: string): string | undefined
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

/** A picture a card kept as drawn brings along (J181): inside the workspace, never one fetched from elsewhere. */
const OWN_PICTURE = /^data:image\//

/** A number as short as SVG needs it. */
export const svgNumber = (value: number) => String(Math.round(value * 100) / 100)
const n = svgNumber
/** An opacity to a thousandth: a hundredth is two or three of the 255 shades, and grounds and shadows lie over each other. */
const share = (value: number) => String(Math.round(value * 1000) / 1000)

/** A colour of the display list in a theme. A card's paper is the same in both. */
export function colourIn(theme: Theme, paint: Paint): string {
  if (paint === 'none') return 'none'
  if ('token' in paint) return THEMES[theme].tokens[paint.token]
  if ('line' in paint) return THEMES[theme].lines[paint.line]
  if ('fill' in paint) return FILL_COLOUR_HEX[paint.fill]
  return paint.colour
}

type Attributes = [string, string][]
/** An attribute where its value is there. */
const said = <T>(name: string, value: T | undefined, as: (value: T) => string = String): Attributes => (value === undefined ? [] : [[name, as(value)]])

/** An item's look as SVG's attributes. */
const lookOf = (look: Look, pen: Pen): Attributes => [
  ...said('fill', look.fill, pen.colour),
  ...said('fill-opacity', look.fillOpacity, share),
  ...said('stroke', look.stroke, pen.colour),
  ...said('stroke-opacity', look.strokeOpacity, share),
  ...said('stroke-width', look.strokeWidth, n),
  ...said('stroke-dasharray', look.dash),
  ...said('stroke-linecap', look.cap),
  ...said('stroke-linejoin', look.join),
  ...said('opacity', look.opacity, share),
]

const moved = (at: { x: number; y: number } | undefined, scale?: number): Attributes =>
  at || scale !== undefined ? [['transform', `translate(${n(at?.x ?? 0)} ${n(at?.y ?? 0)})${scale !== undefined ? ` scale(${n(scale)})` : ''}`]] : []

/** One item of a display list, and what it holds, as SVG; none where its picture is missing. */
export function elementOf(item: DisplayItem, pen: Pen): SvgElement | undefined {
  const look = lookOf(item, pen)
  const data: Attributes = [...said('data-part', item.part), ...Object.entries(item.data ?? {}).map(([name, value]): [string, string] => [`data-${name}`, value])]
  switch (item.type) {
    case 'rect':
      return { tag: 'rect', attributes: [...data, ['x', n(item.x)], ['y', n(item.y)], ['width', n(item.width)], ['height', n(item.height)], ...said('rx', item.r, n), ...look] }
    case 'circle':
      return { tag: 'circle', attributes: [...data, ['cx', n(item.cx)], ['cy', n(item.cy)], ['r', n(item.r)], ...look] }
    case 'line':
      return { tag: 'line', attributes: [...data, ['x1', n(item.x1)], ['y1', n(item.y1)], ['x2', n(item.x2)], ['y2', n(item.y2)], ...look] }
    case 'path':
      return { tag: 'path', attributes: [...data, ['d', item.d], ...moved(item.at), ...look, ...said('marker-end', item.end, (end) => `url(#${pen.marker(end)})`)] }
    case 'text': {
      const { font } = item
      return {
        tag: 'text',
        attributes: [
          ...data,
          ['x', n(item.x)],
          ['y', n(item.y)],
          ...said('font-family', font.family, (family) => (family === 'mono' ? MONO : SANS)),
          ['font-size', n(font.size)],
          ...said('font-weight', font.weight),
          ...look,
          ...said('text-anchor', item.anchor),
          ...said('dominant-baseline', item.middle && 'central'),
          ...said('font-style', item.italic && 'italic'),
          ...said('text-decoration', item.underline || item.struck ? [item.underline && 'underline', item.struck && 'line-through'].filter(Boolean).join(' ') : undefined),
          ...said('letter-spacing', item.letterSpacing, n),
          ...said('xml:space', item.keepSpaces && 'preserve'),
          ...said('paint-order', item.strokeUnder && 'stroke'),
        ],
        text: item.text,
      }
    }
    case 'image': {
      const own = item.href !== undefined
      const url = own ? (OWN_PICTURE.test(item.href!) ? item.href : undefined) : pen.icon(item.icon)
      if (url === undefined) return undefined
      const picture = (room: Room, more: Attributes): SvgElement => ({
        tag: 'image',
        attributes: [...more, ['x', n(room.x)], ['y', n(room.y)], ['width', n(room.width)], ['height', n(room.height)], ['preserveAspectRatio', own ? 'none' : 'xMidYMid meet'], ['href', url], ...look],
      })
      const title = item.title !== undefined && { title: item.title }
      if (!item.tile) return { ...picture(item, data), ...title }
      // Only in a live picture. Which of the two is seen the theme says (`.on-dark`, `.on-light` in assets/main.css).
      const { pad, r } = item.tile
      return {
        tag: 'g',
        attributes: data,
        ...title,
        children: [
          picture(item, [['class', 'on-light']]),
          { tag: 'rect', attributes: [['class', 'on-dark'], ['x', n(item.x)], ['y', n(item.y)], ['width', n(item.width)], ['height', n(item.height)], ['rx', n(r)], ['fill', '#ffffff']] },
          picture({ x: item.x + pad, y: item.y + pad, width: item.width - 2 * pad, height: item.height - 2 * pad }, [['class', 'on-dark']]),
        ],
      }
    }
    case 'shape':
      return { tag: 'g', attributes: [...data, ...moved(item.at, item.scale), ...look], markup: shapeOf(item.name) }
    case 'group': {
      const children = item.items.flatMap((one) => elementOf(one, pen) ?? [])
      return {
        tag: 'g',
        attributes: [...data, ...moved(item.at, item.scale), ...look],
        ...(item.title !== undefined && { title: item.title }),
        children: item.clip ? [seenIn(item.clip, children)] : children,
      }
    }
  }
}

/** What of the elements is in a room: an SVG in the SVG shows no more, and needs no id as a clip path does. */
function seenIn(room: Room, children: readonly SvgElement[]): SvgElement {
  const [x, y, width, height] = [room.x, room.y, room.width, room.height].map(n) as [string, string, string, string]
  return { tag: 'svg', attributes: [['x', x], ['y', y], ['width', width], ['height', height], ['viewBox', `${x} ${y} ${width} ${height}`]], children }
}

/** A picture of our library by name: a kind's sign. */
function shapeOf(name: string): string {
  const [library, which] = name.split(':') as [string, ElementKind]
  if (library !== 'kind' || KIND_SHAPES[which] === undefined) throw new Error(`No picture ${name}`)
  return KIND_SHAPES[which]
}

/** A closed arrow, or an open one of two strokes (a line to the frame, J40), in the units of the line's stroke. */
export function markerOf(end: Arrowhead, pen: Pen, id = pen.marker(end)): SvgElement {
  const colour = pen.colour(end.paint)
  const closed = end.head === 'closed'
  return {
    tag: 'marker',
    attributes: [['id', id], ['viewBox', '-10 -10 20 20'], ['markerWidth', '16'], ['markerHeight', '16'], ['markerUnits', 'strokeWidth'], ['orient', 'auto-start-reverse'], ['refX', '0'], ['refY', '0']],
    children: [
      {
        tag: 'polyline',
        attributes: [['points', closed ? '-5,-4 0,0 -5,4 -5,-4' : '-5,-4 0,0 -5,4'], ['fill', closed ? colour : 'none'], ['stroke', colour], ['stroke-width', '1'], ['stroke-linecap', 'round'], ['stroke-linejoin', 'round']],
      },
    ],
  }
}
