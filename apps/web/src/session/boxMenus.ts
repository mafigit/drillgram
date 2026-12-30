import { boxesAround, effectiveNotation, flowStyle, isPort, isStickyNote, moveTargets } from '@drillgram/model'
import type { ElementKind, ModelObject, Workspace } from '@drillgram/model'
import { isUmlNotation } from '../lib/umlInUse'
import { framedOf } from '../scene/frames'
import { KIND_LABEL } from '../scene/kinds'
import type { ConstraintOn } from './boxes'
import type { NewBox } from './shapeMenus'

// What a card's actions offer to pick from for its box, and the words of their dialogs: the places
// "Move into…" lists (J121); and where "Add port" and "Add constraint" are offered, on a card, on the
// frame of the opened box and in the form of a line (J109, J113, #42). The core says the same (`session_editor`,
// packages/core/src/session/box_menus.rs), for the native apps.

/** A place a box can move to, as "Move into…" lists it. */
export interface MovePlace {
  id: string
  name: string
  kind: ElementKind
  /** The names of the boxes it stands in, the outermost first. */
  within: string[]
  /** What it is called, read out and matched: its name, and where it stands, so that two boxes of one name are told apart ("API, in Ride Platform"). */
  says: string
  /** Its kind in words. */
  about: string
}

export interface MoveMenu {
  title: string
  says: string
  /** Out of the box it stands in, to the top; none where it stands in no box. */
  top?: { name: string; says: string; about: string }
  /** Every box it may go into, in the model's order. */
  places: MovePlace[]
  /** The search field, the list, and what is said where a search finds nothing. */
  words: { search: string; list: string; none: string }
}

export const MOVE_WORDS: MoveMenu['words'] = { search: 'Find a box', list: 'Places to move it to', none: 'No box found.' }

/** What "Move into…" shows for a box (J121): the top first when it stands in a box, then every box it may go into. None for a sticky note, a port, or a box that is not there. */
export function moveMenu(ws: Workspace, id: string): MoveMenu | undefined {
  const box = ws.model.objects.find((o) => o.id === id)
  if (!box || isStickyNote(box) || isPort(box)) return undefined
  return {
    title: `Move "${box.name}" into`,
    says: 'Pick the box it goes into. It keeps its parts and connections; undo takes the move back.',
    ...(box.parent !== undefined && { top: { name: 'The top', says: 'The top: on the Overview', about: 'On the Overview' } }),
    places: moveTargets(ws, id).map((o) => {
      const within = boxesAround(ws, o.id).map((around) => around.name)
      return { id: o.id, name: o.name, kind: o.kind, within, says: within.length === 0 ? o.name : `${o.name}, in ${within.join(' / ')}`, about: KIND_LABEL[o.kind] }
    }),
    words: MOVE_WORDS,
  }
}

/** What a card, a frame or a line offers to put on it. */
export interface AddOffered {
  key: 'port' | 'constraint'
  says: string
  /** What it does, where its button is a sign alone. */
  about?: string
  /** The form a press opens: of which new box, and what it goes on. */
  opens: { new: NewBox } & ({ portOn: string } | { constraintOn: ConstraintOn })
}

const portOn = (box: string): AddOffered => ({ key: 'port', says: 'Add port', opens: { new: { kind: 'box', uml: { metaclass: 'Port' } }, portOn: box } })
const constraintOn = (on: ConstraintOn, about?: string): AddOffered => ({
  key: 'constraint',
  says: 'Add constraint',
  ...(about !== undefined && { about }),
  opens: { new: { kind: 'box', shape: 'stickyNote', uml: { metaclass: 'Constraint' } }, constraintOn: on },
})

/**
 * What a card offers to put on its box: a port (J109) on any but a sticky note and a port, an OCL constraint
 * (J113) on any but a sticky note. Both are UML's, so where UML is in use (J117): on the view, or on the box.
 */
export function cardAdds(card: Pick<ModelObject, 'id' | 'shape' | 'uml' | 'sysml'>, { umlView, locked }: { umlView: boolean; locked: boolean }): AddOffered[] {
  if (locked || isStickyNote(card) || !(umlView || card.uml !== undefined)) return []
  return [...(isPort(card) ? [] : [portOn(card.id)]), constraintOn({ object: card.id })]
}

/**
 * What the frame of the opened box offers: of what its card would, what belongs on the frame, a port (J109), as
 * `add_port` with the box's ID puts it there; not on a sequence, communication or timing diagram, whose frame
 * stands round lifelines.
 */
export function frameAdds(ws: Workspace, viewId: string, locked: boolean): AddOffered[] {
  const view = ws.views.find((one) => one.id === viewId)
  const about = framedOf(ws, viewId)?.about
  if (!about || view?.interaction !== undefined || flowStyle(view) === 'sequence') return []
  return cardAdds(about, { umlView: isUmlNotation(effectiveNotation(ws, viewId)), locked }).filter(({ key }) => key === 'port')
}

/** What the form of a line offers: an OCL constraint on it (#42), where UML is in use at the line (`umlShown` of its form). */
export const lineAdds = (line: string, { umlShown, locked }: { umlShown: boolean; locked: boolean }): AddOffered[] =>
  umlShown && !locked ? [constraintOn({ connection: line }, 'Add an OCL constraint on this relationship')] : []
