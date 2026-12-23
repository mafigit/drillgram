import type { Point } from '@drillgram/model'
import type { CanvasBox, PictureWhileHeld, ResizeGrip, SameSizes } from '@drillgram/core'
import { SNAP_GRID } from '../../session/places'
import type { HandCanvas } from './cardsInHand'
import { moved } from './gesture'
import type { Grip } from './grip'

// A card pulled at a corner or a side on the canvas that paints a picture (PaintedCanvas.vue, J68):
// from the press on it to where it is let go. How large the card may be the core says, never smaller
// than its text (`core.sessions.pull`), and where it lands (`resize`); here is when it is asked: once a
// frame, for where the hand is then and on its way there: pulled in fast, a card is as small as it goes,
// and does not stay as it was because its text has no room where the hand ends. Points come in px of the canvas, and are the core's in px of the
// diagram. On Vue Flow's canvas its own resizer does this (ObjectNode.vue).

/** What is shown of a card while it is pulled. */
export interface SizeHeld {
  card: string
  box: CanvasBox
  /** The cards nearby that are as wide or as high. */
  sizes: SameSizes['sizes']
  picture: PictureWhileHeld
}

/** The canvas a card is pulled on. */
export interface SizeCanvas extends Pick<HandCanvas, 'core' | 'gone' | 'camera' | 'drawnAt' | 'laid' | 'refuse' | 'nextFrame' | 'now'> {
  /** What is to be shown; nothing: all is as it was. */
  show(now: SizeHeld | undefined): void
}

/** Why no card is resized without the core; `gone`: it comes no more. */
export const notResized = (gone: boolean) =>
  gone
    ? 'Nothing can be resized: a part of Drillgram did not load. Load the page anew, then try again.'
    : 'Nothing can be resized just yet: a part of Drillgram is still loading. Try again in a moment.'

export class SizeInHand implements Grip {
  private readonly card: string
  private readonly grip: ResizeGrip
  private readonly on: SizeCanvas
  /** Where it went down, and where the hand is, px of the canvas. */
  private readonly pressed: Point
  private at: Point
  /** Where it took hold, and where the hand was when the core was asked last, px of the diagram. */
  private readonly from: Point
  private before: Point
  private state: 'pressed' | 'pulling' | 'over' = 'pressed'
  private callOff?: () => void
  private last?: CanvasBox
  /** The sizes it shares with cards nearby, and whether its width, its height was another than its own at any step yet. */
  private same?: SameSizes

  constructor(card: string, grip: ResizeGrip, at: Point, on: SizeCanvas) {
    this.card = card
    this.grip = grip
    this.on = on
    this.pressed = this.at = at
    this.from = this.before = this.inDiagram()
  }

  move(at: Point): void {
    this.at = at
    if (this.state === 'pressed' && moved(this.pressed, at)) this.begin()
    if (this.state === 'pulling') this.soon()
  }

  /** What the hand holds on to is another picture now, or its lines are laid anew: it is shown again. */
  again(): void {
    if (this.state === 'pulling') this.draw()
  }
  /** The workspace changed under the hand. */
  changed(): void {
    if (this.state === 'pulling') this.step()
  }

  drop(at: Point): void {
    this.at = at
    // Where the hand let go counts, also where no frame came since.
    if (this.state === 'pulling') this.pull()
    const [there, box, state] = [this.on.core(), this.last, this.state]
    this.end()
    if (state !== 'pulling' || !there || !box) return
    const done = there.core.sessions.resize(there.session, this.card, box, this.on.now(), there.measure)
    if (!done || 'unported' in done) return
    if (done.refused !== undefined) this.on.refuse(done.refused)
    if (done.resized) there.take()
  }

  cancel(): void {
    this.end()
  }

  private begin(): void {
    this.state = this.on.core() ? 'pulling' : 'over'
    if (this.state === 'over') this.on.refuse(notResized(this.on.gone()))
  }

  private end(): void {
    this.callOff?.()
    this.callOff = undefined
    if (this.state === 'pulling') this.on.show(undefined)
    this.state = 'over'
  }

  private inDiagram(): Point {
    const { x, y, zoom } = this.on.camera()
    return { x: (this.at.x - x) / zoom, y: (this.at.y - y) / zoom }
  }

  private soon(): void {
    this.callOff ??= this.on.nextFrame(() => {
      this.callOff = undefined
      this.step()
    })
  }

  /** The box the card has where the hand is now; none: it is not to be resized, its card is gone or the diagram is locked. */
  private pull(): CanvasBox | undefined {
    const there = this.on.core()
    const [{ x, y }, to] = [this.before, this.inDiagram()]
    this.before = to
    const steps = Math.max(1, Math.ceil(Math.max(Math.abs(to.x - x), Math.abs(to.y - y)) / SNAP_GRID))
    for (let step = 1; step <= steps; step++) {
      const at = { x: x + ((to.x - x) * step) / steps, y: y + ((to.y - y) * step) / steps }
      const box = there?.core.sessions.pull(there.session, { card: this.card, grip: this.grip, from: this.from, to: at, ...(this.last && { last: this.last }) }, there.measure)
      this.last = box && !('unported' in box) ? box : undefined
      if (!this.last) break
    }
    return this.last
  }

  private step(): void {
    const [box, there] = [this.pull(), this.on.core()]
    if (!box || !there) return this.cancel()
    const same = there.core.sessions.sameSizes(there.session, this.card, box, this.same?.changed)
    this.same = same && !('unported' in same) ? same : undefined
    this.draw()
  }

  private draw(): void {
    const [there, box] = [this.on.core(), this.last]
    if (!there || !box) return
    const { x, y, width, height } = box
    const picture = there.core.pictures.held({ handle: there.picture, cards: [{ card: this.card, at: { x, y }, size: { width, height } }], ...this.on.laid(), zoom: this.on.drawnAt() }, there.measure)
    if (!('needs' in picture)) this.on.show({ card: this.card, box, sizes: this.same?.sizes ?? [], picture })
  }
}
