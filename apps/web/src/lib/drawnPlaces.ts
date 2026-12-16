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
  const given: Record<string, Place> = {}
  const inside: Record<string, Place> = {}
  const holders = new Map<string, string[]>()
  for (const element of diagram.elements) {
    const box = boxes[element.id]
    if (!box) continue
    if (element.inside === undefined) given[element.id] = { ...box }
    else holders.set(element.inside, [...(holders.get(element.inside) ?? []), element.id])
  }
  for (const ids of holders.values()) {
    const left = Math.min(...ids.map((id) => boxes[id]!.x))
    const top = Math.min(...ids.map((id) => boxes[id]!.y))
    for (const id of ids) inside[id] = { ...boxes[id]!, x: boxes[id]!.x - left + START.x, y: boxes[id]!.y - top + START.y }
  }
  return { given, inside }
}
