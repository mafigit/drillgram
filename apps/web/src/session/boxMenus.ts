import { boxesAround, isPort, isStickyNote, moveTargets } from '@drillgram/model'
import type { ElementKind, Workspace } from '@drillgram/model'
import { KIND_LABEL } from '../scene/kinds'

// What a card's actions offer to pick from for its box, and the words of their dialogs: the places
// "Move into…" lists (J121). The core says the same (`session_editor`,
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
