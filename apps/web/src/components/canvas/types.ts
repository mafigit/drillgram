import type { ComputedRef, InjectionKey, Ref } from 'vue'
import type { CardMenuItem } from './cardMenu'
import type { LineColour, LineStyle, FillColour, SysmlConnectionMetaclass } from '@drillgram/model'
import type { EndsForm, RelationshipKind } from './umlForm'
import type { SysmlLineForm } from './sysmlLineForm'
import type { CardData } from '../../scene/cards'
import type { StereotypeOffered } from '../../session/boxFormMenu'

import { INSIDE_SHOWN } from '../../scene/kinds'
export { INSIDE_SHOWN }

/** A model object as the editor gives it to the canvas: a card of the scene (scene/cards.ts), where it stands. */
export interface ObjectNode {
  id: string
  position: { x: number; y: number }
  width?: number
  height?: number
  /** False where no hand moves it. */
  draggable?: boolean
  selected?: boolean
  data: CardData
}

/** A connection as the editor gives it to the canvas: what is on with it. How it runs and what it says is the picture's (scene/picture.ts). */
export interface ConnectionEdge {
  id: string
  source: string
  target: string
  /** The keyboard reaches it. */
  focusable?: boolean
  selected?: boolean
  /** Stepped back: another card has the focus. */
  faded?: boolean
  /** An agent just changed it (J7). */
  touched?: boolean
  /** A card at one of its ends is selected: dashes flow along it, from source to target. */
  flowing?: boolean
  /** Its form is open. */
  labelling?: boolean
  /** What the hints about it say (J87), one each; none: no marker. */
  hints?: readonly string[]
}

/** What the canvas parts need from the editor around them. */
export interface CanvasActions {
  /** The workspace is looked at, not changed (J66): a card offers nothing that changes it. */
  locked: Readonly<Ref<boolean>>
  /** Why it is locked, where a card shows its buttons disabled with this as their title (J149, viewing the past); none: they are gone. */
  frozenWhy?: Readonly<Ref<string | undefined>>
  /** The view is drawn in a UML notation (J117): cards and lines offer UML's actions and fields; elsewhere only those that are UML. */
  umlView: Readonly<Ref<boolean>>
  /** The view is drawn in SysML's notation (J140): cards and lines offer SysML's fields; elsewhere only those that are SysML. */
  sysmlView: Readonly<Ref<boolean>>
  /** Drill down into an object. */
  open: (objectId: string) => void
  /** Give an object another name. */
  rename: (objectId: string, name: string) => void
  /** Give an object another text (its description, Markdown). */
  describe: (objectId: string, text: string) => void
  /** Open the form of an object, to change its name and details, at a point of the screen. */
  edit: (objectId: string, at: { x: number; y: number }) => void
  /** Give an object's card another size, and with it its top-left corner: where a corner or side was pulled to. */
  resize: (objectId: string, box: { x: number; y: number; width: number; height: number }) => void
  /** Make a copy of an object, beside it. */
  copy: (objectId: string) => void
  /** Delete an object's card, as the toolbar's Delete does (or leave it off where that is asked, J94). */
  remove: (objectId: string) => void
  /** The card whose swatches the bar over the selected card asked for ("Colour…", J154): it opens them, and clears this. */
  colourAsked?: Ref<string | undefined>
  /** Show where an object is used (J88): its views, connections, flows and deployment. */
  whereUsed: (objectId: string) => void
  /** "Connect to…": a line from this card, its other end picked from a list (no drag). */
  connectFrom: (objectId: string) => void
  /** "Move into…" (J121): the box goes into another box, or out to the top, picked from a list. */
  moveInto: (objectId: string) => void
  /** "Change kind…" (J122): the box becomes another kind, picked from a list. */
  changeKind: (objectId: string) => void
  /** Open the tags of an object (J12), at a point of the screen. */
  tags: (objectId: string, at: { x: number; y: number }) => void
  /** Leave a card off the open view (J94); one of several selected, with those of the selection that can be. */
  leaveOff: (objectId: string) => void
  /** How many cards "Leave off this view" on this card takes off (J94): the selection's that can be, when it is one of several selected; else 1. */
  leaveCount: (objectId: string) => number
  /** Open the System Context view of a box on the Overview (J95), made the first time. */
  contextView: (objectId: string) => void
  /** Compare a box's containers with a Docker Compose file (J100). */
  compareCompose: (objectId: string) => void
  /** Take a sticky note off the card it is stuck on. */
  detach: (noteId: string) => void
  /** Add a UML port to a box (J109): its form opens, the port goes on the box's border. */
  addPort: (objectId: string) => void
  /** "Add constraint" on a card (UML 10/15): the form of an OCL constraint, a note stuck on that card. */
  addConstraint: (objectId: string) => void
  /** Fill an object's card with a colour; none: the theme's card again. */
  fillObject: (objectId: string, colour: FillColour | undefined) => void
  /** Delete the connection whose label is being typed. */
  removeLabelled: () => void
  /** "Add constraint" in the form of a line (#42): its label saved, the form of an OCL constraint on that line. */
  constrainLabelled: () => void
  /** Open the icons of an object, at a point of the screen. */
  pickIcons: (objectId: string, at: { x: number; y: number }) => void
  /** The label and technology being typed for the connection that was just drawn. */
  newLabel: Ref<string>
  newTechnology: Ref<string>
  commitLabel: () => void
  cancelLabel: () => void
  /** The colour of the connection whose label is being typed, and a way to give it another (none: the usual line). */
  labelColour: ComputedRef<LineColour | undefined>
  setColour: (colour: LineColour | undefined) => void
  /** Its line, dashed or dotted (none: solid), and a way to draw it otherwise (J85). */
  labelLine: ComputedRef<LineStyle | undefined>
  setLine: (line: LineStyle | undefined) => void
  /** Open the hints (J87): a marker on a card or a line was pressed. */
  showHints: () => void
  /** Open the decisions about a box (J101): the badge on its card was pressed. */
  showDecisions: (objectId: string) => void
  /** Opens the form of a new decision about the box (J101). */
  recordDecision: (objectId: string) => void
  /** What kind of UML relationship it is (J89), `''` none, and a way to make it another, at once. */
  labelKind: ComputedRef<RelationshipKind | ''>
  setKind: (kind: RelationshipKind | '') => void
  /** What kind of SysML relationship it is (J140), `''` none, and a way to make it another, at once. */
  labelSysmlKind: ComputedRef<SysmlConnectionMetaclass | ''>
  setSysmlKind: (kind: SysmlConnectionMetaclass | '') => void
  /** The multiplicities and roles at its ends, as typed: saved with the label. */
  newEnds: Ref<EndsForm>
  /** A SysML line's item, type and chains, as typed (J143): saved with the label. */
  newSysmlLine: Ref<SysmlLineForm>
}

