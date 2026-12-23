import type { SvgDrawing, SvgPaint } from '@drillgram/model'
import { drawnDash, drawnText } from '../components/canvas/drawnFigures'
import type { DisplayItem, Paint } from './display'
import { FONT, MUTED, group, kindIcon, n, text, token } from './items'
import type { Drawing } from './items'
import { cardType } from './kinds'
import { cut, wrap } from './text'
import type { SceneCard } from './scene'

// The signs a card has on the canvas (canvas/ObjectNode.vue, assets/main.css) and not in the
// export: a live picture's (picture.ts). The coloured sign of its kind before its type, the
// magnifier where it opens, where it was gathered from, a placeholder for an icon nobody has a
// picture of, a table without columns, a card kept as drawn, and ink on paper. What a card shows
// only while it is pointed at, selected or written on stays the platform's own: its tools, forms,
// grips and handles.

/** `.kind-chip` in assets/main.css: a square before the type, with the kind's icon in it. */
const CHIP = { size: 14, gap: 4, radius: 6, icon: 10 }

/** The sign of a card's C4 kind before its type, and the room it takes; none on a plain box, a sticky note or a UML shape, whose type is their sign. */
export function kindChip(card: SceneCard): { room: number; at: (left: number, middle: number) => DisplayItem } | undefined {
  if (card.kind === 'box' || card.uml || card.shape === 'stickyNote') return undefined
  const colour = token(`kind-${card.kind}`)
  const pad = (CHIP.size - CHIP.icon) / 2
  return {
    room: CHIP.size + CHIP.gap,
    at: (left, middle) => {
      const top = middle - CHIP.size / 2
      return group([{ type: 'rect', x: left, y: top, width: CHIP.size, height: CHIP.size, r: CHIP.radius, fill: colour, fillOpacity: 0.14 }, kindIcon(card.kind, left + pad, top + pad, CHIP.icon, colour)], { part: 'kind' })
    },
  }
}

/** `.card-open` in assets/main.css: a button of 24 px in the card's top left corner, 4 px within its border, its picture 55 % of it, and the dot of what has parts. */
const OPEN = { from: 5, size: 24, icon: 0.55, dot: 6, dotFrom: 2 }

/** Whether a card opens: not what has no inside, nor a state's sign (J105). */
export const opens = (card: SceneCard): boolean => card.opens === true && card.uml?.metaclass !== 'Pseudostate' && card.uml?.metaclass !== 'FinalState'

/** What the sign says that opens a card. */
export const openSaid = ({ name, parts = 0 }: SceneCard): string => (parts === 0 ? `Open ${name}` : `Open ${name}, ${parts} ${parts === 1 ? 'part' : 'parts'}`)

/**
 * Where a card opens: a magnifier, or a square in a square with a dot where there are parts
 * inside, its words as its title. `badge`: on a round ground of its own, with a line so thick.
 */
export function openSign(card: SceneCard, { x, y, size } = { x: card.x + OPEN.from, y: card.y + OPEN.from, size: OPEN.size }, badge?: number): DisplayItem[] {
  if (!opens(card)) return []
  const parts = card.parts ?? 0
  const colour = parts > 0 ? token('foreground') : card.fill ? token('note-ink') : MUTED
  const pad = (size * (1 - OPEN.icon)) / 2
  const icon: DisplayItem[] =
    parts > 0
      ? [
          { type: 'rect', x: 3, y: 3, width: 18, height: 18, r: 2 },
          { type: 'rect', x: 8, y: 8, width: 8, height: 8, r: 1 },
        ]
      : [
          { type: 'circle', cx: 11, cy: 11, r: 8 },
          { type: 'path', d: 'M21 21L16.65 16.65M11 8V14M8 11H14' },
        ]
  const dot = ((OPEN.size - OPEN.dotFrom - OPEN.dot / 2) / OPEN.size) * size
  const middle = { cx: x + size / 2, cy: y + size / 2 }
  return [
    group(
      [
        ...(badge === undefined ? [] : [{ type: 'circle', ...middle, r: size / 2, fill: token('card'), stroke: colour, strokeWidth: badge } satisfies DisplayItem, { type: 'circle', ...middle, r: size / 2, fill: colour, fillOpacity: 0.08 } satisfies DisplayItem]),
        group(icon, { at: { x: x + pad, y: y + pad }, scale: (size * OPEN.icon) / 24, fill: 'none', stroke: colour, strokeWidth: 2, cap: 'round', join: 'round' }),
        ...(parts > 0 ? [{ type: 'circle', cx: x + dot, cy: y + dot, r: (OPEN.dot / OPEN.size / 2) * size, fill: colour } satisfies DisplayItem] : []),
      ],
      { part: 'open', title: openSaid(card) },
    ),
  ]
}

/** Where a card was gathered from (J99): a line under its name, its middle at `middle`, its top at `top`. */
export const sourceLine = (from: string, middle: number, top: number, room: number, { measure }: Drawing): DisplayItem =>
  text({ x: middle, y: top + 6.25, part: 'origin', ...cut(`from ${from}`, room, FONT.inside, measure, true), line: 12.5, font: FONT.inside, size: 10, weight: 400, fill: MUTED, italic: true })

/** In the place of an icon there is no picture of: a dashed square that says why (`.card-icon-placeholder`). */
export const missingIcon = (x: number, y: number, size: number, why: string): DisplayItem =>
  group([{ type: 'rect', x: x + 1, y: y + 1, width: size - 2, height: size - 2, r: 9, fill: 'none', stroke: MUTED, strokeOpacity: 0.45, strokeWidth: 2, dash: '6 4' }], { part: 'icon', title: why })

