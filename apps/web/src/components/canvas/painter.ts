import { FILL_COLOUR_HEX } from '@drillgram/model'
import { elementOf, markerOf } from '../../export/itemElement'
import type { Pen, SvgElement } from '../../export/itemElement'
import { farAround, reaches } from '../../scene/changes'
import type { Arrowhead, DisplayItem, Paint } from '../../scene/display'
import { UNLIT } from '../../scene/farPlaces'
import type { Lit, Sight } from '../../scene/farPlaces'
import type { Holds } from '../../scene/levels'
import type { Box, Piece } from '../../scene/picture'
import { FAR } from './camera'
import { litLabelFont } from './labelPlaces'
import type { View } from './fit'
import type { LivePicture } from './livePicture'
import type { RunningDots } from './runningDots'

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
export const A_FRAME = 60
/**
 * And of how many elements: with the piece that reaches so many the frame has enough. A card is made of
 * some twenty, so sixty of them are about a frame's work, and fewer of those that are made of more. A
 * third of it held a zoom far out 78 ms instead of 97 in Chromium and as long in WebKit, but WebKit 0.4 s
 * instead of 0.16 at an undo of Arrange, on 1,000 cards (#105).
 */
const ELEMENTS = 1200
/** So few pieces are no turn: one card that changes, with its lines, is painted as it does. */
const FEW = 10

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

/** What a painter tells of. */
export interface Told {
  /** A piece is painted, or painted anew. */
  painted?(piece: Piece, element: SVGElement): void
  /** All that is in sight is painted as it is drawn now, after some of it was not. */
  settled?(): void
  /** Nothing is left to paint, whether something was or not. */
  done?(): void
  /** What the picture says of the lines that are lit, in sight or not: as it has them, and again where a step of the zoom may have placed their labels anew. */
  lit?(pieces: readonly Piece[]): void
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
  /** How many elements were put in the page since the last turn (`more`). */
  private put = 0
  /** The lines that are lit, and the zoom that was said for. */
  private lit: Lit = UNLIT
  private litFor = 1
  /** Whether the picture has more to say of them. */
  private unsaid = false
  /** Whether some of it was painted by turns, and `settled` is still to be told. */
  private unsettled = false
  /** What stands in the page as it was, until it is painted anew (`show`). */
  private readonly stale = new Set<string>()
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
  private readonly told: Told
  private readonly dots?: RunningDots

  constructor(host: SVGElement, pen: Pen, picture: LivePicture, told: Told = {}, dots?: RunningDots) {
    this.host = host
    this.pen = pen
    this.picture = picture
    this.told = told
    this.dots = dots
  }

  /** Whether something of it is painted only in a frame to come: `done` is told then. */
  get waits(): boolean {
    return this.frame !== undefined
  }

  /** What is painted of a piece, where it is in the page. */
  elementOfPiece(id: string): SVGElement | undefined {
    return this.shown.get(id)?.element
  }

  /**
   * The picture may be another one: what changed is painted anew, the rest stays as it is. The arrowheads its
   * lines end in. `inPieces`: what is there already stays as it was until it is painted, some with each frame.
   */
  show(inPieces = false): readonly Arrowhead[] {
    const { put, arrowheads } = this.picture.keep()
    // What is gone is no longer among the pieces in sight.
    for (const { id } of put) {
      if (!inPieces) this.drop(id)
      else if (this.shown.has(id)) this.stale.add(id)
    }
    this.drawn = ''
    this.draw()
    return arrowheads
  }

  /** The camera moved, or the canvas has another size. `sight`: the canvas itself has put the view there, and this is in sight of it (`see`). */
  look(camera: View, canvas: { width: number; height: number }, sight?: Sight): void {
    if (sight) {
      this.picture.see(sight)
      this.drawn = ''
    }
    this.camera = camera
    this.canvas = canvas
    this.draw()
  }