export const CANVAS_ACTIONS: InjectionKey<CanvasActions> = Symbol('canvas actions')

/** What the frame of the opened box offers in its menu (BoxFrameMenu.vue). */
export const CANVAS_FRAME_ACTIONS: InjectionKey<ComputedRef<readonly Pick<CardMenuItem, 'id' | 'label' | 'icon' | 'run'>[]>> = Symbol('canvas frame actions')

/** Ids of the cards an agent just changed (J7): ringed a moment. */
export const CANVAS_AGENT_TOUCHED: InjectionKey<Readonly<Ref<ReadonlySet<string>>>> = Symbol('canvas agent touched')

/** Ids of the cards that are faded because another card has the focus. */
export const CANVAS_FADED: InjectionKey<ComputedRef<ReadonlySet<string>>> = Symbol('canvas faded')

/** What the hints say about each card of the open view (J87), by object id; none: no marker. */
export const CANVAS_HINTS: InjectionKey<ComputedRef<ReadonlyMap<string, readonly string[]>>> = Symbol('canvas hints')

/** How many decisions there are about each box of the open view (J101), by object id; none: no badge. */
export const CANVAS_DECISIONS: InjectionKey<ComputedRef<ReadonlyMap<string, number>>> = Symbol('canvas decisions')

/** How a marker of hints is called: "Hint: …" for one, "2 hints: … …" for more. */
export function hintsLabel(messages: readonly string[]): string {
  return messages.length === 1 ? `Hint: ${messages[0]}` : `${messages.length} hints: ${messages.join(' ')}`
}

/**
 * The stereotypes of the workspace's profiles (UML 15/15), for the form of the box being added or
 * edited: each with whether its profile is applied where that box is (offered to apply), or not
 * (its tags still shown for a box that has it).
 */
export const CANVAS_STEREOTYPES: InjectionKey<ComputedRef<readonly StereotypeOffered[]>> = Symbol('canvas stereotypes')
