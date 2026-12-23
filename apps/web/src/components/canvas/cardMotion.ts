import type { Box, Piece } from '../../scene/picture'

// How cards move by themselves on the canvas that paints (DisplayCanvas.vue, #105): on the spot while
// the layout engine works ("Arrange"), and from where they were to where they are after it, and after a
// step in the history. As on Vue Flow's canvas, where main.css has it (`.is-thinking`, `.is-gliding`).
//
// A card is two things here, what is painted of it and the element that stands over that: both are
// played the same, by the browser, which needs no script for a step of it. The picture is the new one
// from the start, so whoever ends a motion has each card in its place.

/** Of more cards in sight none moves by itself: each frame would paint them all anew. With 200 on their way at once a frame took as long as with none. */
export const MOST = 300

const GLIDE = { duration: 600, easing: 'cubic-bezier(0.22, 1, 0.36, 1)', fill: 'backwards' } as const
const SHUFFLE = { duration: 900, iterations: Infinity } as const
const ON_THE_SPOT = ['', 'translate(3px, -5px) rotate(-1.2deg) scale(1.03)', 'translate(-3px, 3px) rotate(0.9deg) scale(0.99)', 'translate(-4px, -3px) rotate(-0.6deg) scale(1.02)', '']

/** Where a card comes from, seen from where it is, or that it moves on the spot; `turn`: which it is of all, as they go one a little after the other. */
export type Motion = { turn: number } & ({ by: { x: number; y: number } } | { around: { x: number; y: number } })

const middle = ({ x, y, width, height }: Box) => ({ x: x + width / 2, y: y + height / 2 })

/** Whether a piece is a card, which has a place of its own. */
export const isCard = ({ of, rect }: Piece): boolean => rect !== undefined && ['card', 'port', 'note'].includes(of)

/** The cards that stand elsewhere than before, and how far off they were. By their middles: one that is another size too is so from the start. */
export function cardsElsewhere(before: readonly Piece[], after: readonly Piece[]): Map<string, { from: Box; to: Box; by: { x: number; y: number }; turn: number }> {
  const were = new Map(before.filter(isCard).map(({ id, rect }) => [id, rect!]))
  const elsewhere = new Map<string, { from: Box; to: Box; by: { x: number; y: number }; turn: number }>()
  after.filter(isCard).forEach(({ id, rect }, turn) => {
    const [from, to] = [were.get(id), rect!]
    if (!from) return
    const [a, b] = [middle(from), middle(to)]
    if (a.x !== b.x || a.y !== b.y) elsewhere.set(id, { from, to, by: { x: a.x - b.x, y: a.y - b.y }, turn })
  })
  return elsewhere
}

/** What the browser plays of a motion. Painted, a card turns about a point of the diagram; its element about its own middle. */
function play(element: Element, motion: Motion): Animation {
  if ('by' in motion) return element.animate([{ transform: `translate(${motion.by.x}px, ${motion.by.y}px)` }, { transform: 'translate(0px, 0px)' }], { ...GLIDE, delay: 50 * (motion.turn % 4) })
  const { x, y } = motion.around
  const about = (step: string) => (element instanceof SVGElement ? `translate(${x}px, ${y}px) ${step} translate(${-x}px, ${-y}px)` : step || 'none')
  return element.animate(ON_THE_SPOT.map((step) => ({ transform: about(step), easing: 'ease-in-out' })), { ...SHUFFLE, delay: -300 * (motion.turn % 3) })
}

export class CardMotion {
  private motions: ReadonlyMap<string, Motion> = new Map()
  private readonly playing = new Map<string, Map<Element, Animation>>()

  /** These move from now on, and no others. */
  begin(motions: ReadonlyMap<string, Motion>): void {
    this.end()
    this.motions = motions
  }

  /** Whether any is on its way. */
  get any(): boolean {
    return [...this.playing.values()].some((mine) => [...mine.values()].some(({ playState }) => playState !== 'finished'))
  }

  /** An element of a card, there since now: it moves as the card does, from where that is by now. */
  on(id: string, element: Element): void {
    const motion = this.motions.get(id)
    const mine = this.playing.get(id) ?? new Map<Element, Animation>()
    if (!motion || mine.has(element)) return
    this.playing.set(id, mine)
    const [other] = mine.values()
    const animation = play(element, motion)
    if (other) animation.currentTime = other.currentTime
    mine.set(element, animation)
  }

  /** How far a card is seen from where it is. */
  off(id: string): { x: number; y: number } {
    const motion = this.motions.get(id)
    const [animation] = this.playing.get(id)?.values() ?? []
    if (!animation || !motion || !('by' in motion)) return { x: 0, y: 0 }
    const left = 1 - (animation.effect?.getComputedTiming().progress ?? 1)
    return { x: motion.by.x * left, y: motion.by.y * left }
  }

  /** All stand where they are. */
  end(): void {
    for (const mine of this.playing.values()) for (const animation of mine.values()) animation.cancel()
    this.playing.clear()
    this.motions = new Map()
  }
}
