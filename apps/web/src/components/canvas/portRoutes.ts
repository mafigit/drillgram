import { ByPlace, portSide } from '@drillgram/model'
import type { Point } from '@drillgram/model'
import type { Box } from './geometry'

// The layout engine routes lines between cards that neither overlap nor touch. A port stands on its
// owner's border, half in it, and a container (a SysML part drawn in its owner's card) holds cards:
// both overlap. So the engine is asked about stand-ins (`portRequest`):
// - a line ends at the half of its port off its owner's border, a pixel clear of the owner, which
//   stays a card in the way: the line comes to the port from outside the owner (from inside, where
//   the other end is in the owner). Its end is put back on the port's border (`onPort`);
// - a container is its head only, the keyword and name above what it holds: lines run in and out of
//   it as across a frame, around what it holds.
// Whatever still overlaps is left out, and with it a line it ends; that line runs from border to
// border, as without the engine.

export interface RouteCard extends Box {
  id: string
}

export interface RouteLine {
  from: string
  to: string
}

/** What a view's cards are to each other: whose border a port stands on, which card holds a card. */
export interface CardsAround {
  /** The owner of each port, by the port's id. */
  owners: ReadonlyMap<string, string>
  /** The container each card stands in, by its id. */
  containers: ReadonlyMap<string, string>
  /** How tall a container's head is, above what it holds. */
  head: number
}

/** What the engine is asked, and how each line's route is drawn from its answer. */
export interface PortRequest {
  cards: RouteCard[]
  /** Per line, in the order given: its ends as the engine knows them, or none where it cannot route it. */
  ends: ({ from: string; to: string } | undefined)[]
  /** A route of the engine for the line at that index, its ends put back on the ports. */
  drawn: (line: number, route: readonly Point[]) => Point[]
}

/** The room kept between a port's half and its owner, or the port beside it. */
const CLEAR = 1

/** The id of the half of a port the engine routes a line to. */
const halfId = (port: string, inward: boolean) => `\u0000port ${port} ${inward ? 'in' : 'out'}`
const headId = (container: string) => `\u0000head ${container}`

/** The part of a port off its owner's border, outward or inward, clear of the owner and of a port beside it. */
export function portHalf(port: Box, owner: Box, inward: boolean): Box | undefined {
  const side = portSide(owner, port)
  const level = side === 'top' || side === 'bottom'
  // Along the side: a pixel in at each end, so that ports side by side do not touch.
  const along = level ? { x: port.x + CLEAR, width: port.width - 2 * CLEAR } : { y: port.y + CLEAR, height: port.height - 2 * CLEAR }
  const border = { left: owner.x, right: owner.x + owner.width, top: owner.y, bottom: owner.y + owner.height }[side]
  // Whether the half wanted lies before the border on its axis (to the left of it, above it).
  const before = (side === 'left' || side === 'top') !== inward
  const [start, end] = level ? [port.y, port.y + port.height] : [port.x, port.x + port.width]
  const [from, to] = before ? [start, border - CLEAR] : [border + CLEAR, end]
  if (to - from <= 0 || (along.width ?? along.height)! <= 0) return undefined
  return level ? { x: along.x!, width: along.width!, y: from, height: to - from } : { y: along.y!, height: along.height!, x: from, width: to - from }
}

/** The gap between two boxes, as the engine measures it: zero or less where they touch or overlap. */
const gap = (a: Box, b: Box) => Math.max(b.x - (a.x + a.width), a.x - (b.x + b.width), b.y - (a.y + a.height), a.y - (b.y + b.height))

/**
 * An end of a route put on a port's border: the last piece of the route runs on or back the pixel
 * between the half it was laid to and the border, the way it runs.
 */
function endOn(route: Point[], at: number, port: Box): void {
  const [end, next] = [route[at]!, route[at === 0 ? 1 : at - 1]]
  if (!next) return
  if (next.x === end.x && next.y !== end.y) route[at] = { x: end.x, y: next.y < end.y ? port.y : port.y + port.height }
  else if (next.y === end.y && next.x !== end.x) route[at] = { x: next.x < end.x ? port.x : port.x + port.width, y: end.y }
}

/**
 * The cards and lines to ask the layout engine about where lines end at ports and cards stand in
 * containers (see the top of this file). `cards` are all cards to route among, ports and
 * containers too.
 */
export function portRequest(cards: readonly RouteCard[], lines: readonly RouteLine[], around: CardsAround): PortRequest {
  const byId = new Map(cards.map((card) => [card.id, card]))
  const holders = new Set(around.containers.values())
  /** Whether a card stands in another, however deep; a port as its owner does. */
  const isIn = (id: string, outer: string) => {
    let at: string | undefined = around.owners.get(id) ?? id
    for (let steps = 0; at !== undefined && steps <= byId.size; steps++) {
      at = around.containers.get(at)
      if (at === outer) return true
    }
    return false
  }
  const asked = new Map<string, RouteCard>()
  for (const card of cards) {
    if (around.owners.has(card.id)) continue
    if (holders.has(card.id)) asked.set(headId(card.id), { id: headId(card.id), x: card.x, y: card.y, width: card.width, height: Math.min(card.height, around.head - 2 * CLEAR) })
    else asked.set(card.id, card)
  }
  // Each end of each line: the card itself, or the half of its port towards the other end.
  const endOf = (id: string, other: string): string | undefined => {
    const owner = around.owners.get(id)
    if (owner === undefined) return holders.has(id) ? undefined : byId.has(id) ? id : undefined
    const [port, box] = [byId.get(id), byId.get(owner)]
    if (!port || !box) return undefined
    const inward = isIn(other, owner)
    const half = portHalf(port, box, inward)
    if (!half) return undefined
    const key = halfId(id, inward)
    asked.set(key, { id: key, ...half })
    return key
  }
  let ends = lines.map((line) => {
    const [from, to] = [endOf(line.from, line.to), endOf(line.to, line.from)]
    return from !== undefined && to !== undefined && from !== to ? { from, to } : undefined
  })
  // What still overlaps goes: a card no line ends at first, else the later one with its lines.
  const all = [...asked.values()]
  const places = new ByPlace(all)
  const gone = new Set<string>()
  for (const [i, a] of all.entries()) {
    if (gone.has(a.id)) continue
    for (const j of places.near(a, 0)) {
      const b = all[j]!
      if (gone.has(a.id)) break
      if (j <= i || gone.has(b.id) || gap(a, b) > 0) continue
      const ending = (id: string) => ends.some((end) => end?.from === id || end?.to === id)
      const going = ending(b.id) && !ending(a.id) ? a.id : b.id
      gone.add(going)
      ends = ends.map((end) => (end && (end.from === going || end.to === going) ? undefined : end))
    }
  }
  const kept = all.filter((card) => !gone.has(card.id))
  return {
    cards: kept,
    ends,
    drawn: (line, route) => {
      const points = route.map((point) => ({ ...point }))
      const { from, to } = lines[line]!
      const [start, end] = [byId.get(from), byId.get(to)]
      if (points.length >= 2 && around.owners.has(from) && start) endOn(points, 0, start)
      if (points.length >= 2 && around.owners.has(to) && end) endOn(points, points.length - 1, end)
      return points
    },
  }
}
