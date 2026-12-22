import { addObject, cardSize, frameOfView, framePorts, portsByBox, withPorts } from '../diagram/workspace'
import type { Point, View, Workspace } from '../diagram/workspace'
import { tidyUmlElement } from './model'
import type { UmlElement } from './model'
import { isPort, nextPortPlace, portPlace } from './component'

// The ports of a box on the views (UML 8/15, component.ts): a port is a part of its box, and on a
// view that shows that box too its card is stuck on the box's border (`View.attached`, as a sticky
// note is stuck on a card); on the view inside its box it stands on the frame. The model's functions
// move it along with its box (`moveObject`); what keeps it on the border, wherever it was dragged
// or however its box was resized, and brings it onto every view its box is on, is `keptPorts`, run
// after every change (`withPorts` in diagram/workspace.ts).

const isPlaced = (view: View, id: string) => Object.hasOwn(view.positions, id)

/** Where a box's card is on a view, with its size. */
const cardBox = (view: View, id: string) => ({ ...view.positions[id]!, ...cardSize(view, id) })

/**
 * Add a port to a box that is on a view: a box with the metaclass `Port` inside that box, its card
 * stuck on the box's border there, at the point of the border nearest to `at` (the card's top-left
 * corner), else at the next free step of the border. On the view inside the box (the box is its
 * frame) it goes on the frame's border, stuck on no card. `uml`: what else the port is (its type,
 * its multiplicity, the interfaces it provides and requires); its metaclass is a port's whatever it
 * says. Refused for a box that is on the view neither as a card nor as its frame, a sticky note and
 * a port. It comes onto the box's other views by itself (`keptPorts`).
 */
export function addPort(ws: Workspace, viewId: string, ownerId: string, name: string, uml: Partial<UmlElement> = {}, at?: Point): Workspace {
  const view = ws.views.find((v) => v.id === viewId)
  const owner = ws.model.objects.find((o) => o.id === ownerId)
  const framed = view?.scope === ownerId
  if (!view || !owner || !(framed || isPlaced(view, ownerId)) || owner.shape === 'stickyNote' || isPort(owner) || name.trim() === '') return ws
  const port = tidyUmlElement({ ...uml, metaclass: 'Port' })
  const added = addObject(ws, viewId, 'box', name, { uml: port })
  if (added === ws) return ws
  const made = added.model.objects.at(-1)!
  const shown = added.views.find((v) => v.id === viewId)!
  const box = framed ? frameOfView(ws, viewId)! : cardBox(shown, ownerId)
  const size = cardSize(shown, made.id)
  const others = framed
    ? framePorts(ws, viewId).length
    : Object.entries(shown.attached ?? {}).filter(([id, on]) => on === ownerId && id !== made.id && isPort(added.model.objects.find((o) => o.id === id))).length
  const place = at && Number.isFinite(at.x) && Number.isFinite(at.y) ? portPlace(box, size, at) : nextPortPlace(box, size, others)
  const objects = added.model.objects.map((o) => (o === made ? { ...made, parent: ownerId } : o))
  const views = added.views.map((v) =>
    v === shown ? { ...v, positions: { ...v.positions, [made.id]: place }, ...(!framed && { attached: { ...v.attached, [made.id]: ownerId } }) } : v,
  )
  return { ...added, model: { ...added.model, objects }, views }
}

/**
 * Every view with the ports of its boxes where they belong (`withPorts`): stuck on their boxes'
 * borders, on the frame of the view inside their box, brought onto a view their box was put on,
 * taken off one their box left. Run after every change. The same workspace when nothing changes.
 */
export function keptPorts(ws: Workspace): Workspace {
  const byBox = portsByBox(ws)
  if (byBox.size === 0) return ws
  let changed = false
  const views = ws.views.map((view) => {
    const kept = withPorts(ws, view, undefined, byBox)
    if (kept !== view) changed = true
    return kept
  })
  return changed ? { ...ws, views } : ws
}
