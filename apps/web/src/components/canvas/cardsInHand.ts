import type { Point, Size } from '@drillgram/model'
import type { CanvasCore, CardsHeld, ClientMeasure, PictureHeld, PictureWhileHeld } from '@drillgram/core'
import type { View } from './fit'
import { moved } from './gesture'

// Cards in a hand on the canvas that paints a picture (PaintedCanvas.vue, #119): from a press on a card
// to where it is let go. The core works out where the cards are shown and where they land
// (`core.sessions.drag`, `drop`) and what of the picture is otherwise meanwhile (`core.pictures.held`);
// here is when it is asked: once a frame, for where the hand is then. Points come in px of the canvas,
// and are the core's in px of the diagram, so that a view that moves under a resting hand moves the
// card over the diagram.

/** What is shown of cards in a hand. */
export interface InHand {
  held: CardsHeld
  picture: PictureWhileHeld
}

/** The core as a hand needs it: the session that has the cards, their picture, and how what is done is made. */
export interface HandCore {
  core: CanvasCore
  session: number
  picture: number
  measure: ClientMeasure
  /** What was done on the session is made in the workspace. */
  take(): void
}

/** The canvas a hand works on. */
export interface HandCanvas {
  /** Nothing while the core is not there. */
  core(): HandCore | undefined
  /** Nor does it come any more. */
  gone(): boolean
  camera(): View
  /** The zoom the picture is drawn at (painter.ts, `drawnAt`): what is otherwise is drawn as the rest is. */
  drawnAt(): number
  size(): Size
  /** The view moves by so many px of the canvas. */
  pan(by: Point): void
  /** The card in the hand is selected: alone, where it was not among those selected. Gives those that are, in the order they are drawn. */
  select(card: string): readonly string[]
  /** Lines laid for where the cards are now, those that are otherwise than in the picture. */
  laid(): Pick<PictureHeld, 'routes' | 'frameRoutes'>
  /** What is to be shown; nothing: all is as it was. */
  show(now: InHand | undefined): void
  /** Why nothing is moved. */
  refuse(why: string): void
  /** The cards were let go, and what that changes is made; not told where `refuse` was. */
  letGo(): void
  /** Before the browser draws next; gives how to call it off. */
  nextFrame(step: () => void): () => void
  /** The clock, for the change that is made. */
  now(): string
}

/** Why nothing is moved without the core; `gone`: it comes no more. */
export const notMoved = (gone: boolean) =>
  gone
    ? 'Nothing can be moved: a part of Drillgram did not load. Load the page anew, then try again.'
    : 'Nothing can be moved just yet: a part of Drillgram is still loading. Try again in a moment.'

export class CardsInHand {
  private readonly card: string
  private readonly on: HandCanvas
  /** Where it went down, px of the canvas. */
  private readonly pressed: Point
  /** Where the hand is, px of the canvas. */
  private at: Point
  /** Where the hand was as the card came along, px of the diagram: past what is still a press. */
  private from?: Point
  /** `waiting`: it moved, and the core is not there. */
  private state: 'pressed' | 'waiting' | 'moving' | 'over' = 'pressed'
  private callOff?: () => void
  private last?: CardsHeld

  constructor(card: string, at: Point, on: HandCanvas) {
    this.card = card
    this.pressed = this.at = at
    this.on = on
  }

  /** The hand moved. */
  move(at: Point): void {
    this.at = at
    if (this.state === 'pressed' && moved(this.pressed, at)) this.begin()
    // The core came meanwhile: the card goes on from where it is, by what the hand moves from here on.
    else if (this.state === 'waiting' && this.on.core()) this.begin()
    if (this.state === 'moving') this.soon()
  }

  /** What the hand holds on to is another picture now, or its lines are laid anew: it is shown again. */
  again(): void {
    if (this.state === 'moving') this.draw()
  }
  /** The workspace changed under the hand. */
  changed(): void {
    if (this.state === 'moving') this.step()
  }

  /** The hand lets go. */
  drop(at: Point): void {
    this.at = at
    const { on, from, state } = this
    const there = on.core()
    this.end()
    if (state !== 'moving' || !from || !there) return
    const dropped = there.core.sessions.drop(there.session, { card: this.card, from, to: this.inDiagram() }, on.now(), there.measure)
    if (!dropped || 'unported' in dropped) return
    if (dropped.moved) there.take()
    if (dropped.refused !== undefined) on.refuse(dropped.refused)
    else on.letGo()
  }

  /** It is called off: the cards are where they were. */
  cancel(): void {
    this.end()
  }

  private end(): void {
    this.callOff?.()
    this.callOff = undefined
    if (this.state === 'moving') this.on.show(undefined)
    this.state = 'over'
  }

  private begin(): void {
    const there = this.on.core()
    if (!there) {
      this.state = 'waiting'
      this.on.refuse(notMoved(this.on.gone()))
      return
    }
    this.state = 'moving'
    this.from = this.inDiagram()
    there.core.sessions.look(there.session, { do: 'select', cards: this.on.select(this.card) })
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

  /** Where the hand is now, near the edge of the canvas the view with it. */
  private step(): void {
    const there = this.on.core()
    // The core broke with the card in the hand.
    if (!there) return this.cancel()
    const by = there.core.canvas.edgePan(this.at, this.on.size())
    if (by.x !== 0 || by.y !== 0) {
      this.on.pan(by)
      this.soon()
    }
    const held = there.core.sessions.drag(there.session, { card: this.card, from: this.from!, to: this.inDiagram() }, there.measure)
    // None that is to be moved: its card is gone, or the diagram is locked now.
    if (!held || 'unported' in held) return this.cancel()
    this.last = held
    this.draw()
  }

  private draw(): void {
    const [there, held] = [this.on.core(), this.last]
    if (!there || !held) return
    const picture = there.core.pictures.held(
      {
        handle: there.picture,
        cards: held.cards.map((card) => (card.card === this.card && held.lands ? { ...card, lands: held.lands } : card)),
        ...this.on.laid(),
        zoom: this.on.drawnAt(),
      },
      there.measure,
    )
    if (!('needs' in picture)) this.on.show({ held, picture })
  }
}
