import { addObject, cardSize } from '../diagram/workspace'
import type { Point, View, Workspace } from '../diagram/workspace'
import { tidyUmlElement } from './model'
import type { UmlElement } from './model'
import { isPort, nextPortPlace, portPlace } from './component'

// The ports of a box on the views (UML 8/15, component.ts): a port is a part of its box, and on a
// view that shows that box too its card is stuck on the box's border (`View.attached`, as a sticky
// note is stuck on a card). The model's functions move it along with its box (`moveObject`); what
// keeps it on the border, wherever it was dragged or however its box was resized, is `keptPorts`,
// run after every change.

const isPlaced = (view: View, id: string) => Object.hasOwn(view.positions, id)

/** Where a box's card is on a view, with its size. */
const cardBox = (view: View, id: string) => ({ ...view.positions[id]!, ...cardSize(view, id) })

/**
 * Add a port to a box that is on a view: a box with the metaclass `Port` inside that box, its card
 * stuck on the box's border there, at the point of the border nearest to `at` (the card's top-left
 * corner), else at the next free step of the border. `uml`: what else the port is (its type, its
 * multiplicity, the interfaces it provides and requires); its metaclass is a port's whatever it
 * says. Refused for a box that is not on the view, a sticky note and a port.
 */
export function addPort(ws: Workspace, viewId: string, ownerId: string, name: string, uml: Partial<UmlElement> = {}, at?: Point): Workspace {
  const view = ws.views.find((v) => v.id === viewId)
  const owner = ws.model.objects.find((o) => o.id === ownerId)
  if (!view || !owner || !isPlaced(view, ownerId) || owner.shape === 'stickyNote' || isPort(owner) || name.trim() === '') return ws
  const port = tidyUmlElement({ ...uml, metaclass: 'Port' })
  const added = addObject(ws, viewId, 'box', name, { uml: port })
  if (added === ws) return ws
  const made = added.model.objects.at(-1)!
  const shown = added.views.find((v) => v.id === viewId)!
  const box = cardBox(shown, ownerId)
  const size = cardSize(shown, made.id)
  const others = Object.entries(shown.attached ?? {}).filter(([id, on]) => on === ownerId && id !== made.id && isPort(added.model.objects.find((o) => o.id === id))).length
  const place = at && Number.isFinite(at.x) && Number.isFinite(at.y) ? portPlace(box, size, at) : nextPortPlace(box, size, others)
  const objects = added.model.objects.map((o) => (o === made ? { ...made, parent: ownerId } : o))
  const views = added.views.map((v) =>
    v === shown ? { ...v, positions: { ...v.positions, [made.id]: place }, attached: { ...v.attached, [made.id]: ownerId } } : v,
  )
  return { ...added, model: { ...added.model, objects }, views }
}

/**
 * Every view with each port that stands on it together with its box stuck on that box, on its
 * border (`portPlace`): run after every change. A port whose box is not on the view is a loose
 * card there; what was stuck where it may no longer be is let go by the model's functions
 * (`keptAttached`). The same workspace when nothing changes.
 */
export function keptPorts(ws: Workspace): Workspace {
  const ports = ws.model.objects.filter((o) => isPort(o) && o.parent !== undefined)
  if (ports.length === 0) return ws
  let changed = false
  const views = ws.views.map((view) => {
    let attached = view.attached
    let positions = view.positions
    for (const port of ports) {
      const owner = port.parent!
      if (!isPlaced(view, port.id) || !isPlaced(view, owner)) continue
      if (attached?.[port.id] !== owner) attached = { ...attached, [port.id]: owner }
      const at = positions[port.id]!
      const place = portPlace(cardBox(view, owner), cardSize(view, port.id), at)
      if (place.x !== at.x || place.y !== at.y) positions = { ...positions, [port.id]: place }
    }
    if (attached === view.attached && positions === view.positions) return view
    changed = true
    return { ...view, positions, ...(attached && { attached }) }
  })
  return changed ? { ...ws, views } : ws
}
