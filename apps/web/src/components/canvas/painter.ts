import { FILL_COLOUR_HEX } from '@drillgram/model'
import { elementOf, markerOf } from '../../export/itemElement'
import type { Pen, SvgElement } from '../../export/itemElement'
import { reaches } from '../../scene/changes'
import type { Arrowhead, DisplayItem, Paint } from '../../scene/display'
import type { Holds } from '../../scene/levels'
import type { Box, Piece } from '../../scene/picture'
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

/** How wide a tile is at a zoom, px of the diagram: the wider the further out, as about as much of the screen. */
const tileAt = (zoom: number): number => (zoom >= 0.4 ? 1024 : zoom >= 0.27 ? 1536 : 4096)
/** How many of the pieces that can wait are painted in a frame. A third of it made no frame shorter in WebKit with 5,000 cards, and takes three times as long. */
const A_FRAME = 60

/** How far a box is from a point. */
const off = ({ x, y, width, height }: Box, from: { x: number; y: number }) => Math.hypot(Math.max(x - from.x, 0, from.x - x - width), Math.max(y - from.y, 0, from.y - y - height))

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

/** What may be said of a piece for a while: stepped back, just changed by an agent, chosen, with the keyboard's focus, showing which way it runs. */
export type Mark = 'is-faded' | 'is-touched' | 'is-chosen' | 'is-focused' | 'is-flowing'

/** What of a picture is otherwise for a while, as cards of it are held (`PictureWhileHeld` of the core): what is in no list is painted as it is. */
export interface Otherwise {
  /** Pieces as they are, so far to the right and down, with their room there. */
  moved: readonly { id: string; by: { x: number; y: number }; box: Box }[]
  gone: readonly { id: string }[]
  /** Pieces that are other ones, or new, from back to front; of a new one the piece it lies over. */
  put: readonly { id: string; after?: string }[]
  pieces: readonly Piece[]
  arrowheads: readonly Arrowhead[]
}

export class Painter {
  private camera?: View
  private canvas = { width: 0, height: 0 }
  /** What is in the page, by the id of its piece, and how it is drawn (`Piece.as`). */
  private readonly shown = new Map<string, { element: SVGElement; as?: string }>()
  /** The tiles in sight, as last asked for. */
  private drawn = ''
  private inTiles: Box = { x: 0, y: 0, width: 0, height: 0 }
  /** The zoom the picture is drawn at, and the zooms it is drawn so for. */
  private at = 1
  private holds: Holds = { from: 0, to: 0 }
  /** What the tiles in sight show, in the picture's order, and beside each its element, once it has one. */
  private pieces: readonly Piece[] = []
  private elements: (SVGElement | undefined)[] = []
  /** Which of them are still to be painted as they are drawn now, the nearest to the middle last. */
  private waiting: number[] = []
  private frame?: number
  /** The classes pieces have for as long as they are said of them, each with the ids of those that do. */
  private readonly marks = new Map<Mark, ReadonlySet<string>>()
  /** What is otherwise for now: how far a piece is moved, which are hidden, and what is painted for them. */
  private readonly otherwise = { by: new Map<string, { x: number; y: number }>(), hidden: new Set<string>(), painted: new Map<string, SVGElement>() }
  private held?: Otherwise
  private places?: { things: readonly Piece[]; at: ReadonlyMap<string, number> }
  private readonly host: SVGElement
  private readonly pen: Pen
  private readonly picture: LivePicture
  /** Told of each piece that is painted, or painted anew. */
  private readonly painted?: (id: string, element: SVGElement) => void

  constructor(host: SVGElement, pen: Pen, picture: LivePicture, painted?: (id: string, element: SVGElement) => void) {
    this.host = host
    this.pen = pen
    this.picture = picture
    this.painted = painted
  }

