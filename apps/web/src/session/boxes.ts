import { CARD, cardSize, constraintName, noteTitle, ownSize, sameUml, tidySysmlElement, tidyUmlElement } from '@drillgram/model'
import type { ElementKind, ModelObject, ObjectDetails, Point, Size, WorkspaceEvent } from '@drillgram/model'
import type { LayoutEngine } from 'tidy-layout'
import type { CardText } from '../components/canvas/cardRoom'
import { droppedPlace, freePlaceNear, placeForSize } from './places'
import type { Opened } from './places'

// A box added or edited (#114): the change, with the room its text needs and the place it goes.
// Plain functions of the opened view, what the platform measures with and its layout engine; the
// editor's forms and an agent's tools make the same change.

/** How a card's text is measured: the room it needs (canvas/cardRoom.ts in the page). */
export type CardRoom = (card: CardText) => Size

/** What placing a card needs from the platform. */
export interface Placing {
  cardRoom: CardRoom
  engine: LayoutEngine | undefined
}

/** A sticky note that is nothing in UML or SysML is its text alone, named by its first line (J69). */
const isPlainNote = ({ shape, uml, sysml }: ObjectDetails) => shape === 'stickyNote' && uml === undefined && sysml === undefined

/**
 * What a constraint is called whose OCL is `specification` now (J113), `given` a name: that one, unless
 * it says nothing or is still the one the box (`was`) had from its text, its OCL or a note's. A name of
 * its own stays, whoever gave it one: a person, an agent or a file.
 */
export function constraintCalled(given: string, specification: string, was?: Pick<ModelObject, 'name' | keyof ObjectDetails>): string {
  const name = given.trim()
  const taken = was !== undefined && name === was.name && (isPlainNote(was) || (was.uml?.metaclass === 'Constraint' && name === constraintName(was.uml.specification ?? '').trim()))
  return name === '' || taken ? constraintName(specification) : given
}

/** Where a new card is wanted: its corner, or the point it was asked for at, as in the quick menu (J34), its `middle` as large as it is. */
export type Wanted = Point | { middle: Point }

/**
 * The change that adds a box to the open view: `wanted` where it was asked for, `dropped` where it was let go, its middle too.
 * Asked for nowhere, it has no place: the model puts it, or the editor puts it in sight (`placeSeen`).
 */
export function addBoxEvent(opened: Opened, { cardRoom, engine }: Placing, kind: ElementKind, given: string, details: ObjectDetails, wanted?: Wanted, dropped?: Point): WorkspaceEvent {
  // An OCL constraint goes by its OCL where it is given no name (J113), a sticky note always by its text (J69).
  const { uml } = details
  const name = uml?.metaclass === 'Constraint' ? constraintCalled(given, uml.specification ?? '') : details.shape === 'stickyNote' ? noteTitle(details.description ?? '') : given
  // The card is as tall as its text needs (Markdown): measured here, kept with the change.
  const room = cardRoom({ name, kind, ...details, uml: tidyUmlElement(details.uml), sysml: tidySysmlElement(details.sysml), icons: 0 })
  const size = room === CARD ? undefined : room
  const place = () => {
    if (dropped) return droppedPlace(opened, engine, dropped, room, details.shape === 'stickyNote')
    // Pressed on the empty canvas: a note goes beside a card too, not onto it.
    if (wanted && 'middle' in wanted) return droppedPlace(opened, engine, wanted.middle, room, false)
    return wanted && size ? freePlaceNear(opened, engine, wanted, size) : wanted
  }
  const at = place()
  return { type: 'objectAdded', view: opened.view.id, kind, name, details, at, ...(size && { size }) }
}

/**
 * The change that puts a box of the model on the open view ("Add existing object", J48): asked for at a point, as in the
 * quick menu (J34), its `middle` lies there, as large as the card then is, or as near as there is room. Without one the
 * model gives it its usual place.
 */
