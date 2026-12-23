import type { Routes } from 'tidy-layout'
import type { RouteAsk } from './lineRouter'

// On a large diagram the lines take seconds to lay, and only a few of them are in sight. Those are
// laid first, by themselves: the cards in sight and the lines between two of them, in a tenth of a
// second. Lines from out of sight have no say in it, so some run elsewhere once all are laid: of 100
// on the screen 0 to 2 where most join neighbours, 2 to 10 where many cross the diagram. Without this
// 9 to 20 of those did, from straight through the cards (measured on 1,000 cards, 2026-12-23).

type Box = { x: number; y: number; width: number; height: number }

/**
 * The most cards times connections laid as a whole alone: up to here all lines are there within
 * 0.2 s, and to lay some of them first shows nothing sooner (WebAssembly, 2026-12-23: 225 cards
 * with 300 lines took 70 to 220 ms, 480 with 630 250 to 1,000).
 */
const WHOLE_AT_ONCE = 60_000

/**
 * How far round what is in sight the cards and their lines count, px of the diagram: a card and a half.
 * A line runs along the edge of the canvas too, and went straight through the card just beyond it.
 */
const AROUND = 400

const work = ({ request }: RouteAsk) => request.cards.length * request.connections.length

/** An ask for some of another's lines: which they are, by their index there, and the answer to it as one to the other, without the rest. */
export interface PartAsk {
  ask: RouteAsk
  lines: readonly number[]
  answered: (answer: Routes) => Routes
}

/**
 * What is asked for the lines in sight ahead of all: the cards and names in sight and a little
 * around it (`AROUND`), the lines between two such cards, and the frames there. None where the
 * whole is laid as soon, or where the part is more than half of the work.
 */
export function askInSight(whole: RouteAsk, sight: Box): PartAsk | undefined {
  if (work(whole) <= WHOLE_AT_ONCE) return undefined
  const [left, top, right, bottom] = [sight.x - AROUND, sight.y - AROUND, sight.x + sight.width + AROUND, sight.y + sight.height + AROUND]
  const seen = (box: Box) => box.x < right && left < box.x + box.width && box.y < bottom && top < box.y + box.height
  const { request, keepOff } = whole
  const cards = request.cards.filter(seen)
  const there = new Set(cards.map((card) => card.id))
  const lines = request.connections.flatMap(({ from, to }, i) => (there.has(from) && there.has(to) ? [i] : []))
  if (lines.length === 0) return undefined
  const frames = keepOff?.frames.flatMap((frame, i) => (seen(frame) ? [i] : []))
  const ask: RouteAsk = {
    request: { ...request, cards, connections: lines.map((i) => request.connections[i]!) },
    ...(keepOff && frames && {
      keepOff: { frames: frames.map((i) => keepOff.frames[i]!), holding: lines.map((line) => (keepOff.holding[line] ?? []).flatMap((frame) => (frames.includes(frame) ? [frames.indexOf(frame)] : []))) },
    }),
  }
  if (work(ask) * 2 > work(whole)) return undefined
  const answered = (answer: Routes): Routes => {
    const routes: Routes['routes'] = request.connections.map(() => [])
    const labels: Routes['labels'] = request.connections.map(() => null)
    lines.forEach((line, i) => {
      routes[line] = answer.routes[i] ?? []
      labels[line] = answer.labels[i] ?? null
    })
    return { routes, labels }
  }
  return { ask, lines, answered }
}
