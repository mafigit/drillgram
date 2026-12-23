import type { Point } from '@drillgram/model'
import type { LineDropped, LineHeld } from '@drillgram/core'
import type { HandCanvas, HandCore } from './cardsInHand'
import { moved } from './gesture'
import type { Grip } from './grip'

// A line in a hand on the canvas that paints a picture (PaintedCanvas.vue, #119): from a press on a
// card's handle to where it is let go. Which card takes its end, and what it makes there, the core says
// (`core.sessions.connect`, `connected`); here is when it is asked: with every move, as a step costs what
// is near the hand, and with every frame while the view goes along at the edge. Points come in px of the
// canvas, and are the core's in px of the diagram.

/** The canvas a line is drawn on. */
export interface LineCanvas extends Pick<HandCanvas, 'core' | 'gone' | 'camera' | 'size' | 'pan' | 'refuse' | 'nextFrame' | 'now'> {
  /** What is to be shown; nothing: no line is in the hand any more. */
  show(now: LineHeld | undefined): void
  /** What the line made that was let go, once it is made. */
  drawn(made: LineDropped): void
}

/** Why no line is drawn without the core; `gone`: it comes no more. */
export const notDrawn = (gone: boolean) =>
  gone
    ? 'No line can be drawn: a part of Drillgram did not load. Load the page anew, then try again.'
    : 'No line can be drawn just yet: a part of Drillgram is still loading. Try again in a moment.'

export class LineInHand implements Grip {
  private readonly card: string
  private readonly on: LineCanvas
  /** Where it went down, and where the hand is, px of the canvas. */
  private readonly pressed: Point
  private at: Point
  private state: 'pressed' | 'drawing' | 'over' = 'pressed'
  private callOff?: () => void
  private last?: LineHeld

  constructor(card: string, at: Point, on: LineCanvas) {
    this.card = card
    this.pressed = this.at = at
    this.on = on
  }

  move(at: Point): void {
    this.at = at
    if (this.state === 'pressed' && moved(this.pressed, at)) this.begin()
    if (this.state === 'drawing') this.step()
  }

  drop(at: Point): void {
    const { on } = this
    if (this.state === 'drawing') this.move(at)
    const [there, line, state] = [on.core(), this.line(), this.state]
    this.end()
    if (state !== 'drawing' || !there) return
    const made = there.core.sessions.connected(there.session, line, on.now(), there.measure)
    if (!made || 'unported' in made) return
    if (made.line !== undefined) there.take()
    on.drawn(made)
  }

  cancel(): void {
    this.end()
  }

  private begin(): void {
    this.state = this.on.core() ? 'drawing' : 'over'
    if (this.state === 'over') this.on.refuse(notDrawn(this.on.gone()))
  }

  private end(): void {
    this.callOff?.()
    if (this.last) this.on.show(undefined)
    this.last = undefined
    this.state = 'over'
  }

  /** The line as the core is asked for it: that it had left its card the step before said. */
  private line() {
    const { x, y, zoom } = this.on.camera()
    return { card: this.card, to: { x: (this.at.x - x) / zoom, y: (this.at.y - y) / zoom }, left: this.last?.left ?? false }
  }

  private step(): void {
    const there = this.on.core()
    // The core broke with the line in the hand.
    if (!there) return this.cancel()
    this.atEdge(there)
    const held = there.core.sessions.connect(there.session, this.line(), there.measure)
    // None starts here: the card is gone, or the diagram is locked now.
    if (!held || 'unported' in held) return this.cancel()
    this.last = held
    this.on.show(held)
  }

  /** Near the edge of the canvas the view goes along, with every frame until the hand leaves it. */
  private atEdge({ core }: HandCore): void {
    this.callOff ??= this.on.nextFrame(() => {
      this.callOff = undefined
      const by = core.canvas.edgePan(this.at, this.on.size())
      if (by.x === 0 && by.y === 0) return
      this.on.pan(by)
      this.step()
    })
  }
}

/** The line as it is drawn while the hand has it: out of the card's right side, to where the hand is. */
export function handLine({ from, to }: Pick<LineHeld, 'from' | 'to'>): string {
  const across = to.x - from.x
  // Back over the card it bows out of the card first.
  const bow = across >= 0 ? across / 2 : 6.25 * Math.sqrt(-across)
  return `M${from.x},${from.y} C${from.x + bow},${from.y} ${to.x - bow},${to.y} ${to.x},${to.y}`
}
