import { CARD_GAP, isPort } from '@drillgram/model'
import type { Diagram, DiagramElement, Point, Size } from '@drillgram/model'

// Where the boxes of an imported SysML v2 text go (SysML 2/10, J141), view by view: the top of the
// file on the open view, the members of each box on the view inside it. A box the layout annotation
// places stays there, as large as it needs to be at least; the others of its view are arranged by
// the layout engine among themselves, with the lines between them (and between what is in them),
// and stand beside the placed ones, on none of them. A port stands on its box's border wherever
// its box is (J109): it is placed only where the file says.

type Box = Point & Size

/** The layout engine, asked to arrange some cards with the lines between them: each card where it goes, as large as it gets. */
export type SysmlArrange = (cards: (Box & { id: string })[], lines: { from: string; to: string }[]) => Promise<(Box & { id: string })[]>

/** Where the first card of a view stands when the file places none of it. */
const START = { x: 40, y: 40 }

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
  const places: Record<string, Box> = {}
  const byId = new Map(diagram.elements.map((element) => [element.id, element]))
  // The views: the top of the file first, then each box that holds others, in the order of the text.
  const holders = [undefined, ...diagram.elements.filter((element) => diagram.elements.some((other) => other.inside === element.id)).map((element) => element.id)]
  for (const holder of holders) {
    const level = diagram.elements.filter((element) => element.inside === holder)
    for (const port of level.filter((element) => isPort(element))) if (given[port.id]) places[port.id] = given[port.id]!
    const cards = level.filter((element) => !isPort(element)).map((element) => ({ id: element.id, ...atLeast(given[element.id], sizeOf(element)) }))
    if (cards.length === 0) continue
    const placed = cards.filter((card) => given[card.id] !== undefined)
    for (const card of placed) places[card.id] = { x: card.x, y: card.y, width: card.width, height: card.height }
    const rest = cards.filter((card) => given[card.id] === undefined)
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
    const laid = rest.length > 1 ? await arrange(rest, lines) : rest.map((card) => ({ ...card, x: 0, y: 0 }))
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
}

/** A place the file gives, as large as the card needs at least; the card's size at no place yet without. */
function atLeast(place: Box | undefined, size: Size): Box {
  return { x: place?.x ?? 0, y: place?.y ?? 0, width: Math.max(place?.width ?? 0, size.width), height: Math.max(place?.height ?? 0, size.height) }
}
