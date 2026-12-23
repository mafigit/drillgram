import { FILL_COLOUR_HEX } from '@drillgram/model'
import { elementOf, markerOf } from '../../export/itemElement'
import type { Pen, SvgElement } from '../../export/itemElement'
import type { Arrowhead, DisplayItem, Paint } from '../../scene/display'
import { levelAt } from '../../scene/levels'
import type { Level } from '../../scene/levels'
import type { Piece } from '../../scene/picture'
import type { View } from './fit'
import type { LivePicture } from './livePicture'

// Paints a live picture (livePicture.ts) into an SVG of the page, for DisplayCanvas.vue: only the
// pieces that a tile in sight shows are in the page, each once and whole, in the picture's order. It
// takes any picture and does not care who keeps it; which pieces are in a part of the view, how much
// of them is drawn at a zoom and what a change touches the picture says.
//
// The tile is what decides, not what is drawn: a tile with an SVG of its own cuts what lies across
// its edge, and the two halves meet with a seam at any zoom but 1 (measured, up to 104 of 255 off).
// What a workspace says gets into the page as attributes and text, never as markup.

const SVG = 'http://www.w3.org/2000/svg'
const XML = 'http://www.w3.org/XML/1998/namespace'

/** How wide a tile is, px of the diagram: about as much of the screen at the zooms each level is for. */
const TILE: Record<Level, number> = { full: 1024, names: 1536, bars: 4096 }

/**
 * A colour of the picture as the page has it: a variable of the theme, so that another theme draws
 * nothing anew. A line's and one a workspace gives are what the page makes of them where it says
 * `--lifted`: a group's frame on a dark ground (main.css).
 */
export function pageColour(paint: Paint): string {
  if (paint === 'none') return 'none'
  if ('token' in paint) return `var(--${paint.token})`
  if ('line' in paint) return lifted(`var(--line-${paint.line})`)
  // Light in every theme, as the cards have them (ObjectNode.vue).
  if ('fill' in paint) return FILL_COLOUR_HEX[paint.fill]
  return lifted(paint.colour)
}

/** The colour a frame has for itself: its line's. */
function ownColour(items: readonly DisplayItem[]): string | undefined {
  for (const item of items) {
    const { stroke } = item
    if (typeof stroke === 'object' && 'colour' in stroke) return stroke.colour
    if (typeof stroke === 'object' && 'line' in stroke) return `var(--line-${stroke.line})`
    const within = item.type === 'group' ? ownColour(item.items) : undefined
    if (within !== undefined) return within
  }
  return undefined
}

const lifted = (colour: string) => `var(--lifted, ${colour})`

export function elementIn(document: Document, { tag, attributes, title, text, markup, children }: SvgElement): SVGElement {
  const element = document.createElementNS(SVG, tag)
  for (const [name, value] of attributes) {
    if (name.startsWith('xml:')) element.setAttributeNS(XML, name, value)
    else element.setAttribute(name, value)
  }
  if (text !== undefined) element.textContent = text
  // Our own library's pictures alone (itemElement.ts `KIND_SHAPES`).
  if (markup !== undefined) element.innerHTML = markup
  if (title !== undefined) element.append(elementIn(document, { tag: 'title', attributes: [], text: title }))
  for (const child of children ?? []) element.append(elementIn(document, child))
  return element
}

/**
 * The shadow under a note (`.is-note` in assets/main.css): how far down it lies, how dark and how
 * wide its edge is. In strokes, paler outwards: a blur would be worked out anew for every note at
 * every step of a zoom. A card's is in the picture (scene/drawing.ts, `shadowUnder`).
 */
const SHADOW = { down: 2, dark: 0.18, soft: 3 }
/** How far out a stroke reaches, in `soft`, and its part of the darkness: together a blur's edge. */
const EDGES = [
  { reach: 2, part: 0.07 },
  { reach: 1.33, part: 0.16 },
  { reach: 0.67, part: 0.25 },
]

