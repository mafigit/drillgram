import type { Point } from '@drillgram/model'
import type { Box } from '../../scene/picture'

// The dots that run along the lines of what is selected, on the canvas that paints (painter.ts). In the
// painting they would be painted with each frame, and the whole painting looked through for it: 5 ms
// of each for two lines at 1,000 cards, 13 far out. So they are strips over it, one for each straight
// piece of a line, with a row of dots in it that is moved by one dot and begins again: the browser
// moves that by itself, without the page. Where they cannot run the dots in the painting stand
// (main.css `.connection-flow`): for a reader who asked for less motion, where many lines are
// selected, for a line in the hand.

/** From a dot to the next along the line, px of the diagram: the dashes of `.connection-flow`. */
export const PERIOD = 12.1
/** How wide a strip is (main.css): room for a dot, and even, so that it begins on a whole pixel where its line does. */
const WIDE = 4
/** With more lines than this the dots stand: each piece of each is a layer of the page. */
export const MANY = 24

/** A straight piece of a line: where it begins, how long it is, the way it goes (degrees) and how far along the line it begins. */
export interface Stretch extends Point {
  length: number
  turn: number
  from: number
}

/** The points a path runs straight between, a bend as two short pieces; nothing, where it is another one than routePath.ts makes. */
function pointsOf(d: string): Point[] | undefined {
  const parts = [...d.matchAll(/([a-zA-Z])([^a-zA-Z]*)/g)].map(([, how, rest]) => ({ how, at: (rest!.match(/-?[\d.]+(?:e-?\d+)?/g) ?? []).map(Number) }))
  const points: Point[] = []
  for (const { how, at } of parts) {
    if (how === 'Q' && at.length === 4) {
      const [from, corner, to] = [points.at(-1)!, { x: at[0]!, y: at[1]! }, { x: at[2]!, y: at[3]! }]
      points.push({ x: (from.x + 2 * corner.x + to.x) / 4, y: (from.y + 2 * corner.y + to.y) / 4 }, to)
    } else if ((how === 'M' && points.length === 0) || (how === 'L' && points.length > 0)) {
      if (at.length !== 2) return undefined
      points.push({ x: at[0]!, y: at[1]! })
    } else return undefined
  }
  return points
}

/** The parts of the way from `a` to `b` that lie in none of the boxes, each from and to a share of it. */
function clearOf(a: Point, b: Point, boxes: readonly Box[]): [number, number][] {
  let clear: [number, number][] = [[0, 1]]
  for (const box of boxes) {
    let [enters, leaves] = [0, 1]
    for (const [from, to, low, high] of [[a.x, b.x, box.x, box.x + box.width], [a.y, b.y, box.y, box.y + box.height]] as const) {
      if (from === to) {
        if (from <= low || from >= high) enters = 2
        continue
      }
      const [first, second] = [(low - from) / (to - from), (high - from) / (to - from)]
      enters = Math.max(enters, Math.min(first, second))
      leaves = Math.min(leaves, Math.max(first, second))
    }
    if (enters >= leaves) continue
    clear = clear.flatMap(([from, to]): [number, number][] => [[from, Math.min(to, enters)], [Math.max(from, leaves), to]]).filter(([from, to]) => to > from)
  }
  return clear
}

/** The straight pieces of a line's path that are to be seen, those under `over` left out; nothing, where it is no row of straight pieces and bends. */
export function stretchesOf(d: string, over: readonly Box[]): Stretch[] | undefined {
  const points = pointsOf(d)
  if (!points) return undefined
  let along = 0
  return points.slice(1).flatMap((b, at) => {
    const a = points[at]!
    const [whole, from] = [Math.hypot(b.x - a.x, b.y - a.y), along]
    along += whole
    if (whole === 0) return []
    const turn = (Math.atan2(b.y - a.y, b.x - a.x) * 180) / Math.PI
    return clearOf(a, b, over).map(([begins, ends]) => ({ x: a.x + (b.x - a.x) * begins, y: a.y + (b.y - a.y) * begins, length: whole * (ends - begins), turn, from: from + whole * begins }))
  })
}

/** A line that shows which way it runs: what is painted of it, and what lies over it there. */
export interface Runs {
  id: string
  element: SVGElement
  over: () => readonly Box[]
}

export class RunningDots {
  private readonly there = new Map<string, { element: SVGElement; strips?: HTMLElement }>()
  private readonly host: HTMLElement

  constructor(host: HTMLElement) {
    this.host = host
  }

  /** The dots run along these lines from now on, and along no other. */
  run(lines: readonly Runs[]): void {
    const now = new Map(lines.length > MANY ? [] : lines.map((line) => [line.id, line]))
    for (const [id, { element, strips }] of this.there) {
      if (now.get(id)?.element === element) continue
      element.classList.remove('is-running')
      strips?.remove()
      this.there.delete(id)
    }
    for (const { id, element, over } of now.values()) if (!this.there.has(id)) this.there.set(id, { element, strips: this.stripsOf(id, element, over) })
  }

  private stripsOf(id: string, element: SVGElement, over: Runs['over']): HTMLElement | undefined {
    const d = element.querySelector(':scope > path')?.getAttribute('d')
    const stretches = d ? stretchesOf(d, over()) : undefined
    if (!stretches) return undefined
    const { ownerDocument: page } = element
    const strips = page.createElement('div')
    strips.dataset.runs = id
    if (element.dataset.colour) strips.style.setProperty('--dots', `var(--line-${element.dataset.colour})`)
    for (const { x, y, length, turn, from } of stretches) {
      const [strip, dots] = [page.createElement('div'), page.createElement('div')]
      Object.assign(strip.style, { left: `${x}px`, top: `${y - WIDE / 2}px`, width: `${length}px`, transform: `rotate(${turn}deg)` })
      dots.className = 'canvas-dots'
      dots.style.backgroundPositionX = `${-((from + PERIOD / 2) % PERIOD)}px`
      strip.append(dots)
      strips.append(strip)
    }
    element.classList.add('is-running')
    this.host.append(strips)
    return strips
  }
}
