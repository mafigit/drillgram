import type { Point, Size } from '../diagram/workspace'
import { isSysmlPin } from '../sysml/behaviour'

// UML 8/15: the component diagram and the composite structure diagram (UML 2.5.1, chapter 11) on
// the box model. A component is a classifier (`Component` in `UML_CLASSIFIERS`): a box drawn with
// its compartments, «component» and UML's icon of a component. A C4 container can be one too.
//
// - **A port is a box** with the metaclass `Port`, a part of the box it is a port of (its parent).
//   On a view that shows that box too, its small card is stuck on the box's border (`View.attached`,
//   as a sticky note is stuck on a card): it goes where the box goes, and stays on its border when
//   the box is resized or the port is dragged (`keptPorts`, ports.ts). Where its box is not on the
//   view (the view inside the box, its composite structure), it is a loose card as any part.
// - **A part is a box** with the metaclass `Property`, inside the box it is a part of: drawn
//   `engine : Engine [2]`, its type and its multiplicity. A port has a type and a multiplicity too.
// - **Interfaces** a box or a port provides or requires are named in its `uml` data (`provided`,
//   `required`): a lollipop or a socket each, the interface's name beside it. A box named so may be
//   an `Interface` of the model; nothing makes it one.
// - **A connector** is a connection with the metaclass `Connector`, between parts and ports. Its
//   `kind` is `assembly` (drawn with a ball and a socket where it joins what is required to what is
//   provided: from the box that requires to the one that provides) or `delegation` (an open arrow,
//   «delegate»: from the port of the box outside to the part or port inside that does the work);
//   without, a plain line. UML derives the kind from the ends; here it is said, as a tool draws it.

/** The classifiers a component diagram brings (`UML_CLASSIFIERS` has them after the class diagram's): a component. */
export const UML_COMPONENT_CLASSIFIERS = ['Component'] as const
export type UmlComponentClassifier = (typeof UML_COMPONENT_CLASSIFIERS)[number]

/** What a box of a composite structure can be in UML besides a classifier: a port, a part. */
export const UML_STRUCTURE_ELEMENTS = ['Port', 'Property'] as const
export type UmlStructureElement = (typeof UML_STRUCTURE_ELEMENTS)[number]

/** What a connection of a composite structure can be in UML: a connector between parts and ports. */
export const UML_CONNECTORS = ['Connector'] as const
export type UmlConnector = (typeof UML_CONNECTORS)[number]

/** The kinds of connector UML 2.5.1 has (`ConnectorKind`). */
export const CONNECTOR_KINDS = ['assembly', 'delegation'] as const
export type ConnectorKind = (typeof CONNECTOR_KINDS)[number]

// Which metaclasses keep a type, a multiplicity and interfaces is `ELEMENT_PARTS` (model.ts), the
// one table of a box's parts for every slice.

export function isConnectorKind(kind: unknown): kind is ConnectorKind {
  return typeof kind === 'string' && (CONNECTOR_KINDS as readonly string[]).includes(kind)
}

/**
 * Whether a box is a port: its card is small, and stuck on the box it is a port of. A UML port, or
 * a SysML v2 port usage (SysML 1/10), which the general view draws the same way: a small square on
 * its owner's border; and a SysML v2 action's parameter drawn as a pin (SysML 6/10, `isSysmlPin`).
 */
export function isPort(object: { uml?: { metaclass: string }; sysml?: { metaclass: string; isParameter?: boolean } } | undefined): boolean {
  return object?.uml?.metaclass === 'Port' || object?.sysml?.metaclass === 'PortUsage' || isSysmlPin(object?.sysml)
}

/** The size of a port's card on any view: a small square on its box's border. */
export const PORT_SIZE: Size = { width: 24, height: 24 }

/** The size the card of a box has by what it is in UML or SysML: a port's; `undefined` for any other. */
export function portSize(uml: { metaclass: string } | undefined, sysml?: { metaclass: string; isParameter?: boolean }): Size | undefined {
  return uml?.metaclass === 'Port' || sysml?.metaclass === 'PortUsage' || isSysmlPin(sysml) ? PORT_SIZE : undefined
}

/**
 * Whether a port's name stands outside its box, on the side away from it: a SysML port usage's,
 * whose box lists its features inside (J140). A UML port keeps its name inside, over its box, its
 * interfaces' lollipops and sockets outside (J109).
 */
export function portNameOutside(port: { uml?: { metaclass: string }; sysml?: { metaclass: string } }): boolean {
  return port.sysml?.metaclass === 'PortUsage' && port.uml === undefined
}

/**
 * About how wide a character of a port's name is (11 px of text), and how high the name is: what
 * the room kept for a name outside its box is reckoned with, before the browser draws it.
 */
export const PORT_NAME_CHARACTER = 6.6
const PORT_NAME_HEIGHT = 16