/** `.card-columns-none` in assets/main.css: the room around its lines. */
const NONE = { padY: 10, line: 16.5 }

/** A table without columns says how it gets them, under its name, in as many lines as it takes. */
export function emptyTable(middle: number, top: number, room: number, { measure }: Drawing): { items: DisplayItem[]; height: number } {
  const lines = wrap('No columns yet: double-click to add them', room, Infinity, FONT.description, measure)
  return {
    items: lines.map((line, i) => text({ x: middle, y: top + NONE.padY + NONE.line * (i + 0.5), part: 'compartment', text: line, line: NONE.line, font: FONT.description, size: 11, weight: 400, fill: MUTED })),
    height: 2 * NONE.padY + lines.length * NONE.line,
  }
}

/** The red a card kept as drawn is outlined in until it is converted (`.card-drawing`). */
const KEPT: Paint = { colour: '#dc2626' }

/** A colour of a drawing: the theme's text where it says `currentColor`. */
const drawnColour = (colour: string | undefined): Paint => (colour === undefined || colour === 'none' ? 'none' : colour === 'currentColor' ? token('foreground') : { colour })

/** How a figure of a drawing is painted. */
const drawnLook = (part: SvgPaint) => {
  const dash = drawnDash(part)
  return { fill: drawnColour(part.fill), stroke: drawnColour(part.stroke), strokeWidth: part.strokeWidth ?? 1, ...(dash !== undefined && { dash }), ...(part.opacity !== undefined && { opacity: part.opacity }) }
}

/** A card kept as drawn (J181): the figures of its drawing fitted into it, outlined red and dashed, and its type; no name, which is only read out. */
export function keptAsDrawn(card: SceneCard, drawing: SvgDrawing, options: Drawing): DisplayItem[] {
  const fitted = Math.min(card.width / drawing.width, card.height / drawing.height)
  // A drawing may be as thin as a line: then it is as large as it is.
  const scale = Number.isFinite(fitted) && fitted > 0 ? fitted : 1
  const at = { x: card.x + (card.width - drawing.width * scale) / 2, y: card.y + (card.height - drawing.height * scale) / 2 }
  const figures = drawing.parts.flatMap((part): DisplayItem[] => {
    if (part.type === 'path') return [{ type: 'path', d: part.d, ...drawnLook(part), cap: 'round', join: 'round' }]
    if (part.type === 'ellipse') {
      const { cx, cy, rx, ry } = part
      return [{ type: 'path', d: `M${n(cx - rx)} ${n(cy)}A${n(rx)} ${n(ry)} 0 1 0 ${n(cx + rx)} ${n(cy)}A${n(rx)} ${n(ry)} 0 1 0 ${n(cx - rx)} ${n(cy)}Z`, ...drawnLook(part) }]
    }
    const pale = part.opacity !== undefined && { opacity: part.opacity }
    if (part.type === 'image') return [{ type: 'image', icon: '', href: part.href, x: part.x, y: part.y, width: part.width, height: part.height, ...pale }]
    const { x, anchor, lines } = drawnText(part)
    // Measured at 11 px and as much wider: a width grows with its font.
    return lines.map((line): DisplayItem => ({ type: 'text', part: 'text', x, y: line.y, text: line.text, font: { size: part.size }, anchor, fill: drawnColour(part.colour ?? 'currentColor'), width: (options.measure(line.text, FONT.description) / 11) * part.size, ...pale }))
  })
  const type = options.live?.far ? '' : cardType(card)
  return [
    group([
      { type: 'rect', x: card.x - 3, y: card.y - 3, width: card.width + 6, height: card.height + 6, r: 9, fill: 'none', stroke: KEPT, strokeWidth: 2, dash: '6 4' },
      group(figures, { data: { drawn: '' }, at, scale }),
      ...(type ? [text({ x: card.x + card.width / 2, y: card.y + card.height - 6.25, part: 'type', ...cut(type, card.width, FONT.type, options.measure, true), line: 12.5, font: FONT.type, size: 10, weight: 400, family: 'mono', fill: MUTED })] : []),
    ]),
  ]
}

/** Paper is light in every theme: on a note and on a card filled with a colour, the texts with their lists' dots and the figure of a person are in the note's ink (`.has-fill`, `.is-note`). */
export function inkOnPaper(card: SceneCard, items: DisplayItem[]): DisplayItem[] {
  if (!card.fill && card.shape !== 'stickyNote') return items
  const ink = (paint: Paint | undefined): Paint | undefined => (typeof paint === 'object' && 'token' in paint && (paint.token === 'card-foreground' || paint.token === 'muted-foreground') ? token('note-ink') : paint)
  const walk = (item: DisplayItem): DisplayItem => {
    // The dots of a text's lists and the boxes of its tasks are in its ink too.
    if (item.type === 'group' && item.part === 'text') return { ...item, items: item.items.map(inked) }
    if (item.type === 'text') return { ...item, fill: ink(item.fill)! }
    if (item.part === 'figure' && item.stroke !== undefined) return { ...item, stroke: ink(item.stroke)! }
    return item.type === 'group' ? { ...item, items: item.items.map(walk) } : item
  }
  const inked = (item: DisplayItem): DisplayItem => ({ ...item, ...(item.fill !== undefined && { fill: ink(item.fill)! }), ...(item.stroke !== undefined && { stroke: ink(item.stroke)! }), ...(item.type === 'group' && { items: item.items.map(inked) }) }) as DisplayItem
  return items.map(walk)
}
