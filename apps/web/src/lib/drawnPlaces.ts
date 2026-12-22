import { ownOf, tableOf } from '@drillgram/model'
import type { Diagram, Point, Size } from '@drillgram/model'

// Where a file draws its boxes (`Diagram.layout`: a drawing of Excalidraw, a Miro board), as the
// import places cards (J180, J67): so that what comes in looks as it was drawn. The boxes on the
// open diagram at the file's own places (the import moves the block beside what is there); what
// stands inside a box, on the view inside it, as it stands there, from where such a view starts.

type Place = Point & Partial<Size>

/** Where the first card of a view inside a box stands, as for SysML (`sysmlPlaces.ts`). */
const START = { x: 40, y: 40 }

/** The places of a file that draws its boxes: `given` on the open diagram, `inside` on the views inside boxes. None without a layout. */
export function drawnPlaces(diagram: Diagram): { given: Record<string, Place>; inside: Record<string, Place> } {
  const boxes = diagram.layout?.boxes ?? {}
  const given: Record<string, Place> = tableOf({})
  for (const element of diagram.elements) {
    const box = ownOf(boxes, element.id)
    if (box && element.inside === undefined) given[element.id] = { ...box }
  }
  return { given, inside: placesInside(diagram.elements, boxes) }
}

/**
 * Where the boxes inside others go, from where a file places them (a drawing; XMI's boxes in a
 * package, J114): on the view inside the box each stands in, as they stand to each other in the
 * file, the first from the start of that view. A box on the diagram, or one the file does not
 * place, gets none.
 */
export function placesInside(elements: Diagram['elements'], boxes: Readonly<Record<string, Place>>): Record<string, Place> {
  const inside: Record<string, Place> = tableOf({})
  const holders = new Map<string, string[]>()
  for (const element of elements) {
    if (element.inside === undefined || !Object.hasOwn(boxes, element.id)) continue
    holders.set(element.inside, [...(holders.get(element.inside) ?? []), element.id])
  }
  for (const ids of holders.values()) {
    const left = Math.min(...ids.map((id) => boxes[id]!.x))
    const top = Math.min(...ids.map((id) => boxes[id]!.y))
    for (const id of ids) inside[id] = { ...boxes[id]!, x: boxes[id]!.x - left + START.x, y: boxes[id]!.y - top + START.y }
  }
  return inside
}
