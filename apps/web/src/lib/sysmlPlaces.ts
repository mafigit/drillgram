import { CARD_GAP, PORT_NAME_CHARACTER, isPort, ownOf, portNameOutside, sysmlPortsHeight, sysmlTitle, tableOf } from '@drillgram/model'
import type { Diagram, DiagramElement, Point, Size } from '@drillgram/model'

// Where the boxes of an imported SysML v2 text go (SysML 2/10, J141), view by view: the top of the
// file on the open view, the members of each box on the view inside it. A box the layout annotation
// places stays there, as large as it needs to be at least; the others of its view are arranged by
// the layout engine among themselves, with the lines between them (and between what is in them),
// and stand beside the placed ones, on none of them. A port stands on its box's border wherever
// its box is (J109): it is placed only where the file says. A SysML card's ports go on its left
// and right sides below its name, their names outside it (`importedPorts`): the card is as tall as
// they need, and the layout engine keeps room beside it for the names.

type Box = Point & Size

/** The layout engine, asked to arrange some cards with the lines between them: each card where it goes, as large as it gets. */
export type SysmlArrange = (cards: (Box & { id: string })[], lines: { from: string; to: string }[]) => Promise<(Box & { id: string })[]>

/** Where the first card of a view stands when the file places none of it. */
const START = { x: 40, y: 40 }
/** About how wide a port's name is per character, at its 11 px (main.css `.port-name`): the model's reckoning (`outsideNameBox`). */
const NAME_CHARACTER = PORT_NAME_CHARACTER
/** From a card's border to the far end of a port's name outside it: half the port, the gap, the padding. */
const NAME_OFF = 12 + 3 + 4

/**
 * The place and size of every box of an imported SysML v2 text that is no port, by the ids of the
 * diagram's elements; a port only where the file places it.
 * @param given Where the layout annotation places boxes (`SysmlRead.places`).
 * @param sizeOf The size a card needs to show what it says.
 */
export async function sysmlPlaces(
  diagram: Diagram,
  given: Readonly<Record<string, Box>>,
  sizeOf: (element: DiagramElement) => Size,
  arrange: SysmlArrange,
): Promise<Record<string, Box>> {
  const places: Record<string, Box> = tableOf({})
  const byId = new Map(diagram.elements.map((element) => [element.id, element]))
  // The views: the top of the file first, then each box that holds others, in the order of the text.
  const holders = [undefined, ...diagram.elements.filter((element) => diagram.elements.some((other) => other.inside === element.id)).map((element) => element.id)]
  for (const holder of holders) {
    const level = diagram.elements.filter((element) => element.inside === holder)
    for (const port of level.filter((element) => isPort(element))) {
      const place = ownOf(given, port.id)
      if (place) places[port.id] = place
    }
    const cards = level.filter((element) => !isPort(element)).map((element) => ({ id: element.id, ...atLeast(ownOf(given, element.id), withPorts(element, sizeOf(element), outsidePorts(element))) }))
    if (cards.length === 0) continue
    const placed = cards.filter((card) => ownOf(given, card.id) !== undefined)
    for (const card of placed) places[card.id] = { x: card.x, y: card.y, width: card.width, height: card.height }
    const rest = cards.filter((card) => ownOf(given, card.id) === undefined)
    if (rest.length === 0) continue
    const restIds = new Set(rest.map((card) => card.id))
    /** The card of this view a box stands in, itself or one around it. */
    const onLevel = (id: string): string | undefined => {
      for (let at: string | undefined = id; at !== undefined; at = byId.get(at)?.inside) if (restIds.has(at)) return at
      return undefined
    }
    const lines = diagram.relationships
      .map((line) => ({ from: onLevel(line.from), to: onLevel(line.to) }))
      .filter((line): line is { from: string; to: string } => line.from !== undefined && line.to !== undefined && line.from !== line.to)
      .filter((line, at, all) => all.findIndex((one) => one.from === line.from && one.to === line.to) === at)
    // Each card with room on both sides for its ports' names, outside it: the engine keeps them apart with it.
    const room = new Map(rest.map((card) => [card.id, namesRoom(outsidePorts(byId.get(card.id)!))]))
    const widened = rest.map((card) => ({ ...card, width: card.width + 2 * room.get(card.id)! }))
    const laid = (rest.length > 1 ? await arrange(widened, lines) : widened.map((card) => ({ ...card, x: 0, y: 0 }))).map((card) => {
      const aside = room.get(card.id) ?? 0
      return { ...card, x: card.x + aside, width: card.width - 2 * aside }
    })
    // Beside the placed cards, to their right, level with the highest; else at the start.
    const left = Math.min(...laid.map((card) => card.x))
    const top = Math.min(...laid.map((card) => card.y))
    const start =
      placed.length === 0
        ? START
        : { x: Math.max(...placed.map((card) => card.x + card.width)) + 4 * CARD_GAP, y: Math.min(...placed.map((card) => card.y)) }
    for (const card of laid) {
      const size = cards.find((one) => one.id === card.id)!
      places[card.id] = { x: card.x - left + start.x, y: card.y - top + start.y, width: Math.max(card.width, size.width), height: Math.max(card.height, size.height) }
    }
  }
  return places

  /** The ports on a SysML card whose names stand outside it (`portNameOutside`). */
  function outsidePorts(element: DiagramElement): DiagramElement[] {
    return element.sysml === undefined ? [] : diagram.elements.filter((other) => other.inside === element.id && isPort(other) && portNameOutside(other))
  }
}

/** A card's size, as tall as its ports need on its sides below its name (`sysmlPortsHeight`). */
function withPorts(element: DiagramElement, size: Size, ports: readonly DiagramElement[]): Size {
  return ports.length === 0 ? size : { width: size.width, height: Math.max(size.height, sysmlPortsHeight(ports.length)) }
}

/** The room beside a card for the longest name of its ports, outside it. */
function namesRoom(ports: readonly DiagramElement[]): number {
  const longest = Math.max(0, ...ports.map((port) => (port.sysml ? sysmlTitle(port.name, port.sysml) : port.name).length))
  return longest === 0 ? 0 : Math.ceil(longest * NAME_CHARACTER) + NAME_OFF
}

/** A place the file gives, as large as the card needs at least; the card's size at no place yet without. */
function atLeast(place: Box | undefined, size: Size): Box {
  return { x: place?.x ?? 0, y: place?.y ?? 0, width: Math.max(place?.width ?? 0, size.width), height: Math.max(place?.height ?? 0, size.height) }
}
