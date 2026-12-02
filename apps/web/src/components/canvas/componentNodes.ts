import type { BorderSide, Point } from '@drillgram/model'

// A UML component diagram and composite structure as the canvas and the export draw them (J109).
// A component is a classifier with UML's icon of a component in its top right corner: a box with
// two small bars on its left side. A port is a small square on its box's border. An interface a
// box or a port provides is a lollipop out of it (a line and a ball), one it requires a socket (a
// line and a half circle), the interface's name beside it: out of a port on the side it faces
// away from its box, out of any other box provided ones at the right, required ones at the left.
// An assembly connector has a ball and a socket where it joins the two. The geometry is UML's,
// drawn here from scratch.

/** UML's icon of a component, in a box of 14 by 14. */
export const COMPONENT_ICON = 'M4 1.5H13V12.5H4ZM1.5 3.5H6.5V6H1.5ZM1.5 8H6.5V10.5H1.5Z'

/** How far a lollipop or a socket stands out of its card, to its middle; its ball's and socket's radius. */
const STALK = 22
const BALL = 5
const SOCKET = 8
/** How far apart the interfaces out of one side stand. */
const STEP = 26
/** The first interface out of a side of a box (not a port): this far from its top. */
const FIRST = 28

const r = (value: number) => Math.round(value * 10) / 10

/** An interface drawn out of a card: its line, its ball or socket, its name. In the card's own coordinates. */
export interface InterfaceSign {
  name: string
  way: 'provided' | 'required'
  /** The line out of the card. */
  stalk: string
  /** A provided one's ball. */
  ball?: { cx: number; cy: number; r: number }
  /** A required one's half circle, open away from the card. */
  socket?: string
  /** Its name, beside the ball or the socket, away from the card. */
  label: { x: number; y: number; anchor: 'start' | 'middle' | 'end' }
}

const OUTWARDS: Record<BorderSide, Point> = { right: { x: 1, y: 0 }, left: { x: -1, y: 0 }, top: { x: 0, y: -1 }, bottom: { x: 0, y: 1 } }

/** A half circle around a middle, open towards `open` (a unit vector): what holds a ball. */
function halfCircle(middle: Point, open: Point, radius: number): string {
  const points: Point[] = []
  // From one side round the back to the other: the back is opposite to where it opens.
  for (let step = 0; step <= 8; step++) {
    const angle = -Math.PI / 2 + (Math.PI * step) / 8
    const back = Math.cos(angle)
    const across = Math.sin(angle)
    points.push({ x: middle.x - open.x * radius * back - open.y * radius * across, y: middle.y - open.y * radius * back + open.x * radius * across })
  }
  return `M ${points.map((p) => `${r(p.x)} ${r(p.y)}`).join(' L ')}`
}

/** One interface out of a point of a card's border, outwards. */
function sign(name: string, way: InterfaceSign['way'], from: Point, out: Point): InterfaceSign {
  const middle = { x: from.x + out.x * STALK, y: from.y + out.y * STALK }
  const room = way === 'provided' ? BALL : SOCKET
  // The line runs up to the ball; into the socket, up to its back.
  const end = { x: middle.x - out.x * room, y: middle.y - out.y * room }
  const beyond = { x: middle.x + out.x * (SOCKET + 4), y: middle.y + out.y * (SOCKET + 4) }
  const anchor = out.x > 0 ? 'start' : out.x < 0 ? 'end' : 'middle'
  return {
    name,
    way,
    stalk: `M ${r(from.x)} ${r(from.y)} L ${r(end.x)} ${r(end.y)}`,
    ...(way === 'provided' ? { ball: { cx: r(middle.x), cy: r(middle.y), r: BALL } } : { socket: halfCircle(middle, out, SOCKET) }),
    label: { x: r(beyond.x), y: r(beyond.y + (out.y > 0 ? 6 : out.y < 0 ? -2 : 0)), anchor },
  }
}

/**
 * The interfaces a card provides and requires, as they are drawn out of it. A port's (`side`: the
 * side of its box's border it stands on) all come out of the side away from its box, fanned
 * around its middle; any other card's provided ones out of its right side, required ones out of
 * its left, one under the other from the top.
 */
export function interfaceSigns(
  size: { width: number; height: number },
  interfaces: { provided?: readonly string[]; required?: readonly string[] },
  side?: BorderSide,
): InterfaceSign[] {
  const all = [...(interfaces.provided ?? []).map((name) => ({ name, way: 'provided' as const })), ...(interfaces.required ?? []).map((name) => ({ name, way: 'required' as const }))]
  if (side) {
    const out = OUTWARDS[side]
    const middle = { x: size.width / 2 + (out.x * size.width) / 2, y: size.height / 2 + (out.y * size.height) / 2 }
    // Side by side along that side, around its middle.
    return all.map(({ name, way }, at) => {
      const shift = (at - (all.length - 1) / 2) * STEP
      return sign(name, way, { x: middle.x + Math.abs(out.y) * shift, y: middle.y + Math.abs(out.x) * shift }, out)
    })
  }
  const column = (way: InterfaceSign['way'], x: number, out: Point) =>
    all.filter((each) => each.way === way).map(({ name }, at) => sign(name, way, { x, y: Math.min(FIRST + at * STEP, size.height - 6) }, out))
  return [...column('provided', size.width, OUTWARDS.right), ...column('required', 0, OUTWARDS.left)]
}