/** The shadow of a note, by its outline: the first thing it paints. */
function shadowOf({ of, rect, items }: Piece): SvgElement[] {
  let outline = items[0]
  let [x, y] = [0, 0]
  for (; outline?.type === 'group'; outline = outline.items[0]) [x, y] = [x + (outline.at?.x ?? 0), y + (outline.at?.y ?? 0)]
  if (of !== 'note' || !rect || (outline?.type !== 'rect' && outline?.type !== 'path')) return []
  const { down, dark, soft } = SHADOW
  if (outline.type === 'path') [x, y] = [x + (outline.at?.x ?? 0), y + (outline.at?.y ?? 0)]
  const place: [string, string][] =
    outline.type === 'path' ? [['d', outline.d]] : [['x', outline.x], ['y', outline.y], ['width', outline.width], ['height', outline.height], ['rx', outline.r ?? 0]].map(([name, value]) => [String(name), String(value)])
  return EDGES.map(({ reach, part }) => ({
    tag: outline.type,
    attributes: [['data-shadow', ''], ...place, ['transform', `translate(${x} ${y + down})`], ['fill', '#000'], ['stroke', '#000'], ['stroke-width', String(2 * reach * soft)], ['opacity', String(part * dark)]],
  }))
}

export class Painter {
  private camera?: View
  private canvas = { width: 0, height: 0 }
  /** What is in the page, by the id of its piece. */
  private readonly shown = new Map<string, SVGElement>()
  /** The tiles in sight and the level they are drawn at, as last drawn. */
  private drawn = ''
  private level?: Level
  private readonly host: SVGElement
  private readonly pen: Pen
  private readonly picture: LivePicture

  constructor(host: SVGElement, pen: Pen, picture: LivePicture) {
    this.host = host
    this.pen = pen
    this.picture = picture
  }

  /** The picture may be another one: what changed is painted anew, the rest stays as it is. The arrowheads its lines end in. */
  show(): readonly Arrowhead[] {
    const { put, arrowheads } = this.picture.keep()
    // What is gone is no longer among the pieces in sight.
    for (const { id } of put) this.drop(id)
    this.drawn = ''
    this.draw()
    return arrowheads
  }

  /** The camera moved, or the canvas has another size. */
  look(camera: View, canvas: { width: number; height: number }): void {
    this.camera = camera
    this.canvas = canvas
    this.draw()
  }

  private drop(id: string): void {
    this.shown.get(id)?.remove()
    this.shown.delete(id)
  }

  private draw(): void {
    const { camera, canvas } = this
    if (!camera || canvas.width === 0 || canvas.height === 0) return
    const tile = TILE[levelAt(camera.zoom)]
    const [left, top] = [Math.floor(-camera.x / camera.zoom / tile), Math.floor(-camera.y / camera.zoom / tile)]
    const [right, bottom] = [Math.ceil((canvas.width - camera.x) / camera.zoom / tile), Math.ceil((canvas.height - camera.y) / camera.zoom / tile)]
    const drawn = `${tile} ${left} ${top} ${right} ${bottom}`
    if (drawn === this.drawn) return
    this.drawn = drawn
    const { level, pieces } = this.picture.pieces({ x: left * tile, y: top * tile, width: (right - left) * tile, height: (bottom - top) * tile }, camera.zoom)
    const inSight = new Set(pieces.map(({ id }) => id))
    for (const id of [...this.shown.keys()]) if (level !== this.level || !inSight.has(id)) this.drop(id)
    this.level = level
    // From the front of the picture back: each goes in before the one drawn over it.
    let over: SVGElement | null = null
    for (const piece of [...pieces].reverse()) {
      let element = this.shown.get(piece.id)
      if (!element) {
        element = this.elementOf(piece)
        this.shown.set(piece.id, element)
        this.host.insertBefore(element, over)
      }
      over = element
    }
  }

  private elementOf(piece: Piece): SVGElement {
    const { id, of, data, items } = piece
    const element = elementIn(this.host.ownerDocument, {
      tag: 'g',
      attributes: [['data-piece', id], ['data-of', of], ...Object.entries(data ?? {}).map(([name, value]) => [`data-${name}`, value] as const)],
      children: [...shadowOf(piece), ...items.flatMap((item) => elementOf(item, this.pen) ?? [])],
    })
    const own = of === 'group' ? ownColour(items) : undefined
    if (own !== undefined) element.style.setProperty('--group-colour', own)
    return element
  }
}

/** The markers of a picture's arrowheads, for the page's `defs`. */
export const markersIn = (document: Document, arrowheads: readonly Arrowhead[], pen: Pen) => arrowheads.map((end) => elementIn(document, markerOf(end, pen)))
