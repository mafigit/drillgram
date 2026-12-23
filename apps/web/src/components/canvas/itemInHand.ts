import type { ItemPull } from '@drillgram/core'
import type { Point } from '@drillgram/model'
import { notMoved } from './cardsInHand'
import type { HandCanvas } from './cardsInHand'
import { moved } from './gesture'
import type { Grip } from './grip'

// A message of a sequence diagram dragged to another row (J107), or a message or a state change of a
// timing diagram to another time (J115), on the canvas that paints a picture (PaintedCanvas.vue): from
// the press on it to where it is let go. Which way it goes and where it lands the core says
// (`core.sessions.dragItem`, `dropItem`); here is when it is asked: once a frame, for where the hand is
// then. Points come in px of the canvas, and are the core's in px of the diagram. On Vue Flow's canvas
// its layers do this (InteractionLayer.vue, TimingLayer.vue).

/** The canvas it is dragged on. */
export interface ItemCanvas extends Pick<HandCanvas, 'core' | 'gone' | 'camera' | 'refuse' | 'nextFrame' | 'now'> {
  /** How far it is to be shown from where it stands, px of the diagram; nothing: it is where it was. */
  show(by: Point | undefined): void
  /** It hardly moved: that was a press on it, for which no click comes. */
  press(): void
}

export class ItemInHand implements Grip {
  private readonly item: ItemPull['item']
  private readonly on: ItemCanvas
  /** Where it went down, and where the hand is, px of the canvas. */
  private readonly pressed: Point
  private at: Point
  /** Where it went down, px of the diagram. */
  private readonly from: Point
  private state: 'pressed' | 'dragged' | 'over' = 'pressed'
  private callOff?: () => void

  constructor(item: ItemPull['item'], at: Point, on: ItemCanvas) {
    this.item = item
    this.on = on
    this.pressed = this.at = at
    this.from = this.inDiagram()
  }

  move(at: Point): void {
    this.at = at
    if (this.state === 'pressed' && moved(this.pressed, at)) {
      this.state = this.on.core() ? 'dragged' : 'over'
      if (this.state === 'over') this.on.refuse(notMoved(this.on.gone()))
    }
    if (this.state === 'dragged') this.soon()
  }

  /** The workspace changed under the hand. */
  changed(): void {
    if (this.state === 'dragged') this.step()
  }
  /** Lines laid anew are none of it: it is shown as it was. */
  again(): void {
    this.changed()
  }

  drop(at: Point): void {
    this.at = at
    const [there, { state }] = [this.on.core(), this]
    this.end()
    if (state !== 'dragged' || !there) return
    const dropped = there.core.sessions.dropItem(there.session, this.pull(), this.on.now(), there.measure)
    if (!dropped || 'unported' in dropped) return
    if (dropped.press) this.on.press()
    if (dropped.refused !== undefined) this.on.refuse(dropped.refused)
    if (dropped.moved) there.take()
  }

  cancel(): void {
    this.end()
  }

  private end(): void {
    this.callOff?.()
    this.callOff = undefined
    if (this.state === 'dragged') this.on.show(undefined)
    this.state = 'over'
  }

  private inDiagram(): Point {
    const { x, y, zoom } = this.on.camera()
    return { x: (this.at.x - x) / zoom, y: (this.at.y - y) / zoom }
  }
  private pull = (): ItemPull => ({ item: this.item, from: this.from, to: this.inDiagram() })

  private soon(): void {
    this.callOff ??= this.on.nextFrame(() => {
      this.callOff = undefined
      this.step()
    })
  }

  private step(): void {
    const there = this.on.core()
    const held = there?.core.sessions.dragItem(there.session, this.pull(), there.measure)
    // None that is to be moved: it is gone, or the diagram is locked now.
    if (!held || 'unported' in held) return this.cancel()
    this.on.show(held.by)
  }
}