  /**
   * Paints what is otherwise while cards are held, said against the picture and not against what was
   * said before; nothing: all is as it is in the picture. Where the lists are short so is the work.
   */
  hold(now: Otherwise | undefined): void {
    // It is said against the picture as it is: nothing stands as it was before.
    if (now && this.stale.size > 0) this.finish()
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
    this.run()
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
    // Their boxes are as near; far out a name is larger than that.
    const strangers = held.moved.filter(({ id, box }) => !this.shown.has(id) && reaches({ box }, farAround(this.inTiles, box.width)))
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

  /** Lights lines, and no others: far out their labels say all they can, as large as the camera's zoom asks for. At once, as it answers a hand. */
  light(lit: Lit): void {
    this.lit = lit
    this.litFor = this.camera?.zoom ?? 1
    const pieces = this.picture.light(lit, this.litFor)
    for (const at of this.take(pieces)) {
      this.waiting = this.waiting.filter((other) => other !== at)
      this.paint(at)
    }
    this.told.lit?.(pieces)
    this.run()
  }

  /** Pieces of those in sight as they are drawn now: which of them are to be painted for it. */
  private take(pieces: readonly Piece[]): number[] {
    if (pieces.length === 0) return []
    const places = new Map(this.pieces.map(({ id }, at) => [id, at]))
    const now = [...this.pieces]
    this.pieces = now
    return pieces.flatMap((piece) => {
      const at = places.get(piece.id)
      if (at === undefined) return []
      now[at] = piece
      return this.done(piece) ? [] : [at]
    })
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
    if (name === 'is-flowing') this.run()
  }

  /** The dots run along the lines that show which way they go, as those are painted now: but along none that is elsewhere, or another, in a hand. */
  private run(): void {
    const ids = this.marks.get('is-flowing')
    if (!this.dots || !ids) return
    const { by, hidden } = this.otherwise
    this.dots.run(
      [...ids].flatMap((id) => {
        const element = by.has(id) || hidden.has(id) ? undefined : this.shown.get(id)?.element
        return element ? [{ id, element, over: () => this.liesOver(id) }] : []
      }),
    )
  }

  /** What lies over a line where it is painted: its own label, and the cards the picture has over it. */
  private liesOver(id: string): Box[] {
    const at = this.pieces.findIndex((piece) => piece.id === id)
    const line = this.pieces[at]
    if (!line) return []
    const cards = this.pieces.slice(at + 1).filter((piece) => piece.of === 'card' && reaches(piece, line.box))
    return [...line.items.filter((item) => item.type === 'rect' && item.part === 'label').map((item) => item as Box & DisplayItem), ...cards.map(({ rect, box }) => rect ?? box)]
  }

  private dress(element: SVGElement, name: Mark, on: boolean): void {
    element.classList.toggle(name, on)
    if (name !== 'is-flowing') return
    // Dots along the line, under its label: those that stand (`run`).
    const flow = element.querySelector(':scope > .connection-flow')
    if (!on) return flow?.remove()
    const line = element.querySelector(':scope > path')
    if (flow || !line) return
    const [d, colour] = [line.getAttribute('d')!, element.dataset.colour]
    line.after(elementIn(element.ownerDocument, { tag: 'path', attributes: [['class', 'connection-flow'], ['data-testid', 'connection-flow'], ['d', d], ...(colour ? [['style', `stroke: var(--line-${colour})`] as const] : [])] }))
  }

  /**
   * The line whose label is painted here, or the frame whose name is, a point of the diagram: far out
   * they stand elsewhere than near, where the elements over the painting have them.
   */
  signAt({ x, y }: { x: number; y: number }): Piece | undefined {
    if (this.at >= FAR) return undefined
    const covers = (items: readonly DisplayItem[], at = { x: 0, y: 0 }, scale = 1): boolean =>
      items.some((item) => {
        const [left, top] = [at.x + scale * ('x' in item ? item.x : 0), at.y + scale * ('y' in item ? item.y : 0)]
        if (item.type === 'group') return covers(item.items, { x: at.x + scale * (item.at?.x ?? 0), y: at.y + scale * (item.at?.y ?? 0) }, scale * (item.scale ?? 1))
        if (item.type === 'rect' && item.part === 'label') return x >= left && x <= left + scale * item.width && y >= top && y <= top + scale * item.height
        if (item.type !== 'text' || item.part !== 'title') return false
        const size = scale * item.font.size
        return x >= left && x <= left + scale * (item.width ?? 0) && y >= top - size && y <= top + 0.3 * size
      })
    return this.pieces.filter(({ of, items }) => (of === 'line' || of === 'frameLine' || of === 'group') && covers(items)).at(-1)
  }

  private drop(id: string): void {
    this.shown.get(id)?.element.remove()
    this.shown.delete(id)
    this.stale.delete(id)
  }

  private draw(): void {
    this.drawSight()
    this.run()
    // The labels of lit lines are as large on the screen at any zoom, in steps of their own.
    if (this.camera && this.lit !== UNLIT && litLabelFont(this.camera.zoom) !== litLabelFont(this.litFor)) this.light(this.lit)
  }

  private drawSight(): void {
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
    const { holds: now, pieces, more = false } = this.picture.pieces(this.inTiles, this.at)
    this.holds = now
    this.unsaid = more
    this.litFor = this.at
    const inSight = new Set(pieces.map(({ id }) => id))
    // Where nothing stays it goes in one go; what is otherwise in a hand comes again below.
    if (![...this.shown.keys()].some((id) => inSight.has(id))) {
      this.host.replaceChildren()
      this.shown.clear()
    }
    for (const id of [...this.shown.keys()]) if (!inSight.has(id)) this.drop(id)
    // What stands as it was does so in its place; where the order is another one, it cannot.
    if (this.stale.size > 0) {
      const [was, is] = [this.pieces, pieces].map((some) => some.flatMap(({ id }) => (this.shown.has(id) ? [id] : []))) as [string[], string[]]
      if (was.some((id, at) => id !== is[at])) for (const id of [...this.stale]) this.drop(id)
    }
    this.pieces = pieces
    this.elements = pieces.map(({ id }) => this.shown.get(id)?.element)
    const middle = { x: window.x + window.width / 2, y: window.y + window.height / 2 }
    this.waiting = pieces
      .map((piece, at) => ({ at, off: off(piece.box, middle), done: this.done(piece) }))
      .filter(({ done }) => !done)
      .sort((a, b) => b.off - a.off)
      .map(({ at }) => at)
    this.fill(window)
    // A small diagram is painted at once, what is placed beside its words is placed once then (J63), and so
    // are a few pieces of a large one. Else the turns are the frames' alone: one that a look took would be
    // the second in its frame, as the view is moved twice before the page is drawn, or right after a turn.
    if (this.small || (this.waiting.length <= FEW && !this.unsaid)) this.more()
    else this.soon()
    // Other tiles, or drawn another way: what is otherwise is said anew against them.
    if (this.held) this.hold(this.held)
  }

  /** Whether a piece is in the page as it is drawn now. */
  private done({ id, as, soon }: Piece): boolean {
    const shown = this.shown.get(id)
    return shown !== undefined && !this.stale.has(id) && (soon === true || shown.as === as)
  }

  /** Whether all there is has room in one turn, whatever it is made of. */
  private get small(): boolean {
    return this.pieces.length <= A_FRAME
  }

  /** Whatever is in the window and not in the page is painted at once: nobody sees a hole. */
  private fill(window: Box): void {
    if (this.waiting.length === 0) return
    const missing = new Set(this.waiting.filter((at) => !this.elements[at] && reaches(this.pieces[at]!, window)))
    if (missing.size === 0) return
    this.waiting = this.waiting.filter((at) => !missing.has(at))
    // From the front of the picture back: each goes in before the one drawn over it.
    for (const at of [...missing].sort((a, b) => b - a)) this.put += this.paint(at)
  }

  /**
   * Some of the rest, and more with each frame: what is beside the window, and what stands there as
   * another step of the zoom drew it, which stays until it is painted anew. All in one frame would
   * hold the view up where a zoom crosses one.
   */
  private more(): void {
    this.stop()
    let some = 0
    // One at the least: what comes into sight with each frame would have the rest wait.
    for (; this.waiting.length > 0 && some < A_FRAME && (some === 0 || this.small || this.put < ELEMENTS); some++) this.put += this.paint(this.waiting.pop()!)
    this.put = 0
    this.unsettled ||= some > 0
    if (some > 0) this.run()
    if (this.waiting.length > 0 || this.unsaid) return this.soon()
    if (this.unsettled) {
      this.unsettled = false
      if (this.lit !== UNLIT) this.light(this.lit)
      this.told.settled?.()
    }
    this.told.done?.()
  }

  /** The next turn, with the next frame: there is one at a time. */
  private soon(): void {
    this.frame ??= requestAnimationFrame(() => {
      if (this.unsaid) this.ask()
      this.more()
    })
  }

  /** What the picture has to say by now of what it left for later. */
  private ask(): void {
    const { pieces, more } = this.picture.rest()
    const said = new Set(this.take(pieces))
    this.waiting = [...this.waiting.filter((at) => !said.has(at)), ...said]
    this.unsaid = more
  }

  /** All of the rest, at once. */
  private finish(): void {
    for (const at of this.waiting.splice(0).reverse()) this.paint(at)
    this.unsettled = true
    this.more()
  }

  /** How many elements it is made of. */
  private paint(at: number): number {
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
    this.stale.delete(pieces[at]!.id)
    this.told.painted?.(pieces[at]!, element)
    return 1 + element.getElementsByTagName('*').length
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
