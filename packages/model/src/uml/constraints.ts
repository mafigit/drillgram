import { CARD_GAP, addObject, attachNote, cardSize, isStickyNote } from '../diagram/workspace'
import type { Point, Workspace } from '../diagram/workspace'
import { constraintName, tidySpecification } from './constraint'

// Adding an OCL constraint to a box on a view (UML 10/15, constraint.ts): a note inside the box (its
// parent, the constraint's context), stuck on its card there, beside it. One event,
// `constraintAdded`; a constraint is changed with `objectEdited` and deleted with `objectsRemoved`, as
// any box (and goes with the box it constrains).

export type ConstraintEvent =
  /** A constraint on a box of a view: its OCL as written, its name (by its text without one), where its note goes. */
  { type: 'constraintAdded'; view: string; object: string; specification: string; name?: string; at?: Point }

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

/** The workspace after a constraint is added; the same when it cannot apply. */
export function applyConstraintEvent(ws: Workspace, event: ConstraintEvent): Workspace {
  return addConstraint(ws, event.view, event.object, event.specification, event.name, event.at)
}

/** A constraint's addition in the history: `Added the constraint {inv: self.age >= 0} to "Person"`. */
export function describeConstraintEvent(before: Workspace, event: ConstraintEvent): string {
  const owner = before.model.objects.find((o) => o.id === event.object)?.name ?? event.object
  return `Added the constraint {${tidySpecification(event.specification) ?? ''}} to "${owner}"`
}
