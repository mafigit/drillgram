import type { Component } from 'vue'
import { BracesIcon, ContainerIcon, CornerDownRightIcon, EyeOffIcon, LocateFixedIcon, ShapesIcon, SplineIcon, ScrollTextIcon, SquarePlusIcon, TagIcon, Trash2Icon, WaypointsIcon } from '@lucide/vue'
import { isPort } from '@drillgram/model'
import type { CanvasActions, ObjectNode } from './types'

/**
 * The parts of a card's "More actions" (J154), in this order: what is done to this card on this
 * view, to the box in the model, and to the record of why it is so. A flat list of nine mixed them.
 */
export type CardMenuGroup = 'card' | 'model' | 'record'

/** What each part of the menu is called, to a screen reader and over its entries. */
export const CARD_MENU_GROUPS: Readonly<Record<CardMenuGroup, string>> = { card: 'This card', model: 'The model', record: 'The record' }

/** An entry of a card's "More actions". */
export interface CardMenuItem {
  id: string
  label: string
  icon: Component
  /** The part of the menu it stands in; none: with the card's. */
  group?: CardMenuGroup
  /** Said after the label, muted: how many cards it acts on ("3 cards"). */
  detail?: string
  /** It takes something away (Delete): said in red. */
  destructive?: boolean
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
  return inGroups(cardMenuItems(card, actions))
}

/** The entries part by part (`CardMenuGroup`), each part in the order it was given. */
export function inGroups(items: readonly CardMenuItem[]): CardMenuItem[] {
  const order = Object.keys(CARD_MENU_GROUPS) as CardMenuGroup[]
  return order.flatMap((group) => items.filter((item) => (item.group ?? 'card') === group))
}

function cardMenuItems(card: CardMenuOf, actions: CanvasActions): CardMenuItem[] {
  const { id, data } = card
  const locked = actions.locked.value
  const isNote = data.shape === 'stickyNote'
  const isPortCard = isPort(data)
  // Left off with the rest of the selection when it is one of several selected (J94).
  const leaving = data.leavable ? actions.leaveCount(id) : 0
  return [
    ...(!locked && data.leavable
      ? [{ id: 'leave', label: 'Leave off this view', icon: EyeOffIcon, ...(leaving > 1 && { detail: `${leaving} cards` }), run: () => actions.leaveOff(id) }]
      : []),
    // Said as what it does (J177): "System Context" alone had no verb. Made the first time, then opened.
    ...(data.context ? [{ id: 'context', label: 'Open System Context view', icon: LocateFixedIcon, run: () => actions.contextView(id) }] : []),
    ...(!locked && !isNote ? [{ id: 'tags', label: 'Tags', icon: TagIcon, group: 'model' as const, run: () => actions.tags(id, card.tagsAt()) }] : []),
    // A line without a drag (WCAG 2.1.1): its other end picked from a list.
    ...(!locked && !isNote ? [{ id: 'connect', label: 'Connect to…', icon: SplineIcon, group: 'model' as const, run: () => actions.connectFrom(id) }] : []),
    // Into another box, or out to the top (J121): the place picked from a list. Not a sticky note nor a port.
    ...(!locked && !isNote && !isPortCard ? [{ id: 'move', label: 'Move into…', icon: CornerDownRightIcon, group: 'model' as const, run: () => actions.moveInto(id) }] : []),
    // Another kind, keeping its id, name, parts and lines (#58, J122): picked from a list. Not a sticky note nor a port.
    ...(!locked && !isNote && !isPortCard ? [{ id: 'kind', label: 'Change kind…', icon: ShapesIcon, group: 'model' as const, run: () => actions.changeKind(id) }] : []),
    // Where its box stands, what it is connected to, the flows through it (J88): also locked.
    { id: 'used', label: 'Where used', icon: WaypointsIcon, group: 'model' as const, run: () => actions.whereUsed(id) },
    // Why the box is as it is (J101): a decision about it.
    ...(!locked && !isNote ? [{ id: 'decision', label: 'Record decision', icon: ScrollTextIcon, group: 'record' as const, run: () => actions.recordDecision(id) }] : []),
    // Where it has containers to compare (J177): on every system of a landscape it was offered to
    // the people and the systems outside too, which have none.
    ...(data.kind === 'softwareSystem' && data.containers ? [{ id: 'compose', label: 'Compare with Docker Compose', icon: ContainerIcon, group: 'model' as const, run: () => actions.compareCompose(id) }] : []),
    // A box's ports (J109): any box but a sticky note and a port; UML's, so where UML is in use (J117).
    ...(!locked && !isNote && !isPortCard && card.umlHere ? [{ id: 'port', label: 'Add port', icon: SquarePlusIcon, group: 'model' as const, run: () => actions.addPort(id) }] : []),
    // An OCL constraint on any box but a sticky note (UML 10/15): a note stuck on it; where UML is in use.
    ...(!locked && !isNote && card.umlHere ? [{ id: 'constraint', label: 'Add constraint', icon: BracesIcon, group: 'model' as const, run: () => actions.addConstraint(id) }] : []),
    // Delete, last of what is done to this card: every other way to act on a card has it (the
    // right-click menu, the toolbar, the Delete key), the menu that says "More" did not (the
    // critique of 2026-12-14, J169).
    ...(!locked ? [{ id: 'delete', label: 'Delete', icon: Trash2Icon, destructive: true, run: () => actions.remove(id) }] : []),
  ]
}