/** How wide the room kept for a port's name outside its box is (`outsideNameBox`): its text at 11 px, with 4 px to spare. */
export function outsideNameWidth(title: string): number {
  return Math.ceil(title.length * PORT_NAME_CHARACTER) + 4
}

/**
 * About where the name of a port drawn outside its box stands (`portNameOutside`, main.css
 * `.port-name[data-outside]`): beside the port on the side away from the box, 3 px off it on the
 * left and right, 2 px above or below it, as wide as its text with 4 px to spare.
 */
export function outsideNameBox(owner: Point & Size, port: Point & Size, title: string): Point & Size {
  const width = outsideNameWidth(title)
  const [x, y] = [port.x + port.width / 2, port.y + port.height / 2]
  switch (portSide(owner, port)) {
    case 'right':
      return { x: port.x + port.width + 3, y: y - PORT_NAME_HEIGHT / 2, width, height: PORT_NAME_HEIGHT }
    case 'left':
      return { x: port.x - 3 - width, y: y - PORT_NAME_HEIGHT / 2, width, height: PORT_NAME_HEIGHT }
    case 'top':
      return { x: x - width / 2, y: port.y - 2 - PORT_NAME_HEIGHT, width, height: PORT_NAME_HEIGHT }
    default:
      return { x: x - width / 2, y: port.y + port.height + 2, width, height: PORT_NAME_HEIGHT }
  }
}

/** Where a SysML box's ports start on its left and right sides: below its keyword and a name of two lines. */
export const SYSML_PORTS_TOP = 72

/** The height a SysML box needs for this many ports on its left and right sides, below its name, a step apart. */
export function sysmlPortsHeight(ports: number): number {
  return ports === 0 ? 0 : SYSML_PORTS_TOP + Math.ceil(ports / 2) * PORT_STEP
}

/**
 * What a part or a port says on its card, as UML writes a property: `engine : Engine [2]`. Its name
 * alone without a type and a multiplicity.
 */
export function typedName(name: string, uml: { type?: string; multiplicity?: string } | undefined): string {
  const type = uml?.type ? ` : ${uml.type}` : ''
  const multiplicity = uml?.multiplicity ? ` [${uml.multiplicity}]` : ''
  return `${name}${type}${multiplicity}`
}

/** A side of a box's border. */
export type BorderSide = 'top' | 'right' | 'bottom' | 'left'

/**
 * The side of its box's border a port stands on: the one its middle is nearest to. Outside the
 * box, the side it is furthest out of.
 */
export function portSide(box: Point & Size, port: Point & Size): BorderSide {
  const middle = { x: port.x + port.width / 2, y: port.y + port.height / 2 }
  const [right, bottom] = [box.x + box.width, box.y + box.height]
  const dx = middle.x < box.x ? box.x - middle.x : middle.x > right ? middle.x - right : 0
  const dy = middle.y < box.y ? box.y - middle.y : middle.y > bottom ? middle.y - bottom : 0
  if (dx > 0 || dy > 0) {
    if (dx >= dy) return middle.x < box.x ? 'left' : 'right'
    return middle.y < box.y ? 'top' : 'bottom'
  }
  const distances: [BorderSide, number][] = [
    ['right', Math.abs(box.x + box.width - middle.x)],
    ['bottom', Math.abs(box.y + box.height - middle.y)],
    ['left', Math.abs(middle.x - box.x)],
    ['top', Math.abs(middle.y - box.y)],
  ]
  return distances.reduce((best, each) => (each[1] < best[1] ? each : best))[0]
}

/**
 * Where a port's card goes when it is wanted at a place (its top-left corner): its middle on the
 * box's border, at the point of the border nearest to the middle it would have there, kept off the
 * corners by half its size. In whole pixels.
 */
export function portPlace(box: Point & Size, size: Size, wanted: Point): Point {
  const middle = { x: wanted.x + size.width / 2, y: wanted.y + size.height / 2 }
  const side = portSide(box, { ...wanted, ...size })
  const along = (from: number, length: number, at: number, half: number) => Math.min(Math.max(at, from + half), from + length - half)
  const on =
    side === 'left' || side === 'right'
      ? { x: side === 'left' ? box.x : box.x + box.width, y: along(box.y, box.height, middle.y, size.height / 2) }
      : { x: along(box.x, box.width, middle.x, size.width / 2), y: side === 'top' ? box.y : box.y + box.height }
  return { x: Math.round(on.x - size.width / 2), y: Math.round(on.y - size.height / 2) }
}

/**
 * Where the ports of one box go that come with an import the file places nowhere (#44), their
 * top-left corners: each on the side of the box its connectors go to (`toward`, the middle of
 * what is at their other ends: the side it is furthest out of, the nearest side when it lies
 * inside, as on the frame), one wired to nothing on the side with fewest ports (`taken`: the
 * box's other ports on each side) of those it may stand on (`sides`), right, left, bottom, top.
 * The ports of one side stand evenly along it, in the order of what they go to; on the left and
 * the right below `top` (a SysML box's name, `SYSML_PORTS_TOP`).
 */
