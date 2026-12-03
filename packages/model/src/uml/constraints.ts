import { CARD_GAP, STICKY_NOTE, addObject, attachNote, cardSize, isStickyNote } from '../diagram/workspace'
import type { Point, Workspace } from '../diagram/workspace'
import { constraintName, tidySpecification } from './constraint'

// Adding an OCL constraint (UML 10/15, constraint.ts) to a box on a view: a note inside the box (its
// parent, the constraint's context), stuck on its card there, beside it. Or to a connection shown on
// a view (#42): a note that names the connection (`uml.connection`), beside the middle of its line,
// tied to it by a dashed line where both are shown. One event, `constraintAdded`; a constraint is
// changed with `objectEdited` and deleted with `objectsRemoved`, as any box, and goes with the box
// or the connection it constrains.

export type ConstraintEvent =
  /** A constraint on a box of a view, or on a connection it shows: its OCL as written, its name (by its text without one), where its note goes. */
  { type: 'constraintAdded'; view: string; specification: string; name?: string; at?: Point } & ({ object: string; connection?: never } | { connection: string; object?: never })

export function isConstraintEvent(event: { type: string }): event is ConstraintEvent {
  return event.type === 'constraintAdded'
}

/**
 * Add a constraint to a box that is on a view: a sticky note with the metaclass `Constraint` and
 * its OCL, inside that box, stuck on its card, at `at` or beside its top right corner. Refused for a
 * box that is not on the view, a sticky note, and a text that says nothing.
 */
export function addConstraint(ws: Workspace, viewId: string, ownerId: string, specification: string, name?: string, at?: Point): Workspace {
  const view = ws.views.find((v) => v.id === viewId)
  const owner = ws.model.objects.find((o) => o.id === ownerId)
  const said = tidySpecification(specification)
  if (!view || !owner || !Object.hasOwn(view.positions, ownerId) || isStickyNote(owner) || said === undefined) return ws
  const given = name?.trim()
  const corner = view.positions[ownerId]!
  const beside = { x: corner.x + cardSize(view, ownerId).width + CARD_GAP, y: corner.y }
  const added = addObject(ws, viewId, 'box', given || constraintName(said), { shape: 'stickyNote', uml: { metaclass: 'Constraint', specification: said } }, at ?? beside)
  if (added === ws) return ws
  const made = added.model.objects.at(-1)!
  const placed = { ...added, model: { ...added.model, objects: added.model.objects.map((o) => (o === made ? { ...made, parent: ownerId } : o)) } }
  return attachNote(placed, viewId, made.id, ownerId)
}

/**
 * Add a constraint to a connection a view shows (#42): a sticky note with the metaclass
 * `Constraint`, its OCL, and the connection's id; at `at`, or under the middle between the two
 * cards it joins. It stands where any new card of the view does (in the box the view is inside)
 * and is stuck on nothing. Refused for a connection the view does not show, and a text that says
 * nothing.
 */
export function addConnectionConstraint(ws: Workspace, viewId: string, connectionId: string, specification: string, name?: string, at?: Point): Workspace {
  const view = ws.views.find((v) => v.id === viewId)
  const connection = ws.model.connections.find((c) => c.id === connectionId)
  const said = tidySpecification(specification)
  if (!view || !connection || !view.connections.includes(connectionId) || said === undefined) return ws
  const centre = (id: string) => {
    const corner = view.positions[id]!
    const size = cardSize(view, id)
    return { x: corner.x + size.width / 2, y: corner.y + size.height / 2 }
  }
  const [from, to] = [centre(connection.from), centre(connection.to)]
  const middle = { x: Math.round((from.x + to.x) / 2 - STICKY_NOTE.width / 2), y: Math.round(Math.max(from.y, to.y) + CARD_GAP * 3) }
  const given = name?.trim()
  return addObject(ws, viewId, 'box', given || constraintName(said), { shape: 'stickyNote', uml: { metaclass: 'Constraint', specification: said, connection: connectionId } }, at ?? middle)
}

/** The workspace after a constraint is added; the same when it cannot apply. */
export function applyConstraintEvent(ws: Workspace, event: ConstraintEvent): Workspace {
  if (event.connection !== undefined) return addConnectionConstraint(ws, event.view, event.connection, event.specification, event.name, event.at)
  return addConstraint(ws, event.view, event.object, event.specification, event.name, event.at)
}

/** A constraint's addition in the history: `Added the constraint {inv: self.age >= 0} to "Person"`. */
export function describeConstraintEvent(before: Workspace, event: ConstraintEvent): string {
  const said = `{${tidySpecification(event.specification) ?? ''}}`
  if (event.connection !== undefined) {
    const connection = before.model.connections.find((c) => c.id === event.connection)
    return `Added the constraint ${said} to the line "${connection?.label ?? event.connection}"`
  }
  const owner = before.model.objects.find((o) => o.id === event.object)?.name ?? event.object
  return `Added the constraint ${said} to "${owner}"`
}