/** Where along a line, as a part of its length, an assembly's ball and socket may go: the middle first. */
const ALONG = [0.5, 0.35, 0.65, 0.2, 0.8]

/** The point at a part of a line's length, and the way the line runs there. */
function pointAlong(points: readonly Point[], part: number): { at: Point; d: Point } {
  const lengths = points.slice(1).map((p, i) => Math.hypot(p.x - points[i]!.x, p.y - points[i]!.y))
  let left = lengths.reduce((sum, length) => sum + length, 0) * part
  for (const [i, length] of lengths.entries()) {
    if (left > length && i < lengths.length - 1) {
      left -= length
      continue
    }
    const [a, b] = [points[i]!, points[i + 1]!]
    const d = length === 0 ? { x: 1, y: 0 } : { x: (b.x - a.x) / length, y: (b.y - a.y) / length }
    return { at: { x: a.x + d.x * Math.min(left, length), y: a.y + d.y * Math.min(left, length) }, d }
  }
  return { at: points[0]!, d: { x: 1, y: 0 } }
}

/**
 * The ball and the socket of an assembly connector (J109) on its line: the ball the target's (it
 * provides), the socket the source's (it requires), open towards the target. In the middle of the
 * line, unless the line's label is there (`clear`, its box): then the first place along the line
 * clear of it.
 */
export function assemblySign(
  points: readonly Point[],
  clear?: { x: number; y: number; width: number; height: number },
): { ball: { cx: number; cy: number; r: number }; socket: string } | undefined {
  if (points.length < 2) return undefined
  const room = SOCKET + 2
  const free = (at: Point) =>
    !clear || at.x + room < clear.x || at.x - room > clear.x + clear.width || at.y + room < clear.y || at.y - room > clear.y + clear.height
  const places = ALONG.map((part) => pointAlong(points, part))
  const { at, d } = places.find((place) => free(place.at)) ?? places[0]!
  return { ball: { cx: r(at.x), cy: r(at.y), r: BALL }, socket: halfCircle(at, d, SOCKET) }
}

/** The signs of the notation the key tells apart, in its order; each drawn in a box of 20 by 14. */
export const STRUCTURE_KEY_SIGNS = ['component', 'part', 'port', 'provided', 'required', 'assembly', 'delegation', 'connector'] as const
export type StructureKeySign = (typeof STRUCTURE_KEY_SIGNS)[number]

/** The parts of a sign of the key: what is filled with the line's colour, what is hollow. */
export function structureKeyParts(sign: StructureKeySign): { d: string; fill: 'line' | 'none' | 'canvas' }[] {
  switch (sign) {
    case 'component':
      return [{ d: 'M1 1H19V13H1Z', fill: 'none' }, { d: 'M12 3.5H17V9.5H12ZM10.5 4.5H13V5.8H10.5ZM10.5 7H13V8.3H10.5Z', fill: 'none' }]
    case 'part':
      return [{ d: 'M1 1H19V13H1Z', fill: 'none' }, { d: 'M4 5H16M4 9H12', fill: 'none' }]
    case 'port':
      return [{ d: 'M1 4H11V13H1Z', fill: 'none' }, { d: 'M7 1.5H12.5V7H7Z', fill: 'canvas' }]
    case 'provided':
      return [{ d: 'M1 7H10', fill: 'none' }, { d: 'M10 7A4 4 0 1 0 18 7A4 4 0 1 0 10 7Z', fill: 'canvas' }]
    case 'required':
      return [{ d: 'M1 7H11', fill: 'none' }, { d: 'M17 1.5A5.5 5.5 0 0 0 17 12.5', fill: 'none' }]
    case 'assembly':
      return [{ d: 'M0 7H20', fill: 'none' }, { d: 'M10 2A5 5 0 0 0 10 12', fill: 'none' }, { d: 'M9.5 7A3 3 0 1 0 15.5 7A3 3 0 1 0 9.5 7Z', fill: 'canvas' }]
    case 'delegation':
      return [{ d: 'M0 7H19', fill: 'none' }, { d: 'M14 3.5L19 7L14 10.5', fill: 'none' }]
    case 'connector':
      return [{ d: 'M0 7H20', fill: 'none' }]
  }
}
