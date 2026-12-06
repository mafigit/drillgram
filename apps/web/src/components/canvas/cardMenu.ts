import type { Component } from 'vue'
import { BracesIcon, ContainerIcon, CornerDownRightIcon, EyeOffIcon, LocateFixedIcon, ShapesIcon, SplineIcon, ScrollTextIcon, SquarePlusIcon, TagIcon, WaypointsIcon } from '@lucide/vue'
import { isPort } from '@drillgram/model'
import type { CanvasActions, ObjectNode } from './types'

/** An entry of a card's "More actions". */
export interface CardMenuItem {
  id: string
  label: string
  icon: Component
  /** Said after the label, muted: how many cards it acts on ("3 cards"). */
  detail?: string
  run: () => void
}

/** What "More actions" needs to know of a card. */
export interface CardMenuOf {
  id: string
  data: ObjectNode['data']
  /** UML is in use here (J117): the view is drawn in a UML notation, or the card is UML. */
  umlHere: boolean
  /** Where the tags open: under the button that opened the menu. */
  tagsAt: () => { x: number; y: number }
}

/**
 * What "More actions" offers a card (J12, J88, J94, J95, J100, J109, J121, J122): on the card's own
 * button and in the bar over a selected card zoomed far out, the same list. Where used (J88) and
 * what the C4 book brought (tags, leaving a card off, Compose, System Context) are here: as buttons
 * they took a second row over the card's name.
 */
export function cardMenu(card: CardMenuOf, actions: CanvasActions): CardMenuItem[] {
  const { id, data } = card
  const locked = actions.locked.value
  const isNote = data.shape === 'stickyNote'
  const isPortCard = isPort(data)
  // Left off with the rest of the selection when it is one of several selected (J94).
  const leaving = data.leavable ? actions.leaveCount(id) : 0
  return [
    ...(!locked && !isNote ? [{ id: 'tags', label: 'Tags', icon: TagIcon, run: () => actions.tags(id, card.tagsAt()) }] : []),
    ...(!locked && data.leavable
      ? [{ id: 'leave', label: 'Leave off this view', icon: EyeOffIcon, ...(leaving > 1 && { detail: `${leaving} cards` }), run: () => actions.leaveOff(id) }]
      : []),
    // A line without a drag (WCAG 2.1.1): its other end picked from a list.
    ...(!locked && !isNote ? [{ id: 'connect', label: 'Connect to…', icon: SplineIcon, run: () => actions.connectFrom(id) }] : []),
    // Into another box, or out to the top (J121): the place picked from a list. Not a sticky note nor a port.
    ...(!locked && !isNote && !isPortCard ? [{ id: 'move', label: 'Move into…', icon: CornerDownRightIcon, run: () => actions.moveInto(id) }] : []),
    // Another kind, keeping its id, name, parts and lines (#58, J122): picked from a list. Not a sticky note nor a port.
    ...(!locked && !isNote && !isPortCard ? [{ id: 'kind', label: 'Change kind…', icon: ShapesIcon, run: () => actions.changeKind(id) }] : []),
    // Where its box stands, what it is connected to, the flows through it (J88): also locked.
    { id: 'used', label: 'Where used', icon: WaypointsIcon, run: () => actions.whereUsed(id) },
    // Why the box is as it is (J101): a decision about it.
    ...(!locked && !isNote ? [{ id: 'decision', label: 'Record decision', icon: ScrollTextIcon, run: () => actions.recordDecision(id) }] : []),
    ...(data.kind === 'softwareSystem' ? [{ id: 'compose', label: 'Compare with Docker Compose', icon: ContainerIcon, run: () => actions.compareCompose(id) }] : []),
    ...(data.context ? [{ id: 'context', label: 'System Context', icon: LocateFixedIcon, run: () => actions.contextView(id) }] : []),
    // A box's ports (J109): any box but a sticky note and a port; UML's, so where UML is in use (J117).
    ...(!locked && !isNote && !isPortCard && card.umlHere ? [{ id: 'port', label: 'Add port', icon: SquarePlusIcon, run: () => actions.addPort(id) }] : []),
    // An OCL constraint on any box but a sticky note (UML 10/15): a note stuck on it; where UML is in use.
    ...(!locked && !isNote && card.umlHere ? [{ id: 'constraint', label: 'Add constraint', icon: BracesIcon, run: () => actions.addConstraint(id) }] : []),
  ]
}