export function portsAround(
  box: Point & Size,
  ports: readonly { id: string; size: Size; toward?: Point; side?: BorderSide; sides?: readonly BorderSide[] }[],
  taken: Readonly<Partial<Record<BorderSide, number>>> = {},
  top = 0,
): Map<string, Point> {
  const count: Record<BorderSide, number> = { right: 0, left: 0, bottom: 0, top: 0, ...taken }
  const sides = new Map<BorderSide, { id: string; size: Size; along: number }[]>()
  const put = (side: BorderSide, port: { id: string; size: Size }, along: number) => {
    sides.set(side, [...(sides.get(side) ?? []), { ...port, along }])
    count[side]++
  }
  // A side of its own first: a SysML parameter's pin, `in` on the left, `out` on the right (`pinSide`), in the order of what it goes to.
  for (const port of ports) {
    if (port.side === undefined) continue
    const along = port.toward === undefined ? Infinity : port.side === 'left' || port.side === 'right' ? port.toward.y : port.toward.x
    put(port.side, port, along)
  }
  for (const port of ports) {
    if (port.toward === undefined || port.side !== undefined) continue
    const side = portSide(box, { ...port.toward, width: 0, height: 0 })
    put(side, port, side === 'left' || side === 'right' ? port.toward.y : port.toward.x)
  }
  for (const port of ports) {
    if (port.toward !== undefined || port.side !== undefined) continue
    const [first, ...others] = port.sides ?? (['right', 'left', 'bottom', 'top'] as const)
    let fewest: BorderSide = first ?? 'right'
    for (const side of others) if (count[side] < count[fewest]) fewest = side
    put(fewest, port, Infinity)
  }
  const places = new Map<string, Point>()
  for (const [side, on] of sides) {
    const ordered = [...on].sort((a, b) => a.along - b.along)
    ordered.forEach((port, at) => {
      const part = (at + 1) / (ordered.length + 1)
      const middle =
        side === 'left' || side === 'right'
          ? { x: side === 'left' ? box.x : box.x + box.width, y: box.y + top + part * (box.height - top) }
          : { x: box.x + part * box.width, y: side === 'top' ? box.y : box.y + box.height }
      places.set(port.id, portPlace(box, port.size, { x: middle.x - port.size.width / 2, y: middle.y - port.size.height / 2 }))
    })
  }
  return places
}

/**
 * The side of its box a SysML action's parameter stands on by its direction, as SysML draws pins:
 * `in` on the left, `out` on the right; none for `inout` or no direction (where there is room).
 */
export function pinSide(object: { sysml?: { metaclass: string; isParameter?: boolean; direction?: string } } | undefined): BorderSide | undefined {
  if (!isSysmlPin(object?.sysml)) return undefined
  return object!.sysml!.direction === 'in' ? 'left' : object!.sysml!.direction === 'out' ? 'right' : undefined
}

/**
 * Where the next pin of a box goes on the side its direction gives it (`pinSide`): the `index`th of
 * that side, from its middle downwards a step apart, around again from its top.
 */
export function nextPinPlace(box: Point & Size, size: Size, side: 'left' | 'right', index: number): Point {
  const along = (box.height / 2 + PORT_STEP * index) % Math.max(box.height, 1)
  return portPlace(box, size, { x: (side === 'left' ? box.x : box.x + box.width) - size.width / 2, y: box.y + along - size.height / 2 })
}

/** How far apart the ports a box is given one after the other stand on its border. */
const PORT_STEP = 36

/**
 * Where the next port of a box goes when no place is asked for: the `index`th place on its border,
 * clockwise from the middle of its right side (clear of its name at the top), a step apart.
 */
export function nextPortPlace(box: Point & Size, size: Size, index: number): Point {
  const sides: [BorderSide, number][] = [['right', box.height], ['bottom', box.width], ['left', box.height], ['top', box.width]]
  const perimeter = 2 * (box.width + box.height)
  let distance = (box.height / 2 + PORT_STEP * index) % perimeter
  for (const [side, length] of sides) {
    if (distance <= length) {
      const point =
        side === 'right' ? { x: box.x + box.width, y: box.y + distance }
        : side === 'bottom' ? { x: box.x + box.width - distance, y: box.y + box.height }
        : side === 'left' ? { x: box.x, y: box.y + box.height - distance }
        : { x: box.x + distance, y: box.y }
      return portPlace(box, size, { x: point.x - size.width / 2, y: point.y - size.height / 2 })
    }
    distance -= length
  }
  return portPlace(box, size, { x: box.x + box.width, y: box.y })
}