  /** What is painted of a piece, where it is in the page. */
  elementOfPiece(id: string): SVGElement | undefined {
    return this.shown.get(id)?.element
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

  /**
   * Paints what is otherwise while cards are held, said against the picture and not against what was
   * said before; nothing: all is as it is in the picture. Where the lists are short so is the work.
   */
  hold(now: Otherwise | undefined): void {
    this.held = now
    const { by, hidden, painted } = this.otherwise
    for (const element of painted.values()) element.remove()
    painted.clear()
    const [byNow, hiddenNow] = [new Map(now?.moved.map((one) => [one.id, one.by])), new Set([...(now?.gone ?? []), ...(now?.put ?? [])].map(({ id }) => id))]
    const touched = new Set([...by.keys(), ...hidden, ...byNow.keys(), ...hiddenNow])
    by.clear()
    hidden.clear()
    for (const [id, far] of byNow) by.set(id, far)
    for (const id of hiddenNow) hidden.add(id)
    for (const id of touched) {
      const element = this.shown.get(id)?.element
      if (element) this.place(id, element)
    }
    this.add()
  }

  /** Where a piece of the picture is for now, and whether it is seen. */
  private place(id: string, element: SVGElement): void {
    const { by, hidden } = this.otherwise
    const far = by.get(id)
    if (far) element.setAttribute('transform', `translate(${far.x} ${far.y})`)
    else element.removeAttribute('transform')
    if (hidden.has(id)) element.setAttribute('display', 'none')
    else element.removeAttribute('display')
  }

  /** The pieces that are other ones for now, each where it is in the picture's order; and those moved here from out of sight. */
  private add(): void {
    const { held, camera } = this
    if (!held || !camera) return
    const { painted, by } = this.otherwise
    const strangers = held.moved.filter(({ id, box }) => !this.shown.has(id) && reaches({ box }, this.inTiles))
    const carried = strangers.length > 0 ? this.picture.only(strangers.map(({ id }) => id), this.at) : []
    const pieces = [...held.pieces, ...carried]
    if (pieces.length === 0) return
    const after = new Map(held.put.map((one) => [one.id, one.after]))
    const order = this.order()
    const placeOf = (id: string) => {
      const [own, under] = [order.get(id), after.get(id)]
      return own ?? (under === undefined ? -1 : (order.get(under) ?? -1) + 0.5)
    }
    // From back to front: each comes right under what of the picture is over it, so over those before it.
    for (const { piece, at } of pieces.map((piece) => ({ piece, at: placeOf(piece.id) })).sort((a, b) => a.at - b.at)) {
      const element = this.elementOf(piece)
      const far = by.get(piece.id)
      if (far) element.setAttribute('transform', `translate(${far.x} ${far.y})`)
      this.host.insertBefore(element, this.over(order, at))
      painted.set(piece.id, element)
    }
  }

  /** The place of each piece in the picture's order: made once for a picture, not with every step of a hand. */
  private order(): ReadonlyMap<string, number> {
    const { things } = this.picture
    if (this.places?.things !== things) this.places = { things, at: new Map(things.map(({ id }, at) => [id, at])) }
    return this.places.at
  }

  /** What is in the page over a place in the picture's order. */
  private over(order: ReadonlyMap<string, number>, at: number): SVGElement | null {
    let [low, high] = [0, this.pieces.length]
    while (low < high) {
      const middle = (low + high) >> 1
      if ((order.get(this.pieces[middle]!.id) ?? -1) < at) low = middle + 1
      else high = middle
    }
    while (low < this.elements.length && !this.elements[low]) low++
    return this.elements[low] ?? null
  }

  /** The zoom the picture is drawn at: the camera's, or one a little further out (levels.ts, `holdsAt`). What lies where it is painted is to be asked at this one. */
  get drawnAt(): number {
    return this.at
  }

  /** Nothing more is painted by itself: the canvas is gone. */
  stop(): void {
    if (this.frame !== undefined) cancelAnimationFrame(this.frame)
    this.frame = undefined
  }

  /** Gives these pieces a class (main.css), in sight now or later, and takes it from all others. */
  mark(name: Mark, ids: ReadonlySet<string>): void {
    this.marks.set(name, ids)
    for (const [id, { element }] of this.shown) this.dress(element, name, ids.has(id))
  }

  private dress(element: SVGElement, name: Mark, on: boolean): void {
    element.classList.toggle(name, on)
    if (name !== 'is-flowing') return
    // Dots run along the line, under its label.
    const flow = element.querySelector(':scope > .connection-flow')
    if (!on) return flow?.remove()
    const line = element.querySelector(':scope > path')
    if (flow || !line) return
    const [d, colour] = [line.getAttribute('d')!, element.dataset.colour]
    line.after(elementIn(element.ownerDocument, { tag: 'path', attributes: [['class', 'connection-flow'], ['data-testid', 'connection-flow'], ['d', d], ...(colour ? [['style', `stroke: var(--line-${colour})`] as const] : [])] }))
  }

  private drop(id: string): void {
    this.shown.get(id)?.element.remove()
    this.shown.delete(id)
  }

  private draw(): void {
    const { camera, canvas } = this
    if (!camera || canvas.width === 0 || canvas.height === 0) return
    const { zoom } = camera
    const window = { x: -camera.x / zoom, y: -camera.y / zoom, width: canvas.width / zoom, height: canvas.height / zoom }
    const tile = tileAt(zoom)
    const [left, top] = [Math.floor(window.x / tile), Math.floor(window.y / tile)]
    const [right, bottom] = [Math.ceil((window.x + window.width) / tile), Math.ceil((window.y + window.height) / tile)]
    const drawn = `${tile} ${left} ${top} ${right} ${bottom}`
    const holds = zoom >= this.holds.from && zoom < (this.holds.to ?? Infinity)
    if (holds && drawn === this.drawn) return this.fill(window)
    this.drawn = drawn
    this.inTiles = { x: left * tile, y: top * tile, width: (right - left) * tile, height: (bottom - top) * tile }
    // What comes into sight is drawn as the rest is, for as long as that holds.
    if (!holds) this.at = zoom
    const { holds: now, pieces } = this.picture.pieces(this.inTiles, this.at)
    this.holds = now
    const inSight = new Set(pieces.map(({ id }) => id))
    for (const id of [...this.shown.keys()]) if (!inSight.has(id)) this.drop(id)
    this.pieces = pieces
    this.elements = pieces.map(({ id }) => this.shown.get(id)?.element)
    const middle = { x: window.x + window.width / 2, y: window.y + window.height / 2 }
    this.waiting = pieces
      .map((piece, at) => ({ at, off: off(piece.box, middle), done: this.done(piece) }))
      .filter(({ done }) => !done)
      .sort((a, b) => b.off - a.off)
      .map(({ at }) => at)
    this.fill(window)
    this.more()
    // Other tiles, or drawn another way: what is otherwise is said anew against them.
    if (this.held) this.hold(this.held)
  }

  /** Whether a piece is in the page as it is drawn now. */
  private done({ id, as }: Piece): boolean {
    const shown = this.shown.get(id)
    return shown !== undefined && shown.as === as
  }

  /** Whatever is in the window and not in the page is painted at once: nobody sees a hole. */
  private fill(window: Box): void {
    if (this.waiting.length === 0) return
    const missing = new Set(this.waiting.filter((at) => !this.elements[at] && reaches(this.pieces[at]!, window)))
    if (missing.size === 0) return
    this.waiting = this.waiting.filter((at) => !missing.has(at))
    // From the front of the picture back: each goes in before the one drawn over it.
    for (const at of [...missing].sort((a, b) => b - a)) this.paint(at)
  }

  /**
   * Some of the rest, and more with each frame: what is beside the window, and what stands there as
   * another step of the zoom drew it, which stays until it is painted anew. All in one frame would
   * hold the view up where a zoom crosses one.
   */
  private more(): void {
    this.stop()
    for (const at of this.waiting.splice(-A_FRAME).reverse()) this.paint(at)
    if (this.waiting.length > 0) this.frame = requestAnimationFrame(() => this.more())
  }

  private paint(at: number): void {
    const { pieces, elements } = this
    const element = this.elementOf(pieces[at]!)
    if (elements[at]) elements[at].replaceWith(element)
    else {
      let over = at + 1
      while (over < elements.length && !elements[over]) over++
      this.host.insertBefore(element, elements[over] ?? null)
    }
    if (this.held) {
      const { id } = pieces[at]!
      this.place(id, element)
      // It was brought from out of sight until now (`add`), and is there itself.
      const { hidden, painted } = this.otherwise
      if (!hidden.has(id)) {
        painted.get(id)?.remove()
        painted.delete(id)
      }
    }
    elements[at] = element
    this.shown.set(pieces[at]!.id, { element, as: pieces[at]!.as })
    this.painted?.(pieces[at]!.id, element)
  }

  private elementOf({ id, of, data, items }: Piece): SVGElement {
    const element = elementIn(this.host.ownerDocument, {
      tag: 'g',
      attributes: [['data-piece', id], ['data-of', of], ...Object.entries(data ?? {}).map(([name, value]) => [`data-${name}`, value] as const)],
      children: items.flatMap((item) => elementOf(item, this.pen) ?? []),
    })
    const own = of === 'group' ? ownColour(items) : undefined
    if (own !== undefined) element.style.setProperty('--group-colour', own)
    for (const [name, ids] of this.marks) if (ids.has(id)) this.dress(element, name, true)
    return element
  }
}

/** The markers of a picture's arrowheads, for the page's `defs`. */
export const markersIn = (document: Document, arrowheads: readonly Arrowhead[], pen: Pen) => arrowheads.map((end) => elementIn(document, markerOf(end, pen)))
