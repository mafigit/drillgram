import type { ComputedRef, InjectionKey, Ref } from 'vue'
import type { Edge, Node } from '@xyflow/vue'
import type { BorderSide, BoxShape, ElementKind, LineColour, LineStyle, FillColour, SvgDrawing, SysmlConnection, SysmlConnectionMetaclass, SysmlElement, TableColumn, UmlConnection, UmlElement, UmlStereotype } from '@drillgram/model'
import type { EndsForm, RelationshipKind } from './umlForm'
import type { SysmlLineForm } from './sysmlLineForm'
import type { FarLabel } from './farLabels'

/** How many of what runs inside a deployment node its card names (J83); the rest it counts. The SVG export draws it so too (#63). */
export const INSIDE_SHOWN = 4

/** A model object as Vue Flow draws it. */
export type ObjectNode = Node<
  {
    name: string
    kind: ElementKind
    description?: string
    technology?: string
    external: boolean
    /** Its outline, when it is not a plain rectangle. */
    shape?: BoxShape
    /** The columns of a table, in their order. */
    columns?: TableColumn[]
    /** Whether it has a next level to drill down into. */
    opens: boolean
    /** Whether it has a System Context view to open, or can have one made (J95): a box on the Overview. */
    context?: boolean
    /** It has containers (J177): a software system with them can be compared with a Docker Compose file (J100). */
    containers?: boolean
    /** How many boxes are inside it, in its frame: its magnifier is green and marked then. */
    parts: number
    /** Names of the icons on the card's corner, in their order. */
    icons: string[]
    /** The name of the card a sticky note is stuck on, which it goes along with. */
    stuckOn?: string
    /** A UML port stuck on its box (J109): the side of the box's border it stands on, which its name and interfaces face away from. */
    portSide?: BorderSide
    /** An inline interaction of an interaction overview (J116): its interaction's messages, a line each ("Shop → Customer: refund()"). */
    inlineMessages?: string[]
    /** The colour the card is filled with; none: the theme's card (a sticky note: yellow). */
    fill?: FillColour
    /** A deployment node's instance count, without the "x" (J84). */
    instances?: string
    /** What runs inside a deployment node (J83): the names of its nodes and of what is deployed in it, drawn nested on its card. */
    inside?: string[]
    /** A container on an interconnection view (SysML 4/10): parts of it stand in its card, over it. */
    holds?: boolean
    /** What it is in UML (J89): drawn as UML draws a classifier, with its compartments. */
    uml?: UmlElement
    /** What it is in SysML v2 (J140): a definition with square corners, a usage with rounded ones, its compartments. */
    sysml?: SysmlElement
    /** Under a perspective (J12): its tag of the perspective's group, as a badge in that tag's colour. */
    perspective?: { group: string; tag: string; colour: LineColour }
    /** The diagram brings it by itself, or it is a part on an added view: it can be left off the view (J94). */
    leavable?: boolean
    /** Gathered from other workspaces (J99): their names, "Payments team and Core team". */
    linkedFrom?: string
    /** Kept as drawn (J181): its figures, which the card shows, marked, with the button that converts it. */
    svg?: SvgDrawing
    /** Its text was written in a drawing (J180): far out, it shows small, as the drawing does, and never waits. */
    drawnText?: true
  },
  'object'
>

/** A connection as Vue Flow draws it. */
export type ConnectionEdge = Edge<
  {
    labelling: boolean
    /** A card at one of its ends is selected: dashes flow along it, from source to target. */
    flowing?: boolean
    /** Its label stays zoomed far out: a flow's step, a communication's message. */
    keepLabel?: boolean
    /** The colour of the line; the usual grey without. */
    colour?: LineColour
    /** Dashed or dotted; solid without (J85). */
    line?: LineStyle
    /** It stands for the relationships of the parts of its ends, one level down (J18): a stroke of its own. */
    lifted?: boolean
    /** What it is in UML (J89): its ends are drawn as UML draws them. */
    uml?: UmlConnection
    /** What it is in SysML v2 (J140): its ends are drawn as SysML's graphical notation draws them. */
    sysml?: SysmlConnection
    /** The points the connector runs through, from the layout engine. */
    route?: readonly { x: number; y: number }[]
    /** The top-left corner of the label's box on that route, from the layout engine. */
    labelAt?: { x: number; y: number }
    /** What the hints about it say (J87), one each; none: no marker. */
    hints?: readonly string[]
  },
  'connection'
>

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
  /** Where a card being resized is now, while a corner or side is pulled; none: let go. */
  resizing: (objectId: string, box: { x: number; y: number; width: number; height: number } | undefined) => void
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

/** The card being dragged and the place it would land on now, while one card is dragged. */
export const CANVAS_DRAG: InjectionKey<Ref<{ id: string; place: { x: number; y: number } } | undefined>> =
  Symbol('canvas drag')

/** The card a sticky note being dragged would be stuck on, were it let go now. */
export const CANVAS_NOTE_TARGET: InjectionKey<Ref<string | undefined>> = Symbol('canvas note target')

/** Ids of the cards an agent just changed (J7): ringed a moment. */
export const CANVAS_AGENT_TOUCHED: InjectionKey<Readonly<Ref<ReadonlySet<string>>>> = Symbol('canvas agent touched')

/** Ids of the cards that are faded because another card has the focus. */
export const CANVAS_FADED: InjectionKey<ComputedRef<ReadonlySet<string>>> = Symbol('canvas faded')
/** Zoomed out, the lines' labels drawn larger, their words where each has room (farLabels.ts, #77): their size, px of the diagram, where each goes and those that wait. */
export const CANVAS_FAR_LABELS: InjectionKey<ComputedRef<{ font: number; places: ReadonlyMap<string, FarLabel>; waiting: ReadonlySet<string> } | undefined>> = Symbol('canvas far labels')
/** Far out, the labels of a selected card's lines (farLabels.ts `litLabels`, #69): their size, where each goes, and those that wait. */
export const CANVAS_LIT_LABELS: InjectionKey<ComputedRef<{ font: number; places: ReadonlyMap<string, FarLabel>; waiting: ReadonlySet<string> } | undefined>> = Symbol('canvas lit labels')
/** Far out, the lines pointed at or chosen, and their labels whole where each has room (farLabels.ts `pointedLabel`, #79): their size and where each goes. */
export const CANVAS_POINTED_LABELS: InjectionKey<ComputedRef<{ font: number; places: ReadonlyMap<string, FarLabel>; pointed: ReadonlySet<string> } | undefined>> = Symbol('canvas pointed labels')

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
export const CANVAS_STEREOTYPES: InjectionKey<ComputedRef<readonly { stereotype: UmlStereotype; available: boolean }[]>> = Symbol('canvas stereotypes')