export function placeBoxEvent(opened: Opened, engine: LayoutEngine | undefined, objectId: string, middle?: Point): WorkspaceEvent {
  const size = ownSize(opened.workspace.model.objects.find((object) => object.id === objectId)) ?? CARD
  const at = middle && droppedPlace(opened, engine, middle, size, false)
  return { type: 'objectPlaced', view: opened.view.id, object: objectId, ...(at && { at }) }
}

/** "Add port" on a box (J109): the change that puts the port the form is of on that box's border, whatever kind the form says it is. */
export function addPortEvent(view: string, object: string, name: string, { uml }: Pick<ObjectDetails, 'uml'>): WorkspaceEvent {
  return { type: 'portAdded', view, object, name, ...(uml && { uml }) }
}

/** What a constraint is written on (UML 10/15, #42): a box or a line. */
export type ConstraintOn = { object: string } | { connection: string }

/**
 * "Add constraint" on a box or a line (J113): the change that adds the note with this OCL, named by it where it is
 * given no title. None without its OCL, which the form asks for first (`missingOf`).
 */
export function addConstraintEvent(view: string, on: ConstraintOn, given: string, ocl = ''): WorkspaceEvent | undefined {
  const [name, specification] = [given.trim(), ocl.trim()]
  return specification === '' ? undefined : { type: 'constraintAdded', view, ...on, specification, ...(name && { name }) }
}

/** The change that edits a box: its card grows or shrinks with its text on the open view. */
export function editBoxEvent(opened: Opened, { cardRoom, engine }: Placing, objectId: string, given: string, details: ObjectDetails): WorkspaceEvent {
  const { workspace, view } = opened
  const object = workspace.model.objects.find((o) => o.id === objectId)
  const description = details.description ?? object?.description ?? ''
  // Another text needs another room: the card grows or shrinks with it, on this diagram, and
  // moves to the nearest free place where it would otherwise reach into another card.
  let card: { view: string; size: Size; to?: Point } | undefined
  // A table's rows are text of the card too, and a card that becomes or stops being a table
  // is laid out another way.
  const shape = details.shape ?? object?.shape
  // So are the compartments of a UML classifier (J89).
  const uml = details.uml === undefined ? object?.uml : tidyUmlElement(details.uml)
  // And those of a SysML element (J140).
  const sysml = details.sysml === undefined ? object?.sysml : tidySysmlElement(details.sysml)
  // An OCL constraint's note (UML 10/15) is named by its OCL while it has no name of its own, a note that
  // is nothing in UML or SysML always by its text; a class drawn as one keeps its name.
  const constraint = details.uml === undefined ? object?.uml : details.uml
  const name = constraint?.metaclass === 'Constraint' ? constraintCalled(given, constraint.specification ?? '', object) : isPlainNote({ shape, uml, sysml }) ? noteTitle(description) : given
  const rowsChanged = shape === 'table' || object?.shape === 'table' || !sameUml(uml, object?.uml) || uml !== undefined || !sameUml(sysml, object?.sysml) || sysml !== undefined
  if (object && Object.hasOwn(view.positions, objectId) && ((object.description ?? '') !== description.trim() || rowsChanged)) {
    const size = cardRoom({
      columns: details.columns ?? object.columns,
      name,
      kind: object.kind,
      technology: details.technology ?? object.technology,
      external: details.external ?? object.external,
      description,
      icons: object.icons?.length ?? 0,
      shape: details.shape ?? object.shape,
      uml,
      sysml,
    })
    const before = cardSize(view, objectId)
    if (size.width !== before.width || size.height !== before.height) {
      card = { view: view.id, size, to: placeForSize(opened, engine, objectId, size) }
    }
  }
  return { type: 'objectEdited', object: objectId, name, details, ...(card && { card }) }
}

/** Of the boxes a change made, the one whose card is brought into sight on the open view: the last that has one there. */
export const cardToReveal = (made: readonly string[], view: { positions: object }): string | undefined => [...made].reverse().find((id) => id in view.positions)
